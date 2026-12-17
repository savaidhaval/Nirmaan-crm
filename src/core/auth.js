// auth.js — sessions, PBKDF2 password hashing, OTP, bootstrap owner (§4.5, §4.6, §7.8 note 5)

const SALT_LEN = 16;
const ITERATIONS = 100000; // Cloudflare's maximum per guide
const SESSION_DAYS = 30;
const COOKIE_NAME = 'nirmaan_session';

export async function hashPassword(password, salt) {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt,
      iterations: ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToBase64(new Uint8Array(bits));
}

export function makeSalt() {
  return crypto.getRandomValues(new Uint8Array(SALT_LEN));
}

export function bytesToBase64(bytes) {
  let bin = '';
  for (let b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function base64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export async function verifyPassword(password, salt, hash) {
  const computed = await hashPassword(password, salt);
  return computed === hash;
}

function toUrlSafe(bytes) {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromUrlSafe(s) {
  const std = s.replace(/-/g, '+').replace(/_/g, '/');
  return base64ToBytes(std + '='.repeat((4 - (std.length % 4)) % 4));
}

export function makeSessionToken() {
  return crypto.getRandomValues(new Uint8Array(32));
}

export async function hashToken(tokenBytes) {
  const buf = await crypto.subtle.digest('SHA-256', tokenBytes);
  return bytesToBase64(new Uint8Array(buf));
}

export function setSessionCookie(res, tokenHash, expiresAt) {
  const cookie = `${COOKIE_NAME}=${tokenHash}; HttpOnly; Secure; SameSite=Lax; Path=/; Expires=${new Date(expiresAt).toUTCString()}`;
  res.headers.append('Set-Cookie', cookie);
}

export function clearSessionCookie(res) {
  res.headers.append('Set-Cookie', `${COOKIE_NAME}=; HttpOnly; Secure; SameSite=Lax; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT`);
}

export async function getSession(env, tokenHash) {
  const row = await env.DB.prepare(`
    SELECT s.id AS session_id, s.user_id, s.expires_at, s.user_agent, s.created_at,
           u.name, u.email, u.phone, u.role, u.lang, u.active, u.extra_roles,
           u.must_change_password, u.is_primary_owner, u.deactivated_at, u.position, u.about, u.avatar_blob_id, u.avatar_updated_at,
           u.can_choose_projects,
           (SELECT enabled_at FROM user_totp t WHERE t.user_id = u.id) AS mfa_enabled_at,
           (SELECT COUNT(*) FROM project_members pm JOIN projects p ON p.id = pm.project_id WHERE pm.user_id = u.id AND pm.removed_at IS NULL AND p.deleted_at IS NULL AND COALESCE(p.status, '') != 'archived') AS project_count
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.id = ? AND s.expires_at > datetime('now') AND u.deleted_at IS NULL
  `).bind(tokenHash).first();
  return row;
}

export async function createSession(env, userId, userAgent) {
  const tokenBytes = makeSessionToken();
  const tokenHash = await hashToken(tokenBytes);
  const expiresAt = addDaysUtc(SESSION_DAYS);
  const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
  await env.DB.prepare(`
    INSERT INTO sessions (id, user_id, expires_at, user_agent, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).bind(tokenHash, userId, expiresAt, userAgent, now).run();
  // The cookie carries the random token; only its SHA-256 is stored, so a database leak cannot be replayed as a login.
  return { token: toUrlSafe(tokenBytes), tokenHash, tokenBytes, expiresAt };
}

export async function destroySession(env, tokenHash) {
  await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(tokenHash).run();
}

export async function destroyAllSessions(env) {
  await env.DB.prepare('DELETE FROM sessions').run();
}

export async function destroyUserSessions(env, userId) {
  await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId).run();
}

function addDaysUtc(days) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().replace('T', ' ').substring(0, 19);
}

export async function checkRateLimit(env, key, maxHits, windowMinutes) {
  const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
  const windowStart = new Date(Date.now() - windowMinutes * 60 * 1000)
    .toISOString().replace('T', ' ').substring(0, 19);
  await env.DB.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(windowStart).run();
  let row = await env.DB.prepare('SELECT * FROM rate_limits WHERE key = ? AND window_start >= ?').bind(key, windowStart).first();
  if (!row) {
    await env.DB.prepare('INSERT INTO rate_limits (key, window_start, hits) VALUES (?, ?, 1)').bind(key, now).run();
    return { allowed: true, hits: 1 };
  }
  const hits = Number(row.hits) + 1;
  await env.DB.prepare('UPDATE rate_limits SET hits = ? WHERE key = ?').bind(hits, key).run();
  return { allowed: hits <= maxHits, hits };
}

// Bootstrap owner on first login from OWNER_EMAIL / OWNER_PASSWORD secrets
export async function ensureBootstrapOwner(env) {
  const ownerEmail = env.OWNER_EMAIL;
  const ownerPassword = env.OWNER_PASSWORD;
  if (!ownerEmail || !ownerPassword) return null;

  const existing = await env.DB.prepare('SELECT id FROM users WHERE role = ? AND is_primary_owner = 1 LIMIT 1').bind('owner').first();
  if (existing) return null; // already bootstrapped

  const salt = makeSalt();
  const hash = await hashPassword(ownerPassword, salt);
  const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
  const result = await env.DB.prepare(`
    INSERT INTO users (name, email, phone, role, password_hash, password_salt, lang, active, must_change_password, is_primary_owner, created_at)
    VALUES (?, ?, ?, 'owner', ?, ?, 'en', 1, 1, 1, ?)
  `).bind('Owner', ownerEmail, '', hash, bytesToBase64(salt), now).run();
  return { id: result.meta.last_row_id, email: ownerEmail };
}

// Authenticate with email + password
export async function loginPassword(env, email, password, userAgent, opts = {}) {
  const rateKey = `login:${email}`;
  const rl = await checkRateLimit(env, rateKey, 5, 15);
  if (!rl.allowed) {
    throw new Error('Too many login attempts. Try again in 15 minutes.');
  }

  const user = await env.DB.prepare('SELECT * FROM users WHERE email = ? AND deleted_at IS NULL').bind(email).first();
  if (!user) throw new Error('Invalid email or password.');

  if (!user.active) throw new Error('This account is deactivated. Contact the Owner.');

  if (user.password_hash && user.password_salt) {
    const ok = await verifyPassword(password, base64ToBytes(user.password_salt), user.password_hash);
    if (!ok) throw new Error('Invalid email or password.');
  } else if (env.OWNER_EMAIL && email === env.OWNER_EMAIL && env.OWNER_PASSWORD && password === env.OWNER_PASSWORD) {
    // Bootstrap fallback: hash is empty, use secrets directly
    const salt = makeSalt();
    const hash = await hashPassword(password, salt);
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
    await env.DB.prepare('UPDATE users SET password_hash = ?, password_salt = ?, password_changed_at = ?, must_change_password = 1 WHERE id = ?').bind(hash, bytesToBase64(salt), now, user.id).run();
  } else {
    throw new Error('Invalid email or password.');
  }

  await env.DB.prepare('DELETE FROM rate_limits WHERE key = ?').bind(rateKey).run(); // only failed attempts count
  // Update last login
  const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
  await env.DB.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(now, user.id).run();

  if (opts.beforeSession) {
    const early = await opts.beforeSession(user);   // e.g. a two-step challenge: no session until the second factor is proven
    if (early) return { user, early };
  }
  const session = await createSession(env, user.id, userAgent);
  return { user, session };
}

// Logout
export async function logout(env, tokenHash) {
  await destroySession(env, tokenHash);
}

// Get current user from session cookie
export async function getCurrentUser(env, cookieHeader) {
  if (!cookieHeader) return null;
  const match = cookieHeader.match(new RegExp(`(?:^|; )${COOKIE_NAME}=([^;]+)`));
  if (!match) return null;
  let tokenHash;
  try { tokenHash = await hashToken(fromUrlSafe(match[1])); } catch (e) { return null; } // malformed cookie
  return getSession(env, tokenHash);
}

// ---------- Email / signup one-time codes ----------
// code_hash = HMAC-SHA256(SESSION_SECRET, subject|code); 6 digits, 10 minutes, 5 attempts.
export async function hmacOtpHash(env, subject, code) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.SESSION_SECRET || env.APP_KEY || 'nirmaan'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${String(subject).toLowerCase()}|${code}`));
  return bytesToBase64(new Uint8Array(sig));
}

export function randomSixDigits() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
  return String(n).padStart(6, '0');
}

export async function verifyHmacOtp(env, subject, code, expectedHash) {
  if (!expectedHash) return false;
  const expected = await hmacOtpHash(env, subject, String(code || '').trim());
  let diff = expected.length ^ expectedHash.length;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ (expectedHash.charCodeAt(i) || 0);
  return diff === 0;
}

export async function createOtpCode(env, email) {
  const code = randomSixDigits();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString().replace('T', ' ').substring(0, 19);
  const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
  await env.DB.prepare('DELETE FROM otp_codes WHERE email = ?').bind(email).run();
  await env.DB.prepare('INSERT INTO otp_codes (email, code_hash, expires_at, attempts, created_at) VALUES (?, ?, ?, 0, ?)').bind(email, await hmacOtpHash(env, email, code), expiresAt, now).run();
  return code;
}

export async function verifyOtpCode(env, email, code) {
  const row = await env.DB.prepare("SELECT * FROM otp_codes WHERE email = ? AND expires_at > datetime('now') ORDER BY id DESC LIMIT 1").bind(email).first();
  if (!row) return { ok: false, error: 'That code has expired. Ask for a new one.' };
  if (Number(row.attempts) >= 5) return { ok: false, error: 'Too many wrong tries. Ask for a new code.' };
  if (!(await verifyHmacOtp(env, email, code, row.code_hash))) {
    await env.DB.prepare('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?').bind(row.id).run();
    return { ok: false, error: 'That code is not right.' };
  }
  await env.DB.prepare('DELETE FROM otp_codes WHERE email = ?').bind(email).run();
  const user = await env.DB.prepare('SELECT * FROM users WHERE email = ? AND active = 1 AND deleted_at IS NULL').bind(email).first();
  if (!user) return { ok: false, error: 'This account is not active.' };
  return { ok: true, user };
}

// ---------- "Forgot password?" links ----------
// The link carries 32 random bytes; only their SHA-256 is stored (like sessions). 30 minutes, one use, newest link only.
export const RESET_MINUTES = 30;

export async function createPasswordReset(env, userId) {
  const bytes = makeSessionToken();
  const now = new Date();
  const fmt = (d) => d.toISOString().replace('T', ' ').substring(0, 19);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM password_resets WHERE user_id = ?').bind(userId),   // asking again cancels the older link
    env.DB.prepare('INSERT INTO password_resets (user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .bind(userId, await hashToken(bytes), fmt(new Date(now.getTime() + RESET_MINUTES * 60 * 1000)), fmt(now)),
  ]);
  return toUrlSafe(bytes);
}

// Returns the active user the link belongs to and marks the link used, or null when it is wrong, expired, used or the person was removed.
export async function consumePasswordReset(env, token) {
  const t = String(token || '');
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(t)) return null;
  let tokenHash;
  try { tokenHash = await hashToken(fromUrlSafe(t)); } catch (e) { return null; }
  const row = await env.DB.prepare(`SELECT r.id AS reset_id, u.id, u.email, u.name FROM password_resets r JOIN users u ON u.id = r.user_id
    WHERE r.token_hash = ? AND r.used_at IS NULL AND r.expires_at > datetime('now') AND u.active = 1 AND u.deleted_at IS NULL AND u.deactivated_at IS NULL`).bind(tokenHash).first();
  if (!row) return null;
  const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
  const upd = await env.DB.prepare('UPDATE password_resets SET used_at = ? WHERE id = ? AND used_at IS NULL').bind(now, row.reset_id).run();
  if (!upd.meta || upd.meta.changes !== 1) return null;   // two clicks at once: only one wins
  return row;
}
