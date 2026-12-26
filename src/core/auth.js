// auth.js — sessions, PBKDF2 password hashing, OTP, bootstrap owner (§4.5, §4.6, §7.8 note 5)
import { mainDb } from './db.js';

const SALT_LEN = 16;
const ITERATIONS = 100000; // Cloudflare's maximum per guide
const SESSION_DAYS = 30;
// "__Host-" makes the browser refuse this cookie from any other address, also one under the same domain (another company's).
const COOKIE_NAME = '__Host-nirmaan_session';
// People signed in before that change still hold the old name. It is read until every such sign-in (30 days) is over.
const OLD_COOKIE = 'nirmaan_session';
const OLD_COOKIE_UNTIL = Date.parse('2027-03-31T00:00:00Z');
const ROTATE_AFTER_H = 24;     // a cookie older than this is replaced when the CRM is next opened
const IN_FLIGHT_S = 20;        // requests already on their way with the old cookie are still answered this long
const stamp = (ms = Date.now()) => new Date(ms).toISOString().replace('T', ' ').substring(0, 19);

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

// Compares two texts without stopping at the first difference, so the time taken tells nothing about the right one.
export function sameText(a, b) {
  const x = String(a), y = String(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ (y.charCodeAt(i) || 0);
  return diff === 0;
}

export async function verifyPassword(password, salt, hash) {
  return sameText(await hashPassword(String(password ?? ''), salt), hash);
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
  dropOldCookie(res);
}

function dropOldCookie(res) {
  if (Date.now() < OLD_COOKIE_UNTIL) res.headers.append('Set-Cookie', `${OLD_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT`);
}

export function clearSessionCookie(res) {
  res.headers.append('Set-Cookie', `${COOKIE_NAME}=; HttpOnly; Secure; SameSite=Lax; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT`);
  dropOldCookie(res);
}

export async function getSession(env, tokenHash) {
  const row = await mainDb(env).prepare(`
    SELECT s.id AS session_id, s.user_id, s.expires_at, s.user_agent, s.created_at, s.rotated_at,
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

// ---------- A fresh cookie once a day ----------
// 1. The CRM is opened with a cookie older than a day: a replacement is sent out (next_id). Nothing else changes yet, so an
//    answer lost on a weak signal does not sign anyone out.
// 2. The replacement is used for the first time: it takes over and the old cookie stops working.
// 3. The old cookie turns up again later: someone else holds a copy. That whole session is ended and noted in the audit log.
// The 30-day limit counts from the sign-in and is never extended. Returns the new cookie's token, or null.
export async function rotateSession(env, user) {
  const since = Date.parse(String(user.rotated_at || user.created_at || '').replace(' ', 'T') + 'Z');
  if (!user.old_cookie && since > Date.now() - ROTATE_AFTER_H * 3600000) return null;
  const bytes = makeSessionToken();
  // two tabs opened together: only the first gets a replacement
  const upd = await mainDb(env).prepare('UPDATE sessions SET next_id = ?, next_at = ? WHERE id = ? AND (next_id IS NULL OR next_at < ?)')
    .bind(await hashToken(bytes), stamp(), user.session_id, stamp(Date.now() - 60000)).run();
  return upd.meta && upd.meta.changes === 1 ? { token: toUrlSafe(bytes), expiresAt: user.expires_at.replace(' ', 'T') + 'Z' } : null;
}

// The cookie is not a current one: is it a replacement being used for the first time, or one that was already replaced?
async function sessionByOtherCookie(env, hash) {
  const row = await mainDb(env).prepare('SELECT id, user_id, next_id, prev_id, rotated_at FROM sessions WHERE next_id = ?1 OR prev_id = ?1 OR id = ?1 LIMIT 1').bind(hash).first();
  if (!row) return null;
  if (row.next_id === hash) {
    await mainDb(env).prepare('UPDATE sessions SET prev_id = id, id = next_id, next_id = NULL, next_at = NULL, rotated_at = ? WHERE next_id = ?').bind(stamp(), hash).run();
    return getSession(env, hash);
  }
  if (row.id === hash) return getSession(env, hash);   // another request made it current a moment ago
  if (row.rotated_at >= stamp(Date.now() - IN_FLIGHT_S * 1000)) return getSession(env, row.id);
  await mainDb(env).batch([
    mainDb(env).prepare('DELETE FROM sessions WHERE id = ?').bind(row.id),
    mainDb(env).prepare("INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'session_ended', 'users', ?, 'An old sign-in cookie was used again, so that device was signed out for safety', ?)").bind(row.user_id, row.user_id, stamp()),
  ]);
  return null;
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
  // One statement, so any number of people can press at the same moment and each is counted once. Old counters are
  // cleared by the 02:00 IST housekeeping, not here: a 15-minute limit must not wipe the counters of a one-day limit.
  const row = await env.DB.prepare(`INSERT INTO rate_limits (key, window_start, hits) VALUES (?1, ?2, 1)
    ON CONFLICT(key) DO UPDATE SET hits = CASE WHEN window_start < ?3 THEN 1 ELSE hits + 1 END,
      window_start = CASE WHEN window_start < ?3 THEN ?2 ELSE window_start END
    RETURNING hits`).bind(key, stamp(), stamp(Date.now() - windowMinutes * 60000)).first();
  const hits = Number(row.hits);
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

// A refusal the person may read. Anything else that goes wrong during sign-in is answered with a plain "went wrong" message.
export class SignInError extends Error {
  constructor(message, status = 401) { super(message); this.status = status; }
}
const WRONG = 'Invalid email or password.';
const NOBODY = new Uint8Array(SALT_LEN);

// Authenticate with email + password. An unknown email takes as long and says the same as a wrong password, and only someone
// who knows the password is told that the account is switched off.
export async function loginPassword(env, typedEmail, typedPassword, userAgent, opts = {}) {
  const email = String(typedEmail).trim().toLowerCase().slice(0, 200), password = String(typedPassword).slice(0, 1000);
  const rateKey = `login:${email}`;
  const rl = await checkRateLimit(env, rateKey, 5, 15);
  if (!rl.allowed) {
    throw new SignInError('Too many login attempts. Try again in 15 minutes.', 429);
  }

  const user = await env.DB.prepare('SELECT * FROM users WHERE lower(email) = ? AND deleted_at IS NULL ORDER BY active DESC, id LIMIT 1').bind(email).first();
  if (!user) { await hashPassword(password, NOBODY); throw new SignInError(WRONG); }

  if (user.password_hash && user.password_salt) {
    const ok = await verifyPassword(password, base64ToBytes(user.password_salt), user.password_hash);
    if (!ok) throw new SignInError(WRONG);
  } else if (env.OWNER_EMAIL && email === env.OWNER_EMAIL.trim().toLowerCase() && env.OWNER_PASSWORD && sameText(password, env.OWNER_PASSWORD)) {
    // Bootstrap fallback: hash is empty, use secrets directly
    const salt = makeSalt();
    const hash = await hashPassword(password, salt);
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
    await env.DB.prepare('UPDATE users SET password_hash = ?, password_salt = ?, password_changed_at = ?, must_change_password = 1 WHERE id = ?').bind(hash, bytesToBase64(salt), now, user.id).run();
  } else {
    throw new SignInError(WRONG);
  }
  if (!user.active) throw new SignInError('This account is deactivated. Contact the Owner.');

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
  const read = (name) => (cookieHeader.match(new RegExp(`(?:^|; ?)${name}=([^;]+)`)) || [])[1];
  const now = read(COOKIE_NAME), old = !now && Date.now() < OLD_COOKIE_UNTIL ? read(OLD_COOKIE) : null;
  const value = now || old;
  if (!value) return null;
  let tokenHash;
  try { tokenHash = await hashToken(fromUrlSafe(value)); } catch (e) { return null; } // malformed cookie
  const user = (await getSession(env, tokenHash)) || (await sessionByOtherCookie(env, tokenHash));
  if (user && old) user.old_cookie = true;
  return user;
}

// ---------- Email / signup one-time codes ----------
// code_hash = HMAC-SHA256(SESSION_SECRET, subject|code); 6 digits, 10 minutes, 5 attempts.
export async function hmacOtpHash(env, subject, code) {
  const secret = env.SESSION_SECRET || env.APP_KEY;
  if (!secret) throw new Error('SESSION_SECRET is not set');   // never sign codes with a guessable key
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${String(subject).toLowerCase()}|${code}`));
  return bytesToBase64(new Uint8Array(sig));
}

export function randomSixDigits() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
  return String(n).padStart(6, '0');
}

export async function verifyHmacOtp(env, subject, code, expectedHash) {
  if (!expectedHash) return false;
  return sameText(await hmacOtpHash(env, subject, String(code || '').trim()), expectedHash);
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
  // the try is counted before the code is checked, so many tries at the same moment cannot get past five
  const counted = await env.DB.prepare('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ? AND attempts < 5').bind(row.id).run();
  if (!counted.meta || counted.meta.changes !== 1) return { ok: false, error: 'Too many wrong tries. Ask for a new code.' };
  if (!(await verifyHmacOtp(env, email, code, row.code_hash))) {
    return { ok: false, error: 'That code is not right.' };
  }
  const used = await env.DB.prepare('DELETE FROM otp_codes WHERE id = ?').bind(row.id).run();
  if (!used.meta || used.meta.changes !== 1) return { ok: false, error: 'That code was already used. Ask for a new one.' };   // two at once: only one signs in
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
