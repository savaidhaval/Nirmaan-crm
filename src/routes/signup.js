// routes/signup.js — Self-service team signup, email + mobile OTP verification, Owner approval (email link + in-app), and project chooser on acceptance.

import { makeSalt, hashPassword, bytesToBase64, hmacOtpHash, randomSixDigits, verifyHmacOtp } from '../core/auth.js';
import { phoneDigits } from '../core/inputs.js';
import { roleLabel, roleOneLine } from '../core/permissions.js';
import { limitRefusal } from '../core/platform.js';

const SIGNUP_ROLES = ['pm', 'site', 'sales', 'accounts', 'purchase', 'hr', 'viewer'];
const OTP_MINUTES = 10;
const APPROVAL_DAYS = 7;

const utcOffsetStr = (ms) => new Date(Date.now() + ms).toISOString().replace('T', ' ').substring(0, 19);

async function sha256hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

function makeApprovalToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function registerSignup(router, h) {
  const { withAuth, json, serverError, nowStr, getCurrentUser, authFailure, mfaRequiredRoles, sendMail, escHtml, publicBase, clientIp, checkRateLimit } = h;
  const bad = (m, s = 400, code) => json({ ok: false, error: m, ...(code ? { code } : {}) }, s);

  // Public config for the signup form (available non-owner roles + current SMS verification mode).
  router.get('/api/public/signup-config', async (req, env) => {
    return json({
      ok: true,
      data: {
        roles: SIGNUP_ROLES.map((r) => ({ key: r, label: roleLabel(r), desc: roleOneLine(r) })),
        sms_mode: 'manual',
      },
    });
  });

  // Step 1: Submit signup details and send 6-digit verification codes to email and mobile.
  router.post('/api/public/signup/start', async (req, env) => {
    try {
      if (req.headers.get('X-NirmaanCRM') !== '1') return bad('Invalid request.', 403);
      const ip = clientIp(req);
      const b = await req.json();
      const name = String(b.name || '').trim();
      const email = String(b.email || '').trim().toLowerCase();
      const digits = phoneDigits(b.phone || '');
      const role = String(b.role || '').trim();
      const password = String(b.password || '');

      if (name.length < 2 || name.length > 120) return bad('Enter your full name (2 to 120 characters).');
      if (!email || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(email)) return bad('Enter a proper email address.');
      if (!digits) return bad('Enter a 10-digit mobile number (+91 or 0 prefix is fine).');
      if (!SIGNUP_ROLES.includes(role)) return bad('Pick the role you are applying for from the list.');
      if (password.length < 10 || password.length > 200) return bad('Password must be at least 10 characters.');

      const rlIp = await checkRateLimit(env, `signup-ip:${ip}`, 15, 15);
      const rlEm = await checkRateLimit(env, `signup-em:${email}`, 5, 15);
      if (!rlIp.allowed || !rlEm.allowed) return bad('Too many signup attempts. Try again in 15 minutes.', 429);

      const normPhone = '+91' + digits;
      const existingUser = await env.DB.prepare('SELECT id FROM users WHERE lower(email) = ? AND deleted_at IS NULL').bind(email).first();
      if (existingUser) return bad('An account with this email already exists. Try signing in instead.', 409);

      const pendingEmail = await env.DB.prepare("SELECT id FROM signup_requests WHERE lower(email) = ? AND status = 'pending_approval'").bind(email).first();
      if (pendingEmail) return bad('Your signup request is already waiting for the Owner’s approval.', 409);

      const pendingPhone = await env.DB.prepare("SELECT id FROM signup_requests WHERE phone = ? AND status = 'pending_approval'").bind(normPhone).first();
      if (pendingPhone) return bad('A signup request with this mobile number is already waiting for approval.', 409);

      const salt = makeSalt();
      const pwHash = await hashPassword(password, salt);
      const emailCode = randomSixDigits();
      const phoneCode = randomSixDigits();
      const expiresAt = utcOffsetStr(OTP_MINUTES * 60 * 1000);
      const now = nowStr();
      const emailOtpHash = await hmacOtpHash(env, 'signup-email:' + email, emailCode);
      const phoneOtpHash = await hmacOtpHash(env, 'signup-phone:' + normPhone, phoneCode);

      const mailRes = await sendMail(
        env,
        email,
        'Verify your email for NirmaanCRM',
        `<h2>Verify your email</h2>
         <p>Hi ${escHtml(name)},</p>
         <p>Use this 6-digit code to verify your email address for NirmaanCRM:</p>
         <p style="font-size:28px;letter-spacing:4px"><b>${emailCode}</b></p>
         <p>This code works for ${OTP_MINUTES} minutes. If you did not try to sign up, you can ignore this email.</p>`,
        { template: 'otp' },
      );
      if (!mailRes.sent) {
        return bad('Could not send the verification email. Please check the address or ask the Owner to configure Email settings.', 503);
      }

      const prev = await env.DB.prepare("SELECT id FROM signup_requests WHERE lower(email) = ? AND status = 'verifying' ORDER BY id DESC LIMIT 1").bind(email).first();
      let requestId;
      if (prev) {
        await env.DB.prepare(`
          UPDATE signup_requests
          SET name = ?, phone = ?, requested_role = ?, password_hash = ?, password_salt = ?,
              email_verified_at = NULL, phone_verified_at = NULL,
              email_otp_hash = ?, email_otp_expires_at = ?, email_otp_attempts = 0,
              phone_otp_hash = ?, phone_otp_expires_at = ?, phone_otp_attempts = 0,
              updated_at = ?
          WHERE id = ?
        `).bind(name, normPhone, role, pwHash, bytesToBase64(salt), emailOtpHash, expiresAt, phoneOtpHash, expiresAt, now, prev.id).run();
        requestId = prev.id;
      } else {
        const ins = await env.DB.prepare(`
          INSERT INTO signup_requests (
            name, email, phone, requested_role, password_hash, password_salt,
            email_otp_hash, email_otp_expires_at, email_otp_attempts,
            phone_otp_hash, phone_otp_expires_at, phone_otp_attempts,
            status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 0, 'verifying', ?, ?)
        `).bind(name, email, normPhone, role, pwHash, bytesToBase64(salt), emailOtpHash, expiresAt, phoneOtpHash, expiresAt, now, now).run();
        requestId = ins.meta.last_row_id;
      }

      return json({
        ok: true,
        data: {
          request_id: requestId,
          email,
          phone: normPhone,
          sms_mode: 'manual',
          phone_otp_preview: phoneCode,
          ...(env.MAIL_MOCK ? { mock_email_code: emailCode } : {}),
          email_verified: false,
          phone_verified: false,
          message: 'Verification codes sent. Enter both 6-digit codes to verify your email and mobile number.',
        },
      });
    } catch (e) {
      return serverError(e, 'signup-start');
    }
  });

  // Resend either email or mobile OTP while still verifying.
  router.post('/api/public/signup/resend', async (req, env) => {
    try {
      if (req.headers.get('X-NirmaanCRM') !== '1') return bad('Invalid request.', 403);
      const b = await req.json();
      const requestId = Number(b.request_id);
      const channel = String(b.channel || '').trim();
      if (!requestId || !['email', 'phone'].includes(channel)) return bad('Invalid resend request.');

      const rl = await checkRateLimit(env, `signup-resend:${requestId}:${channel}`, 3, 15);
      if (!rl.allowed) return bad('Too many resend requests. Wait 15 minutes and try again.', 429);

      const row = await env.DB.prepare("SELECT * FROM signup_requests WHERE id = ? AND status = 'verifying'").bind(requestId).first();
      if (!row) return bad('Signup request not found or already submitted.', 404);

      const code = randomSixDigits();
      const expiresAt = utcOffsetStr(OTP_MINUTES * 60 * 1000);
      const now = nowStr();

      if (channel === 'email') {
        if (row.email_verified_at) return json({ ok: true, data: { email_verified: true, message: 'Email is already verified.' } });
        const hash = await hmacOtpHash(env, 'signup-email:' + row.email, code);
        const mailRes = await sendMail(
          env,
          row.email,
          'Your NirmaanCRM email verification code',
          `<h2>Verify your email</h2><p>Your new 6-digit code is:</p><p style="font-size:28px;letter-spacing:4px"><b>${code}</b></p><p>It works for ${OTP_MINUTES} minutes.</p>`,
          { template: 'otp' },
        );
        if (!mailRes.sent) return bad('Could not send the verification email right now.', 503);
        await env.DB.prepare('UPDATE signup_requests SET email_otp_hash = ?, email_otp_expires_at = ?, email_otp_attempts = 0, updated_at = ? WHERE id = ?')
          .bind(hash, expiresAt, now, row.id).run();
        return json({ ok: true, data: { channel: 'email', ...(env.MAIL_MOCK ? { mock_email_code: code } : {}), message: 'A new code was sent to your email.' } });
      }

      if (row.phone_verified_at) return json({ ok: true, data: { phone_verified: true, message: 'Mobile number is already verified.' } });
      const hash = await hmacOtpHash(env, 'signup-phone:' + row.phone, code);
      await env.DB.prepare('UPDATE signup_requests SET phone_otp_hash = ?, phone_otp_expires_at = ?, phone_otp_attempts = 0, updated_at = ? WHERE id = ?')
        .bind(hash, expiresAt, now, row.id).run();
      return json({ ok: true, data: { channel: 'phone', sms_mode: 'manual', phone_otp_preview: code, message: 'A new mobile verification code is ready.' } });
    } catch (e) {
      return serverError(e, 'signup-resend');
    }
  });

  // Step 2: Verify both email OTP and mobile OTP; once both pass, notify Owner via email & in-app notification.
  router.post('/api/public/signup/verify', async (req, env) => {
    try {
      if (req.headers.get('X-NirmaanCRM') !== '1') return bad('Invalid request.', 403);
      const b = await req.json();
      const requestId = Number(b.request_id);
      if (!requestId) return bad('Missing signup request.');

      const rl = await checkRateLimit(env, `signup-verify:${requestId}`, 10, 15);
      if (!rl.allowed) return bad('Too many wrong tries. Try again in 15 minutes.', 429);

      const row = await env.DB.prepare('SELECT * FROM signup_requests WHERE id = ?').bind(requestId).first();
      if (!row) return bad('Signup request not found.', 404);
      if (row.status !== 'verifying') return bad('This signup request has already been submitted.', 409);

      const now = nowStr();
      let emailVerifiedAt = row.email_verified_at;
      let phoneVerifiedAt = row.phone_verified_at;

      if (!emailVerifiedAt) {
        const emailCode = String(b.email_code || '').trim();
        if (!/^\d{6}$/.test(emailCode)) return bad('Enter the 6-digit code sent to your email.');
        if (!row.email_otp_expires_at || row.email_otp_expires_at <= now) return bad('Your email code has expired. Ask for a new code.');
        if (Number(row.email_otp_attempts) >= 5) return bad('Too many wrong email code tries. Ask for a new code.');
        const okEmail = await verifyHmacOtp(env, 'signup-email:' + row.email, emailCode, row.email_otp_hash);
        if (!okEmail) {
          await env.DB.prepare('UPDATE signup_requests SET email_otp_attempts = email_otp_attempts + 1, updated_at = ? WHERE id = ?').bind(now, row.id).run();
          return bad('That email verification code is not right.');
        }
        emailVerifiedAt = now;
        await env.DB.prepare('UPDATE signup_requests SET email_verified_at = ?, email_otp_hash = NULL, updated_at = ? WHERE id = ?').bind(emailVerifiedAt, now, row.id).run();
      }

      if (!phoneVerifiedAt) {
        const phoneCode = String(b.phone_code || '').trim();
        if (!/^\d{6}$/.test(phoneCode)) return bad('Enter the 6-digit mobile verification code.');
        if (!row.phone_otp_expires_at || row.phone_otp_expires_at <= now) return bad('Your mobile code has expired. Ask for a new code.');
        if (Number(row.phone_otp_attempts) >= 5) return bad('Too many wrong mobile code tries. Ask for a new code.');
        const okPhone = await verifyHmacOtp(env, 'signup-phone:' + row.phone, phoneCode, row.phone_otp_hash);
        if (!okPhone) {
          await env.DB.prepare('UPDATE signup_requests SET phone_otp_attempts = phone_otp_attempts + 1, updated_at = ? WHERE id = ?').bind(now, row.id).run();
          return bad('That mobile verification code is not right.');
        }
        phoneVerifiedAt = now;
        await env.DB.prepare('UPDATE signup_requests SET phone_verified_at = ?, phone_otp_hash = NULL, updated_at = ? WHERE id = ?').bind(phoneVerifiedAt, now, row.id).run();
      }

      // Both verified: generate Owner approval token, mark pending_approval, notify Owners.
      const approvalToken = makeApprovalToken();
      const approvalTokenHash = await sha256hex(approvalToken);
      const tokenExpiresAt = utcOffsetStr(APPROVAL_DAYS * 86400 * 1000);
      const base = publicBase(env, req);
      const reviewUrl = `${base}/signup-review.html?token=${encodeURIComponent(approvalToken)}`;

      const [upd] = await env.DB.batch([
        env.DB.prepare(`
          UPDATE signup_requests
          SET status = 'pending_approval', approval_token_hash = ?, approval_token_expires_at = ?, updated_at = ?
          WHERE id = ? AND status = 'verifying'
        `).bind(approvalTokenHash, tokenExpiresAt, now, row.id),
        env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (NULL, 'submit', 'signup_requests', ?, ?, ?)`)
          .bind(row.id, `Verified signup request from ${row.name} (${row.email}, ${row.phone}) for ${roleLabel(row.requested_role)}`, now),
      ]);
      if (!upd.meta.changes) return bad('This signup request was already submitted.', 409);

      const owners = (await env.DB.prepare("SELECT id, name, email FROM users WHERE role = 'owner' AND active = 1 AND deleted_at IS NULL ORDER BY is_primary_owner DESC, id ASC").all()).results;
      if (owners.length) {
        await env.DB.prepare(`INSERT INTO notifications (user_id, title, body, link, created_at)
          SELECT id, ?, ?, 'users', ? FROM users WHERE role = 'owner' AND active = 1 AND deleted_at IS NULL`)
          .bind(`New team signup request: ${row.name}`, `${roleLabel(row.requested_role)} · ${row.email} · ${row.phone} (verified). Tap to approve or reject.`, now).run();
      }

      const ownerEmails = owners.map((o) => o.email).filter(Boolean);
      let ownerNotifiedEmail = false;
      if (ownerEmails.length) {
        const html = `
          <h1 style="font-size:20px">Team join request — ${escHtml(row.name)}</h1>
          <p>Someone verified their email and mobile number and asked to join your NirmaanCRM team:</p>
          <ul>
            <li><b>Name:</b> ${escHtml(row.name)}</li>
            <li><b>Email:</b> ${escHtml(row.email)} (verified)</li>
            <li><b>Mobile:</b> ${escHtml(row.phone)} (verified)</li>
            <li><b>Requested role:</b> ${escHtml(roleLabel(row.requested_role))}</li>
          </ul>
          <p style="margin:20px 0">
            <a href="${escHtml(reviewUrl + '&action=approve')}" style="display:inline-block;padding:12px 20px;background:#0071e3;color:#fff;text-decoration:none;border-radius:999px;font-weight:600">Review &amp; Approve</a>
            &nbsp;&nbsp;
            <a href="${escHtml(reviewUrl + '&action=reject')}" style="display:inline-block;padding:12px 20px;background:#ececf0;color:#1d1d1f;text-decoration:none;border-radius:999px;font-weight:600">Reject</a>
          </p>
          <p style="color:#6e6e73;font-size:13px">You can also review pending requests anytime inside NirmaanCRM under <b>Admin → Users &amp; access</b>. This link expires in ${APPROVAL_DAYS} days.</p>
        `;
        const mailRes = await sendMail(env, ownerEmails, `NirmaanCRM — Approval needed: ${row.name} wants to join`, html, { template: 'signup_approval' });
        ownerNotifiedEmail = !!mailRes.sent;
      }

      return json({
        ok: true,
        data: {
          status: 'pending_approval',
          email_verified: true,
          phone_verified: true,
          owner_notified_email: ownerNotifiedEmail,
          message: 'Your email and mobile number are verified! The Owner has been notified for approval.',
        },
      });
    } catch (e) {
      return serverError(e, 'signup-verify');
    }
  });

  // Shared helper: approve or reject a pending signup request.
  async function decideSignup(req, env, row, { decision, role, projects, reason, reviewerId }) {
    const now = nowStr();
    if (row.status !== 'pending_approval') {
      return bad(`This request was already ${row.status}.`, 409);
    }
    const base = publicBase(env, req);

    if (decision === 'reject') {
      const cleanReason = String(reason || '').trim().slice(0, 300);
      await env.DB.batch([
        env.DB.prepare(`
          UPDATE signup_requests
          SET status = 'rejected', reviewed_by = ?, reviewed_at = ?, rejection_reason = ?, approval_token_hash = NULL, updated_at = ?
          WHERE id = ? AND status = 'pending_approval'
        `).bind(reviewerId || null, now, cleanReason || null, now, row.id),
        env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'reject_signup', 'signup_requests', ?, ?, ?)`)
          .bind(reviewerId || null, row.id, `Rejected signup request for ${row.name} (${row.email})${cleanReason ? ': ' + cleanReason : ''}`, now),
      ]);
      await sendMail(
        env,
        row.email,
        'Update on your NirmaanCRM signup request',
        `<h2>Signup request not approved</h2>
         <p>Hi ${escHtml(row.name)},</p>
         <p>The Owner did not approve your request to join NirmaanCRM.${cleanReason ? ` Reason: ${escHtml(cleanReason)}` : ''}</p>
         <p>If you think this was a mistake, please contact the Owner directly.</p>`,
        { template: 'signup_rejected' },
      );
      return json({ ok: true, data: { status: 'rejected', name: row.name, email: row.email } });
    }

    const finalRole = String(role || row.requested_role || 'viewer').trim();
    if (!SIGNUP_ROLES.includes(finalRole)) return bad('Pick a valid non-owner role.');

    const dup = await env.DB.prepare('SELECT id FROM users WHERE lower(email) = ? AND deleted_at IS NULL').bind(row.email.toLowerCase()).first();
    if (dup) return bad('A user with this email already exists in Users & access.', 409);
    const overLimit = await limitRefusal(env, 'users'); if (overLimit) return bad(overLimit, 403);

    const pids = Array.isArray(projects) ? [...new Set(projects.map(Number).filter((x) => Number.isInteger(x) && x > 0))] : [];
    const canChoose = pids.length > 0 ? 0 : 1;

    const ins = await env.DB.prepare(`
      INSERT INTO users (name, email, phone, role, password_hash, password_salt, lang, active, must_change_password, can_choose_projects, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'en', 1, 0, ?, ?)
    `).bind(row.name, row.email.toLowerCase(), row.phone, finalRole, row.password_hash, row.password_salt, canChoose, now).run();
    const userId = ins.meta.last_row_id;

    const batch = [
      env.DB.prepare(`
        UPDATE signup_requests
        SET status = 'approved', approved_role = ?, reviewed_by = ?, reviewed_at = ?, user_id = ?, approval_token_hash = NULL, updated_at = ?
        WHERE id = ? AND status = 'pending_approval'
      `).bind(finalRole, reviewerId || null, now, userId, now, row.id),
      env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'approve_signup', 'users', ?, ?, ?)`)
        .bind(reviewerId || null, userId, `Approved signup for ${row.name} (${row.email}) as ${roleLabel(finalRole)}`, now),
    ];
    if (pids.length) {
      batch.push(
        env.DB.prepare(`INSERT INTO project_members (project_id, user_id, added_by, created_at)
          SELECT DISTINCT value, ?, ?, ? FROM json_each(?) WHERE value IN (SELECT id FROM projects WHERE deleted_at IS NULL)`)
          .bind(userId, reviewerId || userId, now, JSON.stringify(pids)),
      );
    }
    await env.DB.batch(batch);

    const chooseUrl = `${base}/#choose-project`;
    await sendMail(
      env,
      row.email,
      'Your NirmaanCRM account has been approved!',
      `<h2>Welcome to the team, ${escHtml(row.name)}!</h2>
       <p>The Owner has approved your request to join NirmaanCRM as <b>${escHtml(roleLabel(finalRole))}</b>.</p>
       <p>${canChoose ? 'Sign in using the email and password you set during signup, then choose the project you want to work on:' : 'Sign in using the email and password you set during signup to start working:'}</p>
       <p style="margin:20px 0"><a href="${escHtml(chooseUrl)}" style="display:inline-block;padding:12px 20px;background:#0071e3;color:#fff;text-decoration:none;border-radius:999px;font-weight:600">Sign in &amp; choose your project</a></p>
       <p style="color:#6e6e73;font-size:13px">Direct link: <a href="${escHtml(chooseUrl)}">${escHtml(chooseUrl)}</a></p>`,
      { template: 'signup_approved' },
    );

    return json({ ok: true, data: { status: 'approved', user_id: userId, role: finalRole, can_choose_projects: !!canChoose } });
  }

  // Public Owner review via email token (GET only inspects; POST performs the action).
  router.get('/api/public/signup-review/:token', async (req, env) => {
    try {
      const rl = await checkRateLimit(env, `sr-ip:${clientIp(req)}`, 40, 10);
      if (!rl.allowed) return bad('Too many requests. Wait a few minutes.', 429);
      const tokenHash = await sha256hex(req.params.token);
      const row = await env.DB.prepare('SELECT id, name, email, phone, requested_role, email_verified_at, phone_verified_at, status, approved_role, approval_token_expires_at, created_at FROM signup_requests WHERE approval_token_hash = ?').bind(tokenHash).first();
      if (!row) return bad('This approval link is invalid or has already been used.', 404);
      if (row.status === 'pending_approval' && row.approval_token_expires_at && row.approval_token_expires_at < nowStr()) {
        return bad('This link has expired. Please review the request inside Users & access in the CRM.', 410);
      }
      return json({
        ok: true,
        data: {
          id: row.id,
          name: row.name,
          email: row.email,
          phone: row.phone,
          requested_role: row.requested_role,
          requested_role_label: roleLabel(row.requested_role),
          email_verified_at: row.email_verified_at,
          phone_verified_at: row.phone_verified_at,
          status: row.status,
          approved_role: row.approved_role,
          created_at: row.created_at,
          roles: SIGNUP_ROLES.map((r) => ({ key: r, label: roleLabel(r), desc: roleOneLine(r) })),
        },
      });
    } catch (e) {
      return serverError(e, 'signup-review-get');
    }
  });

  router.post('/api/public/signup-review/:token', async (req, env) => {
    try {
      if (req.headers.get('X-NirmaanCRM') !== '1') return bad('Invalid request.', 403);
      const rl = await checkRateLimit(env, `sr-post:${clientIp(req)}`, 20, 10);
      if (!rl.allowed) return bad('Too many tries. Wait a few minutes.', 429);
      const tokenHash = await sha256hex(req.params.token);
      const row = await env.DB.prepare('SELECT * FROM signup_requests WHERE approval_token_hash = ?').bind(tokenHash).first();
      if (!row) return bad('This approval link is invalid or has already been used.', 404);
      if (row.approval_token_expires_at && row.approval_token_expires_at < nowStr()) {
        return bad('This link has expired. Please review the request inside Users & access in the CRM.', 410);
      }
      const b = await req.json();
      const decision = String(b.decision || '').trim();
      if (!['approve', 'reject'].includes(decision)) return bad('Choose Approve or Reject.');

      let reviewerId = null;
      const loggedIn = await getCurrentUser(env, req.headers.get('cookie'));
      if (loggedIn && loggedIn.role === 'owner' && loggedIn.active) {
        reviewerId = loggedIn.user_id;
      } else {
        const primaryOwner = await env.DB.prepare("SELECT id FROM users WHERE role = 'owner' AND active = 1 AND deleted_at IS NULL ORDER BY is_primary_owner DESC, id ASC LIMIT 1").first();
        if (primaryOwner) reviewerId = primaryOwner.id;
      }

      return decideSignup(req, env, row, { decision, role: b.role, reason: b.reason, reviewerId });
    } catch (e) {
      return serverError(e, 'signup-review-post');
    }
  });

  // In-app Owner management under Users & access.
  router.get('/api/users/signups', async (req, env) => withAuth(req, env, 'users_settings', 'V', async (req, env) => {
    try {
      const rows = await env.DB.prepare(`
        SELECT id, name, email, phone, requested_role, email_verified_at, phone_verified_at,
               status, approved_role, reviewed_at, rejection_reason, user_id, created_at
        FROM signup_requests
        WHERE status IN ('pending_approval', 'approved', 'rejected')
        ORDER BY CASE status WHEN 'pending_approval' THEN 0 ELSE 1 END, id DESC
        LIMIT 50
      `).all();
      return json({
        ok: true,
        data: {
          signups: rows.results,
          roles: SIGNUP_ROLES.map((r) => ({ key: r, label: roleLabel(r), desc: roleOneLine(r) })),
        },
      });
    } catch (e) {
      return serverError(e, 'users-signups');
    }
  }));

  router.post('/api/users/signups/:id/approve', async (req, env) => withAuth(req, env, 'users_settings', 'C', async (req, env) => {
    try {
      const row = await env.DB.prepare('SELECT * FROM signup_requests WHERE id = ?').bind(Number(req.params.id)).first();
      if (!row) return bad('Signup request not found.', 404);
      const b = await req.json().catch(() => ({}));
      return decideSignup(req, env, row, { decision: 'approve', role: b.role, projects: b.projects, reviewerId: req.user.user_id });
    } catch (e) {
      return serverError(e, 'signup-approve');
    }
  }));

  router.post('/api/users/signups/:id/reject', async (req, env) => withAuth(req, env, 'users_settings', 'E', async (req, env) => {
    try {
      const row = await env.DB.prepare('SELECT * FROM signup_requests WHERE id = ?').bind(Number(req.params.id)).first();
      if (!row) return bad('Signup request not found.', 404);
      const b = await req.json().catch(() => ({}));
      return decideSignup(req, env, row, { decision: 'reject', reason: b.reason, reviewerId: req.user.user_id });
    } catch (e) {
      return serverError(e, 'signup-reject');
    }
  }));

  // Post-approval project chooser: intentionally bypasses withAuth's projectGate because the user isn't a member of the project yet.
  async function requireSession(req, env, checkCsrf = false) {
    const user = await getCurrentUser(env, req.headers.get('cookie'));
    const fail = authFailure(user, false, user ? await mfaRequiredRoles(env) : []);
    if (fail) return { err: fail };
    if (checkCsrf && req.headers.get('X-NirmaanCRM') !== '1') return { err: bad('Invalid request.', 403) };
    return { user };
  }

  router.get('/api/access/available-projects', async (req, env) => {
    try {
      const { user, err } = await requireSession(req, env, false);
      if (err) return err;
      if (!user.can_choose_projects && user.role !== 'owner') {
        return bad('Project selection is not enabled for your account. Ask the Owner to assign your projects.', 403);
      }
      const rows = await env.DB.prepare(`
        SELECT id, name, code, address, ward, city, type, status, start_basis
        FROM projects
        WHERE deleted_at IS NULL AND COALESCE(status, '') != 'archived'
        ORDER BY name
      `).all();
      return json({ ok: true, data: { projects: rows.results } });
    } catch (e) {
      return serverError(e, 'available-projects');
    }
  });

  router.post('/api/access/choose-project', async (req, env) => {
    try {
      const { user, err } = await requireSession(req, env, true);
      if (err) return err;
      if (!user.can_choose_projects) {
        return bad('Project selection is not enabled for your account. Ask the Owner to manage your projects.', 403);
      }
      const b = await req.json();
      const pid = Number(b.project_id);
      if (!pid || !Number.isInteger(pid)) return bad('Choose a project from the list.');

      const proj = await env.DB.prepare(`
        SELECT id, name FROM projects WHERE id = ? AND deleted_at IS NULL AND COALESCE(status, '') != 'archived'
      `).bind(pid).first();
      if (!proj) return bad('Project not found.', 404);

      const now = nowStr();
      await env.DB.batch([
        env.DB.prepare('INSERT OR IGNORE INTO project_members (project_id, user_id, added_by, created_at) VALUES (?, ?, ?, ?)')
          .bind(proj.id, user.user_id, user.user_id, now),
        env.DB.prepare('UPDATE users SET can_choose_projects = 0 WHERE id = ?').bind(user.user_id),
        env.DB.prepare("INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'choose_project', 'projects', ?, ?, ?)")
          .bind(user.user_id, proj.id, `${user.name} chose to work on project "${proj.name}"`, now),
      ]);

      return json({ ok: true, data: { project_id: proj.id, project_name: proj.name } });
    } catch (e) {
      return serverError(e, 'choose-project');
    }
  });
}
