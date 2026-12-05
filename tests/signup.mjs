// tests/signup.mjs — Self-service signup (email + mobile OTP verification), Owner approval (email link + in-app),
// and post-approval project chooser + working on the selected project.
const BASE = process.env.BASE || 'http://localhost:8787';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };

class C {
  constructor() { this.cookie = ''; }
  async call(m, p, b, { csrf = true } = {}) {
    const h = {};
    if (csrf) h['X-NirmaanCRM'] = '1';
    if (this.cookie) h.cookie = this.cookie;
    if (b) h['Content-Type'] = 'application/json';
    const res = await fetch(BASE + p, { method: m, headers: h, body: b ? JSON.stringify(b) : undefined, redirect: 'manual' });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    let d = null;
    try { d = await res.json(); } catch (e) { /* */ }
    return { status: res.status, data: d && d.data, err: d && d.error, code: d && d.code };
  }
}

const run = Date.now().toString(36);
const o = new C();
await o.call('POST', '/api/auth/login', { email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD });

// Ensure project-scoping rule is active during this suite, and restore at the end (matches ci.yml).
await o.call('POST', '/api/settings/access.limit_roles_to_assigned_projects', { value: ['pm', 'site', 'sales', 'accounts', 'purchase', 'hr', 'viewer'] });

try {
  // Create two active projects and one archived project for the chooser test.
  const p1 = (await o.call('POST', '/api/projects', { name: 'zz-su Alpha ' + run, code: 'SA' + run.toUpperCase().slice(-5), rera_no: 'P518000TEST' })).data.id;
  const p2 = (await o.call('POST', '/api/projects', { name: 'zz-su Beta ' + run, code: 'SB' + run.toUpperCase().slice(-5), rera_no: 'P518000TEST' })).data.id;
  const pArch = (await o.call('POST', '/api/projects', { name: 'zz-su Archived ' + run, code: 'SX' + run.toUpperCase().slice(-5), rera_no: 'P518000TEST' })).data.id;
  await o.call('POST', `/api/projects/${pArch}/archive`);

  const anon = new C();

  // 1. Public config & input guards
  const cfg = await anon.call('GET', '/api/public/signup-config');
  ok('signup config returns non-owner roles only', cfg.status === 200 && cfg.data.roles.length >= 6 && !cfg.data.roles.some((r) => r.key === 'owner'), JSON.stringify(cfg));
  ok('signup start requires X-NirmaanCRM header', (await anon.call('POST', '/api/public/signup/start', { name: 'Test User', email: `x-${run}@test.local`, phone: '9820012345', role: 'site', password: 'StrongPassword123' }, { csrf: false })).status === 403);
  ok('cannot sign up as owner', (await anon.call('POST', '/api/public/signup/start', { name: 'Bad Role', email: `x-${run}@test.local`, phone: '9820012345', role: 'owner', password: 'StrongPassword123' })).status === 400);
  ok('short password refused', (await anon.call('POST', '/api/public/signup/start', { name: 'Short Pw', email: `x-${run}@test.local`, phone: '9820012345', role: 'site', password: 'short' })).status === 400);
  ok('bad phone refused', (await anon.call('POST', '/api/public/signup/start', { name: 'Bad Phone', email: `x-${run}@test.local`, phone: '12345', role: 'site', password: 'StrongPassword123' })).status === 400);
  ok('existing user email refused', (await anon.call('POST', '/api/public/signup/start', { name: 'Dup Owner', email: process.env.OWNER_EMAIL, phone: '9820012345', role: 'site', password: 'StrongPassword123' })).status === 409);
  ok('failed verification email reports error cleanly', (await anon.call('POST', '/api/public/signup/start', { name: 'Fail Mail', email: `will-fail-${run}@test.local`, phone: '9820012345', role: 'site', password: 'StrongPassword123' })).status === 503);

  // 2. Full flow via Owner email approval link
  const email1 = `su1-${run}@test.local`;
  const phone1 = '98200' + String(Date.now()).slice(-5);
  const pw1 = 'SignupStrong1-' + run;
  const st1 = await anon.call('POST', '/api/public/signup/start', { name: 'Rohan Patil', email: email1, phone: '+91 ' + phone1, role: 'site', password: pw1 });
  ok('signup start succeeds and returns manual mobile preview (and mock email code in test mode)', st1.status === 200 && st1.data.request_id > 0 && st1.data.phone === '+91' + phone1 && /^\d{6}$/.test(st1.data.phone_otp_preview) && /^\d{6}$/.test(st1.data.mock_email_code), JSON.stringify(st1));
  ok('signup start response never includes password hashes', !JSON.stringify(st1).includes('password_hash'));

  // Wrong OTP checks
  const badEm = await anon.call('POST', '/api/public/signup/verify', { request_id: st1.data.request_id, email_code: '000000', phone_code: st1.data.phone_otp_preview });
  ok('wrong email code refused', badEm.status === 400, JSON.stringify(badEm));
  const badPh = await anon.call('POST', '/api/public/signup/verify', { request_id: st1.data.request_id, email_code: st1.data.mock_email_code, phone_code: '000000' });
  ok('wrong phone code refused (even after email code matched)', badPh.status === 400, JSON.stringify(badPh));

  // Now verify mobile code (email was already verified in the previous call, or passing both works too)
  const ver1 = await anon.call('POST', '/api/public/signup/verify', { request_id: st1.data.request_id, email_code: st1.data.mock_email_code, phone_code: st1.data.phone_otp_preview });
  ok('both email and mobile verified -> pending_approval', ver1.status === 200 && ver1.data.status === 'pending_approval' && ver1.data.email_verified && ver1.data.phone_verified && ver1.data.owner_notified_email === true, JSON.stringify(ver1));

  // Duplicate pending signup refused
  ok('duplicate pending email refused', (await anon.call('POST', '/api/public/signup/start', { name: 'Rohan 2', email: email1, phone: '9820099999', role: 'site', password: pw1 })).status === 409);
  ok('duplicate pending phone refused', (await anon.call('POST', '/api/public/signup/start', { name: 'Rohan 3', email: `other-${run}@test.local`, phone: phone1, role: 'site', password: pw1 })).status === 409);

  // Applicant cannot log in before Owner accepts
  const u1 = new C();
  ok('applicant cannot sign in before Owner approval', (await u1.call('POST', '/api/auth/login', { email: email1, password: pw1 })).status === 401);

  // Check Owner email_log & notifications
  const emails = (await o.call('GET', '/api/email/log')).data.emails;
  const otpMail = emails.find((m) => m.to_email === email1 && /verify your email/i.test(m.subject));
  ok('verification email logged without storing the OTP code', otpMail && otpMail.status === 'sent' && /not stored/.test(otpMail.body_html || ''), JSON.stringify(otpMail));
  const ownerMail = emails.find((m) => /Approval needed: Rohan Patil/i.test(m.subject));
  ok('owner approval email sent with review link', ownerMail && ownerMail.status === 'sent' && /signup-review\.html\?token=/.test(ownerMail.body_html || ''), JSON.stringify(ownerMail && ownerMail.subject));

  const notifs = (await o.call('GET', '/api/notifications')).data.notifications;
  ok('owner also gets an in-app notification', notifs.some((n) => /Rohan Patil/.test(n.title) && n.link === 'users'));

  // Extract token from Owner email and review/approve via public review page endpoints
  const mTok = (ownerMail.body_html || '').match(/token=([A-Za-z0-9_-]+)/);
  const tok = mTok && mTok[1];
  ok('approval token extracted from email', !!tok);
  const revGet = await anon.call('GET', `/api/public/signup-review/${tok}`);
  ok('owner review endpoint shows verified applicant details', revGet.status === 200 && revGet.data.email === email1 && revGet.data.phone === '+91' + phone1 && revGet.data.status === 'pending_approval', JSON.stringify(revGet));
  ok('review POST without X-NirmaanCRM refused', (await anon.call('POST', `/api/public/signup-review/${tok}`, { decision: 'approve', role: 'pm' }, { csrf: false })).status === 403);

  const revPost = await anon.call('POST', `/api/public/signup-review/${tok}`, { decision: 'approve', role: 'pm' });
  ok('owner approves via email review link (confirming role as pm)', revPost.status === 200 && revPost.data.status === 'approved' && revPost.data.role === 'pm' && revPost.data.can_choose_projects === true, JSON.stringify(revPost));
  ok('used approval token cannot be replayed', (await anon.call('GET', `/api/public/signup-review/${tok}`)).status === 404);

  const emails2 = (await o.call('GET', '/api/email/log')).data.emails;
  const accMail = emails2.find((m) => m.to_email === email1 && /approved/i.test(m.subject));
  ok('applicant receives acceptance email pointing to #choose-project', accMail && accMail.status === 'sent' && /#choose-project/.test(accMail.body_html || ''));

  // Approved user signs in and is directed to project chooser
  const lg1 = await u1.call('POST', '/api/auth/login', { email: email1, password: pw1 });
  ok('approved user signs in with their chosen password', lg1.status === 200);
  const me1 = await u1.call('GET', '/api/auth/me');
  ok('auth/me directs user to project chooser (needs_project_choice = true, must_change_password = false)', me1.status === 200 && me1.data.needs_project_choice === true && me1.data.must_change_password === false && me1.data.user.role === 'pm', JSON.stringify(me1.data));

  const avail = await u1.call('GET', '/api/access/available-projects');
  const availIds = (avail.data && avail.data.projects || []).map((p) => p.id);
  ok('project chooser lists active projects and hides archived ones', avail.status === 200 && availIds.includes(p1) && availIds.includes(p2) && !availIds.includes(pArch), JSON.stringify(availIds));

  // Cannot work on p2 before choosing
  ok('cannot open a project before choosing one', (await u1.call('POST', '/api/approvals', { project_id: p2, name: 'Sneak', authority: 'MCGM' })).status === 403);

  // User chooses p1
  const ch1 = await u1.call('POST', '/api/access/choose-project', { project_id: p1 });
  ok('user chooses project p1', ch1.status === 200 && ch1.data.project_id === p1, JSON.stringify(ch1));
  const meAfter = await u1.call('GET', '/api/auth/me');
  ok('needs_project_choice clears once chosen', meAfter.data.needs_project_choice === false && meAfter.data.user.can_choose_projects === false, JSON.stringify(meAfter.data));
  ok('cannot self-join a second project once chosen', (await u1.call('POST', '/api/access/choose-project', { project_id: p2 })).status === 403);
  ok('available-projects is locked after choosing', (await u1.call('GET', '/api/access/available-projects')).status === 403);

  // User can now see and work on selected project p1, and not p2
  const vis1 = (await u1.call('GET', '/api/projects')).data.projects.map((p) => p.id);
  ok('user sees selected project p1 and not p2', vis1.includes(p1) && !vis1.includes(p2), JSON.stringify(vis1));
  ok('user can work on selected project p1', (await u1.call('POST', '/api/approvals', { project_id: p1, name: 'zz su IOD ' + run, authority: 'MCGM' })).status === 200);
  ok('user still cannot work on unselected project p2', (await u1.call('POST', '/api/approvals', { project_id: p2, name: 'zz su IOD2', authority: 'MCGM' })).status === 403);

  // 3. In-app approval flow + resend mobile OTP + rejection flow
  const email2 = `su2-${run}@test.local`;
  const phone2 = '98201' + String(Date.now()).slice(-5);
  const pw2 = 'SignupStrong2-' + run;
  const st2 = await anon.call('POST', '/api/public/signup/start', { name: 'Meera Joshi', email: email2, phone: phone2, role: 'site', password: pw2 });
  const resMob = await anon.call('POST', '/api/public/signup/resend', { request_id: st2.data.request_id, channel: 'phone' });
  ok('resend mobile code issues a new 6-digit code', resMob.status === 200 && /^\d{6}$/.test(resMob.data.phone_otp_preview));
  const ver2 = await anon.call('POST', '/api/public/signup/verify', { request_id: st2.data.request_id, email_code: st2.data.mock_email_code, phone_code: resMob.data.phone_otp_preview });
  ok('second signup verified with resent mobile code', ver2.status === 200 && ver2.data.status === 'pending_approval');

  ok('non-owner cannot view pending signups', (await u1.call('GET', '/api/users/signups')).status === 403);
  const suList = await o.call('GET', '/api/users/signups');
  const pending2 = suList.data.signups.find((s) => s.email === email2);
  ok('owner sees Meera Joshi in pending signups', pending2 && pending2.status === 'pending_approval');

  const app2 = await o.call('POST', `/api/users/signups/${pending2.id}/approve`, { role: 'site' });
  ok('owner approves in-app as site engineer', app2.status === 200 && app2.data.status === 'approved' && app2.data.role === 'site');

  const u2 = new C();
  await u2.call('POST', '/api/auth/login', { email: email2, password: pw2 });
  ok('second user chooses project p2 and can see it', (await u2.call('POST', '/api/access/choose-project', { project_id: p2 })).status === 200 && (await u2.call('GET', '/api/projects')).data.projects.some((p) => p.id === p2));

  // Rejection flow
  const email3 = `su3-${run}@test.local`;
  const phone3 = '98202' + String(Date.now()).slice(-5);
  const st3 = await anon.call('POST', '/api/public/signup/start', { name: 'Rejected User', email: email3, phone: phone3, role: 'viewer', password: 'SignupStrong3-' + run });
  await anon.call('POST', '/api/public/signup/verify', { request_id: st3.data.request_id, email_code: st3.data.mock_email_code, phone_code: st3.data.phone_otp_preview });
  const pending3 = (await o.call('GET', '/api/users/signups')).data.signups.find((s) => s.email === email3);
  const rej3 = await o.call('POST', `/api/users/signups/${pending3.id}/reject`, { reason: 'Not on team roster' });
  ok('owner can reject a signup request with reason', rej3.status === 200 && rej3.data.status === 'rejected');
  ok('rejected user cannot sign in', (await new C().call('POST', '/api/auth/login', { email: email3, password: 'SignupStrong3-' + run })).status === 401);
} finally {
  // Restore CI default for older suites
  await o.call('POST', '/api/settings/access.limit_roles_to_assigned_projects', { value: ['site'] });
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
