// src/index.js — NirmaanCRM Worker entry point

import { checkSetting } from './core/inputs.js';
import { Router } from './core/router.js';
import {
  getCurrentUser, loginPassword, logout, ensureBootstrapOwner,
  setSessionCookie, clearSessionCookie, createOtpCode, verifyOtpCode, createSession, checkRateLimit,
  createPasswordReset, consumePasswordReset, RESET_MINUTES, rotateSession, SignInError,
} from './core/auth.js';
import { userCan, visibleProjectIds } from './core/permissions.js';
import { getSetting, setSetting, getAllSettings, forgetSettings, appKeyBytes } from './core/settings.js';
import { query, readTogether, withLongInLists, countStatements } from './core/db.js';
import { tooMany, heavyTurn, databaseBusy } from './core/overload.js';
import { wantsReadCopies, openSession } from './core/readcopies.js';
import { tidyUp, warnWhenBig } from './core/growth.js';
import { resolveTenant, tenantEnv, cronTenants, tenantKey, suspendedResponse, googleCallbackBase, googleStatePrefix, tenantForGoogleCallback } from './core/tenants.js';
import { sendMail, retryFailedEmails, sendDigest, buildDigest, notifyMissingDprs, getEmailConfig, emailReady, esc as escHtml } from './core/mail.js';
import { buildWorkQueue } from './core/workqueue.js';
import { bookingFileChecklist, setFileChecklistItem, fileItemLabel } from './core/checklists.js';
import * as gdrive from './core/gdrive.js';
import * as driveFolders from './core/drivefolders.js';
import { registerSalesOps, expireHolds, LEAD_TRANSITIONS, shared as salesShared } from './routes/sales_ops.js';
import { registerSales3, ensureDemandNumber, handoverDueSweep } from './routes/sales3.js';
import { registerM2Gaps, partnerPayBlock, leadSlaReassign } from './routes/m2gaps.js';
import { registerM2Step2 } from './routes/m2step2.js';
import { registerM2Step3 } from './routes/m2step3.js';
import { ccOverFloor, wastageSweep, signoffBlock, registerM3Gaps, metres } from './routes/m3gaps.js';
import { registerM4Gaps, afsGateOn } from './routes/m4gaps.js';
import { registerM4Letters } from './routes/m4letters.js';
import { registerM5, vaultBlock } from './routes/m5.js';
import { registerM5b } from './routes/m5b.js';
import { registerAreas } from './routes/areas.js';
import { registerBulkDemands, demandLetterHtml } from './routes/bulk_demands.js';
import { registerReports } from './routes/reports.js';
import { registerFinance } from './routes/finance.js';
import { registerProcurement2, boqProgressPo, poTermsStatement } from './routes/procurement2.js';
import { csvBom } from './core/util.js';
import { registerPetty } from './routes/petty.js';
import { registerProfile } from './routes/profile.js';
import { registerFeasibility, feasibilitySweep, feasibilityFromStudy } from './routes/feasibility.js';
import { registerSiteBoard } from './routes/siteboard.js';
import { registerPossession } from './routes/possession.js';
import { registerRedevelopment, redevSweep, societyForProject } from './routes/redevelopment.js';
import { registerBank, bankSweep } from './routes/bank.js';
import { registerTally } from './routes/tally.js';
import { registerEnquiry } from './routes/enquiry.js';
import { registerStatements } from './routes/statements.js';
import { registerDashExtras, dashSnapshotSweep } from './routes/dash_extras.js';
import { registerDrawingAcks, drawingAckSweep } from './routes/drw_acks.js';
import { registerVisits, visitOptions, cleanFeedback } from './routes/visits.js';
import { registerProjectPlus } from './routes/projectplus.js';
import { registerBd, bdSweep } from './routes/bd.js';
import { requestProjectId, projectGate, startGateOn } from './core/projgate.js';
import { registerProjStart } from './routes/projstart.js';
import { registerQuality, cubeSweep } from './routes/quality.js';
import { registerRera, reraSweep } from './routes/rera.js';
import { registerAi } from './routes/ai.js';
import { registerProfessionals } from './routes/professionals.js';
import { registerPartyDocs, partyDocsSweep } from './routes/partydocs.js';
import { registerExpiry } from './routes/expiry.js';
import { registerParties } from './routes/parties.js';
import { registerKpi } from './routes/kpi.js';
import { registerDelegation } from './routes/delegation.js';
import { registerApprovalsMobile } from './routes/approvals_mobile.js';
import { registerBuyerLinks } from './routes/buyer_link.js';
import { delegationFor } from './core/delegation.js';
import { audit } from './core/audit.js';
import { findPartyMatch, ensureParty, gstinProblem } from './core/parties.js';
import { registerStores, grnStockStatements, lowStockSweep, stockItemExists, issuedForWo } from './routes/stores.js';
import { registerBudget, checkHeadOver, headBelongsToProject, headsOnPo, boqItemInProject } from './routes/budget.js';
import { registerContractors, raDueSweep, activeContractorsForProject, contractorNames, woItemsForDrawing, woInProject, approvedWosForProject, boqProgressCon } from './routes/contractors.js';
import { registerMfa, mfaChallenge } from './routes/mfa.js';
import { registerImporter } from './routes/importer.js';
import { registerPrivacy, eraseOldLeads } from './routes/privacy.js';
import { registerSignup } from './routes/signup.js';
import { registerDelete } from './routes/delete.js';
import { registerClearLogs } from './routes/clearlogs.js';
import { registerSystem } from './routes/system.js';
import { runSteps, health } from './core/jobs.js';
import { registerProjectCards } from './routes/projcards.js';
import { registerPlatform } from './routes/platform.js';
import { isPaused, limitRefusal, companyInfo, companyCity } from './core/platform.js';
import { idempotencyKey, saveOnce } from './core/idempotency.js';
import { withApiCacheRules } from './core/httpcache.js';
import { toHttps, refuseForeign, withSafetyHeaders } from './core/shield.js';
import { fileProblem } from './core/filecheck.js';
import { gateOf, GATE_DEPS, GATE_LABEL, approvalState, saleBlock, todayIST, isDate, holdFor } from './core/gates.js';

const router = new Router();

const bootstrapped = new Set();   // per company: one isolate can serve several companies
async function ensureBootstrap(env) {
  const k = tenantKey(env);
  if (!bootstrapped.has(k)) {
    await ensureBootstrapOwner(env);
    bootstrapped.add(k);
  }
}

function json(data, status = 200) {
  return Response.json(data, { status });
}

// Roles that must use two-step sign-in (Owner sets this under More → Security). Cached for a minute per isolate.
const mfaRolesCache = new Map();   // per company
async function mfaRequiredRoles(env) {
  const k = tenantKey(env);
  const hit = mfaRolesCache.get(k);
  if (hit && Date.now() - hit.at < 60000) return hit.roles;
  const v = await getSetting(env, 'security.require_mfa_roles');
  const entry = { at: Date.now(), roles: Array.isArray(v) ? v : [] };
  mfaRolesCache.set(k, entry);
  return entry.roles;
}

// Returns an error Response when the user may not proceed, else null.
function authFailure(user, allowMustChange = false, mfaRoles = []) {
  if (!user) return json({ ok: false, error: 'Please log in.' }, 401);
  if (!user.active || user.deactivated_at) return json({ ok: false, error: 'Account deactivated.' }, 403);
  if (user.must_change_password && !allowMustChange) {
    return json({ ok: false, error: 'Please choose your own password first.', code: 'must_change_password' }, 403);
  }
  if (!allowMustChange && mfaRoles.includes(user.role) && !user.mfa_enabled_at) {
    return json({ ok: false, error: 'Set up two-step sign-in first (More → Security).', code: 'mfa_enroll' }, 403);
  }
  return null;
}

async function withAuth(req, env, module, action, handler, requireHeader = true) {
  const user = await getCurrentUser(env, req.headers.get('cookie'));
  const fail = authFailure(user, false, user ? await mfaRequiredRoles(env) : []);
  if (fail) return fail;
  if (['POST', 'PUT', 'DELETE'].includes(req.method) && !/multipart\/form-data/i.test(req.headers.get('content-type') || '') && Number(req.headers.get('content-length') || 0) > 1048576) {
    return json({ ok: false, error: 'That request is too large.' }, 413);
  }
  let delegation = null;
  if (!userCan(user, module, action)) {
    // Phase 3J: a dated, audited cover may satisfy an approval ("A") for the named person.
    delegation = await delegationFor(env, user, module, action, new URL(req.url).pathname);
    if (!delegation) return json({ ok: false, error: 'Not allowed.' }, 403);
  }
  if (requireHeader && ['POST', 'PUT', 'DELETE'].includes(req.method)) {
    if (req.headers.get('X-NirmaanCRM') !== '1') {
      return json({ ok: false, error: 'Invalid request.' }, 403);
    }
  }
  // The project check (core/projgate.js): a request that names a project must come from someone on it, and a project
  // that has not started takes no new work outside Land & Approvals.
  const gatePid = await requestProjectId(req);
  if (gatePid) { const refused = await projectGate(env, user, gatePid, module, req.method, json); if (refused) return refused; }
  req.user = user;
  req.env = env;
  req.delegation = delegation;
  // The project picker: GET ?project_id=N narrows every project-scoped list to that project (permissions.visibleProjectIds).
  if (req.method === 'GET') {
    const pid = Number(new URL(req.url).searchParams.get('project_id'));
    if (pid > 0) user.scopeProject = pid;
  }
  const once = idempotencyKey(req);
  const response = once ? await saveOnce(env, user.user_id, once, json, () => handler(req, env)) : await handler(req, env);
  if (delegation && response && response.ok) {
    await audit(env, user.user_id, 'delegated_action', 'approval_delegates', delegation.id,
      `${req.method} ${new URL(req.url).pathname} on behalf of ${delegation.from_name} (${module})`);
  }
  return response;
}

// ---------- Health (public) ----------
router.get('/api/health', async (req, env) => {
  return json({ ok: true, env: env.ENVIRONMENT || 'production' });
});

// Never send database or stack text to the browser. The detail goes to the log (wrangler tail) with a short reference.
function serverError(e, label) {
  const busy = databaseBusy(e);   // too many people at once, or the daily allowance is used up: say so (core/overload.js)
  if (busy) { console.error(`[${label}] database busy:`, e.message); return busy; }
  const ref = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, '0')).join('');
  console.error(`[${label}] ref=${ref}`, e && e.stack ? e.stack : e);
  return json({ ok: false, error: `Something went wrong (ref ${ref}). Please try again. If it keeps happening, tell the Owner this reference.` }, 500);
}

const clientIp = (req) => req.headers.get('cf-connecting-ip') || 'unknown';

// The one public address of this CRM (https://crm.example.com). Falls back to the request origin only when EXTERNAL_URL is unset (local dev).
function publicBase(env, req) {
  return String(env.EXTERNAL_URL || new URL(req.url).origin).replace(/\/+$/, '');
}

// ---------- Auth routes ----------
router.post('/api/auth/login', async (req, env) => {
  try {
    await ensureBootstrap(env);
  } catch (e) {
    return serverError(e, 'bootstrap');
  }
  const ipRl = await checkRateLimit(env, `login-ip:${clientIp(req)}`, 40, 15);
  if (!ipRl.allowed) return json({ ok: false, error: 'Too many sign-in attempts from this network. Try again in 15 minutes.' }, 429);
  const { email, password } = await req.json();
  if (!email || !password) {
    return json({ ok: false, error: 'Please enter email and password.' }, 400);
  }
  try {
    const { user, session, early } = await loginPassword(env, email, password, req.headers.get('user-agent') || '', { beforeSession: (u) => mfaChallenge(env, u.id) });
    if (early) return json({ ok: true, data: { mfa_required: true, mfa_token: early } });
    const res = json({ ok: true, data: { user: safeUser(user), must_change_password: !!user.must_change_password } });
    setSessionCookie(res, session.token, session.expiresAt);
    return res;
  } catch (e) {
    if (e instanceof SignInError) return json({ ok: false, error: e.message }, e.status);
    return serverError(e, 'login');
  }
});

router.post('/api/auth/logout', async (req, env) => {
  const user = await getCurrentUser(env, req.headers.get('cookie'));
  if (user) await logout(env, user.session_id);
  const res = json({ ok: true });
  clearSessionCookie(res);
  return res;
});

router.get('/api/auth/me', async (req, env) => {
  const user = await getCurrentUser(env, req.headers.get('cookie'));
  if (!user) return json({ ok: false, error: 'Please log in.' }, 401);
  if (!user.active || user.deactivated_at) return json({ ok: false, error: 'Account deactivated.' }, 403);
  const mfaRoles = await mfaRequiredRoles(env);
  const needsProjectChoice = !!(user.can_choose_projects && user.role !== 'owner' && Number(user.project_count || 0) === 0);
  const fresh = await rotateSession(env, user);   // once a day this device gets a new cookie and the old one stops working
  const res = json({ ok: true, data: { user: safeUser(user), must_change_password: !!user.must_change_password, mfa_enrolled: !!user.mfa_enabled_at, mfa_enroll_required: mfaRoles.includes(user.role) && !user.mfa_enabled_at, needs_project_choice: needsProjectChoice, company: companyInfo(env), operator: user.role === 'owner' && !!user.is_primary_owner && (!env.TENANT || !!env.TENANT.primary) } });
  if (fresh) setSessionCookie(res, fresh.token, fresh.expiresAt);
  return res;
});

// The company's name and city for its sign-in page. Public: it is the company's own address, and nothing else is shown.
router.get('/api/public/company', async (req, env) => {
  const c = companyInfo(env);
  return json({ ok: true, data: { name: env.TENANT ? c.name : '', city: c.city } });
});

router.post('/api/auth/change-password', async (req, env) => {
  const user = await getCurrentUser(env, req.headers.get('cookie'));
  if (!user) return json({ ok: false, error: 'Please log in.' }, 401);
  if (req.headers.get('X-NirmaanCRM') !== '1') return json({ ok: false, error: 'Invalid request.' }, 403);
  if (!user.active || user.deactivated_at) return json({ ok: false, error: 'Account deactivated.' }, 403);
  const { currentPassword, newPassword } = await req.json();
  if (typeof newPassword !== 'string' || newPassword.length < 10) {
    return json({ ok: false, error: 'New password must be at least 10 characters.' }, 400);
  }
  if (newPassword.length > 200) return json({ ok: false, error: 'That password is too long (200 characters at most).' }, 400);
  const rl = await checkRateLimit(env, `pwchange:${user.user_id}`, 10, 15);
  if (!rl.allowed) return json({ ok: false, error: 'Too many tries. Try again in 15 minutes.' }, 429);
  const row = await env.DB.prepare('SELECT password_hash, password_salt FROM users WHERE id = ?').bind(user.user_id).first();
  if (!row) return json({ ok: false, error: 'User not found.' }, 404);
  const ok = await verifyPassword(currentPassword, base64ToBytes(row.password_salt), row.password_hash);
  if (!ok) return json({ ok: false, error: 'Current password is incorrect.' }, 400);
  if (newPassword === currentPassword) return json({ ok: false, error: 'Choose a password that is different from the current one.' }, 400);
  const salt = makeSalt();
  const hash = await hashPassword(newPassword, salt);
  const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
  await env.DB.batch([
    env.DB.prepare(`UPDATE users SET password_hash = ?, password_salt = ?, must_change_password = 0, password_changed_at = ? WHERE id = ?`).bind(hash, bytesToBase64(salt), now, user.user_id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.user_id),            // every other phone and computer is signed out
    env.DB.prepare('DELETE FROM password_resets WHERE user_id = ?').bind(user.user_id),
    env.DB.prepare('DELETE FROM rate_limits WHERE key = ?').bind(`pwchange:${user.user_id}`),
  ]);
  await audit(env, user.user_id, 'password_change', 'users', user.user_id, 'Changed own password; other devices signed out');
  const session = await createSession(env, user.user_id, req.headers.get('user-agent') || '');   // this device stays signed in, with a new cookie
  const res = json({ ok: true, data: { message: 'Password changed. Your other devices are signed out.' } });
  setSessionCookie(res, session.token, session.expiresAt);
  return res;
});

// ---------- Projects routes ----------
router.get('/api/projects', async (req, env) => {
  return withAuth(req, env, 'projects', 'V', async (req, env) => {
    try {
      const user = req.user;
      const ids = await visibleProjectIds(env, user);
      if (ids.length === 0) {
        return json({ ok: true, data: { projects: [] } });
      }
      const placeholders = ids.map(() => '?').join(',');
      const sql = `SELECT * FROM projects WHERE deleted_at IS NULL AND id IN (${placeholders}) ORDER BY name`;
      const { results } = await query(env.DB, sql, ids);
      return json({ ok: true, data: { projects: results } });
    } catch (e) {
      return serverError(e, 'list');
    }
  });
});

// before /api/projects/:id so 'cards' is not read as a project number
registerProjectCards(router, { withAuth, json, serverError });

router.post('/api/projects', async (req, env) => {
  return withAuth(req, env, 'projects', 'C', async (req, env) => {
    try {
      const user = req.user;
      const body = await req.json();
      const { name, code, address, ward, city, type, status, rera_no, rera_expiry, start_date, target_date, budget_paise, notes } = body;
      if (!name || !code) {
        return json({ ok: false, error: 'Project name and code are required.' }, 400);
      }
      const wrong = projectFieldError(body); if (wrong) return json({ ok: false, error: wrong }, 400);
      const overLimit = await limitRefusal(env, 'projects'); if (overLimit) return json({ ok: false, error: overLimit, code: 'plan_limit' }, 403);
      const wantBrand = req.user.role === 'owner' ? (Number(body.brand_id) || null) : null; // only the Owner picks a brand
      const newBrand = wantBrand && (await env.DB.prepare('SELECT id FROM brands WHERE id = ? AND deleted_at IS NULL').bind(wantBrand).first()) ? wantBrand : await defaultBrandId(env);
      const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
      const result = await env.DB.prepare(`
        INSERT INTO projects (name, code, address, ward, city, type, status, rera_no, rera_expiry, start_date, target_date, budget_paise, notes, brand_id, created_at, start_basis)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(name, code, address || '', ward || '', city || companyCity(env), type || 'new_build', status || 'planning', rera_no || '', rera_expiry || '', start_date || '', target_date || '', budget_paise || 0, notes || '', newBrand, now,
        // opened here, not from Business Development: it waits for its start paper (appointment letter or sale deed), core/projgate.js
        (await startGateOn(env)) ? 'pending' : null).run();
      await env.DB.batch([
        env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, 'projects', ?, ?, ?)`).bind(user.user_id, 'create', result.meta.last_row_id, `Created project "${name}" (${code})`, now),
        // the PM who opens a project is on it (everyone except the Owner sees only their projects)
        env.DB.prepare(`INSERT INTO project_members (project_id, user_id, added_by, created_at) SELECT ?, ?, ?, ? WHERE ? != 'owner'`).bind(result.meta.last_row_id, user.user_id, user.user_id, now, user.role),
      ]);
      return json({ ok: true, data: { id: result.meta.last_row_id } });
    } catch (e) {
      return serverError(e, 'create');
    }
  });
});

// The project fields that only take fixed values. Amounts and dates are checked for every route in core/inputs.js.
const PROJECT_TYPES = ['new_build', 'redevelopment'], PROJECT_STATUSES = ['planning', 'active', 'on_hold', 'completed'];
function projectFieldError(b) {
  if (b.type !== undefined && b.type !== null && b.type !== '' && !PROJECT_TYPES.includes(b.type)) return 'Pick the project type: New build or Redevelopment.';
  if (b.status !== undefined && b.status !== null && b.status !== '' && !PROJECT_STATUSES.includes(b.status)) return 'Pick the project status: Planning, Active, On hold or Completed.';
  for (const [k, max, what] of [['name', 120, 'name'], ['code', 20, 'code'], ['address', 500, 'address'], ['ward', 60, 'ward'], ['city', 60, 'city'], ['rera_no', 60, 'RERA number'], ['notes', 5000, 'notes']]) {
    if (b[k] !== undefined && b[k] !== null && (typeof b[k] !== 'string' || b[k].length > max)) return `The project ${what} is too long (at most ${max} letters).`;
  }
  return '';
}

router.get('/api/projects/:id', async (req, env) => {
  return withAuth(req, env, 'projects', 'V', async (req, env) => {
    const user = req.user;
    const id = Number(req.params.id);
    const ids = await visibleProjectIds(env, user);
    if (!ids.includes(id)) {
      return json({ ok: false, error: 'Not allowed.' }, 403);
    }
    const row = await env.DB.prepare('SELECT * FROM projects WHERE id = ? AND deleted_at IS NULL').bind(id).first();
    if (!row) return json({ ok: false, error: 'Project not found.' }, 404);
    return json({ ok: true, data: row });
  });
});

router.put('/api/projects/:id', async (req, env) => {
  return withAuth(req, env, 'projects', 'E', async (req, env) => {
    const user = req.user;
    const id = Number(req.params.id);
    const ids = await visibleProjectIds(env, user);
    if (!ids.includes(id)) {
      return json({ ok: false, error: 'Not allowed.' }, 403);
    }
    const body = await req.json();
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
    const n = (v) => (v === undefined ? null : v);
    let pct = null;
    if (body.percent_complete !== undefined) { pct = Math.round(Number(body.percent_complete)); if (!(pct >= 0 && pct <= 100)) return json({ ok: false, error: 'Completion must be between 0 and 100.' }, 400); }
    if (body.status === 'archived') return json({ ok: false, error: 'Use Archive on the Projects screen (Owner only).' }, 400);
    const wrong = projectFieldError(body); if (wrong) return json({ ok: false, error: wrong }, 400);
    if (body.status === 'completed') {
      const was = await env.DB.prepare('SELECT status FROM projects WHERE id = ?').bind(id).first();
      if (was && was.status !== 'completed') {
        const vb = await vaultBlock(env, id);
        if (vb) {
          const why = String(body.vault_override_note || '').trim();
          if (user.role !== 'owner' || why.length < 10) return json({ ok: false, error: vb + (user.role === 'owner' ? ' The Owner can close it anyway by writing a reason (at least 10 letters).' : ' Only the Owner can close it without the vault.'), code: 'chs_vault' }, 409);
          await env.DB.prepare("INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'chs_vault_override', 'projects', ?, ?, ?)").bind(user.user_id, id, `Project closed without a complete society vault. Reason: ${why.slice(0, 200)}`, now).run();
        }
      }
    }
    if (body.brand_id && user.role !== 'owner') return json({ ok: false, error: 'Only the Owner can change a project\'s brand.' }, 403);
    let brandId = null;
    if (body.brand_id) {
      if (!(await env.DB.prepare('SELECT id FROM brands WHERE id = ? AND deleted_at IS NULL').bind(Number(body.brand_id)).first())) return json({ ok: false, error: 'Unknown brand.' }, 400);
      brandId = Number(body.brand_id);
    }
    await env.DB.prepare(`UPDATE projects SET name = COALESCE(?, name), code = COALESCE(?, code), address = COALESCE(?, address), ward = COALESCE(?, ward), city = COALESCE(?, city), type = COALESCE(?, type), status = COALESCE(?, status), rera_no = COALESCE(?, rera_no), rera_expiry = COALESCE(?, rera_expiry), start_date = COALESCE(?, start_date), target_date = COALESCE(?, target_date), budget_paise = COALESCE(?, budget_paise), notes = COALESCE(?, notes), brand_id = COALESCE(?, brand_id), percent_complete = COALESCE(?, percent_complete) WHERE id = ? AND deleted_at IS NULL`).bind(n(body.name), n(body.code), n(body.address), n(body.ward), n(body.city), n(body.type), n(body.status), n(body.rera_no), n(body.rera_expiry), n(body.start_date), n(body.target_date), n(body.budget_paise), n(body.notes), brandId, pct, id).run();
    if (pct !== null) await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'progress', 'projects', ?, ?, ?)`).bind(user.user_id, id, `Certified completion set to ${pct}%`, now).run();
    await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, 'projects', ?, ?, ?)`).bind(user.user_id, 'edit', id, `Updated project ${id}`, now).run();
    return json({ ok: true, data: { id } });
  });
});

router.delete('/api/projects/:id', async (req, env) => {
  return withAuth(req, env, 'projects', 'X', async (req, env) => {
    const user = req.user;
    if (user.role !== 'owner') return json({ ok: false, error: 'Only the Owner can delete a project.' }, 403);
    const id = Number(req.params.id);
    // One read: the project (archived ones too, so the Owner can delete from the Archived list) and the first reason it must be kept.
    const p = await env.DB.prepare(`SELECT id, name, code, status, CASE
      WHEN EXISTS (SELECT 1 FROM sal_bookings WHERE project_id = ?1 AND deleted_at IS NULL AND status != 'cancelled') THEN 'it has active bookings'
      WHEN EXISTS (SELECT 1 FROM sal_receipts r JOIN sal_bookings b ON b.id = r.booking_id WHERE b.project_id = ?1) THEN 'buyer receipts are recorded against it'
      WHEN EXISTS (SELECT 1 FROM pro_pos WHERE project_id = ?1 AND deleted_at IS NULL) THEN 'it has purchase orders'
      WHEN EXISTS (SELECT 1 FROM pro_bills WHERE project_id = ?1) THEN 'it has vendor bills'
      WHEN EXISTS (SELECT 1 FROM con_work_orders WHERE project_id = ?1 AND deleted_at IS NULL) THEN 'it has work orders'
      END AS msg FROM projects WHERE id = ?1 AND deleted_at IS NULL`).bind(id).first();
    if (!p) return json({ ok: false, error: 'Project not found.' }, 404);
    if (p.status !== 'archived' && !(await visibleProjectIds(env, user)).includes(id)) {
      return json({ ok: false, error: 'Not allowed.' }, 403);
    }
    // Money records are never deleted (guide rule), so a project that holds them can only be archived.
    if (p.msg) return json({ ok: false, error: `“${p.name}” cannot be deleted because ${p.msg}. Use Archive instead: it disappears from every screen and you can restore it later.` }, 409);
    const body = await req.json().catch(() => ({}));
    if (String(body.confirm_name || '').trim().toLowerCase() !== String(p.name).trim().toLowerCase()) {
      return json({ ok: false, error: 'Type the project name exactly to confirm the delete.' }, 400);
    }
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
    await env.DB.batch([
      env.DB.prepare(`UPDATE projects SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL`).bind(now, id),
      env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, 'projects', ?, ?, ?)`).bind(user.user_id, 'delete', id, `Deleted project ${p.name} (${p.code || id})`.slice(0, 300), now),
    ]);
    return json({ ok: true, data: { id } });
  });
});

// ---------- Users routes ----------
router.get('/api/users', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'V', async (req, env) => {
    const rows = await env.DB.prepare('SELECT id, name, email, phone, role, lang, active, last_login_at, must_change_password, is_primary_owner, deactivated_at, created_at FROM users WHERE deleted_at IS NULL ORDER BY name').all();
    return json({ ok: true, data: { users: rows.results } });
  });
});

router.post('/api/users', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'C', async (req, env) => {
    const user = req.user;
    const body = await req.json();
    const { name, email, phone, role, extra_roles, projects, lang } = body;
    if (!name || !email || !role) {
      return json({ ok: false, error: 'Name, email, and role are required.' }, 400);
    }
    const bad = userFieldError(body, true); if (bad) return json({ ok: false, error: bad }, 400);
    if (role === 'owner') {
      if ((await getSetting(env, 'access.allow_second_owner')) !== 'on') {
        return json({ ok: false, error: 'Second Owner is not enabled.' }, 403);
      }
      // the same rule as changing someone into an Owner (loadTarget): only the primary Owner makes another Owner
      if (!user.is_primary_owner) return json({ ok: false, error: 'Only the primary Owner can add another Owner.' }, 403);
    }
    const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ? AND deleted_at IS NULL').bind(email).first();
    if (existing) {
      return json({ ok: false, error: 'A user with this email already exists.' }, 400);
    }
    const overLimit = await limitRefusal(env, 'users'); if (overLimit) return json({ ok: false, error: overLimit, code: 'plan_limit' }, 403);
    const tempPassword = makeTempPassword();
    const salt = makeSalt();
    const hash = await hashPassword(tempPassword, salt);
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
    const result = await env.DB.prepare(`INSERT INTO users (name, email, phone, role, password_hash, password_salt, lang, active, must_change_password, extra_roles, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`).bind(name, email, phone || '', role, hash, bytesToBase64(salt), 'en', cleanExtraRoles(extra_roles), now).run();
    const userId = result.meta.last_row_id;
    if (projects && Array.isArray(projects) && projects.length) {
      // one statement for all projects (a loop used one per project, over the free-plan 50 for a person on many projects)
      await env.DB.prepare(`INSERT INTO project_members (project_id, user_id, added_by, created_at) SELECT DISTINCT value, ?, ?, ? FROM json_each(?) WHERE ${REAL_PROJECT}`).bind(userId, user.user_id, now, JSON.stringify(projects.map(Number))).run();
    }
    await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, 'users', ?, ?, ?)`).bind(user.user_id, 'create', userId, `Added ${name} as ${roleLabel(role)}`, now).run();
    return json({ ok: true, data: { id: userId, temporaryPassword: tempPassword } });
  });
});

// ---------- User management (§4.6 safeguards) ----------
const ROLE_KEYS = ['owner', 'pm', 'site', 'sales', 'accounts', 'purchase', 'hr', 'viewer'];
// Extra roles are other roles' permissions added to a person; never the Owner's. Unknown words are dropped.
const cleanExtraRoles = (x) => { const e = Array.isArray(x) ? [...new Set(x.filter((r) => ROLE_KEYS.includes(r) && r !== 'owner'))] : []; return e.length ? JSON.stringify(e) : null; };
// json_each value that is a real, live project (a made-up project number is ignored, not stored as a membership)
const REAL_PROJECT = 'value IN (SELECT id FROM projects WHERE deleted_at IS NULL)';
function userFieldError(b, creating) {
  if ((creating || b.role) && !ROLE_KEYS.includes(b.role)) return 'Pick the role from the list.';
  if (b.name !== undefined && b.name !== null && (typeof b.name !== 'string' || b.name.trim().length < 2 || b.name.length > 120)) return 'Enter the name (2 to 120 letters).';
  if (b.projects !== undefined && b.projects !== null && (!Array.isArray(b.projects) || b.projects.some((x) => !(Number(x) > 0 && Number.isInteger(Number(x)))))) return 'Pick the projects from the list.';
  if (b.extra_roles !== undefined && b.extra_roles !== null && !Array.isArray(b.extra_roles)) return 'Pick the extra roles from the list.';
  return '';
}
function makeTempPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

async function activeOwnerCount(env, excludeId) {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'owner' AND active = 1 AND deleted_at IS NULL AND id != ?").bind(excludeId || 0).first();
  return Number(r.n);
}

async function loadTarget(env, req) {
  const target = await env.DB.prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL').bind(Number(req.params.id)).first();
  if (!target) return { err: json({ ok: false, error: 'User not found.' }, 404) };
  const me = req.user;
  if (target.id === me.user_id) return { err: json({ ok: false, error: 'You cannot change your own role or status. Ask another Owner.' }, 400) };
  if (target.is_primary_owner) return { err: json({ ok: false, error: 'The primary Owner cannot be changed.' }, 403) };
  if (target.role === 'owner' && !me.is_primary_owner) return { err: json({ ok: false, error: 'Only the primary Owner can change another Owner.' }, 403) };
  return { target };
}

const nowStr = () => new Date().toISOString().replace('T', ' ').substring(0, 19);
const drawingInProject = async (env, id, pid) => !!(await env.DB.prepare('SELECT 1 AS x FROM drw_drawings WHERE id = ? AND project_id = ? AND deleted_at IS NULL').bind(id, pid).first());

router.put('/api/users/:id', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'E', async (req, env) => {
    const { target, err } = await loadTarget(env, req);
    if (err) return err;
    const body = await req.json();
    const bad = userFieldError(body, false); if (bad) return json({ ok: false, error: bad }, 400);
    const fields = [];
    const vals = [];
    if (body.name) { fields.push('name = ?'); vals.push(String(body.name).trim()); }
    if (body.phone !== undefined) { fields.push('phone = ?'); vals.push(String(body.phone)); }
    if (body.lang) { fields.push('lang = ?'); vals.push('en'); }   // English only on the website (Nov 2026 decision)
    if (body.extra_roles !== undefined) {
      fields.push('extra_roles = ?'); vals.push(cleanExtraRoles(body.extra_roles));
    }
    if (body.role && body.role !== target.role) {
      if (!['owner', 'pm', 'site', 'sales', 'accounts', 'purchase', 'hr', 'viewer'].includes(body.role)) return json({ ok: false, error: 'Unknown role.' }, 400);
      if (body.role === 'owner') {
        if ((await getSetting(env, 'access.allow_second_owner')) !== 'on') return json({ ok: false, error: 'Second Owner is not enabled.' }, 403);
      }
      fields.push('role = ?'); vals.push(body.role);
    }
    if (fields.length) {
      await env.DB.prepare(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`).bind(...vals, target.id).run();
    }
    if (Array.isArray(body.projects)) {
      const pids = body.projects.map(Number).filter(Boolean);
      const cur = await env.DB.prepare('SELECT project_id FROM project_members WHERE user_id = ? AND removed_at IS NULL').bind(target.id).all();
      const have = cur.results.map((r) => r.project_id);
      const now = nowStr();
      // two statements at most, however many projects change (a loop used one per project)
      const add = [...new Set(pids.filter((x) => !have.includes(x)))], drop = have.filter((x) => !pids.includes(x));
      const st = [];
      if (add.length) st.push(env.DB.prepare(`INSERT INTO project_members (project_id, user_id, added_by, created_at) SELECT value, ?, ?, ? FROM json_each(?) WHERE ${REAL_PROJECT}`).bind(target.id, req.user.user_id, now, JSON.stringify(add)));
      if (drop.length) st.push(env.DB.prepare('UPDATE project_members SET removed_at = ? WHERE user_id = ? AND removed_at IS NULL AND project_id IN (SELECT value FROM json_each(?))').bind(now, target.id, JSON.stringify(drop)));
      if (st.length) await env.DB.batch(st);
    }
    if (body.role && body.role !== target.role) await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(target.id).run();
    await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'update', 'users', ?, ?, ?)`).bind(req.user.user_id, target.id, `Updated ${target.name}`, nowStr()).run();
    return json({ ok: true });
  });
});

router.get('/api/users/:id/projects', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'V', async (req, env) => {
    const rows = await env.DB.prepare('SELECT project_id FROM project_members WHERE user_id = ? AND removed_at IS NULL').bind(Number(req.params.id)).all();
    return json({ ok: true, data: { projects: rows.results.map((r) => r.project_id) } });
  });
});

router.post('/api/users/:id/deactivate', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'E', async (req, env) => {
    const { target, err } = await loadTarget(env, req);
    if (err) return err;
    if (target.role === 'owner' && (await activeOwnerCount(env, target.id)) < 1) return json({ ok: false, error: 'There must always be one active Owner.' }, 400);
    const now = nowStr();
    await env.DB.prepare('UPDATE users SET active = 0, deactivated_at = ? WHERE id = ?').bind(now, target.id).run();
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(target.id).run();
    await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'deactivate', 'users', ?, ?, ?)`).bind(req.user.user_id, target.id, `Deactivated ${target.name}`, now).run();
    return json({ ok: true });
  });
});

// Remove a person from Users & access (Owner only). The row is kept for the history (audit log, who-did-what) but hidden; the login stops at once
// and the email address is freed so the same address can be added again later.
router.post('/api/users/:id/remove', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'E', async (req, env) => {
    try {
      if (req.user.role !== 'owner') return json({ ok: false, error: 'Only the Owner can delete a person.' }, 403);
      const { target, err } = await loadTarget(env, req);
      if (err) return err;
      if (target.role === 'owner' && (await activeOwnerCount(env, target.id)) < 1) return json({ ok: false, error: 'There must always be one active Owner.' }, 400);
      const now = nowStr();
      await env.DB.batch([
        env.DB.prepare("UPDATE users SET deleted_at = ?, active = 0, deactivated_at = COALESCE(deactivated_at, ?), email = 'removed-' || id || '-' || email WHERE id = ? AND deleted_at IS NULL").bind(now, now, target.id),
        env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(target.id),
        env.DB.prepare("INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'delete', 'users', ?, ?, ?)").bind(req.user.user_id, target.id, `Deleted ${String(target.name).slice(0, 80)} (${String(target.role)}, ${String(target.email).slice(0, 80)}) from Users & access`, now),
      ]);
      return json({ ok: true });
    } catch (e) { return serverError(e, 'user-remove'); }
  });
});

router.post('/api/users/:id/reactivate', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'E', async (req, env) => {
    const { target, err } = await loadTarget(env, req);
    if (err) return err;
    await env.DB.prepare('UPDATE users SET active = 1, deactivated_at = NULL WHERE id = ?').bind(target.id).run();
    await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'reactivate', 'users', ?, ?, ?)`).bind(req.user.user_id, target.id, `Reactivated ${target.name}`, nowStr()).run();
    return json({ ok: true });
  });
});

router.post('/api/users/:id/reset-password', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'E', async (req, env) => {
    const { target, err } = await loadTarget(env, req);
    if (err) return err;
    const temp = makeTempPassword();
    const salt = makeSalt();
    const hash = await hashPassword(temp, salt);
    await env.DB.prepare('UPDATE users SET password_hash = ?, password_salt = ?, must_change_password = 1 WHERE id = ?').bind(hash, bytesToBase64(salt), target.id).run();
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(target.id).run();
    await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'reset_password', 'users', ?, ?, ?)`).bind(req.user.user_id, target.id, `Reset password for ${target.name}`, nowStr()).run();
    return json({ ok: true, data: { temporaryPassword: temp } });
  });
});

router.post('/api/users/:id/logout', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'E', async (req, env) => {
    const id = Number(req.params.id);
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id).run();
    await audit(env, req.user.user_id, 'logout_user', 'users', id, 'Signed this person out of every device');
    return json({ ok: true });
  });
});

router.post('/api/auth/logout-everyone', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'E', async (req, env) => {
    await env.DB.prepare('DELETE FROM sessions WHERE user_id != ?').bind(req.user.user_id).run();
    await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'logout_all', 'users', 0, 'Logged everyone out', ?)`).bind(req.user.user_id, nowStr()).run();
    return json({ ok: true });
  });
});

// ---------- Documents routes ----------
router.get('/api/documents', async (req, env) => {
  return withAuth(req, env, 'projects', 'V', async (req, env) => {
    try {
      const user = req.user;
      const url = new URL(req.url);
      const projectId = url.searchParams.get('project_id');
      const ids = await visibleProjectIds(env, user);
      let sql = "SELECT * FROM documents WHERE deleted_at IS NULL AND (series_key IS NULL OR series_key NOT LIKE 'brand:%') AND COALESCE(module, '') != 'brochure'";
      const params = [];
      if (url.searchParams.get('company') === '1') {
        // the company library outside a project: only files that belong to no project, so projects never mix there
        if (!['owner', 'pm'].includes(user.role)) return json({ ok: true, data: { documents: [] } });
        sql += ' AND project_id IS NULL';
      } else if (projectId) {
        if (!ids.includes(Number(projectId))) {
          return json({ ok: false, error: 'Not allowed.' }, 403);
        }
        sql += ' AND project_id = ?';
        params.push(projectId);
      } else {
        const orphans = ['owner', 'pm'].includes(user.role) ? ' OR project_id IS NULL' : '';
        if (ids.length === 0 && !orphans) return json({ ok: true, data: { documents: [] } });
        sql += ` AND (${ids.length ? 'project_id IN (' + ids.map(() => '?').join(',') + ')' : '0'}${orphans})`;
        params.push(...ids);
      }
      if (!canSeeRestricted(user)) sql += " AND COALESCE(category, '') NOT IN ('kyc', 'legal', 'agreement')";
      if (!['owner', 'pm', 'accounts', 'viewer'].includes(user.role)) sql += " AND COALESCE(category, '') NOT IN ('feasibility', 'society', 'statement')";
      sql += ' ORDER BY created_at DESC';
      const rows = await query(env.DB, sql, params);
      return json({ ok: true, data: { documents: rows.results } });
    } catch (e) {
      return serverError(e, 'docs');
    }
  });
});

// Link-type documents only. Files go through /api/files/upload so a client can never point a record at someone else's blob or Drive file.
router.post('/api/documents', async (req, env) => {
  return withAuth(req, env, 'projects', 'C', async (req, env) => {
    try {
      const user = req.user;
      const { project_id, title, category, external_url, audience } = await req.json();
      if (!title) return json({ ok: false, error: 'Title is required.' }, 400);
      if (!/^https:\/\/[^\s]+$/i.test(String(external_url || ''))) return json({ ok: false, error: 'A link must start with https://' }, 400);
      if (project_id && !(await visibleProjectIds(env, user)).includes(Number(project_id))) return json({ ok: false, error: 'Not allowed.' }, 403);
      const now = nowStr();
      const result = await env.DB.prepare(`INSERT INTO documents (project_id, title, category, kind, external_url, audience, version, is_latest, uploaded_by, created_at) VALUES (?, ?, ?, 'link', ?, ?, 1, 1, ?, ?)`)
        .bind(project_id || null, String(title), category || 'other', external_url, audience === 'customer' ? 'customer' : 'internal', user.user_id, now).run();
      await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'create', 'documents', ?, ?, ?)`).bind(user.user_id, result.meta.last_row_id, `Added link "${title}"`, now).run();
      return json({ ok: true, data: { id: result.meta.last_row_id } });
    } catch (e) {
      return serverError(e, 'doc-create');
    }
  });
});

router.get('/api/documents/:id', async (req, env) => {
  return withAuth(req, env, 'projects', 'V', async (req, env) => {
    try {
      const id = Number(req.params.id);
      const row = await env.DB.prepare('SELECT * FROM documents WHERE id = ? AND deleted_at IS NULL').bind(id).first();
      if (!row) return json({ ok: false, error: 'Document not found.' }, 404);
      if (row.project_id && !(await visibleProjectIds(env, req.user)).includes(row.project_id)) return json({ ok: false, error: 'Not allowed.' }, 403);
      if (!docVisible(req.user, row)) return json({ ok: false, error: 'Not allowed.' }, 403);
      return json({ ok: true, data: row });
    } catch (e) {
      return serverError(e, 'doc-get');
    }
  });
});

router.delete('/api/documents/:id', async (req, env) => {
  return withAuth(req, env, 'projects', 'X', async (req, env) => {
    try {
      const id = Number(req.params.id);
      const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
      const dd = await env.DB.prepare('SELECT project_id FROM documents WHERE id = ?').bind(id).first();
      if (!dd) return json({ ok: false, error: 'Document not found.' }, 404);
      if (dd.project_id && !(await visibleProjectIds(env, req.user)).includes(dd.project_id)) return json({ ok: false, error: 'Not allowed.' }, 403);
      await env.DB.prepare(`UPDATE documents SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL`).bind(now, id).run();
      await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, 'documents', ?, ?, ?)`).bind(req.user.user_id, 'delete', id, `Deleted document ${id}`, now).run();
      return json({ ok: true, data: { id } });
    } catch (e) {
      return serverError(e, 'doc-delete');
    }
  });
});

// ---------- Settings routes ----------
router.get('/api/settings', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'V', async (req, env) => {
    try {
      const settings = await getAllSettings(env);   // one read, however many settings are saved
      // Values the code uses when nothing is saved yet, so the screen shows what is really in force.
      const DEFAULTS = { 'con.variation_owner_limit_paise': 50000000, 'con.advance_recovery_bp': 1000, 'con.dlp_months': 60, 'pro.tolerance_bp': 300, 'tax.tds_no_pan_bp': 2000, 'rera.cert_valid_days': 90, 'qa.cube_7day_pct_bp': 6500, 'bd.vacate_to_plinth_months': 7, 'bd.completion_months': 36, 'wf.escalate_after_days': 7, 'kpi.lead_hours': 24, 'kpi.approval_days': 7, 'kpi.ra_days': 7, 'kpi.snag_days': 7 };
      for (const [k, v] of Object.entries(DEFAULTS)) if (settings[k] == null || settings[k] === '') settings[k] = v;
      return json({ ok: true, data: { settings } });
    } catch (e) {
      return serverError(e, 'settings');
    }
  });
});

const EDITABLE_SETTINGS = ['sales.possession_notice_days', 'hv.link_days', 'hv.touchup_days', 'dlp.sla_days', 'sales.nodues_strict', 'sales.nodues_funds_required', 'partners.rera_check_days', 'sales.agreement_defect_years', 'po.pm_approval_limit_paise', 'pro.quote_min_paise', 'pro.min_quotes', 'access.allow_second_owner', 'access.limit_roles_to_assigned_projects', 'sales.share_all_leads',
  'demand.due_days_after_milestone', 'share.default_expiry_days', 'share.default_max_views', 'files.brochure_max_mb', 'branding.apply_colours_to_app',
  'brochure.price_list_default_audience', 'storage.warn_percent', 'sales.max_holds_per_user', 'sales.max_discount_bp', 'sales.pm_max_discount_bp',
  'interest.rate_bp', 'interest.grace_days', 'interest.enabled', 'security.require_mfa_roles', 'tax.stamp_duty_bp', 'tax.metro_cess_bp', 'tax.women_concession_bp', 'tax.registration_bp', 'tax.registration_cap_paise', 'tax.gst_bp',
  'con.enabled', 'con.pm_approval_limit_paise', 'con.gst_bp', 'con.tds_bp', 'con.compliance_gate', 'budget.gst_basis', 'petty.low_balance_paise', 'ai.enabled', 'ai.daily_limit', 'ai.model', 'rera.designated_pct_bp', 'fea.review_days', 'red.member_doc_checklist', 'red.rent_due_day', 'red.oc_grace_days', 'red.demolition_proofs', 'red.rtgs_min_paise', 'apr.alert_days', 'bank.keep_days', 'privacy.erase_leads_months', 'drawing.ack_hours', 'sales.bulk_daily_limit', 'sales.bulk_chunk', 'sales.demand_link_days', 'sales.visit_objections', 'sales.visit_radius_m',
  'sales.letter_signatory', 'sales.collection_account_text', 'sales.cancel_cap_bp', 'sales.refund_days', 'sales.cancel_admin_paise', 'sales.afs_gate', 'tax.tds_194ia_on', 'tax.tds_194ia_threshold_paise', 'tax.tds_194ia_bp', 'sales.receipt_backdate_days', 'sales.remind_before_days', 'sales.remind_interest_days', 'sales.bank_followup_days', 'pro.grn_gate', 'stk.wastage_alert_bp', 'stk.wastage_defaults', 'site.dpr_radius_m', 'site.dual_signoff', 'con.gst_hold', 'sales.sla_minutes', 'sales.rehold_block_hours', 'sales.lock_above_cc', 'sales.hold_needs_token', 'sales.broker_needs_confirmation', 'sales.source_lock_days', 'sales.token_cleared_hold_days', 'sales.brochure_url', 'sales.map_url',
  'sales.receipt_approval_limit_paise', 'sales.discount_pm_limit_paise', 'sales.handover_template', 'apr.designations', 'con.variation_owner_limit_paise', 'con.advance_recovery_bp', 'con.dlp_months', 'pro.tolerance_bp', 'tax.tds_no_pan_bp', 'rera.cert_valid_days', 'qa.pour_checklist', 'qa.cube_7day_pct_bp', 'dpr.activities', 'dpr.safety_checks', 'projects.start_gate', 'bd.vacate_to_plinth_months', 'bd.completion_months', 'bd.steps_79a', 'wf.escalation_owners', 'wf.escalate_after_days', 'kpi.lead_hours', 'kpi.approval_days', 'kpi.ra_days', 'kpi.snag_days'];

router.post('/api/settings/:key', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'E', async (req, env) => {
    try {
      const key = req.params.key;
      if (!EDITABLE_SETTINGS.includes(key)) return json({ ok: false, error: 'That setting cannot be changed here.' }, 400);
      const { value } = await req.json();
      const wrong = checkSetting(key, value); if (wrong) return json({ ok: false, error: wrong, code: 'bad_input' }, 400);
      await setSetting(env, key, value, req.user.user_id);
      if (key === 'security.require_mfa_roles') mfaRolesCache.delete(tenantKey(env));
      await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'update', 'settings', 0, ?, ?)`).bind(req.user.user_id, `Changed setting ${key}`, nowStr()).run();
      return json({ ok: true, data: { key, value } });
    } catch (e) {
      return serverError(e, 'settings-set');
    }
  });
});

// ---------- Notifications routes ----------
router.get('/api/notifications', async (req, env) => {
  return withAuth(req, env, 'projects', 'V', async (req, env) => {
    try {
      const rows = await env.DB.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50').bind(req.user.user_id).all();
      return json({ ok: true, data: { notifications: rows.results } });
    } catch (e) {
      return serverError(e, 'notif');
    }
  });
});

router.post('/api/notifications/:id/read', async (req, env) => {
  return withAuth(req, env, 'projects', 'V', async (req, env) => {
    try {
      const id = Number(req.params.id);
      const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
      await env.DB.prepare('UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ?').bind(now, id, req.user.user_id).run();
      return json({ ok: true });
    } catch (e) {
      return serverError(e, 'notif-read');
    }
  });
});

// ---------- Audit routes ----------
router.get('/api/audit', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'V', async (req, env) => {
    try {
      const u = new URL(req.url);
      const where = []; const params = [];
      for (const [k, col] of [['action', 'al.action'], ['entity', 'al.entity']]) { const v = u.searchParams.get(k); if (v) { where.push(`${col} = ?`); params.push(v); } }
      if (u.searchParams.get('user_id')) { where.push('al.user_id = ?'); params.push(Number(u.searchParams.get('user_id'))); }
      if (u.searchParams.get('entity_id')) { where.push('al.entity_id = ?'); params.push(Number(u.searchParams.get('entity_id'))); }
      if (u.searchParams.get('q')) { where.push('al.summary LIKE ?'); params.push('%' + u.searchParams.get('q').replace(/[%_]/g, '') + '%'); }
      if (u.searchParams.get('before_id')) { where.push('al.id < ?'); params.push(Number(u.searchParams.get('before_id'))); }
      // "Clear audit log" (Owner) hides older entries from this screen; the rows stay in the database because the table is append-only.
      if (!(u.searchParams.get('show_cleared') === '1' && req.user.role === 'owner')) where.push(`al.id >= COALESCE((SELECT value FROM counters WHERE key = 'audit.cleared_before_id'), 0)`);
      const limit = Math.min(Math.max(Number(u.searchParams.get('limit')) || 100, 1), 200);
      const rows = await env.DB.prepare(`SELECT al.*, u.name, u.email FROM audit_log al LEFT JOIN users u ON u.id = al.user_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY al.id DESC LIMIT ${limit}`).bind(...params).all();
      return json({ ok: true, data: { audit: rows.results } });
    } catch (e) {
      return serverError(e, 'audit');
    }
  });
});

// ---------- Approvals routes ----------
router.get('/api/approvals', async (req, env) => {
  return withAuth(req, env, 'approvals', 'V', async (req, env) => {
    try {
      const user = req.user;
      const ids = await visibleProjectIds(env, user);
      if (ids.length === 0) return json({ ok: true, data: { items: [] } });
      const sql = `SELECT a.*, u.name AS owner_name, (SELECT COUNT(*) FROM apr_steps st WHERE st.item_id = a.id AND st.deleted_at IS NULL) AS steps_total, (SELECT COUNT(*) FROM apr_steps st WHERE st.item_id = a.id AND st.deleted_at IS NULL AND st.status IN ('done', 'na')) AS steps_done FROM apr_items a LEFT JOIN users u ON u.id = a.owner_user_id WHERE a.deleted_at IS NULL AND a.project_id IN (${ids.map(() => '?').join(',')}) ORDER BY a.stage_order, a.name`;
      const rows = await query(env.DB, sql, ids);
      return json({ ok: true, data: { items: rows.results } });
    } catch (e) {
      return serverError(e, 'apr-list');
    }
  });
});

router.post('/api/approvals', async (req, env) => {
  return withAuth(req, env, 'approvals', 'C', async (req, env) => {
    try {
      const user = req.user;
      const body = await req.json();
      const { project_id, name, authority, category, stage_order, status, applied_on, approved_on, valid_till, reminder_days, renew_months, owner_user_id, consultant, fee_paise, notes } = body;
      if (!project_id || !name) {
        return json({ ok: false, error: 'Project and name are required.' }, 400);
      }
      const ids = await visibleProjectIds(env, user);
      if (!ids.includes(Number(project_id))) {
        return json({ ok: false, error: 'Not allowed.' }, 403);
      }
      const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
      const result = await env.DB.prepare(`INSERT INTO apr_items (project_id, name, authority, category, stage_order, status, applied_on, approved_on, valid_till, reminder_days, renew_months, owner_user_id, consultant, fee_paise, notes, created_at, target_date, gate_key) VALUES (?, ?, ?, ?, ?, 'not_started', NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(project_id, String(name).trim().toUpperCase().slice(0, 200), authority || '', category || 'approval', stage_order || 100, valid_till || null, reminder_days || 30, renew_months || null, owner_user_id || null, consultant || '', fee_paise || 0, notes || '', now, /^\d{4}-\d{2}-\d{2}$/.test(body.target_date || '') ? body.target_date : null, gateOf({ gate_key: GATE_LABEL[body.gate_key] ? body.gate_key : null, name })).run();
      await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, 'apr_items', ?, ?, ?)`).bind(user.user_id, 'create', result.meta.last_row_id, `Created approval "${name}"`, now).run();
      return json({ ok: true, data: { id: result.meta.last_row_id } });
    } catch (e) {
      return serverError(e, 'apr-create');
    }
  });
});

// Phase 3L: registered before /api/approvals/:id, otherwise "mobile" is read as an approval id.
registerApprovalsMobile(router, { withAuth, json, serverError, visibleProjectIds, getSetting });

router.get('/api/approvals/:id', async (req, env) => {
  return withAuth(req, env, 'approvals', 'V', async (req, env) => {
    try {
      const id = Number(req.params.id);
      const item = await env.DB.prepare('SELECT * FROM apr_items WHERE id = ? AND deleted_at IS NULL').bind(id).first();
      if (!item) return json({ ok: false, error: 'Approval item not found.' }, 404);
      const ids = await visibleProjectIds(env, req.user);
      if (!ids.includes(item.project_id)) {
        return json({ ok: false, error: 'Not allowed.' }, 403);
      }
      const events = await env.DB.prepare('SELECT * FROM apr_events WHERE item_id = ? ORDER BY created_at').bind(id).all();
      return json({ ok: true, data: { item, events: events.results } });
    } catch (e) {
      return serverError(e, 'apr-get');
    }
  });
});

router.post('/api/approvals/:id/event', async (req, env) => {
  return withAuth(req, env, 'approvals', 'E', async (req, env) => {
    try {
      const user = req.user;
      const id = Number(req.params.id);
      const body = await req.json();
      const { event, note } = body;
      const item = await env.DB.prepare('SELECT * FROM apr_items WHERE id = ? AND deleted_at IS NULL').bind(id).first();
      if (!item) return json({ ok: false, error: 'Approval item not found.' }, 404);
      if (!(await visibleProjectIds(env, user)).includes(item.project_id)) return json({ ok: false, error: 'Not allowed.' }, 403);
      const TO = { applied: 'applied', query: 'query', approved: 'approved', rejected: 'rejected', expired: 'expired', na: 'na', reopen: 'not_started' };
      if (!TO[event]) return json({ ok: false, error: 'Unknown step.' }, 400);
      const newStatus = TO[event], from = item.status || 'not_started';
      // Allowed moves. Going back from "approved" (other than expiry) needs the Owner and a reason.
      const MOVES = { not_started: ['applied', 'na'], applied: ['query', 'approved', 'rejected'], query: ['applied', 'approved', 'rejected'], rejected: ['applied'], expired: ['applied'], na: ['not_started'], approved: ['expired'] };
      const backFromApproved = from === 'approved' && newStatus !== 'expired';
      if (backFromApproved) {
        if (user.role !== 'owner') return json({ ok: false, error: 'Only the Owner can undo an approval.' }, 403);
        if (!String(note || '').trim()) return json({ ok: false, error: 'Say why the approval is being undone.' }, 400);
      } else if (!(MOVES[from] || []).includes(newStatus)) {
        return json({ ok: false, error: `It cannot go from "${from.replace('_', ' ')}" to "${newStatus.replace('_', ' ')}".` }, 400);
      }
      const updates = ['status = ?']; const vals = [newStatus];
      if (newStatus === 'applied') {
        // Approvals it depends on must be approved before this one is applied for.
        const open = (await env.DB.prepare("SELECT a.name FROM apr_deps d JOIN apr_items a ON a.id = d.depends_on_id WHERE d.item_id = ? AND a.deleted_at IS NULL AND a.status != 'approved'").bind(id).all()).results;
        if (open.length) return json({ ok: false, error: `First get: ${open.map((o) => o.name).join(', ')}.`, code: 'depends' }, 409);
        if (body.applied_on && !isDate(body.applied_on)) return json({ ok: false, error: 'Check the date.' }, 400);
        updates.push('applied_on = ?'); vals.push(body.applied_on || todayIST());
      }
      if (newStatus === 'approved') {
        const open = (await env.DB.prepare("SELECT a.name FROM apr_deps d JOIN apr_items a ON a.id = d.depends_on_id WHERE d.item_id = ? AND a.deleted_at IS NULL AND a.status != 'approved'").bind(id).all()).results;
        if (open.length) return json({ ok: false, error: `It cannot be approved before: ${open.map((o) => o.name).join(', ')}.`, code: 'depends' }, 409);
        const letterNo = String(body.letter_no || '').trim().slice(0, 80);
        const letterDate = body.letter_date || body.approved_on;
        if (!letterNo || !isDate(letterDate)) return json({ ok: false, error: 'Enter the approval letter number and its date.' }, 400);
        if (letterDate > todayIST()) return json({ ok: false, error: 'The letter date cannot be in the future.' }, 400);
        const gate = gateOf(item);
        let floor = body.cc_upto_floor === '' || body.cc_upto_floor == null ? null : Math.round(Number(body.cc_upto_floor));
        if (['cc', 'plinth_cc', 'further_cc'].includes(gate) && floor == null) floor = item.cc_upto_floor;
        if (['cc', 'plinth_cc', 'further_cc'].includes(gate) && (floor == null || !(floor >= 0 && floor <= 200))) return json({ ok: false, error: 'Up to which floor does this CC allow work? (0 = up to plinth)' }, 400);
        let doc = body.letter_doc_id ? Number(body.letter_doc_id) : null;
        if (doc && !(await env.DB.prepare('SELECT 1 AS x FROM documents WHERE id = ? AND deleted_at IS NULL AND (project_id = ? OR project_id IS NULL)').bind(doc, item.project_id).first())) return json({ ok: false, error: 'That file was not found.' }, 400);
        updates.push('approved_on = ?', 'letter_no = ?', 'letter_date = ?', 'letter_doc_id = COALESCE(?, letter_doc_id)', 'cc_upto_floor = ?');
        vals.push(letterDate, letterNo, letterDate, doc, floor);
        if (body.valid_till && isDate(body.valid_till)) { updates.push('valid_till = ?'); vals.push(body.valid_till); }
      }
      const now = nowStr();
      vals.push(id, from);
      const res = await env.DB.batch([
        env.DB.prepare(`UPDATE apr_items SET ${updates.join(', ')} WHERE id = ? AND COALESCE(status, 'not_started') = ?`).bind(...vals),
        env.DB.prepare('INSERT INTO apr_events (item_id, event, note, by_user, created_at) SELECT ?, ?, ?, ?, ? WHERE changes() > 0').bind(id, event, String(note || '').slice(0, 500) + (newStatus === 'approved' ? ` [letter ${String(body.letter_no || '').trim()} dated ${body.letter_date || body.approved_on}]` : ''), user.user_id, now),
        env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) SELECT ?, ?, 'apr_items', ?, ?, ? WHERE changes() > 0`).bind(user.user_id, backFromApproved ? 'undo' : 'event', id, `${item.name}: ${from} → ${newStatus}${backFromApproved ? ' (approval undone: ' + String(note).slice(0, 120) + ')' : ''}`, now),
      ]);
      if (!res[0].meta.changes) return json({ ok: false, error: 'Someone changed this approval just now. Open it again.' }, 409);
      return json({ ok: true, data: { status: newStatus } });
    } catch (e) {
      return serverError(e, 'apr-event');
    }
  });
});

// ---------- Drawings routes ----------
registerDrawingAcks(router, { withAuth, json, serverError, visibleProjectIds, nowStr });

router.get('/api/drawings', async (req, env) => {
  return withAuth(req, env, 'drawings', 'V', async (req, env) => {
    try {
      const user = req.user;
      const ids = await visibleProjectIds(env, user);
      if (ids.length === 0) return json({ ok: true, data: { drawings: [] } });
      const sql = `SELECT d.*, (SELECT rev_no FROM drw_revisions WHERE drawing_id = d.id AND status = 'ifc' LIMIT 1) AS current_ifc_rev, (SELECT document_id FROM drw_revisions WHERE drawing_id = d.id AND status = 'ifc' LIMIT 1) AS current_ifc_doc FROM drw_drawings d WHERE d.deleted_at IS NULL AND d.project_id IN (${ids.map(() => '?').join(',')})${user.role === 'site' ? " AND EXISTS (SELECT 1 FROM drw_revisions r WHERE r.drawing_id = d.id AND r.status = 'ifc')" : ''} ORDER BY d.discipline, d.code`;
      const rows = await query(env.DB, sql, ids);
      return json({ ok: true, data: { drawings: rows.results } });
    } catch (e) {
      return serverError(e, 'drw-list');
    }
  });
});

router.post('/api/drawings', async (req, env) => {
  return withAuth(req, env, 'drawings', 'C', async (req, env) => {
    try {
      const user = req.user;
      const body = await req.json();
      const { project_id, code, title, discipline, zone, waiting_consultant } = body;
      if (!project_id || !code || !title) {
        return json({ ok: false, error: 'Project, code, and title are required.' }, 400);
      }
      const ids = await visibleProjectIds(env, user);
      if (!ids.includes(Number(project_id))) {
        return json({ ok: false, error: 'Not allowed.' }, 403);
      }
      const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
      const result = await env.DB.prepare(`INSERT INTO drw_drawings (project_id, code, title, discipline, zone, waiting_consultant, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(project_id, code, title, discipline || 'arch', zone || '', waiting_consultant || 0, now).run();
      await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, 'drw_drawings', ?, ?, ?)`).bind(user.user_id, 'create', result.meta.last_row_id, `Created drawing "${code}"`, now).run();
      return json({ ok: true, data: { id: result.meta.last_row_id } });
    } catch (e) {
      return serverError(e, 'drw-create');
    }
  });
});

router.get('/api/drawings/:id/revisions', async (req, env) => {
  return withAuth(req, env, 'drawings', 'V', async (req, env) => {
    try {
      const drawingId = Number(req.params.id);
      const drawing = await env.DB.prepare('SELECT * FROM drw_drawings WHERE id = ? AND deleted_at IS NULL').bind(drawingId).first();
      if (!drawing) return json({ ok: false, error: 'Drawing not found.' }, 404);
      const ids = await visibleProjectIds(env, req.user);
      if (!ids.includes(drawing.project_id)) {
        return json({ ok: false, error: 'Not allowed.' }, 403);
      }
      // Site role sees ONLY the current IFC revision (enforced here, not just in the UI)
      const rows = req.user.role === 'site'
        ? await env.DB.prepare("SELECT * FROM drw_revisions WHERE drawing_id = ? AND status = 'ifc'").bind(drawingId).all()
        : await env.DB.prepare('SELECT * FROM drw_revisions WHERE drawing_id = ? ORDER BY id DESC').bind(drawingId).all();
      return json({ ok: true, data: { revisions: rows.results } });
    } catch (e) {
      return serverError(e, 'drw-rev');
    }
  });
});

// ---------- Site Execution routes ----------
router.get('/api/site/milestones', async (req, env) => {
  return withAuth(req, env, 'site', 'V', async (req, env) => {
    try {
      const user = req.user;
      const ids = await visibleProjectIds(env, user);
      if (ids.length === 0) return json({ ok: true, data: { milestones: [] } });
      const sql = `SELECT m.*, u.name AS assigned_name FROM site_milestones m LEFT JOIN users u ON u.id = m.assigned_to WHERE m.deleted_at IS NULL AND m.project_id IN (${ids.map(() => '?').join(',')}) ORDER BY m.sort_order, m.name`;
      const rows = await query(env.DB, sql, ids);
      return json({ ok: true, data: { milestones: rows.results } });
    } catch (e) {
      return serverError(e, 'ms-list');
    }
  });
});

// ---------- Milestones: site says "ready", the PM certifies (architect's stage certificate). Only certification releases demands. ----------
async function loadMilestone(env, req) {
  const ms = await env.DB.prepare('SELECT * FROM site_milestones WHERE id = ? AND deleted_at IS NULL').bind(Number(req.params.id)).first();
  if (!ms) return { err: json({ ok: false, error: 'Milestone not found.' }, 404) };
  if (!(await visibleProjectIds(env, req.user)).includes(ms.project_id)) return { err: json({ ok: false, error: 'Not allowed.' }, 403) };
  return { ms };
}
const msDateOk = (d) => isDate(d) && d <= todayIST() && d >= new Date(Date.now() + 19800000 - 400 * 86400000).toISOString().slice(0, 10);

async function milestoneReady(req, env) {
  const { ms, err } = await loadMilestone(env, req); if (err) return err;
  if (ms.status === 'done') return json({ ok: false, error: 'This milestone is already certified.' }, 409);
  const b = await req.json().catch(() => ({}));
  const d = String(b.actual_date || b.ready_date || todayIST()).slice(0, 10);
  if (!msDateOk(d)) return json({ ok: false, error: 'The date cannot be in the future.' }, 400);
  const now = nowStr();
  await env.DB.batch([
    env.DB.prepare("UPDATE site_milestones SET status = 'ready', ready_at = ?, ready_by = ?, ready_note = ? WHERE id = ? AND status != 'done'").bind(d, req.user.user_id, String(b.note || '').slice(0, 300) || null, ms.id),
    env.DB.prepare("INSERT INTO notifications (user_id, title, body, link, created_at) SELECT id, ?, ?, 'site', ? FROM users WHERE role IN ('pm', 'owner') AND active = 1 AND deleted_at IS NULL LIMIT 20")
      .bind(`Ready to certify: ${ms.name}${ms.wing ? ' · ' + ms.wing : ''}`, `${req.user.name} says it was reached on ${d}. Check it and record the architect's certificate.`, now),
    env.DB.prepare("INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'ready', 'site_milestones', ?, ?, ?)").bind(req.user.user_id, ms.id, `Milestone ready to certify: ${ms.name} (${d})`, now),
  ]);
  return json({ ok: true, data: { id: ms.id, status: 'ready', demands_ready: 0, note: 'Sent to the PM to certify. Buyers are not asked to pay until it is certified.' } });
}

async function milestoneCertify(req, env) {
  const { ms, err } = await loadMilestone(env, req); if (err) return err;
  const user = req.user;
  if (ms.status === 'done') return json({ ok: false, error: 'This milestone is already certified. Use Undo if it was wrong.' }, 409);
  const b = await req.json().catch(() => ({}));
  const d = String(b.actual_date || ms.ready_at || '').slice(0, 10);
  if (!msDateOk(d)) return json({ ok: false, error: 'Enter the date the stage was reached (not in the future).' }, 400);
  const cert = String(b.cert_ref || '').trim().slice(0, 120);
  if (!cert) return json({ ok: false, error: "Enter the architect's stage certificate (number and date)." }, 400);
  const certDoc = b.cert_doc_id ? Number(b.cert_doc_id) : null;
  if (certDoc && !(await env.DB.prepare('SELECT 1 AS x FROM documents WHERE id = ? AND deleted_at IS NULL AND (project_id = ? OR project_id IS NULL)').bind(certDoc, ms.project_id).first())) return json({ ok: false, error: 'That file was not found.' }, 400);
  // A milestone tied to a payment stage must name its wing when the project has more than one.
  if (!ms.wing && !ms.all_wings && ms.milestone_key) {
    const w = await env.DB.prepare("SELECT COUNT(DISTINCT wing) AS n FROM sal_inventory WHERE project_id = ? AND deleted_at IS NULL AND COALESCE(wing, '') != ''").bind(ms.project_id).first();
    if (w.n > 1) return json({ ok: false, error: 'This project has more than one wing. Say which wing reached this stage (or mark the milestone as applying to all wings).', code: 'wing' }, 400);
  }
  // Work must be covered by a Commencement Certificate up to this floor. The Owner may go past it with a reason (for work done before the CRM).
  const st = await approvalState(env, ms.project_id);
  const anyCc = st.approved('cc', ms.wing) || st.approved('plinth_cc', ms.wing) || st.approved('further_cc', ms.wing);
  const upto = st.ccUpto(ms.wing);
  let block = null;
  if (!anyCc) block = 'No Commencement Certificate is marked approved for this project in Approvals.';
  else if (ms.floor != null && (upto == null || ms.floor > upto)) block = `The approved CC covers work up to floor ${upto == null ? '(not recorded)' : upto}; this milestone is floor ${ms.floor}.`;
  { const held = await holdFor(env, ms.project_id, ms.wing); if (held) return json({ ok: false, error: held + '. Release the hold before certifying.', code: 'hold' }, 409); }
  // Two-signature slab lock: no sign-offs, no certificate, so no buyer demand letters.
  { const so = await signoffBlock(env, getSetting, ms); if (so) return json({ ok: false, error: so, code: 'signoff' }, 409); }
  // Demolition waits until every society member has vacated (the Owner may go ahead with a reason).
  if (/demoli/i.test(ms.name || '')) {
    const v = await env.DB.prepare("SELECT COUNT(m.id) AS total, COALESCE(SUM(m.vacated_on IS NOT NULL), 0) AS gone FROM red_societies s JOIN red_members m ON m.society_id = s.id AND m.deleted_at IS NULL WHERE s.project_id = ? AND s.deleted_at IS NULL").bind(ms.project_id).first();
    if (v.total > v.gone && (user.role !== 'owner' || !String(b.override_note || '').trim())) return json({ ok: false, error: `${v.total - v.gone} of ${v.total} members have not vacated yet.${user.role === 'owner' ? ' As the Owner you can go ahead only with a written reason.' : ''}`, code: 'vacate' }, 409);
  }
  // An open NCR from a failed 28-day cube on this wing, at or below this floor, stops certification (no override: close the NCR first).
  if (ms.floor != null) {
    const ncr = await env.DB.prepare("SELECT title FROM qa_ncrs WHERE project_id = ? AND deleted_at IS NULL AND status = 'open' AND source = 'cube28' AND (wing IS NULL OR ? IS NULL OR wing = ?) AND (floor IS NULL OR floor <= ?) LIMIT 1").bind(ms.project_id, ms.wing || null, ms.wing || null, ms.floor).first();
    if (ncr) return json({ ok: false, error: `An NCR is open: ${ncr.title}. Close it (with the correction) before certifying this floor.`, code: 'ncr' }, 409);
  }
  const override = String(b.override_note || '').trim().slice(0, 300);
  if (block) {
    if (user.role !== 'owner') return json({ ok: false, error: block + ' Record the CC (with "up to floor") in Approvals first.', code: 'cc' }, 409);
    if (!override) return json({ ok: false, error: block + ' As the Owner you can go ahead only with a written reason.', code: 'cc' }, 409);
  }
  const now = nowStr();
  const dueDays = Number(await getSetting(env, 'demand.due_days_after_milestone')) || 7;
  const afsOn = await afsGateOn(getSetting, env);
  const res = await env.DB.batch([
    env.DB.prepare("UPDATE site_milestones SET status = 'done', actual_date = ?, cert_ref = ?, cert_doc_id = ?, certified_by = ?, override_note = ?, undone_at = NULL WHERE id = ? AND status != 'done'")
      .bind(d, cert, certDoc, user.user_id, block ? override : null, ms.id),
    // matching demands: scheduled -> ready, due N days after the stage date (wing must match; a blank wing reaches every wing only when marked so)
    env.DB.prepare(`UPDATE sal_demands SET status = 'ready', due_date = date(?1, '+' || ?2 || ' days'), hold_reason = NULL
      WHERE changes() > 0 AND status = 'scheduled' AND ?4 IS NOT NULL AND stage_id IN (SELECT id FROM sal_plan_stages WHERE project_id = ?3 AND milestone_key = ?4)
      AND booking_id IN (SELECT b.id FROM sal_bookings b JOIN sal_inventory i ON i.id = b.unit_id WHERE b.project_id = ?3 AND b.status <> 'cancelled' AND (?5 = 1 OR i.wing = ?6 OR (?6 IS NULL AND ?7 = 0)))
      AND (?8 = 0 OR COALESCE((SELECT afs_reg_no FROM sal_bookings x WHERE x.id = sal_demands.booking_id), '') <> ''
        OR COALESCE((SELECT SUM(y.amount_paise) FROM sal_demands y WHERE y.booking_id = sal_demands.booking_id AND y.status NOT IN ('scheduled', 'cancelled')), 0) + sal_demands.amount_paise <= (SELECT agreed_price_paise FROM sal_bookings z WHERE z.id = sal_demands.booking_id) / 10)`)
      .bind(d, dueDays, ms.project_id, ms.milestone_key || null, ms.all_wings ? 1 : 0, ms.wing || null, 0, afsOn ? 1 : 0),
    env.DB.prepare("INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'done', 'site_milestones', ?, ?, ?)")
      .bind(user.user_id, ms.id, `Milestone certified: ${ms.name}${ms.wing ? ' (' + ms.wing + ')' : ''} on ${d}, certificate ${cert}${block ? ' — Owner went past: ' + block + ' Reason: ' + override : ''}`, now),
  ]);
  if (!res[0].meta.changes) return json({ ok: false, error: 'This milestone is already certified.' }, 409);
  // Buyers whose Agreement for Sale is not registered are not billed beyond 10%: mark their demands and tell Accounts, the PM and the Owner who needs an AFS registration reminder.
  let afsHeld = 0;
  if (afsOn && ms.milestone_key) {
    const scope = `stage_id IN (SELECT id FROM sal_plan_stages WHERE project_id = ?1 AND milestone_key = ?2) AND status = 'scheduled'
      AND booking_id IN (SELECT b.id FROM sal_bookings b JOIN sal_inventory i ON i.id = b.unit_id WHERE b.project_id = ?1 AND b.status <> 'cancelled' AND (?3 = 1 OR i.wing = ?4 OR ?4 IS NULL))`;
    const r2 = await env.DB.batch([
      env.DB.prepare(`UPDATE sal_demands SET hold_reason = 'AFS registration pending: more than 10% cannot be asked for before the Agreement for Sale is registered' WHERE hold_reason IS NULL AND ${scope}`).bind(ms.project_id, ms.milestone_key, ms.all_wings ? 1 : 0, ms.wing || null),
      env.DB.prepare(`INSERT INTO notifications (user_id, title, body, link, created_at) SELECT u.id, 'AFS registration needed before billing: ' || ?5, (SELECT COUNT(DISTINCT booking_id) FROM sal_demands WHERE hold_reason LIKE 'AFS registration pending%' AND ${scope}) || ' buyer(s) have not registered the Agreement for Sale, so this stage was not billed to them. Remind them to register.', 'sales', ?6
        FROM users u WHERE u.active = 1 AND u.deleted_at IS NULL AND u.role IN ('accounts', 'owner', 'pm') AND EXISTS (SELECT 1 FROM sal_demands WHERE hold_reason LIKE 'AFS registration pending%' AND ${scope})`).bind(ms.project_id, ms.milestone_key, ms.all_wings ? 1 : 0, ms.wing || null, ms.name, nowStr()),
    ]);
    afsHeld = r2[0].meta.changes || 0;
  }
  return json({ ok: true, data: { id: ms.id, actual_date: d, demands_ready: res[1].meta.changes || 0, demands_held_afs: afsHeld } });
}

// Old button: a site engineer's "done" now means "ready to certify"; a PM / Owner certifies.
router.post('/api/site/milestones/:id/done', async (req, env) => withAuth(req, env, 'site', 'E', async (req, env) => {
  try { return userCan(req.user, 'site', 'A') ? await milestoneCertify(req, env) : await milestoneReady(req, env); } catch (e) { return serverError(e, 'ms-done'); }
}));
router.post('/api/site/milestones/:id/ready', async (req, env) => withAuth(req, env, 'site', 'E', async (req, env) => {
  try { return await milestoneReady(req, env); } catch (e) { return serverError(e, 'ms-ready'); }
}));
router.post('/api/site/milestones/:id/certify', async (req, env) => withAuth(req, env, 'site', 'A', async (req, env) => {
  try { return await milestoneCertify(req, env); } catch (e) { return serverError(e, 'ms-certify'); }
}));
// Undo a wrong certification: demands not yet sent go back to waiting; sent but unpaid ones are put on hold.
router.post('/api/site/milestones/:id/undo', async (req, env) => withAuth(req, env, 'site', 'A', async (req, env) => {
  try {
    const { ms, err } = await loadMilestone(env, req); if (err) return err;
    if (ms.status !== 'done') return json({ ok: false, error: 'Only a certified milestone can be undone.' }, 409);
    const b = await req.json().catch(() => ({}));
    const reason = String(b.reason || '').trim().slice(0, 300);
    if (!reason) return json({ ok: false, error: 'Say why the milestone is being undone.' }, 400);
    const now = nowStr();
    const scope = `stage_id IN (SELECT id FROM sal_plan_stages WHERE project_id = ?1 AND milestone_key = ?2) AND settled_paise = 0
      AND booking_id IN (SELECT b.id FROM sal_bookings b JOIN sal_inventory i ON i.id = b.unit_id WHERE b.project_id = ?1 AND (?3 = 1 OR i.wing = ?4 OR ?4 IS NULL))`;
    const args = [ms.project_id, ms.milestone_key || '', ms.all_wings ? 1 : 0, ms.wing || null];
    const res = await env.DB.batch([
      env.DB.prepare("UPDATE site_milestones SET status = 'pending', undone_at = ?, undo_reason = ? WHERE id = ? AND status = 'done'").bind(now, reason, ms.id),
      env.DB.prepare(`UPDATE sal_demands SET status = 'scheduled', due_date = NULL WHERE status = 'ready' AND sent_at IS NULL AND ${scope}`).bind(...args),
      env.DB.prepare(`UPDATE sal_demands SET status = 'on_hold', hold_reason = ?5 WHERE status = 'ready' AND sent_at IS NOT NULL AND ${scope}`).bind(...args, `Milestone undone: ${reason}`.slice(0, 300)),
      env.DB.prepare("INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'undo', 'site_milestones', ?, ?, ?)").bind(req.user.user_id, ms.id, `Milestone certification undone: ${ms.name}. Reason: ${reason}`, now),
    ]);
    return json({ ok: true, data: { demands_back_to_waiting: res[1].meta.changes || 0, demands_on_hold: res[2].meta.changes || 0 } });
  } catch (e) { return serverError(e, 'ms-undo'); }
}));

router.get('/api/site/dprs', async (req, env) => {
  return withAuth(req, env, 'site', 'V', async (req, env) => {
    try {
      const user = req.user;
      const ids = await visibleProjectIds(env, user);
      if (ids.length === 0) return json({ ok: true, data: { dprs: [] } });
      const sql = `SELECT * FROM site_dprs WHERE deleted_at IS NULL AND project_id IN (${ids.map(() => '?').join(',')}) ORDER BY report_date DESC`;
      const rows = await query(env.DB, sql, ids);
      return json({ ok: true, data: { dprs: rows.results } });
    } catch (e) {
      return serverError(e, 'dpr-list');
    }
  });
});

router.post('/api/site/dprs', async (req, env) => {
  return withAuth(req, env, 'site', 'C', async (req, env) => {
    try {
      const user = req.user;
      const body = await req.json();
      const { project_id, report_date, wing, labour_count, weather, materials_used, issues, safety_incident, client_uuid } = body;
      // Work done, line by line: wing, floor, activity, quantity. A summary is written from the lines when none is typed.
      const work = (Array.isArray(body.work) ? body.work : []).filter((w) => w && String(w.activity || '').trim()).slice(0, 30).map((w) => ({
        wing: String(w.wing || '').trim().slice(0, 20) || null, floor: w.floor === '' || w.floor == null ? null : Math.round(Number(w.floor)), activity: String(w.activity).trim().slice(0, 60),
        qty: w.qty === '' || w.qty == null ? null : Number(w.qty), unit: String(w.unit || '').slice(0, 20) || null }));
      if (work.some((w) => (w.qty != null && !(w.qty >= 0 && w.qty < 1e6)) || (w.floor != null && !(w.floor >= -5 && w.floor <= 200)))) return json({ ok: false, error: 'Check the quantities and floors.' }, 400);
      // CC floor: a work line above the floor the approved CC covers is refused (the Owner may go ahead with a written reason). No CC floor on record = no lock.
      let dprCcNote = null;
      { const st = project_id ? await approvalState(env, Number(project_id)) : null;
        const wings = [...new Set(work.map((w) => w.wing || wing || null))];
        for (const wg of wings) {
          const msg = st && await ccOverFloor(env, Number(project_id), wg, work.filter((w) => (w.wing || wing || null) === wg).map((w) => w.floor), st);
          if (msg) { const why = String(body.override_note || '').trim().slice(0, 300); if (user.role !== 'owner' || why.length < 10) return json({ ok: false, error: msg + ' No work above this floor can be logged until the next Further CC is approved.' + (user.role === 'owner' ? ' As the Owner you can log it only with a written reason.' : ''), code: 'cc' }, 409); dprCcNote = why; }
        } }
      // Where the report was filed from (optional). Saved, and compared with the project's location; far away is a warning, never a block.
      const gLat = body.lat === '' || body.lat == null ? null : Number(body.lat), gLng = body.lng === '' || body.lng == null ? null : Number(body.lng), gAcc = body.accuracy_m === '' || body.accuracy_m == null ? null : Number(body.accuracy_m);
      if ((gLat != null || gLng != null) && !(gLat >= -90 && gLat <= 90 && gLng >= -180 && gLng <= 180)) return json({ ok: false, error: 'The location looks wrong.' }, 400);
      let gDist = null, gWarn = null;
      if (gLat != null && gLng != null && project_id) {
        const pr = await env.DB.prepare('SELECT lat, lng FROM projects WHERE id = ?').bind(Number(project_id)).first();
        if (pr && pr.lat != null && pr.lng != null) {
          gDist = metres(gLat, gLng, pr.lat, pr.lng);
          const radius = Number(await getSetting(env, 'site.dpr_radius_m')); const lim = Number.isFinite(radius) && radius > 0 ? radius : 500;
          if (gDist > lim) gWarn = `This report was filed ${gDist} m from the project location. If you were not at the site, tell the PM.`;
        }
      }
      const hoursLost = body.hours_lost === '' || body.hours_lost == null ? null : Number(body.hours_lost);
      if (hoursLost != null && !(hoursLost >= 0 && hoursLost <= 24)) return json({ ok: false, error: 'Hours lost must be between 0 and 24.' }, 400);
      // Safety: the day's checks (from the setting dpr.safety_checks) and any incident. An incident needs a description and tells the PM and Owner at once.
      const SAFETY_DEFAULT = ['Toolbox talk held', 'Helmets, shoes and harnesses worn (PPE)', 'Edge protection and railings in place', 'Scaffolding checked and tagged', 'Site clean, walkways clear', 'First-aid kit stocked'];
      const safetyItems = String((await getSetting(env, 'dpr.safety_checks')) || '').split(/\n|;/).map((x) => x.trim()).filter(Boolean);
      const sItems = safetyItems.length ? safetyItems : SAFETY_DEFAULT;
      const safety = body.safety && typeof body.safety === 'object' ? JSON.stringify(Object.fromEntries(sItems.map((i) => [i, !!body.safety[i]]))) : null;
      const INCIDENTS = ['none', 'near_miss', 'injury', 'dangerous'];
      const incident = INCIDENTS.includes(body.incident_kind) ? body.incident_kind : null;
      if (incident && incident !== 'none' && !String(safety_incident || '').trim()) return json({ ok: false, error: 'Describe what happened (who, where, what was done).' }, 400);
      const LOST = ['rain', 'material', 'labour', 'power', 'approvals', 'other'];
      const lostReason = LOST.includes(body.lost_reason) ? body.lost_reason : null;
      if (!String(body.work_summary || '').trim() && work.length) body.work_summary = work.map((w) => `${w.activity}${w.wing ? ' ' + w.wing : ''}${w.floor != null ? ' fl ' + w.floor : ''}${w.qty != null ? ' ' + w.qty + (w.unit ? ' ' + w.unit : '') : ''}`).join('; ').slice(0, 1000);
      const work_summary = body.work_summary;
      if (!project_id || !report_date || !work_summary) {
        return json({ ok: false, error: 'Project, date, and the work done are required.' }, 400);
      }
      if (!isDate(report_date) || report_date > todayIST()) return json({ ok: false, error: 'The report date cannot be in the future.' }, 400);
      if (report_date < new Date(Date.now() + 19800000 - 2 * 86400000).toISOString().slice(0, 10) && !['owner', 'pm'].includes(user.role)) return json({ ok: false, error: 'Reports older than 2 days can only be added by the PM.' }, 400);
      const ids = await visibleProjectIds(env, user);
      if (!ids.includes(Number(project_id))) {
        return json({ ok: false, error: 'Not allowed.' }, 403);
      }
      const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
      if (client_uuid) {
        const dup = await env.DB.prepare('SELECT id FROM site_dprs WHERE client_uuid = ?').bind(client_uuid).first();
        if (dup) return json({ ok: true, data: { id: dup.id, duplicate: true } });
      }
      // Labour by contractor: [{contractor_id, headcount}]. Contractors are checked through the Contractors module's own function.
      let lines = [];
      if (Array.isArray(body.labour) && body.labour.length) {
        const allowed = Object.fromEntries((await activeContractorsForProject(env, Number(project_id))).map((c) => [c.id, c]));
        for (const l of body.labour) {
          const head = Math.round(Number(l.headcount));
          if (!(head > 0)) continue;
          const c = allowed[Number(l.contractor_id)];
          if (!c) return json({ ok: false, error: 'One of the contractors is not working on this project.' }, 400);
          if (head > 5000) return json({ ok: false, error: 'That labour number looks wrong.' }, 400);
          lines.push({ id: c.id, trade: String(l.trade || c.trade || '').slice(0, 40), head });
        }
        if (new Set(lines.map((x) => x.id + '|' + x.trade)).size !== lines.length) return json({ ok: false, error: 'A contractor is listed twice.' }, 400);
      }
      const labourTotal = lines.length ? lines.reduce((t, x) => t + x.head, 0) : (Number(labour_count) || 0);
      const uuid = client_uuid || makeId(22);
      // One batch: the report, its labour lines and the audit row go in together or not at all.
      const res = await env.DB.batch([
        env.DB.prepare(`INSERT INTO site_dprs (project_id, report_date, wing, work_summary, labour_count, weather, materials_used, issues, safety_incident, created_by, client_uuid, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(project_id, report_date, wing || '', work_summary, labourTotal, weather || '', materials_used || '', issues || '', safety_incident || '', user.user_id, uuid, now),
        ...lines.map((l) => env.DB.prepare('INSERT INTO site_dpr_labour (dpr_id, contractor_id, trade, headcount, created_at) VALUES ((SELECT id FROM site_dprs WHERE client_uuid = ?), ?, ?, ?, ?)').bind(uuid, l.id, l.trade, l.head, now)),
        ...work.map((w) => env.DB.prepare('INSERT INTO site_dpr_work (dpr_id, wing, floor, activity, qty, unit) VALUES ((SELECT id FROM site_dprs WHERE client_uuid = ?), ?, ?, ?, ?, ?)').bind(uuid, w.wing, w.floor, w.activity, w.qty, w.unit)),
        env.DB.prepare('UPDATE site_dprs SET hours_lost = ?, lost_reason = ?, safety_checks = ?, incident_kind = ?, cc_override_note = ?, lat = ?, lng = ?, accuracy_m = ?, distance_m = ? WHERE client_uuid = ?').bind(hoursLost, lostReason, safety, incident, dprCcNote, gLat, gLng, gAcc, gDist, uuid),
        ...(incident && incident !== 'none' ? [env.DB.prepare(`INSERT INTO notifications (user_id, title, body, link, created_at) SELECT id, ?, ?, 'site', ? FROM users WHERE role IN ('owner', 'pm') AND active = 1 AND deleted_at IS NULL
          ORDER BY role = 'owner' DESC, id IN (SELECT user_id FROM project_members WHERE project_id = ?) DESC, id DESC LIMIT 20`)
          .bind(`SAFETY: ${{ near_miss: 'Near miss', injury: 'Injury', dangerous: 'Dangerous occurrence' }[incident]} on site (${report_date})`, String(safety_incident).slice(0, 300), now, Number(project_id))] : []),
        env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'create', 'site_dprs', (SELECT id FROM site_dprs WHERE client_uuid = ?), ?, ?)`).bind(user.user_id, uuid, `DPR filed for ${report_date}`, now),
      ]);
      const result = { meta: { last_row_id: res[0].meta.last_row_id } };
      return json({ ok: true, data: { id: result.meta.last_row_id, warning: gWarn, distance_m: gDist } });
    } catch (e) {
      return serverError(e, 'dpr-create');
    }
  });
});

// Headcount per contractor from the latest report of this project: pre-fills today's form.
router.get('/api/site/dprs/last-labour', async (req, env) => withAuth(req, env, 'site', 'C', async (req, env) => {
  try {
    const pid = Number(new URL(req.url).searchParams.get('project_id'));
    if (!pid || !(await visibleProjectIds(env, req.user)).includes(pid)) return json({ ok: false, error: 'Not allowed.' }, 403);
    const rows = await env.DB.prepare(`SELECT l.contractor_id, l.trade, l.headcount FROM site_dpr_labour l
      WHERE l.dpr_id = (SELECT id FROM site_dprs WHERE project_id = ? AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM site_dpr_labour x WHERE x.dpr_id = site_dprs.id) ORDER BY report_date DESC, id DESC LIMIT 1)`).bind(pid).all();
    return json({ ok: true, data: { labour: rows.results } });
  } catch (e) { return serverError(e, 'dpr-last-labour'); }
}));

// Monthly man-days by contractor and trade (checks RA bills against what the site reported). ?month=YYYY-MM&project_id=N&csv=1
router.get('/api/site/reports/labour', async (req, env) => withAuth(req, env, 'site', 'V', async (req, env) => {
  try {
    const q = new URL(req.url).searchParams;
    const month = /^\d{4}-\d{2}$/.test(q.get('month') || '') ? q.get('month') : new Date(Date.now() + 19800000).toISOString().substring(0, 7);
    const ids = await visibleProjectIds(env, req.user);
    if (!ids.length) return json({ ok: true, data: { month, rows: [] } });
    const rows = (await env.DB.prepare(`SELECT p.name AS project, l.contractor_id, l.trade, SUM(l.headcount) AS man_days, COUNT(DISTINCT d.report_date) AS days_reported
      FROM site_dpr_labour l JOIN site_dprs d ON d.id = l.dpr_id JOIN projects p ON p.id = d.project_id
      WHERE d.deleted_at IS NULL AND d.report_date >= ? AND d.report_date < date(?, '+1 month') AND d.project_id IN (${ids.map(() => '?').join(',')})
      GROUP BY d.project_id, l.contractor_id, l.trade ORDER BY p.name, man_days DESC LIMIT 300`).bind(month + '-01', month + '-01', ...ids).all()).results;
    const names = await contractorNames(env, rows.map((r) => r.contractor_id));
    for (const r of rows) r.contractor = (names[r.contractor_id] || {}).name || 'Unknown';
    if (q.get('csv')) return csvResponse(`labour-${month}.csv`, ['Project', 'Contractor', 'Trade', 'Man-days', 'Days reported'], rows.map((r) => [r.project, r.contractor, r.trade || '', r.man_days, r.days_reported]));
    return json({ ok: true, data: { month, rows } });
  } catch (e) { return serverError(e, 'rep-labour'); }
}));

router.get('/api/site/snags', async (req, env) => {
  return withAuth(req, env, 'site', 'V', async (req, env) => {
    try {
      const user = req.user;
      const ids = await visibleProjectIds(env, user);
      if (ids.length === 0) return json({ ok: true, data: { snags: [] } });
      const sql = `SELECT * FROM site_snags WHERE deleted_at IS NULL AND project_id IN (${ids.map(() => '?').join(',')}) ORDER BY created_at DESC`;
      const rows = await query(env.DB, sql, ids);
      return json({ ok: true, data: { snags: rows.results } });
    } catch (e) {
      return serverError(e, 'snag-list');
    }
  });
});

router.post('/api/site/snags', async (req, env) => {
  return withAuth(req, env, 'site', 'C', async (req, env) => {
    try {
      const user = req.user;
      const body = await req.json();
      const { project_id, wing, location, title, severity, assigned_to, due_date, client_uuid } = body;
      const unitId = body.unit_id ? Number(body.unit_id) : null;
      if (!project_id || !title) {
        return json({ ok: false, error: 'Project and title are required.' }, 400);
      }
      const ids = await visibleProjectIds(env, user);
      if (!ids.includes(Number(project_id))) {
        return json({ ok: false, error: 'Not allowed.' }, 403);
      }
      if (unitId && !(await env.DB.prepare('SELECT 1 AS x FROM sal_inventory WHERE id = ? AND project_id = ?').bind(unitId, Number(project_id)).first())) return json({ ok: false, error: 'That flat is not in this project.' }, 400);
      const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
      if (client_uuid) {
        const dup = await env.DB.prepare('SELECT id FROM site_snags WHERE client_uuid = ?').bind(client_uuid).first();
        if (dup) return json({ ok: true, data: { id: dup.id, duplicate: true } });
      }
      const result = await env.DB.prepare(`INSERT INTO site_snags (project_id, wing, location, title, severity, assigned_to, due_date, created_by, client_uuid, created_at, unit_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(project_id, wing || '', location || '', title, severity || 'medium', assigned_to || null, due_date || null, user.user_id, client_uuid || makeId(22), now, unitId).run();
      await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, 'site_snags', ?, ?, ?)`).bind(user.user_id, 'create', result.meta.last_row_id, `Snag created: ${title}`, now).run();
      return json({ ok: true, data: { id: result.meta.last_row_id } });
    } catch (e) {
      return serverError(e, 'snag-create');
    }
  });
});

// ---------- Procurement routes ----------
router.get('/api/procurement/vendors', async (req, env) => {
  return withAuth(req, env, 'procurement', 'V', async (req, env) => {
    try {
      const rows = await env.DB.prepare('SELECT * FROM pro_vendors WHERE deleted_at IS NULL ORDER BY name').all();
      // PAN is stored encrypted; the list only says whether one is on file (and its last 4 characters for accounts/owner).
      for (const v of rows.results) {
        const has = !!v.pan; let masked = '';
        if (has && ['owner', 'accounts'].includes(req.user.role)) { try { const p = v.pan.startsWith('enc:') ? await decryptSetting(env, v.pan.slice(4)) : v.pan; masked = '••••' + p.slice(-4); } catch (e) { masked = '••••'; } }
        v.has_pan = has; v.pan_masked = masked; delete v.pan;
      }
      return json({ ok: true, data: { vendors: rows.results } });
    } catch (e) {
      return serverError(e, 'vendors');
    }
  });
});

router.post('/api/procurement/vendors', async (req, env) => {
  return withAuth(req, env, 'procurement', 'C', async (req, env) => {
    try {
      const user = req.user;
      const body = await req.json();
      const { name, category, contact_person, phone, email, gstin, address, rating, notes } = body;
      if (!name) return json({ ok: false, error: 'Vendor name is required.' }, 400);
      if (body.pan && !/^[A-Za-z]{5}\d{4}[A-Za-z]$/.test(String(body.pan).trim())) return json({ ok: false, error: 'PAN looks wrong (format ABCDE1234F).' }, 400);
      const gstinClean = String(gstin || '').trim().toUpperCase();
      const gstinErr = gstinProblem(gstinClean);
      if (gstinErr) return json({ ok: false, error: gstinErr }, 400);
      const dup = await findPartyMatch(env, { gstin: gstinClean, pan: body.pan, phone, name });
      const panEnc = body.pan ? 'enc:' + (await encryptSetting(env, String(body.pan).trim().toUpperCase())) : null;
      const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
      const agreementNo = String(body.agreement_no || '').trim().slice(0, 80) || null;
      const agreementTill = String(body.agreement_valid_till || '').trim().slice(0, 10) || null;
      if (agreementTill && !/^\d{4}-\d{2}-\d{2}$/.test(agreementTill)) return json({ ok: false, error: 'Enter the agreement valid till date as YYYY-MM-DD.' }, 400);
      const result = await env.DB.prepare(`INSERT INTO pro_vendors (name, category, contact_person, phone, email, gstin, pan, address, rating, notes, created_at, agreement_no, agreement_valid_till) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(name, category || '', contact_person || '', phone || '', email || '', gstinClean, panEnc, address || '', rating || 0, notes || '', now, agreementNo, agreementTill).run();
      const party = await ensureParty(env, { table: 'vendor', id: result.meta.last_row_id, name, gstin: gstinClean, pan: body.pan, phone, now });
      await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, 'pro_vendors', ?, ?, ?)`).bind(user.user_id, 'create', result.meta.last_row_id, `Created vendor "${name}"`, now).run();
      const warning = dup
        ? (dup.matched_on === 'gstin' || dup.matched_on === 'pan'
          ? `This ${dup.matched_on === 'pan' ? 'PAN' : 'GSTIN'} is already on "${dup.name}". The new record has been linked to that party.`
          : `Another party already uses this ${dup.matched_on === 'phone' ? 'phone number' : 'name'}: ${dup.name}. Check Parties if this is the same firm.`)
        : null;
      return json({ ok: true, data: { id: result.meta.last_row_id, party_id: party.id, warning } });
    } catch (e) {
      return serverError(e, 'vendor-create');
    }
  });
});

router.get('/api/procurement/rfqs', async (req, env) => {
  return withAuth(req, env, 'procurement', 'V', async (req, env) => {
    try {
      const user = req.user;
      const ids = await visibleProjectIds(env, user);
      let sql = `SELECT r.*,
        (SELECT COUNT(DISTINCT q.vendor_id) FROM pro_quotes q WHERE q.rfq_id = r.id AND q.deleted_at IS NULL) AS quote_count,
        (SELECT v.name FROM pro_quotes q JOIN pro_vendors v ON v.id = q.vendor_id WHERE q.rfq_id = r.id AND q.selected = 1 AND q.deleted_at IS NULL LIMIT 1) AS selected_vendor
        FROM pro_rfqs r WHERE r.deleted_at IS NULL`;
      const params = [];
      if (ids.length > 0) {
        sql += ' AND r.project_id IN (' + ids.map(() => '?').join(',') + ')';
        params.push(...ids);
      } else {
        return json({ ok: true, data: { rfqs: [] } });
      }
      sql += ' ORDER BY r.created_at DESC';
      const rows = await query(env.DB, sql, params);
      return json({ ok: true, data: { rfqs: rows.results } });
    } catch (e) {
      return serverError(e, 'rfq-list');
    }
  });
});

router.post('/api/procurement/rfqs', async (req, env) => {
  return withAuth(req, env, 'procurement', 'C', async (req, env) => {
    try {
      const user = req.user;
      const body = await req.json();
      const { project_id, title, material, qty, unit, needed_by } = body;
      if (!title) return json({ ok: false, error: 'RFQ title is required.' }, 400);
      const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
      const result = await env.DB.prepare(`INSERT INTO pro_rfqs (project_id, title, material, qty, unit, needed_by, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).bind(project_id || null, title, material || '', qty || 0, unit || '', needed_by || null, user.user_id, now).run();
      return json({ ok: true, data: { id: result.meta.last_row_id } });
    } catch (e) {
      return serverError(e, 'rfq-create');
    }
  });
});

router.get('/api/procurement/pos', async (req, env) => {
  return withAuth(req, env, 'procurement', 'V', async (req, env) => {
    try {
      const user = req.user;
      const ids = await visibleProjectIds(env, user);
      if (ids.length === 0) return json({ ok: true, data: { pos: [] } });
      const sql = `SELECT p.*, v.name AS vendor_name,
        (SELECT COUNT(DISTINCT q.vendor_id) FROM pro_quotes q WHERE q.rfq_id = p.rfq_id AND q.deleted_at IS NULL) AS quote_count,
        (SELECT q.vendor_id FROM pro_quotes q WHERE q.rfq_id = p.rfq_id AND q.selected = 1 AND q.deleted_at IS NULL LIMIT 1) AS selected_quote_vendor_id,
        (SELECT qv.name FROM pro_quotes q JOIN pro_vendors qv ON qv.id = q.vendor_id WHERE q.rfq_id = p.rfq_id AND q.selected = 1 AND q.deleted_at IS NULL LIMIT 1) AS selected_quote_vendor
        FROM pro_pos p JOIN pro_vendors v ON v.id = p.vendor_id
        WHERE p.deleted_at IS NULL AND p.project_id IN (${ids.map(() => '?').join(',')}) ORDER BY p.created_at DESC`;
      const rows = await query(env.DB, sql, ids);
      return json({ ok: true, data: { pos: rows.results, quote_control: await quoteRules(env) } });
    } catch (e) {
      return serverError(e, 'po-list');
    }
  });
});

router.post('/api/procurement/pos', async (req, env) => {
  return withAuth(req, env, 'procurement', 'C', async (req, env) => {
    try {
      const user = req.user;
      const body = await req.json();
      const { project_id, vendor_id, rfq_id, gst_bp, terms } = body;
      const items = Array.isArray(body.items) ? body.items.filter((i) => i && i.description) : [];
      let amount_paise = Math.round(Number(body.amount_paise) || 0);
      if (items.length) amount_paise = items.reduce((t, i) => t + Math.round((Number(i.qty) || 0) * (Number(i.rate_paise) || 0)), 0);
      if (!project_id || !vendor_id || !(amount_paise > 0)) {
        return json({ ok: false, error: 'Project, vendor, and amount are required.' }, 400);
      }
      const ids = await visibleProjectIds(env, user);
      if (!ids.includes(Number(project_id))) {
        return json({ ok: false, error: 'Not allowed.' }, 403);
      }
      const headId = body.budget_head_id ? Number(body.budget_head_id) : null;
      if (headId && !(await headBelongsToProject(env, headId, Number(project_id)))) return json({ ok: false, error: 'That budget head belongs to a different project.' }, 400);
      const stockId = body.stock_item_id ? Number(body.stock_item_id) : null;
      if (stockId && !(await stockItemExists(env, stockId))) return json({ ok: false, error: 'That stock item does not exist.' }, 400);
      const gstBp = gst_bp !== undefined ? Number(gst_bp) : 1800;
      { const pre = poTermsStatement(env, { id: 0, gst_bp: gstBp }, amount_paise, body); if (pre.error) return json({ ok: false, error: pre.error }, 400); }
      for (const boq of new Set(items.map((i) => Number(i.boq_item_id)).filter(Boolean))) if (!(await boqItemInProject(env, boq, Number(project_id)))) return json({ ok: false, error: 'A BOQ item is not in this project.' }, 400);
      const gst_paise = Math.round(amount_paise * gstBp / 10000);
      const total_paise = amount_paise + gst_paise;
      const status = 'draft';
      const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
      // Next PO number in one statement, so two people pressing Save together never get the same number
      const nextSeq = Number((await env.DB.prepare('INSERT INTO counters (key, value) VALUES (?, 1) ON CONFLICT(key) DO UPDATE SET value = value + 1 RETURNING value').bind(`po:${project_id}`).first()).value);
      const proj = await env.DB.prepare('SELECT code FROM projects WHERE id = ?').bind(project_id).first();
      const poNo = `PO-${proj ? proj.code : project_id}-${String(nextSeq).padStart(4, '0')}`;
      const result = await env.DB.prepare(`INSERT INTO pro_pos (project_id, vendor_id, rfq_id, po_no, po_seq, amount_paise, gst_bp, gst_paise, total_paise, terms, status, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(project_id, vendor_id, rfq_id || null, poNo, nextSeq, amount_paise, gstBp, gst_paise, total_paise, terms || '', status, user.user_id, now).run();
      if (items.length) {   // every line in one statement: saved whole or not at all, however long the order is
        const lines = items.map((it) => {
          const qty = Number(it.qty) || 0; const rate = Math.round(Number(it.rate_paise) || 0);
          return [String(it.description), qty, String(it.unit || ''), rate, Math.round(qty * rate), headId, Number(it.stock_item_id) || stockId, String(it.hsn || '').trim().slice(0, 12) || null, Number(it.boq_item_id) || null];
        });
        await env.DB.prepare(`INSERT INTO pro_po_items (po_id, description, qty, unit, rate_paise, amount_paise, budget_head_id, stock_item_id, hsn, boq_item_id)
          SELECT ?1, value ->> 0, value ->> 1, value ->> 2, value ->> 3, value ->> 4, value ->> 5, value ->> 6, value ->> 7, value ->> 8 FROM json_each(?2) ORDER BY key`).bind(result.meta.last_row_id, JSON.stringify(lines)).run();
      }
      if (['material_category', 'transport_paise', 'loading_paise', 'packing_paise', 'insurance_paise', 'other_charges_paise', 'delivery_date', 'payment_terms', 'category_details', 'price_basis'].some((k) => body[k] !== undefined && body[k] !== '')) {
        const fresh = await env.DB.prepare('SELECT * FROM pro_pos WHERE id = ?').bind(result.meta.last_row_id).first();
        const t = poTermsStatement(env, fresh, amount_paise, body);
        if (!t.error) await t.stmt.run();
      }
      await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, 'pro_pos', ?, ?, ?)`).bind(user.user_id, 'create', result.meta.last_row_id, `Created PO ${poNo}`, now).run();
      return json({ ok: true, data: { id: result.meta.last_row_id, po_no: poNo } });
    } catch (e) {
      return serverError(e, 'po-create');
    }
  });
});

// ---------- Sales CRM routes ----------
router.get('/api/sales/leads', async (req, env) => {
  return withAuth(req, env, 'sales', 'V', async (req, env) => {
    try {
      const user = req.user;
      const seeAll = user.role === 'owner' || user.role === 'pm' || (await getSetting(env, 'sales.share_all_leads')) === 'on';
      const scope = user.scopeProject ? ' AND project_id = ' + Number(user.scopeProject) : '';
      const rows = seeAll
        ? await env.DB.prepare(`SELECT * FROM sal_leads WHERE deleted_at IS NULL${scope} ORDER BY created_at DESC LIMIT 300`).all()
        : await env.DB.prepare(`SELECT * FROM sal_leads WHERE deleted_at IS NULL${scope} AND assigned_to = ? ORDER BY created_at DESC LIMIT 300`).bind(user.user_id).all();
      return json({ ok: true, data: { leads: rows.results } });
    } catch (e) {
      return serverError(e, 'lead-list');
    }
  });
});

router.get('/api/sales/inventory', async (req, env) => {
  return withAuth(req, env, 'sales', 'V', async (req, env) => {
    try {
      const user = req.user;
      const projectId = new URL(req.url).searchParams.get('project_id');
      if (!projectId) return json({ ok: false, error: 'project_id required.' }, 400);
      const ids = await visibleProjectIds(env, user);
      if (!ids.includes(Number(projectId))) {
        return json({ ok: false, error: 'Not allowed.' }, 403);
      }
      const rows = await env.DB.prepare('SELECT *, (SELECT price_all_inclusive FROM projects WHERE id = sal_inventory.project_id) AS all_inclusive FROM sal_inventory WHERE project_id = ? AND deleted_at IS NULL ORDER BY wing, floor, unit_no').bind(projectId).all();
      return json({ ok: true, data: { inventory: rows.results } });
    } catch (e) {
      return serverError(e, 'inventory');
    }
  });
});

// ---------- Approvals: Mumbai template (Appendix A) ----------
const MUMBAI_TEMPLATE = [
  ['Property card / title search / search report', 'Advocate / Revenue', 'compliance', null, 0, 'Property card, 7/12 or CTS extract, title search report'],
  ['DP remark & zoning check (reservation, road line)', 'MCGM', 'approval', null, 0, 'DP remarks application receipt, zone certificate'],
  ['Architect & consultants appointed (LOA)', 'Internal', 'compliance', null, 0, 'Signed letters of appointment'],
  ['Site survey & layout plan', 'Licensed surveyor', 'compliance', null, 0, 'Survey plan, boundary demarcation'],
  ['Society consent & DA/development agreement registration', 'Society / Advocate', 'compliance', null, 1, 'Society resolution, registered DA'],
  ["Existing tenants' transit-rent & bank guarantee arrangements", 'Internal / Bank', 'compliance', 30, 1, 'Permanent alternate accommodation agreements, BG copies'],
  ['Provisional CFO / Fire NOC (Chief Fire Officer)', 'Chief Fire Officer, Mumbai Fire Brigade (MCGM)', 'noc', 30, 0, 'Fire layout drawings, CFO application receipt'],
  ['Concessions (premium / fungible FSI, open space deficiency — confirm items with your architect)', 'MCGM', 'approval', 30, 0, 'Concession drawings, premium challans'],
  ['IOD application (BMC building-proposal system / AutoDCR — confirm current portal with your architect)', 'MCGM', 'approval', null, 0, 'AutoDCR submission receipt, approved plan, title documents'],
  ['Aviation / height NOC (AAI colour coding)', 'Airports Authority of India', 'noc', 30, 0, 'Colour-coded zoning map, NOCAS application'],
  ['Environment clearance (MoEF / SEIAA) (if built-up >= 20,000 sqm — confirm with your environment consultant)', 'SEIAA / MoEFCC', 'noc', 45, 0, 'EC application, consultant report'],
  ['Tree authority NOC (tree cutting / transplantation permission)', 'MCGM Tree Authority', 'noc', 30, 0, 'Tree survey, application receipt'],
  ['Traffic NOC (if applicable)', 'Mumbai Traffic Police', 'noc', 30, 0, 'Site plan, access details'],
  ['CRZ / MCZMA clearance (if coastal plot)', 'MCZMA', 'noc', 45, 0, 'CRZ map, consultant report'],
  ['Collector / land-tenure permission (if applicable)', 'Collector', 'noc', 30, 0, 'Land tenure documents'],
  ['IOD conditions compliance (all departments)', 'MCGM', 'compliance', 15, 0, 'Compliance letters from each department'],
  ['BOCW labour cess registration & returns', 'Labour Dept', 'compliance', 30, 0, 'Registration certificate, cess receipts'],
  ["CAR / contractor's all-risk insurance", 'Insurer', 'renewal', 30, 0, 'Policy copy, premium receipt'],
  ['Commencement Certificate (CC)', 'MCGM', 'approval', 30, 0, 'IOD compliance, CC application'],
  ['MahaRERA registration (BEFORE any advertisement/sale)', 'MahaRERA', 'approval', 45, 0, 'CC, title report, CA certificate, architect certificate'],
  ['Plinth check & further CC', 'MCGM', 'approval', 15, 0, 'Plinth completion certificate by architect'],
  ['Stage-wise further CCs (superstructure)', 'MCGM', 'approval', 15, 0, 'Stage completion certificates'],
  ['RERA quarterly progress updates (confirm filing window in the current MahaRERA circular)', 'MahaRERA', 'renewal', 15, 0, 'Quarterly update form, CA statement'],
  ['70% designated-account compliance (receipts vs withdrawals)', 'Bank / CA', 'renewal', 15, 0, 'Bank statement, CA Form 3'],
  ['Fire completion NOC', 'CFO', 'noc', 30, 0, 'Fire installation completion certificate'],
  ['Lift & electrical inspector approvals', 'PWD Electrical / Lift Inspector', 'noc', 30, 0, 'Lift licence, electrical inspection report'],
  ['Building Completion Certificate (BCC)', 'MCGM', 'approval', 30, 0, 'Completion drawings, NOCs'],
  ['Occupancy Certificate (OC)', 'MCGM', 'approval', 30, 0, 'BCC, all completion NOCs'],
  ['Water/sewer connections; electricity meters', 'MCGM / electricity distributor (as applicable to your plot)', 'approval', 30, 0, 'OC, application forms'],
  ['Society formation / conveyance (as applicable)', 'Registrar / Advocate', 'compliance', 45, 0, 'Society registration documents, conveyance deed draft'],
];

// Load the Mumbai approvals checklist into a project with no approvals yet: one statement for the items (json_each), one for their usual order.
async function loadMumbaiTemplate(env, projectId, redevelopment, userId, extra = []) {
  const have = await env.DB.prepare('SELECT COUNT(*) AS n FROM apr_items WHERE project_id = ? AND deleted_at IS NULL').bind(projectId).first();
  if (Number(have.n) > 0) return { error: 'This project already has approval items. Template can only be loaded into an empty list.' };
  const rows = [...MUMBAI_TEMPLATE.filter((r) => redevelopment || !r[4]), ...extra].map((r, i) => ({ name: r[0].toUpperCase(), authority: r[1], category: r[2], stage: r[6] || (i + 1) * 10, remind: r[3] || 30,
    renew: r[2] === 'renewal' ? (r[0].startsWith('RERA quarterly') ? 3 : 12) : null, notes: r[5], gate: gateOf({ name: r[0] }) }));
  const now = nowStr();
  const pairs = Object.entries(GATE_DEPS).flatMap(([g, needs]) => needs.map((n) => [g, n]));
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO apr_items (project_id, name, authority, category, stage_order, status, reminder_days, renew_months, notes, created_at, gate_key)
      SELECT ?1, json_extract(value, '$.name'), json_extract(value, '$.authority'), json_extract(value, '$.category'), json_extract(value, '$.stage'), 'not_started', json_extract(value, '$.remind'),
        json_extract(value, '$.renew'), json_extract(value, '$.notes'), ?2, json_extract(value, '$.gate') FROM json_each(?3)`).bind(projectId, now, JSON.stringify(rows)),
    // The usual order: CC needs the IOD, plinth CC needs the CC, and so on (editable on each approval).
    env.DB.prepare(`INSERT OR IGNORE INTO apr_deps (item_id, depends_on_id, created_by, created_at) SELECT a.id, b.id, ?2, ?3 FROM apr_items a JOIN apr_items b ON b.project_id = a.project_id AND b.deleted_at IS NULL
      JOIN json_each(?4) p ON json_extract(p.value, '$[0]') = a.gate_key AND json_extract(p.value, '$[1]') = b.gate_key WHERE a.project_id = ?1 AND a.deleted_at IS NULL`).bind(projectId, userId, now, JSON.stringify(pairs)),
    env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'create', 'apr_items', ?, ?, ?)`).bind(userId, projectId, `Loaded Mumbai approvals template (${rows.length} items)`, now),
  ]);
  return { count: rows.length };
}

// Adds the four standard NOCs (Aviation, Tree, MoEF / environment, CFO) to a project that already has an approvals list, skipping any it already has.
const STANDARD_NOCS = [[/aviation|height noc|\baai\b/i, 'Aviation / height NOC'], [/\btree\b/i, 'Tree authority NOC'], [/environment|seiaa|moef/i, 'Environment clearance (MoEF / SEIAA)'], [/provisional cfo|cfo \/ fire|\bcfo\b.*provisional/i, 'Provisional CFO / Fire NOC']];
router.post('/api/approvals/add-standard-nocs', async (req, env) => {
  return withAuth(req, env, 'approvals', 'C', async (req, env) => {
    try {
      if (!['owner', 'pm'].includes(req.user.role)) return json({ ok: false, error: 'Only the Owner or PM can add approvals.' }, 403);
      const { project_id } = await req.json().catch(() => ({}));
      if (!project_id || !(await visibleProjectIds(env, req.user)).includes(Number(project_id))) return json({ ok: false, error: 'Not allowed.' }, 403);
      const existing = (await env.DB.prepare('SELECT name FROM apr_items WHERE project_id = ? AND deleted_at IS NULL').bind(Number(project_id)).all()).results.map((r) => r.name);
      const now = nowStr(); const stmts = []; const added = [];
      MUMBAI_TEMPLATE.forEach((r, i) => {
        const hit = STANDARD_NOCS.find(([re]) => re.test(r[0]));
        if (!hit || r[2] !== 'noc' || existing.some((n) => hit[0].test(n))) return;
        added.push(hit[1]);
        stmts.push(env.DB.prepare(`INSERT INTO apr_items (project_id, name, authority, category, stage_order, status, reminder_days, notes, created_at, gate_key) VALUES (?, ?, ?, 'noc', ?, 'not_started', ?, ?, ?, ?)`)
          .bind(Number(project_id), r[0].toUpperCase(), r[1], (i + 1) * 10, r[3] || 30, r[5], now, gateOf({ name: r[0] })));
      });
      if (!stmts.length) return json({ ok: true, data: { added: 0, names: [], message: 'All four standard NOCs (Aviation, Tree, MoEF and CFO) are already on this project.' } });
      stmts.push(env.DB.prepare("INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'create', 'apr_items', ?, ?, ?)").bind(req.user.user_id, Number(project_id), `Added standard NOCs: ${added.join(', ')}`, now));
      await env.DB.batch(stmts);
      return json({ ok: true, data: { added: added.length, names: added } });
    } catch (e) { return serverError(e, 'add-nocs'); }
  });
});

router.post('/api/approvals/load-template', async (req, env) => {
  return withAuth(req, env, 'approvals', 'C', async (req, env) => {
    try {
      const { project_id, redevelopment } = await req.json();
      const ids = await visibleProjectIds(env, req.user);
      if (!project_id || !ids.includes(Number(project_id))) return json({ ok: false, error: 'Not allowed.' }, 403);
      const r = await loadMumbaiTemplate(env, Number(project_id), redevelopment, req.user.user_id);
      if (r.error) return json({ ok: false, error: r.error }, 400);
      return json({ ok: true, data: { count: r.count } });
    } catch (e) {
      return serverError(e, 'apr-template');
    }
  });
});

// ---------- Drawings: issue new revision (atomic supersede) ----------
router.post('/api/drawings/:id/revisions', async (req, env) => {
  return withAuth(req, env, 'drawings', 'C', async (req, env) => {
    try {
      const drawingId = Number(req.params.id);
      const drawing = await env.DB.prepare('SELECT * FROM drw_drawings WHERE id = ? AND deleted_at IS NULL').bind(drawingId).first();
      if (!drawing) return json({ ok: false, error: 'Drawing not found.' }, 404);
      const ids = await visibleProjectIds(env, req.user);
      if (!ids.includes(drawing.project_id)) return json({ ok: false, error: 'Not allowed.' }, 403);
      const body = await req.json();
      const status = body.status === 'ifc' ? 'ifc' : 'draft';
      if (status === 'ifc' && !userCan(req.user, 'drawings', 'A')) return json({ ok: false, error: 'Only a PM or Owner can issue a drawing for construction.' }, 403);
      const last = await env.DB.prepare('SELECT rev_no FROM drw_revisions WHERE drawing_id = ? ORDER BY id DESC LIMIT 1').bind(drawingId).first();
      const n = last ? (parseInt(String(last.rev_no).replace(/\D/g, ''), 10) || 0) + 1 : 0;
      const revNo = 'R' + n;
      const now = nowStr();
      const docId = Number(body.document_id) || null;
      if (docId && !(await env.DB.prepare('SELECT 1 AS x FROM documents WHERE id = ? AND deleted_at IS NULL AND project_id = ?').bind(docId, drawing.project_id).first())) return json({ ok: false, error: 'That file was not found in this project.' }, 400);
      const stmts = [];
      if (status === 'ifc') stmts.push(env.DB.prepare("UPDATE drw_revisions SET status = 'superseded' WHERE drawing_id = ? AND status = 'ifc'").bind(drawingId));
      stmts.push(env.DB.prepare('INSERT INTO drw_revisions (drawing_id, rev_no, status, issued_on, received_from, note, document_id, issued_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(drawingId, revNo, status, status === 'ifc' ? (body.issued_on || now.substring(0, 10)) : null, body.received_from || '', body.note || '', docId, req.user.user_id, now));
      if (docId) stmts.push(env.DB.prepare("UPDATE documents SET entity = 'drw_revisions', entity_id = (SELECT id FROM drw_revisions WHERE drawing_id = ? AND rev_no = ?), category = 'drawing' WHERE id = ?").bind(drawingId, revNo, docId));
      stmts.push(env.DB.prepare('UPDATE drw_drawings SET waiting_consultant = 0 WHERE id = ?').bind(drawingId));
      await env.DB.batch(stmts);
      await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'create', 'drw_revisions', ?, ?, ?)`).bind(req.user.user_id, drawingId, `${drawing.code} ${revNo} issued as ${status === 'ifc' ? 'Issued For Construction' : 'Draft'}`, now).run();
      if (status === 'ifc') {
        // one statement however many people there are: every PM, and the site engineers assigned to this project
        await env.DB.prepare(`INSERT INTO notifications (user_id, title, body, link, created_at)
          SELECT u.id, ?1, ?2, 'drawings', ?3 FROM users u WHERE u.active = 1 AND u.deleted_at IS NULL AND u.id != ?4
            AND (u.role = 'pm' OR (u.role = 'site' AND EXISTS (SELECT 1 FROM project_members m WHERE m.user_id = u.id AND m.project_id = ?5 AND m.removed_at IS NULL)))`)
          .bind(`New drawing: ${drawing.code} ${revNo}`, `${drawing.title} is now Issued For Construction. Older revisions are superseded.`, now, req.user.user_id, drawing.project_id).run();
        // Work-order items and pour cards built from this drawing need a check against the new revision.
        const linked = await woItemsForDrawing(env, drawingId);
        const pours = (await env.DB.prepare("SELECT COUNT(*) AS n FROM qa_pours WHERE drawing_id = ? AND deleted_at IS NULL AND status IN ('requested', 'approved')").bind(drawingId).first()).n;
        if (linked.length || pours) {
          await env.DB.prepare(`INSERT INTO notifications (user_id, title, body, link, created_at) SELECT id, ?, ?, 'contractors', ? FROM users WHERE role IN ('owner', 'pm', 'purchase') AND active = 1 AND deleted_at IS NULL
            ORDER BY role = 'owner' DESC, id IN (SELECT user_id FROM project_members WHERE project_id = ?) DESC, id DESC LIMIT 20`)
            .bind(`Check quantities: ${drawing.code} ${revNo}`, `${linked.length ? `Work orders built from this drawing: ${[...new Set(linked.map((l) => l.wo_no))].join(', ')} (${linked.length} item(s)). Check quantities and raise variations if needed. ` : ''}${pours ? `${pours} pour card(s) were made on the old revision and cannot be approved until re-made.` : ''}`.slice(0, 400), now, drawing.project_id).run();
        }
      }
      return json({ ok: true, data: { rev_no: revNo } });
    } catch (e) {
      return serverError(e, 'drw-issue');
    }
  });
});

// ---------- Drawings: attach the sheet to a revision that has no file yet ----------
router.post('/api/drawings/revisions/:id/file', async (req, env) => withAuth(req, env, 'drawings', 'C', async (req, env) => {
  try {
    const r = await env.DB.prepare('SELECT r.*, d.project_id, d.code FROM drw_revisions r JOIN drw_drawings d ON d.id = r.drawing_id WHERE r.id = ? AND d.deleted_at IS NULL').bind(Number(req.params.id)).first();
    if (!r || !(await visibleProjectIds(env, req.user)).includes(r.project_id)) return json({ ok: false, error: 'Revision not found.' }, 404);
    if (r.document_id) return json({ ok: false, error: 'This revision already has its file. Issue a new revision for a changed drawing.' }, 409);
    const b = await req.json(); const docId = Number(b.document_id) || 0;
    if (!docId || !(await env.DB.prepare('SELECT 1 AS x FROM documents WHERE id = ? AND deleted_at IS NULL AND project_id = ?').bind(docId, r.project_id).first())) return json({ ok: false, error: 'Upload the drawing file first.' }, 400);
    const res = await env.DB.batch([
      env.DB.prepare('UPDATE drw_revisions SET document_id = ? WHERE id = ? AND document_id IS NULL').bind(docId, r.id),
      env.DB.prepare("UPDATE documents SET entity = 'drw_revisions', entity_id = ?, category = 'drawing' WHERE id = ? AND changes() > 0").bind(r.id, docId),
      env.DB.prepare("INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'file', 'drw_revisions', ?, ?, ?)").bind(req.user.user_id, r.id, `${r.code} ${r.rev_no}: drawing file attached`, nowStr()),
    ]);
    if (!res[0].meta.changes) return json({ ok: false, error: 'This revision already has its file.' }, 409);
    return json({ ok: true });
  } catch (e) { return serverError(e, 'drw-file'); }
}));

// ---------- Site: create milestone ----------
router.post('/api/site/milestones', async (req, env) => {
  return withAuth(req, env, 'site', 'C', async (req, env) => {
    try {
      const b = await req.json();
      const ids = await visibleProjectIds(env, req.user);
      if (!b.project_id || !b.name || !ids.includes(Number(b.project_id))) return json({ ok: false, error: 'Project and name are required.' }, 400);
      const floor = b.floor === '' || b.floor == null ? null : Math.round(Number(b.floor));
      if (floor != null && !(floor >= -5 && floor <= 200)) return json({ ok: false, error: 'Check the floor number.' }, 400);
      const r = await env.DB.prepare('INSERT INTO site_milestones (project_id, wing, name, milestone_key, planned_date, sort_order, created_at, assigned_to, floor, all_wings) VALUES (?, ?, ?, ?, ?, ?, ?, (SELECT id FROM users WHERE id = ? AND active = 1), ?, ?)')
        .bind(Number(b.project_id), b.wing || null, b.name, b.milestone_key || null, b.planned_date || null, b.sort_order || 100, nowStr(), Number(b.assigned_to) || 0, floor, b.all_wings ? 1 : 0).run();
      return json({ ok: true, data: { id: r.meta.last_row_id } });
    } catch (e) {
      return json({ ok: false, error: /UNIQUE/.test(e.message) ? 'That milestone key already exists for this wing.' : 'ms-create: ' + e.message }, /UNIQUE/.test(e.message) ? 400 : 500);
    }
  });
});

// ---------- Procurement: maker-checker PO approval ----------
// Quote control (Phase 2B): a PO at or above the threshold needs quotes from at least
// pro.min_quotes different suppliers and a chosen quote, or a written single-source reason
// from the PM/Owner. Both settings are editable on the Settings screen.
async function quoteRules(env) {
  const tv = await getSetting(env, 'pro.quote_min_paise');
  const mv = await getSetting(env, 'pro.min_quotes');
  const threshold = tv === null || tv === undefined || tv === '' ? 10000000 : Math.max(0, Math.round(Number(tv) || 0));
  const minQuotes = mv === null || mv === undefined || mv === '' ? 3 : Math.max(0, Math.round(Number(mv) || 0));
  return { threshold_paise: threshold, min_quotes: minQuotes };
}

async function quoteGate(env, po) {
  const rules = await quoteRules(env);
  const required = Number(po.total_paise) >= rules.threshold_paise;
  if (!required) return { ...rules, required: false, ok: true, quote_count: 0, selected: false, selected_vendor_id: null };
  let quote_count = 0, selected_vendor_id = null;
  if (po.rfq_id) {
    const q = await env.DB.prepare(`SELECT COUNT(DISTINCT vendor_id) AS n,
      MAX(CASE WHEN selected = 1 THEN vendor_id END) AS selected_vendor_id
      FROM pro_quotes WHERE rfq_id = ? AND deleted_at IS NULL`).bind(po.rfq_id).first();
    quote_count = q ? Number(q.n) || 0 : 0;
    selected_vendor_id = q && q.selected_vendor_id != null ? Number(q.selected_vendor_id) : null;
  }
  const exception = String(po.quote_exception_reason || '').trim();
  const selected = selected_vendor_id === Number(po.vendor_id);
  return { ...rules, required: true, quote_count, selected, selected_vendor_id, exception, ok: (quote_count >= rules.min_quotes && selected) || exception.length >= 10 };
}

router.post('/api/procurement/pos/:id/submit', async (req, env) => {
  return withAuth(req, env, 'procurement', 'E', async (req, env) => {
    const po = await env.DB.prepare('SELECT * FROM pro_pos WHERE id = ? AND deleted_at IS NULL').bind(Number(req.params.id)).first();
    if (!po) return json({ ok: false, error: 'PO not found.' }, 404);
    if (!(await visibleProjectIds(env, req.user)).includes(po.project_id)) return json({ ok: false, error: 'Not allowed.' }, 403);
    if (po.status !== 'draft') return json({ ok: false, error: 'Only a draft PO can be sent for approval.' }, 400);
    const gate = await quoteGate(env, po);
    if (!gate.ok) {
      const amount = (Number(po.total_paise) / 100).toLocaleString('en-IN');
      const floor = (gate.threshold_paise / 100).toLocaleString('en-IN');
      return json({ ok: false, code: 'quote_control', quote_count: gate.quote_count, min_quotes: gate.min_quotes, threshold_paise: gate.threshold_paise, selected: gate.selected,
        error: `This PO is ₹${amount}. At or above ₹${floor} it needs at least ${gate.min_quotes} quotes from different suppliers and a chosen quote. Add the quotes, or ask the PM or Owner to record why only one supplier was used.` }, 409);
    }
    await env.DB.prepare("UPDATE pro_pos SET status = 'pending_approval', quote_count_at_submit = ? WHERE id = ?").bind(gate.quote_count, po.id).run();
    const limit = Number(await getSetting(env, 'po.pm_approval_limit_paise')) || 500000;
    const roles = po.total_paise > limit ? "('owner')" : "('owner', 'pm')";
    // One statement however many approvers there are (the free plan allows about 50 statements per request).
    await env.DB.prepare(`INSERT INTO notifications (user_id, title, body, link, created_at) SELECT id, ?, ?, ?, ? FROM users WHERE active = 1 AND deleted_at IS NULL AND role IN ${roles} AND id != ? LIMIT 50`)
      .bind(`PO ${po.po_no} needs approval`, `Total ₹${(po.total_paise / 100).toLocaleString('en-IN')}`, `approve/po/${po.id}`, nowStr(), req.user.user_id).run();
    return json({ ok: true });
  });
});

// The PM or Owner records why only one supplier could be used. The reason stays on the PO
// and is written to the audit log before the PO can be sent for approval.
router.post('/api/procurement/pos/:id/single-source', async (req, env) => {
  return withAuth(req, env, 'procurement', 'E', async (req, env) => {
    const po = await env.DB.prepare('SELECT * FROM pro_pos WHERE id = ? AND deleted_at IS NULL').bind(Number(req.params.id)).first();
    if (!po) return json({ ok: false, error: 'PO not found.' }, 404);
    if (!(await visibleProjectIds(env, req.user)).includes(po.project_id)) return json({ ok: false, error: 'Not allowed.' }, 403);
    if (po.status !== 'draft') return json({ ok: false, error: 'Only a draft PO can carry a single-source reason.' }, 400);
    if (!userCan(req.user, 'procurement', 'A')) return json({ ok: false, error: 'Only the PM or Owner can allow a single-source purchase.' }, 403);
    const rules = await quoteRules(env);
    if (Number(po.total_paise) < rules.threshold_paise) return json({ ok: false, error: `This PO is below ₹${(rules.threshold_paise / 100).toLocaleString('en-IN')}, so no single-source reason is needed.` }, 400);
    const b = await req.json();
    const reason = String(b.reason || '').trim().slice(0, 500);
    if (reason.length < 10) return json({ ok: false, error: 'Write why only one supplier could be used (at least 10 characters).' }, 400);
    const now = nowStr();
    await env.DB.batch([
      env.DB.prepare('UPDATE pro_pos SET quote_exception_reason = ?, quote_exception_by = ?, quote_exception_at = ? WHERE id = ?').bind(reason, req.user.user_id, now, po.id),
      env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'single_source', 'pro_pos', ?, ?, ?)`).bind(req.user.user_id, po.id, `${req.user.name} allowed a single-source purchase on ${po.po_no}: ${reason}`, now),
    ]);
    return json({ ok: true, data: { reason } });
  });
});

async function decidePo(req, env, decision) {
  const po = await env.DB.prepare('SELECT * FROM pro_pos WHERE id = ? AND deleted_at IS NULL').bind(Number(req.params.id)).first();
  if (!po) return json({ ok: false, error: 'PO not found.' }, 404);
  if (!(await visibleProjectIds(env, req.user)).includes(po.project_id)) return json({ ok: false, error: 'Not allowed.' }, 403);
  if (po.status !== 'pending_approval') return json({ ok: false, error: 'This PO is not waiting for approval.' }, 400);
  if (po.created_by === req.user.user_id && req.user.role !== 'owner') return json({ ok: false, error: 'You cannot approve a PO you created.' }, 403);
  const limit = Number(await getSetting(env, 'po.pm_approval_limit_paise')) || 500000;
  if (req.user.role !== 'owner' && po.total_paise > limit) {
    return json({ ok: false, error: `This PO is above your approval limit (₹${(limit / 100).toLocaleString('en-IN')}). The Owner must approve it.` }, 403);
  }
  const now = nowStr();
  const status = decision === 'approve' ? 'approved' : 'rejected';
  await env.DB.prepare('UPDATE pro_pos SET status = ?, approved_by = ?, approved_at = ? WHERE id = ?').bind(status, req.user.user_id, now, po.id).run();
  await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, 'pro_pos', ?, ?, ?)`).bind(req.user.user_id, decision, po.id, `${req.user.name} ${status} ${po.po_no} (₹${(po.total_paise / 100).toLocaleString('en-IN')})${po.created_by === req.user.user_id ? ' (approved by Owner as maker)' : ''}`, now).run();
  const warnings = decision === 'approve' ? await checkHeadOver(env, getSetting, nowStr, po.project_id, await headsOnPo(env, po.id)) : [];
  return json({ ok: true, data: { status, warnings } });
}
router.post('/api/procurement/pos/:id/approve', (req, env) => withAuth(req, env, 'procurement', 'A', (req, env) => decidePo(req, env, 'approve')));
router.post('/api/procurement/pos/:id/reject', (req, env) => withAuth(req, env, 'procurement', 'A', (req, env) => decidePo(req, env, 'reject')));

// ---------- Sales: inventory, payment plan, bookings, receipts ----------
router.get('/api/sales/plan-stages', async (req, env) => {
  return withAuth(req, env, 'sales', 'V', async (req, env) => {
    const pid = Number(new URL(req.url).searchParams.get('project_id'));
    if (!(await visibleProjectIds(env, req.user)).includes(pid)) return json({ ok: false, error: 'Not allowed.' }, 403);
    const rows = await env.DB.prepare('SELECT * FROM sal_plan_stages WHERE project_id = ? AND retired = 0 ORDER BY sort_order, id').bind(pid).all();
    return json({ ok: true, data: { stages: rows.results } });
  });
});

router.get('/api/sales/bookings', async (req, env) => {
  return withAuth(req, env, 'sales', 'V', async (req, env) => {
    const ids = await visibleProjectIds(env, req.user);
    if (!ids.length) return json({ ok: true, data: { bookings: [] } });
    const rows = await env.DB.prepare(`SELECT b.*, i.unit_no, i.wing, (SELECT COALESCE(SUM(amount_paise + tds_paise), 0) FROM sal_receipts r WHERE r.booking_id = b.id AND r.reversed_at IS NULL AND r.kind = 'principal') AS collected_paise
      FROM sal_bookings b JOIN sal_inventory i ON i.id = b.unit_id WHERE b.deleted_at IS NULL AND b.project_id IN (${ids.map(() => '?').join(',')}) ORDER BY b.id DESC LIMIT 200`).bind(...ids).all();
    for (const r of rows.results) r.pan = await maskPan(env, r.pan);
    return json({ ok: true, data: { bookings: rows.results } });
  });
});

router.get('/api/sales/bookings/:id', async (req, env) => {
  return withAuth(req, env, 'sales', 'V', async (req, env) => {
    const b = await env.DB.prepare('SELECT b.*, i.unit_no, i.wing FROM sal_bookings b JOIN sal_inventory i ON i.id = b.unit_id WHERE b.id = ? AND b.deleted_at IS NULL').bind(Number(req.params.id)).first();
    if (!b) return json({ ok: false, error: 'Booking not found.' }, 404);
    if (!(await visibleProjectIds(env, req.user)).includes(b.project_id)) return json({ ok: false, error: 'Not allowed.' }, 403);
    const demands = await env.DB.prepare('SELECT * FROM sal_demands WHERE booking_id = ? ORDER BY id').bind(b.id).all();
    const receipts = await env.DB.prepare('SELECT * FROM sal_receipts WHERE booking_id = ? ORDER BY received_on, id').bind(b.id).all();
    b.pan = await maskPan(env, b.pan);
    return json({ ok: true, data: { booking: b, demands: demands.results, receipts: receipts.results } });
  });
});

// Phase 2D: the booking file checklist. The item list lives in core/checklists.js; only ticking and
// reopening is stored on the booking, with the person and time, and each change goes to the audit log.
router.get('/api/sales/bookings/:id/file-checklist', async (req, env) => {
  return withAuth(req, env, 'sales', 'V', async (req, env) => {
    const b = await env.DB.prepare('SELECT id, project_id, file_checklist FROM sal_bookings WHERE id = ? AND deleted_at IS NULL').bind(Number(req.params.id)).first();
    if (!b) return json({ ok: false, error: 'Booking not found.' }, 404);
    if (!(await visibleProjectIds(env, req.user)).includes(b.project_id)) return json({ ok: false, error: 'Not allowed.' }, 403);
    return json({ ok: true, data: bookingFileChecklist(b.file_checklist) });
  });
});

router.post('/api/sales/bookings/:id/file-checklist', async (req, env) => {
  return withAuth(req, env, 'sales', 'E', async (req, env) => {
    const b = await env.DB.prepare('SELECT id, project_id, customer_name, file_checklist FROM sal_bookings WHERE id = ? AND deleted_at IS NULL').bind(Number(req.params.id)).first();
    if (!b) return json({ ok: false, error: 'Booking not found.' }, 404);
    if (!(await visibleProjectIds(env, req.user)).includes(b.project_id)) return json({ ok: false, error: 'Not allowed.' }, 403);
    const body = await req.json();
    const key = String(body.key || '');
    const done = !!body.done;
    const now = nowStr();
    const next = setFileChecklistItem(b.file_checklist, key, done, req.user, now);
    if (!next) return json({ ok: false, error: 'Unknown checklist item.' }, 400);
    await env.DB.prepare('UPDATE sal_bookings SET file_checklist = ? WHERE id = ?').bind(JSON.stringify(next), b.id).run();
    await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, 'sal_bookings', ?, ?, ?)`)
      .bind(req.user.user_id, done ? 'checklist_done' : 'checklist_reopen', b.id, `${done ? 'Closed' : 'Reopened'} "${fileItemLabel(key)}" on ${b.customer_name}'s booking file`, now).run();
    return json({ ok: true, data: bookingFileChecklist(JSON.stringify(next)) });
  });
});

router.get('/api/procurement/rfqs/:id/quotes', async (req, env) => {
  return withAuth(req, env, 'procurement', 'V', async (req, env) => {
    const rfq = await env.DB.prepare('SELECT * FROM pro_rfqs WHERE id = ? AND deleted_at IS NULL').bind(Number(req.params.id)).first();
    if (!rfq) return json({ ok: false, error: 'Quote request not found.' }, 404);
    if (rfq.project_id && !(await visibleProjectIds(env, req.user)).includes(rfq.project_id)) return json({ ok: false, error: 'Not allowed.' }, 403);
    const rows = await env.DB.prepare('SELECT q.*, v.name AS vendor FROM pro_quotes q JOIN pro_vendors v ON v.id = q.vendor_id WHERE q.rfq_id = ? ORDER BY q.amount_paise').bind(rfq.id).all();
    const last = rfq.title ? await env.DB.prepare(`SELECT i.rate_paise, i.unit, p.po_no FROM pro_po_items i JOIN pro_pos p ON p.id = i.po_id WHERE p.status IN ('approved','received','part_received') AND lower(i.description) LIKE lower(?) ORDER BY p.id DESC LIMIT 1`).bind('%' + String(rfq.material || rfq.title).slice(0, 40) + '%').first() : null;
    return json({ ok: true, data: { rfq, quotes: rows.results, last_paid: last } });
  });
});

router.post('/api/procurement/rfqs/:id/quotes', async (req, env) => {
  return withAuth(req, env, 'procurement', 'C', async (req, env) => {
    const rfq = await env.DB.prepare('SELECT * FROM pro_rfqs WHERE id = ? AND deleted_at IS NULL').bind(Number(req.params.id)).first();
    if (!rfq) return json({ ok: false, error: 'RFQ not found.' }, 404);
    if (rfq.project_id && !(await visibleProjectIds(env, req.user)).includes(rfq.project_id)) return json({ ok: false, error: 'Not allowed.' }, 403);
    const b = await req.json();
    const amount = Math.round(Number(b.amount_paise) || 0);
    if (!b.vendor_id || !(amount > 0)) return json({ ok: false, error: 'Vendor and amount are required.' }, 400);
    const r = await env.DB.prepare('INSERT INTO pro_quotes (rfq_id, vendor_id, rate_paise, amount_paise, delivery_days, terms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(rfq.id, Number(b.vendor_id), Math.round(Number(b.rate_paise) || 0), amount, b.delivery_days ?? null, b.terms || '', nowStr()).run();
    return json({ ok: true, data: { id: r.meta.last_row_id } });
  });
});

router.post('/api/procurement/quotes/:id/select', async (req, env) => {
  return withAuth(req, env, 'procurement', 'E', async (req, env) => {
    const q = await env.DB.prepare('SELECT * FROM pro_quotes WHERE id = ?').bind(Number(req.params.id)).first();
    if (!q) return json({ ok: false, error: 'Quote not found.' }, 404);
    await env.DB.batch([
      env.DB.prepare('UPDATE pro_quotes SET selected = 0 WHERE rfq_id = ?').bind(q.rfq_id),
      env.DB.prepare('UPDATE pro_quotes SET selected = 1 WHERE id = ?').bind(q.id),
      env.DB.prepare("UPDATE pro_rfqs SET status = 'awarded' WHERE id = ?").bind(q.rfq_id),
    ]);
    return json({ ok: true });
  });
});

// GRN: site can create (procurement 'C'). Idempotent on client_uuid so offline retries never duplicate.
router.post('/api/procurement/pos/:id/grn', async (req, env) => {
  return withAuth(req, env, 'procurement', 'C', async (req, env) => {
    const po = await env.DB.prepare('SELECT * FROM pro_pos WHERE id = ? AND deleted_at IS NULL').bind(Number(req.params.id)).first();
    if (!po) return json({ ok: false, error: 'PO not found.' }, 404);
    if (!(await visibleProjectIds(env, req.user)).includes(po.project_id)) return json({ ok: false, error: 'Not allowed.' }, 403);
    if (!['approved', 'part_received'].includes(po.status)) return json({ ok: false, error: 'Material can only be received against an approved PO.' }, 400);
    const b = await req.json();
    if (b.client_uuid) {
      const dup = await env.DB.prepare('SELECT id FROM pro_grns WHERE client_uuid = ?').bind(b.client_uuid).first();
      if (dup) return json({ ok: true, data: { id: dup.id, duplicate: true } });
    }
    // A PO with item lines is received line by line (quantities feed the store and the bill check); the note-only form is for old lump-sum POs.
    if ((await env.DB.prepare('SELECT COUNT(*) AS n FROM pro_po_items WHERE po_id = ?').bind(po.id).first()).n) return json({ ok: false, error: 'Enter how much of each item arrived (Material received → item quantities).', code: 'use_lines' }, 409);
    if (b.full && !['owner', 'pm'].includes(req.user.role)) return json({ ok: false, error: 'Only the PM or the Owner can mark a PO as fully received.' }, 403);
    const now = nowStr();
    const challanOld = String(b.challan_no || '').trim().slice(0, 40);
    if (challanOld && (await getSetting(env, 'pro.grn_gate')) !== 'off' && await env.DB.prepare('SELECT id FROM pro_grns WHERE vendor_id = ? AND lower(trim(challan_no)) = lower(?) AND deleted_at IS NULL').bind(po.vendor_id, challanOld).first()) return json({ ok: false, error: `Challan ${challanOld} from this supplier was already received. A challan number can be used only once.`, code: 'challan_reuse' }, 409);
    const r = await env.DB.prepare('INSERT INTO pro_grns (po_id, received_on, qty_note, challan_no, received_by, client_uuid, created_at, vendor_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(po.id, b.received_on || now.substring(0, 10), b.qty_note || '', challanOld, req.user.user_id, b.client_uuid || null, now, po.vendor_id).run();
    await env.DB.prepare('UPDATE pro_pos SET status = ? WHERE id = ?').bind(b.full ? 'received' : 'part_received', po.id).run();
    return json({ ok: true, data: { id: r.meta.last_row_id } });
  });
});

router.get('/api/procurement/grns', async (req, env) => {
  return withAuth(req, env, 'procurement', 'V', async (req, env) => {
    const ids = await visibleProjectIds(env, req.user);
    if (!ids.length) return json({ ok: true, data: { grns: [] } });
    const rows = await env.DB.prepare(`SELECT g.*, p.po_no FROM pro_grns g JOIN pro_pos p ON p.id = g.po_id WHERE g.deleted_at IS NULL AND p.project_id IN (${ids.map(() => '?').join(',')}) ORDER BY g.id DESC LIMIT 100`).bind(...ids).all();
    return json({ ok: true, data: { grns: rows.results } });
  });
});

router.get('/api/procurement/bills', async (req, env) => {
  return withAuth(req, env, 'procurement', 'V', async (req, env) => {
    if (req.user.role === 'site') return json({ ok: false, error: 'Not allowed.' }, 403);
    const ids = await visibleProjectIds(env, req.user);
    if (!ids.length) return json({ ok: true, data: { bills: [] } });
    const rows = await env.DB.prepare(`SELECT b.*, v.name AS vendor, p.po_no, COALESCE((SELECT SUM(x.amount_paise) FROM pro_payments x WHERE x.bill_id = b.id AND x.reversed_at IS NULL), 0) AS paid_paise FROM pro_bills b JOIN pro_vendors v ON v.id = b.vendor_id LEFT JOIN pro_pos p ON p.id = b.po_id
      WHERE (p.id IS NULL OR p.project_id IN (${ids.map(() => '?').join(',')})) ORDER BY b.status = 'paid', b.due_date LIMIT 200`).bind(...ids).all();
    for (const r of rows.results) { const net = r.amount_paise - (r.tds_paise || 0); if (r.status === 'paid' && !r.paid_paise) r.paid_paise = net; r.balance_paise = Math.max(0, net - r.paid_paise); }
    return json({ ok: true, data: { bills: rows.results } });
  });
});

// The vendor agreement date is what the expiry calendar and the digest watch for a supplier.
router.put('/api/procurement/vendors/:id', async (req, env) => {
  return withAuth(req, env, 'procurement', 'E', async (req, env) => {
    try {
      const id = Number(req.params.id);
      const v = await env.DB.prepare('SELECT id, name FROM pro_vendors WHERE id = ? AND deleted_at IS NULL').bind(id).first();
      if (!v) return json({ ok: false, error: 'Vendor not found.' }, 404);
      const b = await req.json();
      const no = String(b.agreement_no || '').trim().slice(0, 80) || null;
      const till = String(b.agreement_valid_till || '').trim().slice(0, 10) || null;
      if (till && !/^\d{4}-\d{2}-\d{2}$/.test(till)) return json({ ok: false, error: 'Enter the agreement valid till date as YYYY-MM-DD.' }, 400);
      await env.DB.prepare('UPDATE pro_vendors SET agreement_no = ?, agreement_valid_till = ? WHERE id = ?').bind(no, till, id).run();
      await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'update', 'pro_vendors', ?, ?, ?)`).bind(req.user.user_id, id, `Updated the agreement for "${v.name}"`, nowStr()).run();
      return json({ ok: true });
    } catch (e) {
      return serverError(e, 'vendor-update');
    }
  });
});

router.get('/api/procurement/vendors/:id/ledger', async (req, env) => {  return withAuth(req, env, 'procurement', 'V', async (req, env) => {
    if (req.user.role === 'site') return json({ ok: false, error: 'Not allowed.' }, 403);
    const id = Number(req.params.id);
    const ids = await visibleProjectIds(env, req.user);
    if (!ids.length) return json({ ok: true, data: { pos: [], bills: [] } });
    const ph = ids.map(() => '?').join(',');
    const pos = await env.DB.prepare(`SELECT po_no, total_paise, status, created_at FROM pro_pos WHERE vendor_id = ? AND deleted_at IS NULL AND project_id IN (${ph}) ORDER BY id DESC`).bind(id, ...ids).all();
    const bills = await env.DB.prepare(`SELECT b.bill_no, b.amount_paise, b.status, b.due_date, b.paid_on FROM pro_bills b LEFT JOIN pro_pos p ON p.id = b.po_id WHERE b.vendor_id = ? AND (p.id IS NULL OR p.project_id IN (${ph})) ORDER BY b.id DESC`).bind(id, ...ids).all();
    return json({ ok: true, data: { pos: pos.results, bills: bills.results } });
  });
});

// ---------- Print data (letterhead pages are rendered in the browser from this) ----------
async function defaultBrandId(env) {
  const r = await env.DB.prepare('SELECT id FROM brands WHERE is_default = 1 AND deleted_at IS NULL ORDER BY id LIMIT 1').first();
  return r ? r.id : 1;
}

async function brandIdForProject(env, projectId) {
  const p = projectId ? await env.DB.prepare('SELECT brand_id FROM projects WHERE id = ?').bind(projectId).first() : null;
  return (p && p.brand_id) || (await defaultBrandId(env));
}

// Pictures uploaded for one brand, e.g. ['logo', 'signature']
async function brandPictures(env, brandId) {
  const rows = await env.DB.prepare("SELECT series_key FROM documents WHERE series_key LIKE ? AND is_latest = 1 AND deleted_at IS NULL").bind(`brand:${brandId}:%`).all();
  return rows.results.map((r) => r.series_key.split(':')[2]);
}

// Brand for a project: the project's brand profile, then project-level overrides field by field.
async function printBrand(env, projectId) {
  const brandId = await brandIdForProject(env, projectId);
  const rows = await env.DB.prepare('SELECT * FROM brand_profiles WHERE (brand_id = ? AND project_id IS NULL) OR project_id = ?').bind(brandId, projectId || 0).all();
  const co = rows.results.find((r) => r.project_id === null) || {};
  const pr = rows.results.find((r) => r.project_id === projectId) || {};
  const out = {};
  for (const k of ['legal_name', 'trade_name', 'tagline', 'address', 'phone', 'email', 'website', 'gstin', 'cin_or_llpin', 'promoter_rera_ref', 'bank_account_name', 'bank_name', 'bank_branch', 'bank_ifsc', 'signatory_name', 'signatory_title', 'footer_text', 'colour_primary', 'letterhead_mode', 'margin_top_mm', 'margin_bottom_mm', 'margin_side_mm']) {
    out[k] = (pr[k] !== null && pr[k] !== undefined && pr[k] !== '') ? pr[k] : (co[k] ?? '');
  }
  out.brand_id = brandId;
  out.pictures = await brandPictures(env, brandId);
  return out; // PAN and bank account number stay encrypted in the DB and are never printed from here
}

router.get('/api/print/po/:id', async (req, env) => {
  return withAuth(req, env, 'procurement', 'V', async (req, env) => {
    const po = await env.DB.prepare('SELECT p.*, v.name AS vendor, v.address AS vendor_address, v.gstin AS vendor_gstin, v.phone AS vendor_phone, pr.name AS project_name, pr.address AS project_address FROM pro_pos p JOIN pro_vendors v ON v.id = p.vendor_id JOIN projects pr ON pr.id = p.project_id WHERE p.id = ? AND p.deleted_at IS NULL').bind(Number(req.params.id)).first();
    if (!po) return json({ ok: false, error: 'PO not found.' }, 404);
    if (!(await visibleProjectIds(env, req.user)).includes(po.project_id)) return json({ ok: false, error: 'Not allowed.' }, 403);
    const items = await env.DB.prepare('SELECT * FROM pro_po_items WHERE po_id = ? ORDER BY id').bind(po.id).all();
    const issued = ['approved', 'part_received', 'received'].includes(po.status);
    return json({ ok: true, data: { kind: 'po', draft: !issued, po, items: items.results, brand: await printBrand(env, po.project_id) } });
  });
});

router.get('/api/print/demand/:id', async (req, env) => {
  return withAuth(req, env, 'sales', 'V', async (req, env) => {
    const d = await env.DB.prepare(`SELECT d.*, b.customer_name, b.address AS customer_address, b.project_id, b.gst_bp, i.unit_no, i.wing, pr.name AS project_name, pr.rera_no FROM sal_demands d JOIN sal_bookings b ON b.id = d.booking_id JOIN sal_inventory i ON i.id = b.unit_id JOIN projects pr ON pr.id = b.project_id WHERE d.id = ?`).bind(Number(req.params.id)).first();
    if (!d) return json({ ok: false, error: 'Demand not found.' }, 404);
    if (!(await visibleProjectIds(env, req.user)).includes(d.project_id)) return json({ ok: false, error: 'Not allowed.' }, 403);
    d.demand_no = await ensureDemandNumber(env, d.id);
    return json({ ok: true, data: { kind: 'demand', draft: d.status === 'scheduled', demand: d, brand: await printBrand(env, d.project_id) } });
  });
});

router.get('/api/print/receipt/:id', async (req, env) => {
  return withAuth(req, env, 'sales', 'V', async (req, env) => {
    const r = await env.DB.prepare(`SELECT r.*, b.customer_name, b.project_id, i.unit_no, i.wing, pr.name AS project_name, d.label AS demand_label FROM sal_receipts r JOIN sal_bookings b ON b.id = r.booking_id JOIN sal_inventory i ON i.id = b.unit_id JOIN projects pr ON pr.id = b.project_id LEFT JOIN sal_demands d ON d.id = r.demand_id WHERE r.id = ?`).bind(Number(req.params.id)).first();
    if (!r) return json({ ok: false, error: 'Receipt not found.' }, 404);
    if (!(await visibleProjectIds(env, req.user)).includes(r.project_id)) return json({ ok: false, error: 'Not allowed.' }, 403);
    return json({ ok: true, data: { kind: 'receipt', draft: !!r.reversed_at, receipt: r, brand: await printBrand(env, r.project_id) } });
  });
});

// ---------- CSV exports (UTF-8 BOM, Excel-friendly) ----------
function csvResponse(name, headers, rows) {
  const cell = (v) => { let s = v == null ? '' : String(v); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const body = '﻿' + [headers.join(','), ...rows.map((r) => r.map(cell).join(','))].join('\r\n');
  return new Response(body, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' } });
}
const rupees = (p) => ((Number(p) || 0) / 100).toFixed(2);

router.get('/api/export/:what', async (req, env) => {
  return withAuth(req, env, 'reports', 'X', async (req, env) => {
    const ids = await visibleProjectIds(env, req.user);
    if (!ids.length) return json({ ok: false, error: 'Nothing to export.' }, 404);
    const ph = ids.map(() => '?').join(',');
    const what = req.params.what;
    if (what === 'receipts') {
      const rows = await env.DB.prepare(`SELECT r.received_on, b.customer_name, pr.name AS project, i.wing, i.unit_no, r.amount_paise, r.tds_paise, r.mode, r.ref_no, r.reversed_at FROM sal_receipts r JOIN sal_bookings b ON b.id = r.booking_id JOIN sal_inventory i ON i.id = b.unit_id JOIN projects pr ON pr.id = b.project_id WHERE b.project_id IN (${ph}) ORDER BY r.received_on`).bind(...ids).all();
      return csvResponse('receipts.csv', ['Date', 'Customer', 'Project', 'Wing', 'Flat', 'Amount (INR)', 'TDS (INR)', 'Mode', 'Reference', 'Reversed'], rows.results.map((r) => [r.received_on, r.customer_name, r.project, r.wing, r.unit_no, rupees(r.amount_paise), rupees(r.tds_paise), r.mode, r.ref_no, r.reversed_at ? 'Yes' : '']));
    }
    if (what === 'receivables') {
      const rows = await env.DB.prepare(`SELECT b.customer_name, pr.name AS project, i.wing, i.unit_no, b.agreed_price_paise, b.status, (SELECT COALESCE(SUM(amount_paise + tds_paise), 0) FROM sal_receipts r WHERE r.booking_id = b.id AND r.reversed_at IS NULL AND r.kind = 'principal') AS collected FROM sal_bookings b JOIN sal_inventory i ON i.id = b.unit_id JOIN projects pr ON pr.id = b.project_id WHERE b.deleted_at IS NULL AND b.project_id IN (${ph}) ORDER BY b.id`).bind(...ids).all();
      return csvResponse('receivables.csv', ['Customer', 'Project', 'Wing', 'Flat', 'Agreed price (INR)', 'Collected (INR)', 'Balance (INR)', 'Status'], rows.results.map((r) => [r.customer_name, r.project, r.wing, r.unit_no, rupees(r.agreed_price_paise), rupees(r.collected), rupees(r.agreed_price_paise - r.collected), r.status]));
    }
    if (what === 'purchases') {
      const rows = await env.DB.prepare(`SELECT p.po_no, v.name AS vendor, pr.name AS project, p.amount_paise, p.gst_paise, p.total_paise, p.status, p.created_at FROM pro_pos p JOIN pro_vendors v ON v.id = p.vendor_id JOIN projects pr ON pr.id = p.project_id WHERE p.deleted_at IS NULL AND p.project_id IN (${ph}) ORDER BY p.id`).bind(...ids).all();
      return csvResponse('purchase-register.csv', ['PO', 'Vendor', 'Project', 'Amount (INR)', 'GST (INR)', 'Total (INR)', 'Status', 'Created'], rows.results.map((r) => [r.po_no, r.vendor, r.project, rupees(r.amount_paise), rupees(r.gst_paise), rupees(r.total_paise), r.status, r.created_at]));
    }
    if (what === 'leads') {
      const rows = await env.DB.prepare('SELECT name, phone, source, status, config_pref, created_at FROM sal_leads WHERE deleted_at IS NULL ORDER BY id').all();
      return csvResponse('leads.csv', ['Name', 'Mobile', 'Source', 'Status', 'Wants', 'Created'], rows.results.map((r) => [r.name, r.phone, r.source, r.status, r.config_pref, r.created_at]));
    }
    return json({ ok: false, error: 'Unknown export.' }, 404);
  });
});

// Tables are read in parts so one request or cron run never goes near the free plan's 50-queries-per-run cap.
const EXPORT_TABLES = ['projects', 'platform_companies', 'platform_trial_requests', 'platform_company_requests', 'parties', 'apr_items', 'apr_events', 'approval_delegates', 'drw_drawings', 'drw_revisions', 'site_milestones', 'site_dprs', 'site_snags', 'pro_vendors', 'pro_rfqs', 'pro_quotes', 'pro_pos', 'pro_po_items', 'pro_grns', 'pro_bills',
    'sal_leads', 'sal_activities', 'sal_visits', 'sal_inventory', 'sal_partners', 'sal_bookings', 'sal_plan_stages', 'sal_demands', 'sal_receipts', 'documents', 'audit_log',
    'pro_grn_items', 'pro_payments', 'ppl_staff', 'ppl_hiring', 'ppl_candidates', 'sal_brokerage_payments', 'sal_refunds', 'sal_interest_waivers', 'sal_hold_log', 'sal_hold_tokens', 'sal_checkins', 'sal_tds_credits', 'sal_letter_templates', 'sal_possession_funds', 'dlp_tickets', 'chs_vault_items', 'plan_library', 'sal_handover_slots', 'sal_fitout_noc', 'chs_expenses', 'chs_society', 'chs_committee', 'site_ms_signoffs', 'site_wing_progress', 'sal_price_matrix', 'sal_plc_rules', 'mkt_spend', 'brands', 'counters',
    'pro_indents', 'pro_indent_items', 'pro_rfq_items', 'pro_quote_items',
    'site_dpr_labour', 'bud_heads', 'stk_items', 'stk_balance', 'stk_moves', 'pro_party_docs', 'pro_professionals', 'ai_log', 'sal_receipt_requests', 'sal_adjustments', 'sal_booking_parties', 'sal_cost_sheets', 'sal_cost_sheet_lines', 'sal_handover', 'sal_handover_items', 'sal_booking_loans', 'rera_account_entries', 'eng_kudos', 'fea_versions', 'sal_bulk_runs', 'sal_bulk_items', 'drw_acks', 'tally_export_log', 'brand_profiles', 'project_members', 'drive_folders', 'bank_profiles', 'bank_import_batches', 'bank_import_rows', 'red_societies', 'red_members', 'red_consent_events', 'red_member_docs', 'red_rehab_allotments', 'red_transit_terms', 'red_transit_schedule', 'red_transit_payments', 'red_corpus_entries', 'red_meetings', 'red_meeting_attendees', 'red_rent_changes', 'red_site_proofs', 'red_payout_batches', 'prj_autodcr_history', 'apr_steps', 'apr_deps', 'con_variations', 'con_measurements', 'rera_certificates', 'qa_pours', 'qa_cubes', 'qa_ncrs', 'site_dpr_work', 'site_ms_changes', 'prj_holds', 'con_debit_notes', 'bud_items', 'bd_opportunities', 'bd_followups', 'bd_studies', 'bd_steps', 'prj_lifecycle', 'pty_funds', 'pty_entries', 'con_contractors', 'con_work_orders', 'con_wo_items', 'con_ra_bills', 'con_ra_lines', 'con_payments', 'con_ledger'];
const EXPORT_PARTS = 3;

async function buildExport(env, part = 1) {
  const per = Math.ceil(EXPORT_TABLES.length / EXPORT_PARTS);
  const out = { exported_at: new Date().toISOString(), part, of: EXPORT_PARTS, tables: {} };
  for (const t of EXPORT_TABLES.slice((part - 1) * per, part * per)) out.tables[t] = (await env.DB.prepare(`SELECT * FROM ${t}`).all()).results;
  if (out.tables.sal_bookings) for (const r of out.tables.sal_bookings) r.pan = await maskPan(env, r.pan); // never export a customer's PAN
  // never export anything that is, or protects, a secret: encrypted fields (PAN, bank account numbers), password / token / two-step columns
  for (const rows of Object.values(out.tables)) for (const r of rows) for (const k of Object.keys(r)) if (/_enc$|password|secret|token_hash|totp/i.test(k)) r[k] = null;
  if (part === EXPORT_PARTS) out.tables.users = (await env.DB.prepare('SELECT id, name, email, phone, role, lang, active, created_at, position, about FROM users').all()).results;
  return out;
}

async function uploadBackupFile(env, name, body) {
  await withDrive(env, async (token) => {
    const day = (String(name).match(/\d{4}-\d{2}-\d{2}/) || [new Date(Date.now() + 19800000).toISOString().slice(0, 10)])[0];
    const folder = await driveFolders.backupFolder(env, token, day);   // Backups/<YYYY-MM>
    const session = await gdrive.resumableUploadInit(env, token, name, 'application/json', folder, body.byteLength);
    await gdrive.resumableUploadPut(env, token, session, body, body.byteLength, 'application/json');
  });
}

async function failBackup(env, id, e) {
  await env.DB.prepare("UPDATE backup_log SET status = 'failed', note = ?, finished_at = ? WHERE id = ?").bind(String(e.message).slice(0, 300), nowStr(), id).run();
  await env.DB.prepare("INSERT INTO notifications (user_id, title, body, link, created_at) SELECT id, 'Nightly backup did not run', ?, 'storage', ? FROM users WHERE role = 'owner' AND active = 1").bind(String(e.message).slice(0, 200), nowStr()).run();
}

// Nightly backup (02:00 IST) saves part 1 to Google Drive /Backups; the next hourly runs save parts 2 and 3 (continueBackup).
async function nightlyBackup(env) {
  const day = new Date(Date.now() + 19800000).toISOString().substring(0, 10);
  const log = await env.DB.prepare("INSERT INTO backup_log (kind, status, cursor_json, started_at) VALUES ('nightly', 'running', ?, ?)").bind(JSON.stringify({ day, next: 1 }), nowStr()).run();
  const id = log.meta.last_row_id;
  try {
    if (!(await driveReady(env))) throw new Error('Google Drive is not connected, so no backup was saved.');
    await backupPart(env, id, day, 1);
  } catch (e) { await failBackup(env, id, e); }
}

async function backupPart(env, id, day, part) {
  const body = new TextEncoder().encode(JSON.stringify(await buildExport(env, part)));
  await uploadBackupFile(env, `nirmaan-backup-${day}-part${part}of${EXPORT_PARTS}.json`, body);
  const last = part >= EXPORT_PARTS;
  await env.DB.prepare(`UPDATE backup_log SET status = ?, cursor_json = ?, bytes = COALESCE(bytes, 0) + ?, files_written = ?, finished_at = ? WHERE id = ?`)
    .bind(last ? 'ok' : 'running', JSON.stringify({ day, next: part + 1 }), body.byteLength, part, last ? nowStr() : null, id).run();
}

// Hourly: carry on a backup that has saved some parts but not all.
async function continueBackup(env) {
  const row = await env.DB.prepare("SELECT id, cursor_json, started_at FROM backup_log WHERE kind = 'nightly' AND status = 'running' ORDER BY id DESC LIMIT 1").first();
  if (!row) return;
  try {
    const c = JSON.parse(row.cursor_json || '{}');
    if (Date.now() - Date.parse(row.started_at.replace(' ', 'T') + 'Z') > 20 * 3600000) throw new Error('Backup did not finish (not all parts were saved).');
    if (c.next >= 2 && c.next <= EXPORT_PARTS) await backupPart(env, row.id, c.day, c.next);
  } catch (e) { await failBackup(env, row.id, e); }
}

// Owner-only full data export (JSON). Secrets, sessions, OTP codes and file contents are left out.
router.get('/api/export-all', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'E', async (req, env) => {
    if (req.user.role !== 'owner') return json({ ok: false, error: 'Owner only.' }, 403);
    const part = Math.min(EXPORT_PARTS, Math.max(1, Number(new URL(req.url).searchParams.get('part')) || 1));
    const out = await buildExport(env, part);
    return new Response(JSON.stringify(out), { headers: { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="nirmaan-export-part${part}of${EXPORT_PARTS}.json"`, 'Cache-Control': 'no-store' } });
  });
});

// ---------- Versioned series helper (brochures, brand pictures) ----------
async function nextVersion(env, seriesKey, projectId) {
  const prev = await env.DB.prepare('SELECT id, version FROM documents WHERE series_key = ? AND COALESCE(project_id, 0) = COALESCE(?, 0) AND is_latest = 1 AND deleted_at IS NULL').bind(seriesKey, projectId || null).first();
  if (!prev) return { version: 1, supersedes: null };
  await env.DB.prepare('UPDATE documents SET is_latest = 0 WHERE id = ?').bind(prev.id).run();
  return { version: Number(prev.version) + 1, supersedes: prev.id };
}

// ---------- Brochure library ----------
const BROCHURE_CATS = ['brochure', 'price_list', 'floor_plan', 'rera_certificate', 'sample_flat', 'other'];

router.get('/api/brochures', async (req, env) => {
  return withAuth(req, env, 'brochures', 'V', async (req, env) => {
    const ids = await visibleProjectIds(env, req.user);
    if (!ids.length) return json({ ok: true, data: { items: [] } });
    const customerOnly = !['owner', 'pm'].includes(req.user.role); // internal price lists never reach sales
    const pid = new URL(req.url).searchParams.get('project_id');
    const scope = pid ? (ids.includes(Number(pid)) ? [Number(pid)] : []) : ids;
    if (!scope.length) return json({ ok: false, error: 'Not allowed.' }, 403);
    const rows = await env.DB.prepare(`SELECT d.id, d.project_id, d.title, d.category, d.kind, d.external_url, d.audience, d.language, d.series_key, d.version, d.size_bytes, d.mime, d.created_at, p.name AS project,
      (SELECT COUNT(*) FROM documents o WHERE o.series_key = d.series_key AND COALESCE(o.project_id,0) = COALESCE(d.project_id,0) AND o.deleted_at IS NULL) AS versions
      FROM documents d LEFT JOIN projects p ON p.id = d.project_id
      WHERE d.module = 'brochure' AND d.is_latest = 1 AND d.deleted_at IS NULL AND d.project_id IN (${scope.map(() => '?').join(',')}) ${customerOnly ? "AND d.audience = 'customer'" : ''} ORDER BY p.name, d.category, d.title`).bind(...scope).all();
    return json({ ok: true, data: { items: rows.results } });
  });
});

router.get('/api/brochures/versions', async (req, env) => {
  return withAuth(req, env, 'brochures', 'E', async (req, env) => {
    const u = new URL(req.url);
    const pid = Number(u.searchParams.get('project_id'));
    if (!(await visibleProjectIds(env, req.user)).includes(pid)) return json({ ok: false, error: 'Not allowed.' }, 403);
    const rows = await env.DB.prepare("SELECT id, title, version, is_latest, size_bytes, kind, external_url, created_at FROM documents WHERE module = 'brochure' AND series_key = ? AND project_id = ? AND deleted_at IS NULL ORDER BY version DESC").bind(u.searchParams.get('series_key') || '', pid).all();
    return json({ ok: true, data: { versions: rows.results } });
  });
});

// Link-type brochure (new item or a new version of an existing series)
router.post('/api/brochures/link', async (req, env) => {
  return withAuth(req, env, 'brochures', 'C', async (req, env) => {
    const b = await req.json();
    if (!b.title || !/^https:\/\/[^\s]+$/i.test(String(b.external_url || ''))) return json({ ok: false, error: 'Title and an https:// link are required.' }, 400);
    const pid = Number(b.project_id);
    if (!(await visibleProjectIds(env, req.user)).includes(pid)) return json({ ok: false, error: 'Not allowed.' }, 403);
    const cat = BROCHURE_CATS.includes(b.category) ? b.category : 'brochure';
    const series = b.series_key || `${cat}:${String(b.title).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}`;
    const { version, supersedes } = await nextVersion(env, series, pid);
    const r = await env.DB.prepare(`INSERT INTO documents (project_id, title, category, kind, module, external_url, audience, language, series_key, version, is_latest, supersedes_id, uploaded_by, created_at) VALUES (?, ?, ?, 'link', 'brochure', ?, ?, ?, ?, ?, 1, ?, ?, ?)`)
      .bind(pid, String(b.title), cat, b.external_url, b.audience === 'customer' ? 'customer' : 'internal', b.language || null, series, version, supersedes, req.user.user_id, nowStr()).run();
    return json({ ok: true, data: { id: r.meta.last_row_id, version } });
  });
});

// ---------- Archive / restore a finished project ----------
router.get('/api/projects-archived', async (req, env) => {
  return withAuth(req, env, 'projects', 'E', async (req, env) => {
    const rows = await env.DB.prepare("SELECT * FROM projects WHERE status = 'archived' AND deleted_at IS NULL ORDER BY name").all();
    return json({ ok: true, data: { projects: rows.results } });
  });
});

router.post('/api/projects/:id/archive', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'E', async (req, env) => {
    if (req.user.role !== 'owner') return json({ ok: false, error: 'Only the Owner can archive a project.' }, 403);
    const id = Number(req.params.id);
    const p = await env.DB.prepare('SELECT * FROM projects WHERE id = ? AND deleted_at IS NULL').bind(id).first();
    if (!p) return json({ ok: false, error: 'Project not found.' }, 404);
    await env.DB.prepare("UPDATE projects SET status = 'archived', notes = COALESCE(notes, '') || ? WHERE id = ?").bind(`\n[prev status: ${p.status}]`, id).run();
    let driveNote = 'Files stay where they are.';
    try {
      if (await driveReady(env)) {
        if (await withDrive(env, (token) => driveFolders.setProjectArchived(env, token, id, true))) driveNote = 'Its Drive folder was moved into Archive.';
      }
    } catch (e) { driveNote = 'Project archived, but the Drive folder could not be moved: ' + e.message; }
    await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'archive', 'projects', ?, ?, ?)`).bind(req.user.user_id, id, `Archived project ${p.name}`, nowStr()).run();
    return json({ ok: true, data: { note: driveNote } });
  });
});

router.post('/api/projects/:id/restore', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'E', async (req, env) => {
    if (req.user.role !== 'owner') return json({ ok: false, error: 'Only the Owner can restore a project.' }, 403);
    const id = Number(req.params.id);
    const p = await env.DB.prepare("SELECT * FROM projects WHERE id = ? AND status = 'archived'").bind(id).first();
    if (!p) return json({ ok: false, error: 'Archived project not found.' }, 404);
    const prev = (String(p.notes || '').match(/\[prev status: ([a-z_]+)\]\s*$/) || [, 'planning'])[1];
    await env.DB.prepare('UPDATE projects SET status = ? WHERE id = ?').bind(prev, id).run();
    try {
      if (await driveReady(env)) {
        await withDrive(env, (token) => driveFolders.setProjectArchived(env, token, id, false));
      }
    } catch (e) { /* folder move is best effort */ }
    await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'restore', 'projects', ?, ?, ?)`).bind(req.user.user_id, id, `Restored project ${p.name}`, nowStr()).run();
    return json({ ok: true });
  });
});

// ---------- Snag workflow: open -> fixed -> verified ----------
router.post('/api/site/snags/:id/status', async (req, env) => {
  return withAuth(req, env, 'site', 'E', async (req, env) => {
    const s = await env.DB.prepare('SELECT * FROM site_snags WHERE id = ? AND deleted_at IS NULL').bind(Number(req.params.id)).first();
    if (!s) return json({ ok: false, error: 'Snag not found.' }, 404);
    if (!(await visibleProjectIds(env, req.user)).includes(s.project_id)) return json({ ok: false, error: 'Not allowed.' }, 403);
    const { status } = await req.json();
    if (!['open', 'fixed', 'verified'].includes(status)) return json({ ok: false, error: 'Unknown status.' }, 400);
    if (status === 'verified' && !userCan(req.user, 'site', 'A')) return json({ ok: false, error: 'Only a PM or Owner can verify a fix.' }, 403);
    if (status === 'fixed' && s.wo_id && !(await env.DB.prepare("SELECT 1 AS x FROM documents WHERE entity = 'site_snags' AND entity_id = ? AND deleted_at IS NULL AND title LIKE 'After%' LIMIT 1").bind(s.id).first())) return json({ ok: false, error: 'This snag belongs to a contractor\'s work order. Add the "After" photo of the repair before marking it fixed.', code: 'after_photo' }, 409);
    await env.DB.prepare("UPDATE site_snags SET status = ?, closed_at = ?, fixed_at = CASE WHEN ? = 'fixed' THEN ? ELSE fixed_at END WHERE id = ?").bind(status, status === 'verified' ? nowStr() : null, status, nowStr(), s.id).run();
    return json({ ok: true });
  });
});

// ---------- People (HR): staff, open positions, candidates ----------
router.get('/api/people/staff', async (req, env) => {
  return withAuth(req, env, 'people', 'V', async (req, env) => {
    const rows = await env.DB.prepare('SELECT * FROM ppl_staff WHERE deleted_at IS NULL ORDER BY active DESC, name').all();
    return json({ ok: true, data: { staff: rows.results } });
  });
});

router.post('/api/people/staff', async (req, env) => {
  return withAuth(req, env, 'people', 'C', async (req, env) => {
    const b = await req.json();
    if (!b.name) return json({ ok: false, error: 'Name is required.' }, 400);
    const r = await env.DB.prepare('INSERT INTO ppl_staff (name, role_title, department, phone, email, joined_on, employment, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(b.name, b.role_title || '', b.department || '', b.phone || '', b.email || '', b.joined_on || null, b.employment || 'staff', b.notes || '', nowStr()).run();
    return json({ ok: true, data: { id: r.meta.last_row_id } });
  });
});

router.put('/api/people/staff/:id', async (req, env) => {
  return withAuth(req, env, 'people', 'E', async (req, env) => {
    const b = await req.json();
    await env.DB.prepare('UPDATE ppl_staff SET name = COALESCE(?, name), role_title = COALESCE(?, role_title), department = COALESCE(?, department), phone = COALESCE(?, phone), email = COALESCE(?, email), active = COALESCE(?, active) WHERE id = ?')
      .bind(b.name || null, b.role_title ?? null, b.department ?? null, b.phone ?? null, b.email ?? null, b.active === undefined ? null : (b.active ? 1 : 0), Number(req.params.id)).run();
    return json({ ok: true });
  });
});

// Remove a person from the staff list (Owner only). The row is kept, hidden and audited, never destroyed.
router.delete('/api/people/staff/:id', async (req, env) => {
  return withAuth(req, env, 'people', 'A', async (req, env) => {
    try {
      if (req.user.role !== 'owner') return json({ ok: false, error: 'Only the Owner can delete a person from the staff list. HR can mark them as left.' }, 403);
      const s = await env.DB.prepare('SELECT id, name, role_title FROM ppl_staff WHERE id = ? AND deleted_at IS NULL').bind(Number(req.params.id)).first();
      if (!s) return json({ ok: false, error: 'Person not found.' }, 404);
      await env.DB.batch([
        env.DB.prepare('UPDATE ppl_staff SET deleted_at = ?, active = 0 WHERE id = ? AND deleted_at IS NULL').bind(nowStr(), s.id),
        env.DB.prepare("INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'delete', 'ppl_staff', ?, ?, ?)").bind(req.user.user_id, s.id, `Removed ${String(s.name).slice(0, 80)}${s.role_title ? ' (' + String(s.role_title).slice(0, 60) + ')' : ''} from the staff list`, nowStr()),
      ]);
      return json({ ok: true });
    } catch (e) { return serverError(e, 'staff-delete'); }
  });
});

router.get('/api/people/hiring', async (req, env) => {
  return withAuth(req, env, 'people', 'V', async (req, env) => {
    const rows = await env.DB.prepare(`SELECT h.*, p.name AS project, (SELECT COUNT(*) FROM ppl_candidates c WHERE c.hiring_id = h.id AND c.deleted_at IS NULL) AS candidates FROM ppl_hiring h LEFT JOIN projects p ON p.id = h.project_id WHERE h.deleted_at IS NULL ORDER BY h.status, h.id DESC`).all();
    return json({ ok: true, data: { positions: rows.results } });
  });
});

router.post('/api/people/hiring', async (req, env) => {
  return withAuth(req, env, 'people', 'C', async (req, env) => {
    const b = await req.json();
    if (!b.position) return json({ ok: false, error: 'Position is required.' }, 400);
    const r = await env.DB.prepare('INSERT INTO ppl_hiring (position, project_id, status, opened_on, notes, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(b.position, b.project_id ? Number(b.project_id) : null, 'open', nowStr().substring(0, 10), b.notes || '', nowStr()).run();
    return json({ ok: true, data: { id: r.meta.last_row_id } });
  });
});

router.get('/api/people/hiring/:id/candidates', async (req, env) => {
  return withAuth(req, env, 'people', 'V', async (req, env) => {
    const rows = await env.DB.prepare('SELECT * FROM ppl_candidates WHERE hiring_id = ? AND deleted_at IS NULL ORDER BY id DESC').bind(Number(req.params.id)).all();
    return json({ ok: true, data: { candidates: rows.results } });
  });
});

router.post('/api/people/hiring/:id/candidates', async (req, env) => {
  return withAuth(req, env, 'people', 'C', async (req, env) => {
    const b = await req.json();
    if (!b.name) return json({ ok: false, error: 'Name is required.' }, 400);
    const r = await env.DB.prepare('INSERT INTO ppl_candidates (hiring_id, name, phone, note, created_at) VALUES (?, ?, ?, ?, ?)').bind(Number(req.params.id), b.name, b.phone || '', b.note || '', nowStr()).run();
    return json({ ok: true, data: { id: r.meta.last_row_id } });
  });
});

const CAND_FLOW = ['new', 'screened', 'interview', 'offered', 'hired', 'rejected'];
router.post('/api/people/candidates/:id/status', async (req, env) => {
  return withAuth(req, env, 'people', 'E', async (req, env) => {
    const c = await env.DB.prepare('SELECT c.*, h.position FROM ppl_candidates c JOIN ppl_hiring h ON h.id = c.hiring_id WHERE c.id = ? AND c.deleted_at IS NULL').bind(Number(req.params.id)).first();
    if (!c) return json({ ok: false, error: 'Candidate not found.' }, 404);
    const b = await req.json();
    if (!CAND_FLOW.includes(b.status)) return json({ ok: false, error: 'Unknown status.' }, 400);
    const stmts = [env.DB.prepare('UPDATE ppl_candidates SET status = ?, interview_on = COALESCE(?, interview_on), note = COALESCE(?, note) WHERE id = ?').bind(b.status, b.interview_on || null, b.note ?? null, c.id)];
    if (b.status === 'hired' && c.status !== 'hired') {
      stmts.push(env.DB.prepare('INSERT INTO ppl_staff (name, role_title, phone, joined_on, employment, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(c.name, c.position, c.phone || '', nowStr().substring(0, 10), 'staff', 'Hired via Open Positions', nowStr()));
      stmts.push(env.DB.prepare("UPDATE ppl_hiring SET status = 'filled' WHERE id = ? AND status = 'open'").bind(c.hiring_id));
    }
    await env.DB.batch(stmts);
    return json({ ok: true, data: { converted: b.status === 'hired' && c.status !== 'hired' } });
  });
});

router.get('/api/people/interviews', async (req, env) => {
  return withAuth(req, env, 'people', 'V', async (req, env) => {
    const rows = await env.DB.prepare("SELECT c.*, h.position FROM ppl_candidates c JOIN ppl_hiring h ON h.id = c.hiring_id WHERE c.deleted_at IS NULL AND c.status = 'interview' AND c.interview_on IS NOT NULL AND date(c.interview_on) >= date('now') ORDER BY c.interview_on LIMIT 50").all();
    return json({ ok: true, data: { interviews: rows.results } });
  });
});

// ---------- Letterhead pictures: served only to signed-in staff, never publicly ----------
router.get('/api/print/asset/:kind', async (req, env) => {
  return withAuth(req, env, 'branding', 'V', async (req, env) => {
    const kind = req.params.kind;
    if (!['logo', 'signature', 'stamp', 'letterhead', 'header', 'footer'].includes(kind)) return json({ ok: false, error: 'Unknown picture.' }, 404);
    const brandId = Number(new URL(req.url).searchParams.get('brand')) || (await defaultBrandId(env));
    const row = await env.DB.prepare(`SELECT fb.data, fb.mime FROM documents d JOIN file_blobs fb ON fb.id = d.blob_id WHERE d.series_key = ? AND d.is_latest = 1 AND d.deleted_at IS NULL ORDER BY d.version DESC LIMIT 1`).bind(`brand:${brandId}:${kind}`).first();
    if (!row) return json({ ok: false, error: 'Not uploaded.' }, 404);
    return new Response(blobBytes(row.data), { headers: { 'Content-Type': row.mime || 'image/png', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
  });
});

// ---------- Email a demand letter to the customer (HTML in the email body) ----------
router.post('/api/sales/demands/:id/email', async (req, env) => {
  return withAuth(req, env, 'sales', 'E', async (req, env) => {
    const d = await env.DB.prepare(`SELECT d.*, b.customer_name, b.email AS customer_email, b.project_id, i.unit_no, i.wing, pr.name AS project_name FROM sal_demands d JOIN sal_bookings b ON b.id = d.booking_id JOIN sal_inventory i ON i.id = b.unit_id JOIN projects pr ON pr.id = b.project_id WHERE d.id = ?`).bind(Number(req.params.id)).first();
    if (!d) return json({ ok: false, error: 'Demand not found.' }, 404);
    if (!(await visibleProjectIds(env, req.user)).includes(d.project_id)) return json({ ok: false, error: 'Not allowed.' }, 403);
    const body = await req.json().catch(() => ({}));
    const to = String(body.to || d.customer_email || '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return json({ ok: false, error: 'This customer has no email address. Type one in.' }, 400);
    if (d.status === 'scheduled') return json({ ok: false, error: 'This payment stage has not been reached yet.' }, 400);
    d.demand_no = await ensureDemandNumber(env, d.id);
    const brand = await printBrand(env, d.project_id);
    const html = demandLetterHtml(brand, d, '');
    const r = await sendMail(env, to, `Payment demand — ${d.project_name} ${d.wing ? d.wing + '-' : ''}${d.unit_no}`, html, { template: 'demand' });
    await env.DB.prepare('UPDATE sal_demands SET sent_at = ? WHERE id = ?').bind(nowStr(), d.id).run();
    await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'email', 'sal_demands', ?, ?, ?)`).bind(req.user.user_id, d.id, `Emailed demand "${d.label}" to ${d.customer_name}`, nowStr()).run();
    return json({ ok: true, data: { sent: r.sent, error: r.error } });
  });
});

// ---------- Documents attached to a record (site photos etc.) ----------
router.get('/api/attachments', async (req, env) => {
  return withAuth(req, env, 'projects', 'V', async (req, env) => {
    const u = new URL(req.url);
    const entity = u.searchParams.get('entity'); const eid = Number(u.searchParams.get('entity_id'));
    if (!['site_dprs', 'site_snags', 'pro_grns', 'pty_entries'].includes(entity)) return json({ ok: false, error: 'Unknown record type.' }, 400);
    const rows = await env.DB.prepare('SELECT id, title, mime, size_bytes, project_id, created_at FROM documents WHERE entity = ? AND entity_id = ? AND deleted_at IS NULL ORDER BY id').bind(entity, eid).all();
    const ids = await visibleProjectIds(env, req.user);
    return json({ ok: true, data: { files: rows.results.filter((r) => !r.project_id || ids.includes(r.project_id)) } });
  });
});

// ---------- Sales: lead timeline, follow-ups, visits ----------
async function leadAccess(env, user, id) {
  const lead = await env.DB.prepare('SELECT * FROM sal_leads WHERE id = ? AND deleted_at IS NULL').bind(id).first();
  if (!lead) return { err: json({ ok: false, error: 'Lead not found.' }, 404) };
  const seeAll = ['owner', 'pm'].includes(user.role) || (await getSetting(env, 'sales.share_all_leads')) === 'on';
  if (!seeAll && lead.assigned_to !== user.user_id) return { err: json({ ok: false, error: 'Not allowed.' }, 403) };
  if (lead.project_id && !(await visibleProjectIds(env, user)).includes(lead.project_id)) return { err: json({ ok: false, error: 'Not allowed.' }, 403) };
  return { lead };
}

router.get('/api/sales/leads/:id', async (req, env) => {
  return withAuth(req, env, 'sales', 'V', async (req, env) => {
    const { lead, err } = await leadAccess(env, req.user, Number(req.params.id));
    if (err) return err;
    const acts = await env.DB.prepare('SELECT a.*, u.name AS by_name FROM sal_activities a LEFT JOIN users u ON u.id = a.by_user WHERE a.lead_id = ? ORDER BY a.id DESC LIMIT 100').bind(lead.id).all();
    const visits = await env.DB.prepare('SELECT * FROM sal_visits WHERE lead_id = ? AND deleted_at IS NULL ORDER BY visit_at DESC').bind(lead.id).all();
    return json({ ok: true, data: { lead, activities: acts.results, visits: visits.results } });
  });
});

const LEAD_FLOW = ['new', 'contacted', 'interested', 'visit_scheduled', 'visited', 'negotiating', 'booked', 'lost'];
router.post('/api/sales/leads/:id/activity', async (req, env) => {
  return withAuth(req, env, 'sales', 'E', async (req, env) => {
    const { lead, err } = await leadAccess(env, req.user, Number(req.params.id));
    if (err) return err;
    const b = await req.json();
    const type = ['call', 'whatsapp', 'note', 'email'].includes(b.type) ? b.type : 'note';
    // Logging a call without saying when to call next is how leads go cold: next follow-up is mandatory unless the lead is closed.
    const closing = ['booked', 'lost'].includes(b.status);
    if (type === 'call' && !b.next_followup_at && !closing) return json({ ok: false, error: 'Pick the next follow-up date before saving a call.' }, 400);
    if (b.status && !LEAD_FLOW.includes(b.status)) return json({ ok: false, error: 'Unknown status.' }, 400);
    if (b.status && b.status !== lead.status) {
      if (b.status === 'booked') return json({ ok: false, error: 'A lead becomes Booked only when you book a flat for them.' }, 400);
      if (!(LEAD_TRANSITIONS[lead.status] || []).includes(b.status)) return json({ ok: false, error: `A ${lead.status.replace('_', ' ')} lead cannot be moved to ${b.status.replace('_', ' ')}.` }, 400);
      if (lead.status === 'lost' && !['owner', 'pm'].includes(req.user.role)) return json({ ok: false, error: 'Only a manager can reopen a lost lead.' }, 403);
    }
    const now = nowStr();
    const stmts = [env.DB.prepare('INSERT INTO sal_activities (lead_id, type, outcome, note, by_user, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(lead.id, type, b.outcome || '', b.note || '', req.user.user_id, now),
      env.DB.prepare(`UPDATE sal_leads SET last_contact_at = ?, first_contact_at = COALESCE(first_contact_at, ?), next_followup_at = ?, status = CASE WHEN ? IS NOT NULL THEN ? WHEN status = 'new' THEN 'contacted' ELSE status END WHERE id = ?`)
        .bind(now, now, closing ? null : (b.next_followup_at || lead.next_followup_at), b.status || null, b.status || null, lead.id)];
    await env.DB.batch(stmts);
    return json({ ok: true });
  });
});

router.post('/api/sales/leads/:id/visit', async (req, env) => {
  return withAuth(req, env, 'sales', 'E', async (req, env) => {
    const { lead, err } = await leadAccess(env, req.user, Number(req.params.id));
    if (err) return err;
    const b = await req.json();
    if (!b.visit_at) return json({ ok: false, error: 'Pick the visit date and time.' }, 400);
    const now = nowStr();
    const r = await env.DB.prepare('INSERT INTO sal_visits (lead_id, project_id, visit_at, status, by_user, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(lead.id, lead.project_id, b.visit_at, 'scheduled', req.user.user_id, now).run();
    await env.DB.batch([env.DB.prepare("UPDATE sal_leads SET status = CASE WHEN status IN ('new','contacted','interested') THEN 'visit_scheduled' ELSE status END, next_followup_at = ? WHERE id = ?").bind(b.visit_at, lead.id),
      env.DB.prepare('INSERT INTO sal_activities (lead_id, type, note, by_user, created_at) VALUES (?, ?, ?, ?, ?)').bind(lead.id, 'visit', `Site visit scheduled for ${b.visit_at}`, req.user.user_id, now)]);
    return json({ ok: true, data: { id: r.meta.last_row_id } });
  });
});

router.post('/api/sales/visits/:id/status', async (req, env) => {
  return withAuth(req, env, 'sales', 'E', async (req, env) => {
    const v = await env.DB.prepare('SELECT * FROM sal_visits WHERE id = ? AND deleted_at IS NULL').bind(Number(req.params.id)).first();
    if (!v) return json({ ok: false, error: 'Visit not found.' }, 404);
    const { lead, err } = await leadAccess(env, req.user, v.lead_id);
    if (err) return err;
    const b = await req.json();
    if (!['done', 'no_show', 'cancelled'].includes(b.status)) return json({ ok: false, error: 'Unknown status.' }, 400);
    const fb = b.status === 'done' ? cleanFeedback(b, (await visitOptions(env, getSetting)).objections) : { interest: null, objection: null, next_step: null };
    await env.DB.batch([env.DB.prepare('UPDATE sal_visits SET status = ?, feedback = ?, interest = COALESCE(?, interest), objection = COALESCE(?, objection), next_step = COALESCE(?, next_step) WHERE id = ?').bind(b.status, b.feedback || '', fb.interest, fb.objection, fb.next_step, v.id),
      env.DB.prepare("UPDATE sal_leads SET status = CASE WHEN ? = 'done' THEN 'visited' ELSE status END WHERE id = ?").bind(b.status, lead.id),
      env.DB.prepare('INSERT INTO sal_activities (lead_id, type, outcome, note, by_user, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(lead.id, 'visit', b.status, b.feedback || '', req.user.user_id, nowStr())]);
    return json({ ok: true });
  });
});

// Follow-ups due today or overdue, and visits in the next 7 days (for the Sales home strip)
router.get('/api/sales/followups', async (req, env) => {
  return withAuth(req, env, 'sales', 'V', async (req, env) => {
    const user = req.user;
    const seeAll = ['owner', 'pm'].includes(user.role) || (await getSetting(env, 'sales.share_all_leads')) === 'on';
    const scope = user.scopeProject ? ' AND project_id = ' + Number(user.scopeProject) : '';
    const mine = seeAll ? '' : ' AND assigned_to = ' + Number(user.user_id);
    const leads = await env.DB.prepare(`SELECT id, name, phone, status, next_followup_at, project_id FROM sal_leads WHERE deleted_at IS NULL AND status NOT IN ('booked','lost') AND next_followup_at IS NOT NULL AND date(next_followup_at) <= date('now', '+0 days', '+5 hours', '+30 minutes')${scope}${mine} ORDER BY next_followup_at LIMIT 50`).all();
    const visits = await env.DB.prepare(`SELECT v.id, v.visit_at, v.status, l.name, l.phone, l.id AS lead_id FROM sal_visits v JOIN sal_leads l ON l.id = v.lead_id WHERE v.deleted_at IS NULL AND v.status = 'scheduled' AND date(v.visit_at) >= date('now') AND date(v.visit_at) <= date('now', '+7 days')${scope.replace('project_id', 'v.project_id')}${mine.replace('assigned_to', 'l.assigned_to')} ORDER BY v.visit_at LIMIT 50`).all();
    return json({ ok: true, data: { followups: leads.results, visits: visits.results } });
  });
});

// ---------- Sales: channel partners + brokerage payable ----------
router.get('/api/sales/partners', async (req, env) => {
  return withAuth(req, env, 'sales', 'V', async (req, env) => {
    if (!['owner', 'pm', 'accounts'].includes(req.user.role)) return json({ ok: false, error: 'Not allowed.' }, 403);
    const rows = await env.DB.prepare(`SELECT p.*,
      (SELECT COALESCE(SUM(CAST((SELECT COALESCE(SUM(r.amount_paise + r.tds_paise), 0) FROM sal_receipts r WHERE r.booking_id = b.id AND r.reversed_at IS NULL AND r.kind = 'principal') * COALESCE(b.brokerage_bp, p.brokerage_default_bp, 0) / 10000 AS INTEGER)), 0) FROM sal_bookings b WHERE b.channel_partner_id = p.id AND b.status <> 'cancelled' AND b.deleted_at IS NULL) AS earned_paise,
      (SELECT COALESCE(SUM(amount_paise), 0) FROM sal_brokerage_payments x WHERE x.partner_id = p.id AND x.reversed_at IS NULL) AS paid_paise
      FROM sal_partners p WHERE p.deleted_at IS NULL ORDER BY p.firm`).all();
    for (const r of rows.results) delete r.pan_enc;   // PAN is kept encrypted; only the last 4 digits (pan_last4) are shown
    return json({ ok: true, data: { partners: rows.results } });
  });
});

router.post('/api/sales/partners', async (req, env) => {
  return withAuth(req, env, 'sales', 'E', async (req, env) => {
    if (!['owner', 'pm', 'accounts'].includes(req.user.role)) return json({ ok: false, error: 'Not allowed.' }, 403);
    const b = await req.json();
    if (!b.firm) return json({ ok: false, error: 'Firm name is required.' }, 400);
    const dup = await findPartyMatch(env, { phone: b.phone, name: b.firm });
    const r = await env.DB.prepare('INSERT INTO sal_partners (firm, contact, phone, rera_no, brokerage_default_bp, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(b.firm, b.contact || '', b.phone || '', b.rera_no || '', Math.round(Number(b.brokerage_default_bp) || 0), nowStr()).run();
    await ensureParty(env, { table: 'broker', id: r.meta.last_row_id, name: b.firm, gstin: b.gstin, phone: b.phone, now: nowStr() });
    const warning = dup ? `Another party already uses this ${dup.matched_on === 'phone' ? 'phone number' : 'name'}: ${dup.name}. Check Parties if this is the same firm.` : null;
    return json({ ok: true, data: { id: r.meta.last_row_id, warning } });
  });
});

router.post('/api/sales/partners/:id/payments', async (req, env) => {
  return withAuth(req, env, 'sales', 'A', async (req, env) => {
    const b = await req.json();
    const amount = Math.round(Number(b.amount_paise) || 0);
    if (!(amount > 0)) return json({ ok: false, error: 'Amount is required.' }, 400);
    const pid = Number(req.params.id);
    const bk = b.booking_id ? await env.DB.prepare('SELECT id FROM sal_bookings WHERE id = ? AND channel_partner_id = ?').bind(Number(b.booking_id), pid).first() : await env.DB.prepare('SELECT id FROM sal_bookings WHERE channel_partner_id = ? ORDER BY id DESC LIMIT 1').bind(pid).first();
    if (!bk) return json({ ok: false, error: 'This partner has no bookings yet.' }, 400);
    { const blk = await partnerPayBlock(env, pid, getSetting); if (blk) return json({ ok: false, error: blk, code: 'partner_kyc' }, 409); }
    await env.DB.prepare('INSERT INTO sal_brokerage_payments (booking_id, partner_id, amount_paise, tds_paise, paid_on, mode, ref_no, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(bk.id, pid, amount, Math.round(Number(b.tds_paise) || 0), b.paid_on || nowStr().substring(0, 10), b.mode || 'bank', b.ref_no || '', nowStr()).run();
    return json({ ok: true });
  });
});

// ---------- Reports: lead funnel, sources, response time ----------
router.get('/api/reports/funnel', async (req, env) => {
  return withAuth(req, env, 'reports', 'V', async (req, env) => {
    if (!userCan(req.user, 'sales', 'V')) return json({ ok: false, error: 'Not allowed.' }, 403);
    const scope = req.user.scopeProject ? ' AND project_id = ' + Number(req.user.scopeProject) : '';
    const seeAll = ['owner', 'pm', 'accounts', 'viewer'].includes(req.user.role) || (await getSetting(env, 'sales.share_all_leads')) === 'on';
    const mine = seeAll ? '' : ' AND assigned_to = ' + Number(req.user.user_id);
    const [status, source, [resp], [vis]] = await readTogether(env.DB, [
      env.DB.prepare(`SELECT status, COUNT(*) AS n FROM sal_leads WHERE deleted_at IS NULL${scope}${mine} GROUP BY status`),
      env.DB.prepare(`SELECT source, COUNT(*) AS n, SUM(status = 'booked') AS booked FROM sal_leads WHERE deleted_at IS NULL${scope}${mine} GROUP BY source ORDER BY n DESC`),
      env.DB.prepare(`SELECT AVG((julianday(first_contact_at) - julianday(created_at)) * 24) AS hrs, COUNT(*) AS n FROM sal_leads WHERE deleted_at IS NULL AND first_contact_at IS NOT NULL${scope}${mine}`),
      env.DB.prepare(`SELECT COUNT(DISTINCT l.id) AS visited, COUNT(DISTINCT CASE WHEN l.status = 'booked' THEN l.id END) AS booked FROM sal_visits v JOIN sal_leads l ON l.id = v.lead_id
      WHERE v.status = 'done' AND v.deleted_at IS NULL AND l.deleted_at IS NULL${scope.replace('project_id', 'l.project_id')}${mine.replace('assigned_to', 'l.assigned_to')}`),
    ]);
    return json({ ok: true, data: { status, source, avg_first_response_hours: resp.hrs == null ? null : Math.round(resp.hrs * 10) / 10, responded: resp.n,
      visit_to_booking: { visited: vis.visited, booked: vis.booked, pct: vis.visited ? Math.round((vis.booked * 1000) / vis.visited) / 10 : 0 } } });
  });
});

// ---------- Global search ----------
router.get('/api/search', async (req, env) => {
  return withAuth(req, env, 'projects', 'V', async (req, env) => {
    const q = String(new URL(req.url).searchParams.get('q') || '').trim();
    if (q.length < 2) return json({ ok: true, data: { results: [] } });
    const like = '%' + q.replace(/[%_\\]/g, '') + '%';
    const user = req.user; const ids = await visibleProjectIds(env, user);
    const out = []; const reads = [];   // each entry: [statement, what to do with one row]; all run in one trip
    if (!ids.length) return json({ ok: true, data: { results: [] } });
    const ph = ids.map(() => '?').join(',');
    reads.push([env.DB.prepare(`SELECT id, name, code FROM projects WHERE deleted_at IS NULL AND id IN (${ph}) AND (name LIKE ? OR code LIKE ?) LIMIT 5`).bind(...ids, like, like), (r) => out.push({ kind: 'Project', title: r.name, sub: r.code, route: 'projects' })]);
    if (userCan(user, 'drawings', 'V')) reads.push([env.DB.prepare(`SELECT code, title FROM drw_drawings WHERE deleted_at IS NULL AND project_id IN (${ph}) AND (code LIKE ? OR title LIKE ?) LIMIT 8`).bind(...ids, like, like), (r) => out.push({ kind: 'Drawing', title: r.code, sub: r.title, route: 'drawings' })]);
    if (userCan(user, 'approvals', 'V')) reads.push([env.DB.prepare(`SELECT name, status FROM apr_items WHERE deleted_at IS NULL AND project_id IN (${ph}) AND name LIKE ? LIMIT 6`).bind(...ids, like), (r) => out.push({ kind: 'Approval', title: r.name, sub: r.status, route: 'approvals' })]);
    if (userCan(user, 'sales', 'V')) {
      const seeAll = ['owner', 'pm'].includes(user.role) || (await getSetting(env, 'sales.share_all_leads')) === 'on';
      reads.push([seeAll ? env.DB.prepare('SELECT id, name, phone FROM sal_leads WHERE deleted_at IS NULL AND (name LIKE ? OR phone LIKE ?) LIMIT 8').bind(like, like) : env.DB.prepare('SELECT id, name, phone FROM sal_leads WHERE deleted_at IS NULL AND assigned_to = ? AND (name LIKE ? OR phone LIKE ?) LIMIT 8').bind(user.user_id, like, like), (r) => out.push({ kind: 'Lead', title: r.name, sub: r.phone, route: 'sales' })]);
      reads.push([env.DB.prepare(`SELECT b.customer_name, i.unit_no FROM sal_bookings b JOIN sal_inventory i ON i.id = b.unit_id WHERE b.deleted_at IS NULL AND b.project_id IN (${ph}) AND (b.customer_name LIKE ? OR i.unit_no LIKE ?) LIMIT 6`).bind(...ids, like, like), (r) => out.push({ kind: 'Booking', title: r.customer_name, sub: 'Flat ' + r.unit_no, route: 'sales' })]);
    }
    if (userCan(user, 'procurement', 'V') && user.role !== 'site') {
      reads.push([env.DB.prepare('SELECT name, phone FROM pro_vendors WHERE deleted_at IS NULL AND (name LIKE ? OR phone LIKE ?) LIMIT 6').bind(like, like), (r) => out.push({ kind: 'Vendor', title: r.name, sub: r.phone || '', route: 'procurement' })]);
      reads.push([env.DB.prepare(`SELECT po_no, status FROM pro_pos WHERE deleted_at IS NULL AND project_id IN (${ph}) AND po_no LIKE ? LIMIT 6`).bind(...ids, like), (r) => out.push({ kind: 'PO', title: r.po_no, sub: r.status, route: 'procurement' })]);
    }
    reads.push([env.DB.prepare(`SELECT title, category, module, audience FROM documents WHERE deleted_at IS NULL AND (series_key IS NULL OR series_key NOT LIKE 'brand:%') AND (project_id IS NULL OR project_id IN (${ph})) AND title LIKE ? LIMIT 8`).bind(...ids, like), (r) => {
      if (r.module === 'brochure' && r.audience !== 'customer' && !['owner', 'pm'].includes(user.role)) return;
      if (!docVisible(user, r)) return;
      out.push({ kind: r.module === 'brochure' ? 'Brochure' : 'Document', title: r.title, sub: r.category || '', route: r.module === 'brochure' ? 'brochures' : 'documents' });
    }]);
    const found = await readTogether(env.DB, reads.map(([st]) => st));
    found.forEach((rows, n) => rows.forEach(reads[n][1]));
    return json({ ok: true, data: { results: out.slice(0, 40) } });
  });
});

// ---------- Google Drive storage routing (Mode G) ----------
async function driveReady(env) {
  return (await getSettingRaw(env, 'storage.driver')) === 'gdrive' && (await getSettingRaw(env, 'storage.gdrive.status')) === 'connected';
}

async function driveToken(env, force) {
  const enc = await getSettingRaw(env, 'storage.gdrive.access_token_enc');
  const exp = await getSettingRaw(env, 'storage.gdrive.access_expires_at');
  if (!force && enc && exp && new Date(String(exp).replace(' ', 'T') + (String(exp).includes('Z') ? '' : 'Z')).getTime() > Date.now() + 60000) return decryptSetting(env, enc);
  const refreshEnc = await getSettingRaw(env, 'storage.gdrive.refresh_token_enc');
  if (!refreshEnc) throw new gdrive.GDriveError('Google Drive is not connected.', 'needs_reconnect');
  try {
    const r = await gdrive.refreshAccessToken(env, refreshEnc);
    await setSettingRaw(env, 'storage.gdrive.access_token_enc', await encryptSetting(env, r.access_token), null);
    await setSettingRaw(env, 'storage.gdrive.access_expires_at', new Date(Date.now() + (r.expires_in || 3000) * 1000).toISOString(), null);
    return r.access_token;
  } catch (e) {
    if (e.code === 'invalid_grant') await setSettingRaw(env, 'storage.gdrive.status', 'needs_reconnect', null);
    throw e;
  }
}

// Run a Drive call; on an expired token refresh once and retry.
async function withDrive(env, fn) {
  let token = await driveToken(env, false);
  try { return await fn(token); }
  catch (e) {
    if (e.code === 'invalid_token') return fn(await driveToken(env, true));
    throw e;
  }
}

// doc = { module, category }: decides the section folder (core/drivefolders.js).
async function driveUpload(env, file, projectId, doc = {}) {
  const buf = await file.arrayBuffer();
  return withDrive(env, async (token) => {
    const folder = await driveFolders.uploadFolder(env, token, projectId, doc);
    const session = await gdrive.resumableUploadInit(env, token, file.name || 'file', file.type, folder, buf.byteLength);
    const meta = await gdrive.resumableUploadPut(env, token, session, buf, buf.byteLength, file.type);
    return { fileId: meta.id, md5: meta.md5Checksum || null, folder };
  });
}

const INLINE_MIME = /^(image\/(png|jpe?g|webp|gif)|application\/pdf|text\/plain|audio\/(webm|ogg|mp4|mpeg|aac|x-m4a))$/;
// A project's picture shows on every visit, so the phone keeps it for a week (a new picture is a new document number). All other files are never kept.
const docCache = (doc) => (doc.category === 'project_photo' ? 'private, max-age=604800' : 'private, no-store');
async function driveResponse(env, doc, req, disposition) {
  let upstream;
  try {
    upstream = await withDrive(env, (token) => gdrive.getDriveFile(env, token, doc.drive_file_id, req.headers.get('range')));
  } catch (e) {
    return new Response('Files from Google Drive are paused right now. Ask the Owner to reconnect Google Drive.', { status: 503 });
  }
  const h = new Headers({
    'Content-Type': doc.mime || 'application/octet-stream',
    'Content-Disposition': `${disposition}; filename*=UTF-8''${encodeURIComponent(doc.title)}`,
    'Cache-Control': docCache(doc), 'X-Content-Type-Options': 'nosniff',
  });
  if (disposition === 'inline' && !/pdf/i.test(doc.mime || '')) h.set('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  for (const k of ['content-length', 'content-range', 'accept-ranges']) if (upstream.headers.get(k)) h.set(k, upstream.headers.get(k));
  return new Response(upstream.body, { status: upstream.status, headers: h });
}


registerFinance(router, { withAuth, json, serverError, visibleProjectIds, userCan, getSetting, nowStr, encryptSetting, decryptSetting, printBrand });
registerMfa(router, { json, serverError, getCurrentUser, getSetting, nowStr, encryptSetting, decryptSetting, checkRateLimit, createSession, setSessionCookie, safeUser, withAuth, clientIp });
registerImporter(router, { withAuth, json, serverError, visibleProjectIds, nowStr, encryptSetting });
registerPrivacy(router, { withAuth, json, serverError, nowStr, decryptSetting });
registerReports(router, { withAuth, json, serverError, visibleProjectIds, getSetting, nowStr });
registerProcurement2(router, { withAuth, json, serverError, visibleProjectIds, nowStr, csvBom, getCurrentUser, userCan, grnStockStatements, stockItemExists, getSetting });
registerStores(router, { withAuth, json, serverError, visibleProjectIds, nowStr, csvBom, woInProject, approvedWosForProject });
registerPartyDocs(router, { withAuth, json, serverError, nowStr, getSetting });
registerExpiry(router, { withAuth, json, serverError, visibleProjectIds });
registerParties(router, { withAuth, json, serverError, nowStr, decryptSetting });
registerKpi(router, { withAuth, json, serverError, visibleProjectIds, getSetting, csvBom });
registerDelegation(router, { withAuth, json, serverError, nowStr });
registerProfile(router, { withAuth, json, serverError, visibleProjectIds, nowStr, getSetting, printBrand, csvBom });
registerFeasibility(router, { withAuth, json, serverError, visibleProjectIds, nowStr });
registerVisits(router, { withAuth, json, serverError, visibleProjectIds, getSetting, nowStr, leadAccess, csvBom });
registerProjectPlus(router, { withAuth, json, serverError, visibleProjectIds, nowStr, getSetting, userCan });
registerProjStart(router, { withAuth, json, serverError, nowStr });
registerBd(router, { withAuth, json, serverError, nowStr, getSetting, defaultBrandId, loadMumbaiTemplate, feasibilityFromStudy, societyForProject, limitRefusal, companyCity });
registerQuality(router, { withAuth, json, serverError, visibleProjectIds, nowStr, getSetting, userCan });
registerRera(router, { withAuth, json, serverError, visibleProjectIds, nowStr, getSetting, csvBom });
registerAi(router, { withAuth, json, serverError, visibleProjectIds, nowStr, getSetting, userCan, checkRateLimit });
registerProfessionals(router, { withAuth, json, serverError, nowStr, encryptSetting, decryptSetting });
registerPetty(router, { withAuth, json, serverError, visibleProjectIds, nowStr, getSetting, csvBom });
registerContractors(router, { withAuth, json, serverError, visibleProjectIds, nowStr, getSetting, encryptSetting, decryptSetting, printBrand, csvBom, headBelongsToProject,
  onWoApproved: (env, wo) => checkHeadOver(env, getSetting, nowStr, wo.project_id, [wo.budget_head_id]), boqItemInProject, drawingInProject, stockItemExists, issuedForWo });
registerBudget(router, { withAuth, json, serverError, visibleProjectIds, nowStr, getSetting, csvBom, boqProgressCon, boqProgressPo });
registerSalesOps(router, { withAuth, json, serverError, visibleProjectIds, userCan, getSetting, nowStr, encryptSetting, clientIp, checkRateLimit });
registerSiteBoard(router, { withAuth, json, serverError, visibleProjectIds, getSetting });
registerPossession(router, { withAuth, json, serverError, visibleProjectIds });
registerRedevelopment(router, { withAuth, json, serverError, visibleProjectIds, nowStr, getSetting, csvBom, encryptSetting, decryptSetting,
  // when the consent threshold is crossed, leave a note on the project's "Society consent" approval row (approvals stays in this file, not in the module)
  onConsent: (env, p) => env.DB.prepare("UPDATE apr_items SET notes = ?1 WHERE project_id = ?2 AND deleted_at IS NULL AND name LIKE 'Society consent%'")
    .bind(`${p.reached ? 'Threshold reached' : 'Dropped below the threshold'} (${p.text}) on ${new Date(Date.now() + 19800000).toISOString().substring(0, 10)}. Confirm the required majority with your advocate.`, p.society.project_id).run() });
registerDashExtras(router, { withAuth, json, serverError, visibleProjectIds, getSetting, csvBom });
registerStatements(router, { withAuth, json, serverError, visibleProjectIds, nowStr, getSetting });
registerEnquiry(router, { json, serverError, nowStr, getSetting, clientIp, checkRateLimit, printBrand });
registerTally(router, { withAuth, json, serverError, visibleProjectIds, nowStr, getSetting, setSetting });
registerBank(router, { withAuth, json, serverError, visibleProjectIds, nowStr, getSetting, csvBom });
registerBulkDemands(router, { withAuth, json, serverError, visibleProjectIds, getSetting, nowStr, printBrand, csvBom });
registerM2Gaps(router, { withAuth, json, serverError, visibleProjectIds, getSetting, nowStr, encryptSetting });
registerAreas(router, { withAuth, json, serverError, visibleProjectIds, nowStr });
registerM4Letters(router, { withAuth, json, serverError, visibleProjectIds, getSetting, nowStr, printBrand });
registerM5(router, { withAuth, json, serverError, visibleProjectIds, getSetting, nowStr, printBrand });
registerM5b(router, { withAuth, json, serverError, visibleProjectIds, getSetting, nowStr, printBrand, sendMail, publicBase, clientIp, checkRateLimit });
registerBuyerLinks(router, { withAuth, json, serverError, visibleProjectIds, nowStr, getSetting, printBrand, clientIp, checkRateLimit });
registerM4Gaps(router, { withAuth, json, serverError, visibleProjectIds, getSetting, nowStr });
registerM3Gaps(router, { withAuth, json, serverError, visibleProjectIds, getSetting, nowStr });
registerM2Step3(router, { withAuth, json, serverError, visibleProjectIds, nowStr });
registerM2Step2(router, { withAuth, json, serverError, visibleProjectIds, getSetting, nowStr, checkRateLimit, clientIp, printBrand });
registerSales3(router, { withAuth, json, serverError, visibleProjectIds, getSetting, nowStr, encryptSetting, decryptSetting, csvBom, printBrand, shared: salesShared });
registerSignup(router, { withAuth, json, serverError, nowStr, getCurrentUser, authFailure, mfaRequiredRoles, sendMail, escHtml, publicBase, clientIp, checkRateLimit });
registerDelete(router, { withAuth, json, serverError, visibleProjectIds, nowStr });
registerClearLogs(router, { withAuth, json, serverError });
registerSystem(router, { withAuth, json, serverError, nowStr, audit, sendMail, getCurrentUser, authFailure, checkRateLimit, get jobs() { return RUN_AGAIN; } });
registerPlatform(router, { withAuth, json, clientIp, checkRateLimit, sendMail });

// ---------- Branding routes ----------
router.get('/api/branding', async (req, env) => {
  return withAuth(req, env, 'branding', 'V', async (req, env) => {
    try {
      const u = new URL(req.url);
      const brandId = Number(u.searchParams.get('brand_id')) || (await defaultBrandId(env));
      const pid = Number(u.searchParams.get('override_project_id')) || null;
      const row = pid
        ? await env.DB.prepare('SELECT * FROM brand_profiles WHERE project_id = ?').bind(pid).first()
        : await env.DB.prepare('SELECT * FROM brand_profiles WHERE brand_id = ? AND project_id IS NULL').bind(brandId).first();
      const br = row ? { ...row } : { brand_id: brandId };
      br.brand_id = brandId;
      const last4 = async (enc) => { try { const v = enc ? await decryptSetting(env, enc) : ''; return v ? '••••' + v.slice(-4) : ''; } catch (e) { return ''; } };
      // PAN and bank account number: only the Owner sees even the masked form (§4.5); ciphertext never leaves the server.
      br.pan_masked = req.user.role === 'owner' ? await last4(br.pan_enc) : null;
      br.bank_account_masked = req.user.role === 'owner' ? await last4(br.bank_account_enc) : null;
      delete br.pan_enc; delete br.bank_account_enc;
      if (!['owner', 'accounts'].includes(req.user.role)) { br.bank_name = ''; br.bank_branch = ''; br.bank_ifsc = ''; br.bank_account_name = ''; }
      br.pictures = await brandPictures(env, brandId);
      return json({ ok: true, data: { branding: row ? br : { brand_id: brandId, pictures: br.pictures } } });
    } catch (e) {
      return serverError(e, 'branding');
    }
  });
});

// ---------- Brands (several brands in one CRM) ----------
router.get('/api/brands', async (req, env) => {
  return withAuth(req, env, 'branding', 'V', async (req, env) => {
    const rows = await env.DB.prepare(`SELECT b.id, b.name, b.is_default, (SELECT COUNT(*) FROM projects p WHERE p.brand_id = b.id AND p.deleted_at IS NULL) AS projects FROM brands b WHERE b.deleted_at IS NULL ORDER BY b.is_default DESC, b.name`).all();
    return json({ ok: true, data: { brands: rows.results } });
  });
});

router.post('/api/brands', async (req, env) => {
  return withAuth(req, env, 'branding', 'E', async (req, env) => {
    if (req.user.role !== 'owner') return json({ ok: false, error: 'Only the Owner can add a brand.' }, 403);
    const name = String((await req.json()).name || '').trim();
    if (!name) return json({ ok: false, error: 'Brand name is required.' }, 400);
    try {
      const r = await env.DB.prepare('INSERT INTO brands (name, created_at) VALUES (?, ?)').bind(name, nowStr()).run();
      await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'create', 'brands', ?, ?, ?)`).bind(req.user.user_id, r.meta.last_row_id, `Added brand ${name}`, nowStr()).run();
      return json({ ok: true, data: { id: r.meta.last_row_id } });
    } catch (e) {
      return json({ ok: false, error: /UNIQUE/.test(e.message) ? 'A brand with that name already exists.' : 'brand-create: ' + e.message }, /UNIQUE/.test(e.message) ? 400 : 500);
    }
  });
});

router.put('/api/brands/:id', async (req, env) => {
  return withAuth(req, env, 'branding', 'E', async (req, env) => {
    if (req.user.role !== 'owner') return json({ ok: false, error: 'Only the Owner can change a brand.' }, 403);
    const id = Number(req.params.id);
    const b = await req.json();
    const cur = await env.DB.prepare('SELECT * FROM brands WHERE id = ? AND deleted_at IS NULL').bind(id).first();
    if (!cur) return json({ ok: false, error: 'Brand not found.' }, 404);
    const stmts = [];
    if (b.name) stmts.push(env.DB.prepare('UPDATE brands SET name = ? WHERE id = ?').bind(String(b.name).trim(), id));
    if (b.is_default) { stmts.push(env.DB.prepare('UPDATE brands SET is_default = 0 WHERE id != ?').bind(id)); stmts.push(env.DB.prepare('UPDATE brands SET is_default = 1 WHERE id = ?').bind(id)); }
    if (stmts.length) await env.DB.batch(stmts);
    return json({ ok: true });
  });
});

router.delete('/api/brands/:id', async (req, env) => {
  return withAuth(req, env, 'branding', 'E', async (req, env) => {
    if (req.user.role !== 'owner') return json({ ok: false, error: 'Only the Owner can remove a brand.' }, 403);
    const id = Number(req.params.id);
    const cur = await env.DB.prepare('SELECT * FROM brands WHERE id = ? AND deleted_at IS NULL').bind(id).first();
    if (!cur) return json({ ok: false, error: 'Brand not found.' }, 404);
    if (cur.is_default) return json({ ok: false, error: 'The default brand cannot be removed. Make another brand the default first.' }, 400);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM projects WHERE brand_id = ? AND deleted_at IS NULL').bind(id).first();
    if (Number(n.n) > 0) return json({ ok: false, error: 'Move this brand\'s projects to another brand first.' }, 400);
    await env.DB.prepare('UPDATE brands SET deleted_at = ? WHERE id = ?').bind(nowStr(), id).run();
    return json({ ok: true });
  });
});

router.post('/api/branding', async (req, env) => {
  return withAuth(req, env, 'branding', 'E', async (req, env) => {
    try {
      const user = req.user;
      const body = await req.json();
      const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
      const fields = ['legal_name', 'trade_name', 'tagline', 'address', 'phone', 'email', 'website', 'gstin', 'cin_or_llpin', 'promoter_rera_ref',
        'bank_account_name', 'bank_name', 'bank_branch', 'bank_ifsc', 'signatory_name', 'signatory_title',
        'footer_text', 'wa_intro_text', 'colour_primary', 'colour_secondary', 'colour_accent', 'letterhead_mode',
        'margin_top_mm', 'margin_bottom_mm', 'margin_side_mm'];
      const defaults = { colour_primary: '#1d4ed8', letterhead_mode: 'generated', margin_top_mm: 45, margin_bottom_mm: 30, margin_side_mm: 20 };
      for (const cf of ['colour_primary', 'colour_secondary', 'colour_accent']) {
        if (body[cf] && !/^#[0-9a-fA-F]{3,8}$/.test(body[cf])) return json({ ok: false, error: 'Colours must look like #1d4ed8.' }, 400);
      }
      const vals = fields.map((f) => (body[f] !== undefined && body[f] !== '' ? body[f] : (defaults[f] ?? '')));
      const projectId = body.project_id ? Number(body.project_id) : null;
      const brandId = projectId ? await brandIdForProject(env, projectId) : (Number(body.brand_id) || (await defaultBrandId(env)));
      if (!(await env.DB.prepare('SELECT id FROM brands WHERE id = ? AND deleted_at IS NULL').bind(brandId).first())) return json({ ok: false, error: 'Unknown brand.' }, 400);
      const existing = projectId
        ? await env.DB.prepare('SELECT id FROM brand_profiles WHERE project_id = ?').bind(projectId).first()
        : await env.DB.prepare('SELECT id FROM brand_profiles WHERE brand_id = ? AND project_id IS NULL').bind(brandId).first();
      if (!['generated', 'bands', 'image'].includes(vals[fields.indexOf('letterhead_mode')])) return json({ ok: false, error: 'Unknown letterhead style.' }, 400);
      if (!userCan(user, 'branding', 'E')) return json({ ok: false, error: 'Not allowed.' }, 403);
      const secret = {};
      if (body.pan) secret.pan_enc = await encryptSetting(env, String(body.pan).trim().toUpperCase());
      if (body.bank_account) secret.bank_account_enc = await encryptSetting(env, String(body.bank_account).replace(/\s+/g, ''));
      const sk = Object.keys(secret);
      if (existing) {
        if (sk.length) await env.DB.prepare(`UPDATE brand_profiles SET ${sk.map((k) => k + ' = ?').join(', ')} WHERE id = ?`).bind(...sk.map((k) => secret[k]), existing.id).run();
        await env.DB.prepare(`UPDATE brand_profiles SET ${fields.map((f) => f + ' = ?').join(', ')}, updated_by = ?, updated_at = ? WHERE id = ?`)
          .bind(...vals, user.user_id, now, existing.id).run();
      } else {
        await env.DB.prepare(`INSERT INTO brand_profiles (project_id, brand_id, ${[...fields, ...sk].join(', ')}, updated_by, updated_at, created_at) VALUES (?, ?, ${[...fields, ...sk].map(() => '?').join(', ')}, ?, ?, ?)`)
          .bind(projectId, brandId, ...vals, ...sk.map((k) => secret[k]), user.user_id, now, now).run();
      }
      await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, 'brand_profiles', ?, ?, ?)`).bind(user.user_id, 'create', 0, 'Updated company branding', now).run();
      return json({ ok: true });
    } catch (e) {
      return serverError(e, 'branding-set');
    }
  });
});

// ---------- Share links routes ----------
// Share links a person may see and switch off: the Owner all; others those on their projects, or ones they made themselves.
// Binds ?1 = JSON list of visible project ids, ?2 = user id, ?3 = role.
const SHARE_SCOPE = "(?3 = 'owner' OR sl.project_id IN (SELECT value FROM json_each(?1)) OR (sl.project_id IS NULL AND sl.created_by = ?2))";
router.get('/api/share-links', async (req, env) => {
  return withAuth(req, env, 'share_links', 'V', async (req, env) => {
    try {
      const rows = await env.DB.prepare(`SELECT sl.id, sl.recipient_label, sl.expires_at, sl.max_views, sl.view_count, sl.last_viewed_at, sl.created_at, d.title FROM share_links sl JOIN documents d ON d.id = sl.document_id WHERE sl.revoked_at IS NULL AND ${SHARE_SCOPE} ORDER BY sl.created_at DESC LIMIT 50`).bind(JSON.stringify(await visibleProjectIds(env, req.user)), req.user.user_id, req.user.role).all();
      return json({ ok: true, data: { links: rows.results } });
    } catch (e) {
      return serverError(e, 'share-list');
    }
  });
});

router.post('/api/share-links', async (req, env) => {
  return withAuth(req, env, 'share_links', 'C', async (req, env) => {
    try {
      const user = req.user;
      const body = await req.json();
      const { document_id, expires_at, max_views, recipient_label } = body;
      if (!document_id) return json({ ok: false, error: 'Document is required.' }, 400);
      const doc = await env.DB.prepare('SELECT id, title, project_id, audience FROM documents WHERE id = ? AND deleted_at IS NULL').bind(Number(document_id)).first();
      if (!doc) return json({ ok: false, error: 'Document not found.' }, 404);
      if (doc.project_id && !(await visibleProjectIds(env, user)).includes(doc.project_id)) return json({ ok: false, error: 'Not allowed.' }, 403);
      if (doc.audience !== 'customer') return json({ ok: false, error: 'This file is internal. Only files marked "can be shared with customers" can be sent.' }, 400);
      const days = Number(await getSetting(env, 'share.default_expiry_days')) || 14;
      // a link always expires: a chosen expiry must be a real date between now and one year ahead (§7.10)
      let expiry = new Date(Date.now() + days * 86400000).toISOString().replace('T', ' ').substring(0, 19);
      if (expires_at) {
        const t = Date.parse(String(expires_at).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(expires_at)) || String(expires_at).length <= 10 ? '' : 'Z'));
        if (!Number.isFinite(t) || t <= Date.now() || t > Date.now() + 366 * 86400000) return json({ ok: false, error: 'The link must expire on a date within the next year.' }, 400);
        expiry = new Date(t).toISOString().replace('T', ' ').substring(0, 19);
      }
      if (max_views !== undefined && max_views !== null && max_views !== '' && !(Number.isInteger(Number(max_views)) && Number(max_views) >= 1 && Number(max_views) <= 1000)) return json({ ok: false, error: 'The number of views must be between 1 and 1000.' }, 400);
      const token = crypto.getRandomValues(new Uint8Array(32));
      const tokenHash = await crypto.subtle.digest('SHA-256', token);
      const tokenB64 = bytesToBase64(token).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      const hashB64 = bytesToBase64(new Uint8Array(tokenHash));
      const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
      const result = await env.DB.prepare(`INSERT INTO share_links (token_hash, document_id, project_id, recipient_label, created_by, expires_at, max_views, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).bind(hashB64, doc.id, doc.project_id, recipient_label || '', user.user_id, expiry, max_views || null, now).run();
      await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, 'share_links', ?, ?, ?)`).bind(user.user_id, 'create', result.meta.last_row_id, `Created share link`, now).run();
      return json({ ok: true, data: { token: tokenB64, link: `/s/${tokenB64}` } });
    } catch (e) {
      return serverError(e, 'share-create');
    }
  });
});

router.post('/api/share-links/:id/revoke', async (req, env) => {
  return withAuth(req, env, 'share_links', 'E', async (req, env) => {
    const id = Number(req.params.id);
    const r = await env.DB.prepare(`UPDATE share_links AS sl SET revoked_at = ?4, revoked_by = ?5 WHERE sl.id = ?6 AND revoked_at IS NULL AND ${SHARE_SCOPE}`).bind(JSON.stringify(await visibleProjectIds(env, req.user)), req.user.user_id, req.user.role, nowStr(), req.user.user_id, id).run();
    if (!r.meta.changes) return json({ ok: false, error: 'That link is not one of yours, or it is already switched off.' }, 404);
    await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'revoke', 'share_links', ?, 'Revoked a customer link', ?)`).bind(req.user.user_id, id, nowStr()).run();
    return json({ ok: true });
  });
});

// ---------- Email routes ----------
router.get('/api/email/settings', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'V', async (req, env) => {
    const c = await getEmailConfig(env, { own: true });   // this company's own settings only, never the main company's sender
    const shared = !emailReady(c) && !!(await getEmailConfig(env)).shared;
    return json({ ok: true, data: { provider: c.provider, host: c.host, port: c.port, security: c.security, username: c.username, from_name: c.fromName, from_email: c.fromEmail,
      password_set: !!c.password, brevo_key_set: !!c.brevoKey, otp_enabled: (await getSetting(env, 'email.otp_enabled')) === 'on', shared_sender: shared } });
  });
});

router.post('/api/email/settings', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'E', async (req, env) => {
    const b = await req.json();
    const uid = req.user.user_id;
    const set = (k, v) => setSetting(env, k, v, uid);
    if (!['smtp', 'brevo_api'].includes(b.provider || 'smtp')) return json({ ok: false, error: 'Unknown provider.' }, 400);
    await set('email.provider', b.provider || 'smtp');
    await set('smtp.host', String(b.host || '').trim());
    await set('smtp.port', Number(b.port) || 465);
    await set('smtp.security', b.security === 'starttls' ? 'starttls' : 'ssl');
    await set('smtp.username', String(b.username || '').trim());
    await set('smtp.from_name', String(b.from_name || 'NirmaanCRM').trim());
    await set('smtp.from_email', String(b.from_email || '').trim());
    if (b.password) await set('smtp.password', String(b.password));       // stored AES-GCM encrypted with APP_KEY
    if (b.brevo_key) await set('brevo.api_key', String(b.brevo_key));
    await set('email.otp_enabled', 'off');                                // must pass a fresh test before codes are offered
    await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'update', 'settings', 0, 'Changed email settings', ?)`).bind(uid, nowStr()).run();
    return json({ ok: true });
  });
});

// Sends a test message to the logged-in Owner only (never to an arbitrary address).
router.post('/api/email/test', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'E', async (req, env) => {
    const result = await sendMail(env, req.user.email, 'NirmaanCRM test email', '<h2>It works</h2><p>This is a test email from your NirmaanCRM system.</p>', { template: 'test' });
    if (result.sent) await setSetting(env, 'email.otp_enabled', 'on', req.user.user_id);
    return json({ ok: true, data: { sent: result.sent, error: result.error, to: req.user.email } });
  });
});

router.post('/api/email/digest-now', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'E', async (req, env) => {
    const r = await sendDigest(env, req.user.email);
    return json({ ok: true, data: { sent: r.sent, error: r.error } });
  });
});

router.post('/api/email/retry', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'E', async (req, env) => {
    await retryFailedEmails(env);
    return json({ ok: true });
  });
});

router.get('/api/email/log', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'V', async (req, env) => {
    try {
      // "Clear" (Owner) hides older emails from Recent emails; rows stay because the daily send cap and bulk demand runs count them.
      const all = new URL(req.url).searchParams.get('show_cleared') === '1' && req.user.role === 'owner';
      const rows = await env.DB.prepare(`SELECT * FROM email_log ${all ? '' : "WHERE id >= COALESCE((SELECT value FROM counters WHERE key = 'email.cleared_before_id'), 0)"} ORDER BY created_at DESC, id DESC LIMIT 50`).all();
      return json({ ok: true, data: { emails: rows.results } });
    } catch (e) {
      return serverError(e, 'email-log');
    }
  });
});

router.get('/api/auth/methods', async (req, env) => json({ ok: true, data: { otp: (await getSetting(env, 'email.otp_enabled')) === 'on' } }));

router.post('/api/auth/otp/send', async (req, env) => {
  try {
    if ((await getSetting(env, 'email.otp_enabled')) !== 'on') return json({ ok: false, error: 'Login by email code is not switched on.' }, 400);
    const email = String((await req.json()).email || '').trim().toLowerCase();
    if (!email) return json({ ok: false, error: 'Please enter your email.' }, 400);
    const ip = req.headers.get('cf-connecting-ip') || 'x';
    const rl1 = await checkRateLimit(env, `otp-send:${email}`, 3, 15);
    const rl2 = await checkRateLimit(env, `otp-send-ip:${ip}`, 10, 15);
    if (!rl1.allowed || !rl2.allowed) return json({ ok: false, error: 'Too many requests. Try again in 15 minutes.' }, 429);
    const user = await env.DB.prepare('SELECT id, email, name FROM users WHERE lower(email) = ? AND active = 1 AND deleted_at IS NULL').bind(email).first();
    if (user) {
      const code = await createOtpCode(env, user.email);
      await sendMail(env, user.email, 'Your NirmaanCRM login code', `<h2>Your login code</h2><p style="font-size:28px;letter-spacing:4px"><b>${code}</b></p><p>It works for 10 minutes. If you did not ask for it, ignore this email.</p>`, { template: 'otp' });
    }
    // Same answer whether or not the account exists.
    return json({ ok: true, data: { message: 'If that email belongs to an active account, a code is on its way.' } });
  } catch (e) {
    return json({ ok: false, error: 'Could not send the code.' }, 500);
  }
});

router.post('/api/auth/otp/verify', async (req, env) => {
  try {
    const b = await req.json();
    const email = String(b.email || '').trim().toLowerCase();
    if (!email || !b.code) return json({ ok: false, error: 'Email and code are required.' }, 400);
    const rl = await checkRateLimit(env, `otp-verify:${email}`, 10, 15);
    if (!rl.allowed) return json({ ok: false, error: 'Too many tries. Try again in 15 minutes.' }, 429);
    const u = await env.DB.prepare('SELECT email FROM users WHERE lower(email) = ? AND deleted_at IS NULL').bind(email).first();
    const result = u ? await verifyOtpCode(env, u.email, b.code) : { ok: false, error: 'That code is not right.' };
    if (!result.ok) return json({ ok: false, error: result.error }, 400);
    const user = result.user;
    const early = await mfaChallenge(env, user.id);
    if (early) return json({ ok: true, data: { mfa_required: true, mfa_token: early } });
    const session = await createSession(env, user.id, req.headers.get('user-agent') || '');
    await env.DB.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(nowStr(), user.id).run();
    const res = json({ ok: true, data: { user: safeUser({ user_id: user.id, ...user }), must_change_password: !!user.must_change_password } });
    setSessionCookie(res, session.token, session.expiresAt);
    return res;
  } catch (e) {
    return json({ ok: false, error: 'Could not check the code.' }, 500);
  }
});

// ---------- "Forgot password?" (sign-in screen) ----------
// Same answer whether or not the email has an account, and the lookup, link and email happen after the answer is sent
// (ctx.waitUntil) so the reply time does not give it away either. The link goes to this company's own address.
router.post('/api/auth/password/forgot', async (req, env) => {
  try {
    if (req.headers.get('X-NirmaanCRM') !== '1') return json({ ok: false, error: 'Invalid request.' }, 403);
    const email = String((await req.json()).email || '').trim().toLowerCase().slice(0, 200);
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ ok: false, error: 'Please type the email you sign in with.' }, 400);
    const rlEmail = await checkRateLimit(env, `pwreset:${email}`, 3, 60);
    const rlIp = await checkRateLimit(env, `pwreset-ip:${clientIp(req)}`, 10, 60);
    if (!rlEmail.allowed || !rlIp.allowed) return json({ ok: false, error: 'Too many requests. Try again in an hour.' }, 429);
    const base = publicBase(env, req);
    const work = (async () => {
      const user = await env.DB.prepare('SELECT id, email, name FROM users WHERE lower(email) = ? AND active = 1 AND deleted_at IS NULL AND deactivated_at IS NULL').bind(email).first();
      if (!user) return;
      const token = await createPasswordReset(env, user.id);
      const link = `${base}/#reset=${token}`;
      const company = (env.TENANT && env.TENANT.name) || 'NirmaanCRM';
      await sendMail(env, user.email, `Reset your ${company} password`,
        `<p>Hello ${escHtml(user.name || '')},</p><p>Someone (we hope you) asked to reset the password for your ${escHtml(company)} account.</p>`
        + `<p><a href="${escHtml(link)}" style="display:inline-block;background:#B8501A;color:#fff;padding:12px 22px;border-radius:12px;text-decoration:none;font-weight:600">Choose a new password</a></p>`
        + `<p>The link works once, for ${RESET_MINUTES} minutes. If you did not ask for it, ignore this email: your password stays the same.</p>`,
        { template: 'pwreset' });
      await audit(env, user.id, 'password_reset_requested', 'users', user.id, 'Asked for a password reset link');
    })().catch((e) => console.error('[pwreset] ', e && e.message));
    if (env.CTX && typeof env.CTX.waitUntil === 'function') env.CTX.waitUntil(work); else await work;
    return json({ ok: true, data: { message: `If that email belongs to an active account, a reset link is on its way. It works for ${RESET_MINUTES} minutes.` } });
  } catch (e) {
    return serverError(e, 'pwreset-forgot');
  }
});

router.post('/api/auth/password/reset', async (req, env) => {
  try {
    if (req.headers.get('X-NirmaanCRM') !== '1') return json({ ok: false, error: 'Invalid request.' }, 403);
    const rl = await checkRateLimit(env, `pwreset-try-ip:${clientIp(req)}`, 20, 15);
    if (!rl.allowed) return json({ ok: false, error: 'Too many tries. Try again in 15 minutes.' }, 429);
    const b = await req.json();
    const pw = String(b.newPassword || '');
    if (pw.length < 10) return json({ ok: false, error: 'Your new password must be at least 10 characters.' }, 400);
    if (pw.length > 200) return json({ ok: false, error: 'That password is too long (200 characters at most).' }, 400);
    const user = await consumePasswordReset(env, b.token);
    if (!user) return json({ ok: false, error: 'This reset link has expired or was already used. Ask for a new one.', code: 'reset_link_invalid' }, 400);
    const salt = makeSalt();
    const hash = await hashPassword(pw, salt);
    const now = nowStr();
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET password_hash = ?, password_salt = ?, must_change_password = 0, password_changed_at = ? WHERE id = ?').bind(hash, bytesToBase64(salt), now, user.id),
      env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),            // signed out everywhere: whoever had the old password is out
      env.DB.prepare('DELETE FROM password_resets WHERE user_id = ?').bind(user.id),
      env.DB.prepare('DELETE FROM rate_limits WHERE key = ?').bind(`login:${String(user.email).toLowerCase()}`),   // a locked-out person can sign in straight away
    ]);
    await audit(env, user.id, 'password_reset', 'users', user.id, 'Chose a new password with an emailed reset link');
    return json({ ok: true, data: { message: 'Password changed. Sign in with your new password.' } });
  } catch (e) {
    return serverError(e, 'pwreset-reset');
  }
});

// ---------- Document file upload/download ----------
router.post('/api/files/upload', async (req, env) => {
  return withAuth(req, env, 'projects', 'V', async (req, env) => {
    try {
      const user = req.user;
      const maxMb = Number(await getSetting(env, 'files.brochure_max_mb')) || 25;
      // refused before it is read, so a huge file cannot fill the Worker's memory
      if (Number(req.headers.get('content-length') || 0) > (maxMb + 1) * 1048576) return json({ ok: false, error: `This file is bigger than the ${maxMb} MB limit.` }, 413);
      const formData = await req.formData();
      const modForPerm = formData.get('module');
      const mayUpload = userCan(user, 'projects', 'C') || (['site', 'procurement', 'petty', 'rera', 'drawings'].includes(modForPerm) && userCan(user, modForPerm, 'C') && !formData.get('series_key')) || (modForPerm === 'sales' && formData.get('category') === 'kyc' && userCan(user, 'sales', 'C') && !formData.get('series_key')) || (modForPerm === 'statement' && ['owner', 'accounts'].includes(user.role) && formData.get('category') === 'statement' && !formData.get('series_key'));
      if (!mayUpload) return json({ ok: false, error: 'Not allowed.' }, 403);
      const file = formData.get('file');
      const projectId = formData.get('project_id');
      const title = formData.get('title');
      const category = formData.get('category') || 'other';
      const module = formData.get('module');
      const entity = formData.get('entity');
      const entityId = formData.get('entity_id');
      const audience = formData.get('audience') || 'internal';
      const language = formData.get('language') || null;
      const seriesKey = formData.get('series_key') || null;
      if (seriesKey && String(seriesKey).startsWith('brand:')) {
        if (!userCan(user, 'branding', 'E')) return json({ ok: false, error: 'Not allowed.' }, 403);
        const m = /^brand:(\d+):(logo|logo_icon|signature|stamp|letterhead|header|footer|favicon|pwa_192|pwa_512)$/.exec(String(seriesKey));
        if (!m || !(await env.DB.prepare('SELECT id FROM brands WHERE id = ? AND deleted_at IS NULL').bind(Number(m[1])).first())) return json({ ok: false, error: 'Unknown brand picture.' }, 400);
      }

      if (!file || typeof file === 'string' || !title) {
        return json({ ok: false, error: 'File and title are required.' }, 400);
      }

      // Name, type and contents are checked before the file goes anywhere, Google Drive included (core/filecheck.js, §11.2)
      const bad = await fileProblem(file);
      if (bad) return json({ ok: false, error: bad }, 400);

      const ids = await visibleProjectIds(env, user);
      if (projectId && !ids.includes(Number(projectId))) {
        return json({ ok: false, error: 'Not allowed.' }, 403);
      }

      if (file.size > maxMb * 1048576) return json({ ok: false, error: `This file is bigger than the ${maxMb} MB limit.` }, 413);
      let driveInfo = null;
      if (await driveReady(env) && !(seriesKey && String(seriesKey).startsWith('brand:'))) {
        try { driveInfo = await driveUpload(env, file, projectId ? Number(projectId) : null, { module, category }); }
        catch (e) { if (file.size > 1500000) return json({ ok: false, error: 'Google Drive is paused right now (ask the Owner to reconnect it). Files over 1.5 MB cannot be saved until then.' }, 503); }
      }
      const MAX_DB_BYTES = 1500000; // D1 rows top out near 2 MB; bigger files need Google Drive or a link
      if (!driveInfo && file.size > MAX_DB_BYTES) {
        return json({ ok: false, error: `This file is ${(file.size / 1048576).toFixed(1)} MB. Files stored in the database can be at most 1.5 MB. Photos are shrunk automatically; for large PDFs connect Google Drive or add a link instead.` }, 413);
      }
      const sizeBytes = file.size;
      const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
      let blobId = null;
      if (!driveInfo) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const blobResult = await env.DB.prepare(`INSERT INTO file_blobs (mime, size_bytes, data, created_at) VALUES (?, ?, ?, ?)`).bind(file.type, sizeBytes, bytes, now).run();
        blobId = blobResult.meta.last_row_id;
      }

      // A new upload in an existing series becomes the latest version; older ones stay as history.
      let version = 1;
      let supersedes = null;
      if (seriesKey) {
        const prev = await env.DB.prepare('SELECT id, version FROM documents WHERE series_key = ? AND COALESCE(project_id, 0) = COALESCE(?, 0) AND is_latest = 1 AND deleted_at IS NULL').bind(seriesKey, projectId ? Number(projectId) : null).first();
        if (prev) {
          await env.DB.prepare('UPDATE documents SET is_latest = 0 WHERE id = ?').bind(prev.id).run();
          version = Number(prev.version) + 1; supersedes = prev.id;
        }
      }
      const docResult = await env.DB.prepare(`
        INSERT INTO documents (project_id, title, category, kind, module, entity, entity_id, mime, size_bytes, store, blob_id, drive_file_id, drive_folder_id, md5, audience, language, series_key, version, is_latest, supersedes_id, uploaded_by, created_at)
        VALUES (?, ?, ?, 'file', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
      `).bind(projectId || null, title, category, module || null, entity || null, entityId || null, file.type, sizeBytes, driveInfo ? 'gdrive' : 'd1', blobId, driveInfo ? driveInfo.fileId : null, driveInfo ? driveInfo.folder : null, driveInfo ? driveInfo.md5 : null, audience, language, seriesKey, version, supersedes, user.user_id, now).run();

      await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, 'documents', ?, ?, ?)`).bind(user.user_id, 'create', docResult.meta.last_row_id, `Uploaded file "${title}"`, now).run();

      return json({ ok: true, data: { id: docResult.meta.last_row_id } });
    } catch (e) {
      return serverError(e, 'file-upload');
    }
  });
});

router.get('/api/files/download/:docId', async (req, env) => {
  return withAuth(req, env, 'projects', 'V', async (req, env) => {
    try {
      const docId = Number(req.params.docId);
      const doc = await env.DB.prepare('SELECT * FROM documents WHERE id = ? AND deleted_at IS NULL').bind(docId).first();
      if (!doc) return json({ ok: false, error: 'Document not found.' }, 404);

      const ids = await visibleProjectIds(env, req.user);
      if (doc.project_id && !ids.includes(doc.project_id)) {
        return json({ ok: false, error: 'Not allowed.' }, 403);
      }

      if (doc.module === 'bd' && !userCan(req.user, 'bd', 'V')) return json({ ok: false, error: 'Not allowed.' }, 403); // deal papers stay with the deal team
      if (doc.module === 'brochure' && doc.audience !== 'customer' && !['owner', 'pm'].includes(req.user.role)) return json({ ok: false, error: 'Not allowed.' }, 403); // internal brochures stay internal
      if (!docVisible(req.user, doc)) return json({ ok: false, error: 'Not allowed.' }, 403);
      // Site works only from the current issued-for-construction sheet: superseded and draft drawing files stay with the office.
      if (doc.entity === 'drw_revisions' && req.user.role === 'site' && !(await env.DB.prepare("SELECT 1 AS x FROM drw_revisions WHERE id = ? AND status = 'ifc'").bind(doc.entity_id).first())) return json({ ok: false, error: 'This drawing revision is not the current one for construction.' }, 403);
      // View in the app without downloading: only pictures, PDFs and plain text are shown inline; anything else still downloads.
      const sp = new URL(req.url).searchParams;
      const viewable = INLINE_MIME.test(String(doc.mime || '').toLowerCase());
      if (sp.get('meta')) return json({ ok: true, data: { id: doc.id, title: doc.title, mime: doc.mime || '', viewable, kind: /^image\//i.test(doc.mime || '') ? 'image' : /pdf/i.test(doc.mime || '') ? 'pdf' : /^audio\//i.test(doc.mime || '') ? 'audio' : viewable ? 'text' : 'other' } });
      const disposition = sp.get('inline') && viewable ? 'inline' : 'attachment';
      if (doc.store === 'gdrive') return driveResponse(env, doc, req, disposition);
      if (doc.store === 'd1' || doc.store === null) {
        const blob = await env.DB.prepare('SELECT * FROM file_blobs WHERE id = ?').bind(doc.blob_id).first();
        if (!blob) return json({ ok: false, error: 'File data not found.' }, 404);
        return new Response(blobBytes(blob.data), {
          headers: {
            'Content-Type': doc.mime || 'application/octet-stream',
            'Content-Disposition': `${disposition}; filename*=UTF-8''${encodeURIComponent(doc.title)}`,
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': docCache(doc),
            ...(disposition === 'inline' && !/pdf/i.test(doc.mime || '') ? { 'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox" } : {}),
          },
        });
      }

      return json({ ok: false, error: 'File storage mode not yet implemented.' }, 501);
    } catch (e) {
      return serverError(e, 'file-download');
    }
  });
});

// ---------- Branding images (public) ----------
router.get('/brand/logo.png', async (req, env) => {
  return serveBrandingFile(env, 'logo');
});

router.get('/brand/logo_icon.png', async (req, env) => {
  return serveBrandingFile(env, 'logo_icon');
});

router.get('/brand/pwa_192.png', async (req, env) => {
  return serveBrandingFile(env, 'pwa_192');
});

router.get('/brand/pwa_512.png', async (req, env) => {
  return serveBrandingFile(env, 'pwa_512');
});

router.get('/brand/favicon.png', async (req, env) => {
  return serveBrandingFile(env, 'favicon');
});

router.get('/brand/theme.css', async (req, env) => {
  try {
    const row = await env.DB.prepare('SELECT * FROM brand_profiles WHERE project_id IS NULL AND brand_id = ?').bind(await defaultBrandId(env)).first();
    if (!row) return new Response(':root { --brand: #1d4ed8; }', { headers: { 'Content-Type': 'text/css' } });
    const css = `:root { --brand: ${row.colour_primary || '#1d4ed8'}; --brand-secondary: ${row.colour_secondary || ''}; --brand-accent: ${row.colour_accent || ''}; }`;
    return new Response(css, { headers: { 'Content-Type': 'text/css' } });
  } catch (e) {
    return new Response(':root { --brand: #1d4ed8; }', { headers: { 'Content-Type': 'text/css' } });
  }
});

async function serveBrandingFile(env, kind) {
  try {
    const seriesKey = `brand:${await defaultBrandId(env)}:${kind}`;
    const row = await env.DB.prepare(`
      SELECT d.*, fb.data, fb.mime FROM documents d
      JOIN file_blobs fb ON fb.id = d.blob_id
      WHERE d.series_key = ? AND d.is_latest = 1 AND d.deleted_at IS NULL
      ORDER BY d.version DESC LIMIT 1
    `).bind(seriesKey).first();
    if (!row || !row.data) {
      return new Response('Not found', { status: 404 });
    }
    return new Response(blobBytes(row.data), {
      headers: {
        'Content-Type': row.mime || 'image/png',
        'Cache-Control': 'public, max-age=86400',
      },
    });
  } catch (e) {
    return new Response('Not found', { status: 404 });
  }
}

// ---------- Dashboard routes ----------
router.get('/api/dashboard', async (req, env) => {
  return withAuth(req, env, 'reports', 'V', async (req, env) => {
    try {
      const user = req.user;
      if (!userCan(user, 'sales', 'V') && !userCan(user, 'procurement', 'V')) {
        return json({ ok: false, error: 'Not allowed.' }, 403);
      }
      const ids = await visibleProjectIds(env, user);
      if (ids.length === 0) {
        return json({ ok: true, data: { moneyIn: 0, overdueReceivables: { total: 0, cnt: 0 }, billsDue: { total: 0, cnt: 0 }, posPending: 0, dprsYesterday: 0, highSnags: 0, newLeads: 0 } });
      }
      const inList = '(' + ids.map(() => '?').join(',') + ')';
      const params = ids;

      const yesterday = new Date(Date.now() + 19800000 - 86400000).toISOString().substring(0, 10);
      // Eleven independent figures, read in one trip to the database.
      const [[collected], [overdue], [billsDue], [posPending], [dprsYesterday], [highSnags], [newLeads], [expiring], [staleQueries], [waiting], [followupsDue]] = await readTogether(env.DB, [
        // Money in - collected this month (non-reversed receipts)
        env.DB.prepare(
          `SELECT COALESCE(SUM(r.amount_paise + r.tds_paise), 0) as total FROM sal_receipts r JOIN sal_bookings b ON b.id = r.booking_id
           WHERE r.reversed_at IS NULL AND b.project_id IN ${inList} AND strftime('%Y-%m', r.received_on) = strftime('%Y-%m', 'now')`
        ).bind(...params),
        // Overdue receivables
        env.DB.prepare(
          `SELECT COALESCE(SUM(d.amount_paise + COALESCE(d.gst_paise, 0) - d.settled_paise), 0) as total, COUNT(*) as cnt FROM sal_demands d JOIN sal_bookings b ON b.id = d.booking_id
           WHERE b.project_id IN ${inList} AND d.status NOT IN ('paid', 'cancelled') AND d.due_date < date('now')`
        ).bind(...params),
        // Bills due <=7 days
        env.DB.prepare(
          `SELECT COALESCE(SUM(bl.amount_paise), 0) as total, COUNT(*) as cnt FROM pro_bills bl JOIN pro_pos p ON p.id = bl.po_id
           WHERE p.project_id IN ${inList} AND bl.status NOT IN ('paid', 'cancelled') AND bl.due_date <= date('now', '+7 days')`
        ).bind(...params),
        // POs pending approval
        env.DB.prepare(
          `SELECT COUNT(*) as cnt FROM pro_pos WHERE deleted_at IS NULL AND project_id IN ${inList} AND status = 'pending_approval'`
        ).bind(...params),
        // Site reports yesterday (IST)
        env.DB.prepare(
          `SELECT COUNT(*) as cnt FROM site_dprs WHERE deleted_at IS NULL AND project_id IN ${inList} AND report_date = ?`
        ).bind(...params, yesterday),
        // Open high snags
        env.DB.prepare(
          `SELECT COUNT(*) as cnt FROM site_snags WHERE deleted_at IS NULL AND project_id IN ${inList} AND severity = 'high' AND status != 'verified'`
        ).bind(...params),
        // New leads this week
        env.DB.prepare(
          `SELECT COUNT(*) as cnt FROM sal_leads WHERE deleted_at IS NULL AND project_id IN ${inList} AND status = 'new' AND date(created_at) >= date('now', '-7 days')`
        ).bind(...params),
        env.DB.prepare(`SELECT COUNT(*) AS n FROM apr_items WHERE deleted_at IS NULL AND project_id IN ${inList} AND valid_till IS NOT NULL AND status NOT IN ('na') AND date(valid_till) <= date('now', '+30 days')`).bind(...params),
        env.DB.prepare(`SELECT COUNT(*) AS n FROM apr_items i WHERE i.deleted_at IS NULL AND i.project_id IN ${inList} AND i.status = 'query' AND COALESCE((SELECT MAX(created_at) FROM apr_events e WHERE e.item_id = i.id), i.created_at) < datetime('now', '-5 days')`).bind(...params),
        env.DB.prepare(`SELECT COUNT(*) AS n FROM drw_drawings d WHERE d.deleted_at IS NULL AND d.project_id IN ${inList} AND d.waiting_consultant = 1 AND NOT EXISTS (SELECT 1 FROM drw_revisions r WHERE r.drawing_id = d.id AND r.status = 'ifc')`).bind(...params),
        env.DB.prepare(`SELECT COUNT(*) AS n FROM sal_leads WHERE deleted_at IS NULL AND project_id IN ${inList} AND status NOT IN ('booked','lost') AND next_followup_at IS NOT NULL AND date(next_followup_at) <= date('now', '+5 hours', '+30 minutes')`).bind(...params),
      ]);
      return json({
        ok: true,
        data: {
          approvalsExpiring: Number(expiring?.n || 0), staleQueries: Number(staleQueries?.n || 0), waitingConsultant: Number(waiting?.n || 0), followupsDue: Number(followupsDue?.n || 0),
          moneyIn: Number(collected?.total || 0),
          overdueReceivables: { total: Number(overdue?.total || 0), cnt: Number(overdue?.cnt || 0) },
          billsDue: { total: Number(billsDue?.total || 0), cnt: Number(billsDue?.cnt || 0) },
          posPending: Number(posPending?.cnt || 0),
          dprsYesterday: Number(dprsYesterday?.cnt || 0),
          highSnags: Number(highSnags?.cnt || 0),
          newLeads: Number(newLeads?.cnt || 0),
        },
      });
    } catch (e) {
      return serverError(e, 'dashboard');
    }
  });
});

// ---------- Reports routes ----------
router.get('/api/reports/receivables', async (req, env) => {
  return withAuth(req, env, 'reports', 'V', async (req, env) => {
    try {
      const user = req.user;
      const ids = await visibleProjectIds(env, user);
      if (ids.length === 0) return json({ ok: true, data: { rows: [] } });
      const rows = await env.DB.prepare(
        `SELECT b.customer_name, b.agreed_price_paise, COALESCE(SUM(r.amount_paise + r.tds_paise), 0) as collected,
         (b.agreed_price_paise - COALESCE(SUM(r.amount_paise + r.tds_paise), 0)) as balance,
         b.status
         FROM sal_bookings b
         LEFT JOIN sal_receipts r ON r.booking_id = b.id AND r.reversed_at IS NULL AND r.kind = 'principal'
         WHERE b.deleted_at IS NULL AND b.project_id IN (${ids.map(() => '?').join(',')})
         GROUP BY b.id ORDER BY b.created_at DESC LIMIT 200`
      ).bind(...ids).all();
      return json({ ok: true, data: { rows: rows.results } });
    } catch (e) {
      return serverError(e, 'receivables');
    }
  });
});

router.get('/api/reports/purchase-register', async (req, env) => {
  return withAuth(req, env, 'reports', 'V', async (req, env) => {
    try {
      const ids = await visibleProjectIds(env, req.user);
      if (ids.length === 0) return json({ ok: true, data: { rows: [] } });
      const rows = await env.DB.prepare(
        `SELECT p.po_no, v.name as vendor, p.amount_paise, p.total_paise, p.status, p.created_at
         FROM pro_pos p
         JOIN pro_vendors v ON v.id = p.vendor_id
         WHERE p.deleted_at IS NULL AND p.project_id IN (${ids.map(() => '?').join(',')}) ORDER BY p.created_at DESC LIMIT 200`
      ).bind(...ids).all();
      return json({ ok: true, data: { rows: rows.results } });
    } catch (e) {
      return serverError(e, 'purchase');
    }
  });
});

// ---------- Google Drive storage routes (§3.4) ----------
router.post('/api/storage/google/start', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'E', async (req, env) => {
    try {
      const user = req.user;
      if (user.role !== 'owner') {
        return json({ ok: false, error: 'Only the Owner can connect Google Drive.' }, 403);
      }
      const redirectUri = `${googleCallbackBase(env) || publicBase(env, req)}/api/storage/google/callback`;
      const { authUrl, state, verifier, expiresAt, stateHash } = await gdrive.makeOAuthStartAsync(env, redirectUri, user.user_id, googleStatePrefix(env));

      // Store state in oauth_states (single-use, CSRF + PKCE protection)
      const verifierEnc = await encryptSetting(env, verifier);
      const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
      await env.DB.prepare(
        'INSERT INTO oauth_states (state_hash, user_id, verifier_enc, purpose, expires_at, created_at) VALUES (?, ?, ?, \'gdrive\', ?, ?)'
      ).bind(stateHash, user.user_id, verifierEnc, expiresAt, now).run();

      return json({ ok: true, data: { authUrl } });
    } catch (e) {
      return serverError(e, 'gdrive-start');
    }
  });
});

function driveResultPage(ok, msg, base = '') {
  const e = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:system-ui,sans-serif;max-width:520px;margin:12vh auto;padding:0 20px;text-align:center">
    <h2>${ok ? 'Google Drive connected' : 'Google Drive was not connected'}</h2><p>${e(msg)}</p><p><a href="${e(base)}/#storage">Back to NirmaanCRM</a></p></body>`;
}

router.get('/api/storage/google/callback', async (req, env) => {
  const page = (ok, msg) => driveResultPage(ok, msg, publicBase(env, req));   // back link to this company's own address
  try {
    const url = new URL(req.url);
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    const error = url.searchParams.get('error');

    if (error) {
      return new Response(page(false, 'Google said: ' + error + '. If it says access_denied, add your Gmail under Test users on the OAuth consent screen.'), { status: 400, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }
    if (!code || !state) {
      return new Response('Missing sign-in parameters.', { status: 400, headers: { 'Content-Type': 'text/html' } });
    }

    const stateHash = base64urlEncode(await sha256Bytes(new TextEncoder().encode(state)));
    const row = await env.DB.prepare('SELECT * FROM oauth_states WHERE state_hash = ? AND purpose = \'gdrive\' AND used_at IS NULL AND expires_at > datetime(\'now\')').bind(stateHash).first();
    if (!row) {
      return new Response(page(false, 'This sign-in link is no longer valid. Go back and press Connect again.'), { status: 410, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }

    const user = await env.DB.prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL').bind(row.user_id).first();
    if (!user || user.role !== 'owner') {
      return new Response('Only the Owner can connect Google Drive.', { status: 403, headers: { 'Content-Type': 'text/html' } });
    }

    const verifier = await decryptSetting(env, row.verifier_enc);
    const redirectUri = `${googleCallbackBase(env) || publicBase(env, req)}/api/storage/google/callback`;

    const tokens = await gdrive.exchangeCode(env, code, verifier, redirectUri);

    // Get user info from Drive about
    let accountEmail = '';
    try {
      const about = await gdrive.getDriveAbout(env, tokens.access_token);
      accountEmail = (about.user && about.user.emailAddress) || about.emailAddress || '';
    } catch (e) {}

    // Encrypt and store tokens
    const refreshTokenEnc = tokens.refresh_token ? await encryptSetting(env, tokens.refresh_token) : null;
    const accessTokenEnc = await encryptSetting(env, tokens.access_token);
    const accessExpiresAt = new Date(Date.now() + (tokens.expires_in || 3600) * 1000).toISOString().replace('T', ' ').substring(0, 19);
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

    // Create NirmaanCRM root folder in Drive
    let rootFolderId = '';
    try {
      const existing = await gdrive.findDriveFolder(env, tokens.access_token, 'NirmaanCRM', null);
      if (existing.files && existing.files.length > 0) {
        rootFolderId = existing.files[0].id;
      } else {
        const created = await gdrive.createDriveFolder(env, tokens.access_token, 'NirmaanCRM', null);
        rootFolderId = created.id;
      }
    } catch (e) {
      return new Response(page(false, 'Connected to Google, but the NirmaanCRM folder could not be created: ' + e.message), { status: 500, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }
    if (!rootFolderId) return new Response(page(false, 'Google did not return a folder id.'), { status: 500, headers: { 'Content-Type': 'text/html; charset=utf-8' } });

    // Mark state as used
    await env.DB.prepare('UPDATE oauth_states SET used_at = ? WHERE state_hash = ?').bind(now, row.state_hash).run();

    // Save settings
    await setSettingRaw(env, 'storage.gdrive.status', 'connected', user.id);
    if (refreshTokenEnc) await setSettingRaw(env, 'storage.gdrive.refresh_token_enc', refreshTokenEnc, user.id);
    await setSettingRaw(env, 'storage.gdrive.access_token_enc', accessTokenEnc, user.id);
    await setSettingRaw(env, 'storage.gdrive.access_expires_at', accessExpiresAt, user.id);
    if (accountEmail) await setSettingRaw(env, 'storage.gdrive.account_email', accountEmail, user.id);
    if (rootFolderId) await setSettingRaw(env, 'storage.gdrive.root_folder_id', rootFolderId, user.id);
    await setSettingRaw(env, 'storage.gdrive.connected_at', now, user.id);
    await setSettingRaw(env, 'storage.driver', 'gdrive', user.id);

    await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'connect', 'storage', 0, 'Google Drive connected', ?)`).bind(user.id, now).run();

    return Response.redirect(`${publicBase(env, req)}/#drive=ok`, 302);
  } catch (e) {
    return new Response(page(false, 'Sign-in failed: ' + e.message), { status: 500, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
});

// Owner-only self-test: uploads a tiny file to Drive, reads it back, deletes it. Reports the exact failure if any.
router.post('/api/storage/test', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'E', async (req, env) => {
    if (req.user.role !== 'owner') return json({ ok: false, error: 'Only the Owner can test Google Drive.' }, 403);
    if ((await getSettingRaw(env, 'storage.gdrive.status')) !== 'connected') return json({ ok: false, error: 'Google Drive is not connected.' }, 400);
    const steps = [];
    try {
      const file = new File([`NirmaanCRM test ${new Date().toISOString()}`], 'nirmaan-test.txt', { type: 'text/plain' });
      const up = await driveUpload(env, file, null, { module: 'other' });
      steps.push('Uploaded a test file');
      const back = await withDrive(env, (t) => gdrive.getDriveFile(env, t, up.fileId, null));
      await back.text();
      steps.push('Read it back');
      await withDrive(env, (t) => gdrive.deleteDriveFile(env, t, up.fileId));
      steps.push('Deleted it');
      return json({ ok: true, data: { steps } });
    } catch (e) {
      return json({ ok: false, error: `${steps.length ? 'After "' + steps[steps.length - 1] + '": ' : ''}${e.message}`.slice(0, 400), data: { steps } }, 502);
    }
  });
});

// Owner: move files saved before the folder layout into it, a few at a time (the Storage screen repeats the call).
router.post('/api/storage/google/tidy', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'E', async (req, env) => {
    if (req.user.role !== 'owner') return json({ ok: false, error: 'Only the Owner can tidy the Drive folders.' }, 403);
    if ((await getSettingRaw(env, 'storage.gdrive.status')) !== 'connected') return json({ ok: false, error: 'Google Drive is not connected.' }, 400);
    try {
      const r = await withDrive(env, (token) => driveFolders.tidyStep(env, token, 6));
      if (r.moved) await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'drive_tidy', 'drive_folders', NULL, ?, ?)`).bind(req.user.user_id, r.done.join('; ').slice(0, 500), nowStr()).run();
      return json({ ok: true, data: r });
    } catch (e) {
      return json({ ok: false, error: 'Drive tidy stopped: ' + String(e.message).slice(0, 300) }, 502);
    }
  });
});

router.post('/api/storage/google/disconnect', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'E', async (req, env) => {
    try {
      const user = req.user;
      const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
      await setSettingRaw(env, 'storage.gdrive.status', 'not_connected', user.user_id);
      await setSettingRaw(env, 'storage.gdrive.refresh_token_enc', null, user.user_id);
      await setSettingRaw(env, 'storage.gdrive.access_token_enc', null, user.user_id);
      await env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'disconnect', 'storage', 0, 'Google Drive disconnected', ?)`).bind(user.user_id, now).run();
      return json({ ok: true });
    } catch (e) {
      return serverError(e, 'gdrive-disconnect');
    }
  });
});

router.post('/api/storage/driver', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'E', async (req, env) => {
    try {
      const user = req.user;
      const body = await req.json();
      const { driver } = body;
      if (!['gdrive', 'd1', 'r2'].includes(driver)) {
        return json({ ok: false, error: 'Invalid driver.' }, 400);
      }
      const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
      await setSettingRaw(env, 'storage.driver', driver, user.user_id);
      return json({ ok: true });
    } catch (e) {
      return serverError(e, 'storage-driver');
    }
  });
});

router.get('/api/storage/status', async (req, env) => {
  return withAuth(req, env, 'users_settings', 'V', async (req, env) => {
    try {
      const [driver, status, accountEmail, warn] = await Promise.all(['storage.driver', 'storage.gdrive.status', 'storage.gdrive.account_email', 'storage.warn_percent'].map((k) => getSettingRaw(env, k)));
      const warnPercent = Number(warn || 80);

      let quota = null;
      if (status === 'connected') {
        const accessTokenEnc = await getSettingRaw(env, 'storage.gdrive.access_token_enc');
        const refreshTokenEnc = await getSettingRaw(env, 'storage.gdrive.refresh_token_enc');
        let accessToken = await decryptSetting(env, accessTokenEnc);

        try {
          const about = await gdrive.getDriveAbout(env, accessToken);
          const sq = about.storageQuota || {};
          const limit = Number(sq.limit || 0);
          const usage = Number(sq.usage || 0);
          quota = { limit, usage, percent: limit > 0 ? Math.round((usage / limit) * 100) : 0, accountEmail };
        } catch (e) {
          // Token may be expired — try refresh
          if (refreshTokenEnc) {
            try {
              const refreshed = await gdrive.refreshAccessToken(env, refreshTokenEnc);
              const newAccessEnc = await encryptSetting(env, refreshed.access_token);
              await setSettingRaw(env, 'storage.gdrive.access_token_enc', newAccessEnc, req.user.user_id);
              const about = await gdrive.getDriveAbout(env, refreshed.access_token);
              const sq = about.storageQuota || {};
              quota = { limit: Number(sq.limit || 0), usage: Number(sq.usage || 0), percent: 0, accountEmail };
              if (sq.limit) quota.percent = Math.round((Number(sq.usage) / Number(sq.limit)) * 100);
            } catch (e2) {
              await setSettingRaw(env, 'storage.gdrive.status', 'needs_reconnect', req.user.user_id);
            }
          }
        }
      }

      return json({
        ok: true,
        data: {
          driver,
          gdriveStatus: status,
          accountEmail,
          warnPercent,
          quota,
        },
      });
    } catch (e) {
      return serverError(e, 'storage-status');
    }
  });
});

// ---------- Customer share link landing page ----------
router.get('/s/:token', async (req, env) => {
  return env.ASSETS.fetch(new Request(`${new URL(req.url).origin}/s`, { method: 'GET', headers: req.headers }));
});

// ---------- Customer share link file download ----------
router.get('/s/:token/file', async (req, env) => {
  try {
    const rl = await checkRateLimit(env, `share-ip:${clientIp(req)}`, 60, 10);
    if (!rl.allowed) return new Response('Too many requests. Try again in a few minutes.', { status: 429 });
    const tokenB64 = req.params.token;
    const std = tokenB64.replace(/-/g, '+').replace(/_/g, '/');
    const tokenBytes = Uint8Array.from(atob(std + '='.repeat((4 - std.length % 4) % 4)), c => c.charCodeAt(0));
    const hash = await crypto.subtle.digest('SHA-256', tokenBytes);
    const hashB64 = bytesToBase64(new Uint8Array(hash));

    const link = await env.DB.prepare('SELECT * FROM share_links WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > datetime(\'now\')').bind(hashB64).first();
    if (!link) {
      return new Response('Link expired or invalid.', { status: 410 });
    }

    if (link.max_views !== null && Number(link.view_count) >= Number(link.max_views)) {
      return new Response('Link view limit reached.', { status: 410 });
    }

    const doc = await env.DB.prepare('SELECT * FROM documents WHERE id = ? AND deleted_at IS NULL AND audience = \'customer\'').bind(link.document_id).first();
    if (!doc) {
      return new Response('File not available.', { status: 410 });
    }

    await env.DB.prepare('UPDATE share_links SET view_count = view_count + 1, last_viewed_at = datetime(\'now\') WHERE id = ?').bind(link.id).run();

    if (doc.store === 'gdrive') return driveResponse(env, doc, req, 'inline');
    if (doc.store === 'd1' || doc.store === null) {
      const blob = await env.DB.prepare('SELECT * FROM file_blobs WHERE id = ?').bind(doc.blob_id).first();
      if (!blob) return new Response('File data not found.', { status: 410 });
      return new Response(blobBytes(blob.data), {
        headers: {
          'Content-Type': doc.mime || 'application/octet-stream',
          'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(doc.title)}`,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        },
      });
    }

    return new Response('File storage mode not yet implemented.', { status: 501 });
  } catch (e) {
    return new Response('Error: ' + e.message, { status: 500 });
  }
});

// Customer PAN: stored encrypted (enc: prefix), shown and exported only as ••••1234.
async function maskPan(env, v) {
  if (!v) return '';
  let plain = String(v);
  if (plain.startsWith('enc:')) { try { plain = await decryptSetting(env, plain.slice(4)); } catch (e) { return '••••'; } }
  return plain.length > 4 ? '••••' + plain.slice(-4) : '••••';
}

// Buyer KYC, legal and agreement documents are for sales/accounts/PM/Owner only (site, purchase, HR, viewer never see them).
const RESTRICTED_DOC_CATS = ['kyc', 'legal', 'agreement'];
const canSeeRestricted = (user) => ['owner', 'pm', 'sales', 'accounts'].includes(user.role);
// Feasibility studies carry cost and revenue forecasts: Owner, PM, Accounts and the CA (viewer) only.
const docVisible = (user, doc) => (['feasibility', 'society', 'statement'].includes(doc.category) ? ['owner', 'pm', 'accounts', 'viewer'].includes(user.role) : (!RESTRICTED_DOC_CATS.includes(doc.category) || canSeeRestricted(user)));

// D1 returns BLOB columns as plain number arrays; turn them back into bytes before responding.
function blobBytes(d) {
  return d instanceof Uint8Array ? d : d instanceof ArrayBuffer ? new Uint8Array(d) : Uint8Array.from(d || []);
}

// ---------- Storage helper functions ----------
async function getSettingRaw(env, key) {
  const row = await env.DB.prepare('SELECT value_json FROM settings WHERE key = ?').bind(key).first();
  if (!row) return null;
  try { return JSON.parse(row.value_json); } catch (e) { return row.value_json; }
}

async function setSettingRaw(env, key, value, updatedBy) {
  const val = typeof value === 'string' ? value : JSON.stringify(value);
  const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
  await env.DB.prepare(
    `INSERT INTO settings (key, value_json, updated_by, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_by=excluded.updated_by, updated_at=excluded.updated_at`
  ).bind(key, val, updatedBy, now).run();
  forgetSettings(env, key);
}

async function encryptSetting(env, plaintext) {
  const key = await crypto.subtle.importKey('raw', await appKeyBytes(env.APP_KEY), { name: 'AES-GCM' }, false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const enc = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plaintext));
  const combined = new Uint8Array(iv.byteLength + enc.byteLength);
  combined.set(new Uint8Array(iv), 0);
  combined.set(new Uint8Array(enc), iv.byteLength);
  return base64urlEncode(combined);
}

async function decryptSetting(env, ciphertextB64url) {
  if (!ciphertextB64url) return null;
  const combined = base64urlDecode(ciphertextB64url);
  const iv = combined.slice(0, 12);
  const enc = combined.slice(12);
  const key = await crypto.subtle.importKey('raw', await appKeyBytes(env.APP_KEY), { name: 'AES-GCM' }, false, ['decrypt']);
  const dec = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, enc);
  return new TextDecoder().decode(dec);
}

function base64urlEncode(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64urlDecode(str) {
  str = str.replace(/-/g, '+').replace(/_/g, '/');
  while (str.length % 4) str += '=';
  const bin = atob(str);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function sha256Bytes(bytes) {
  const buf = await crypto.subtle.digest('SHA-256', bytes);
  return new Uint8Array(buf);
}

// ---------- Helper functions ----------
function bytesToBase64(bytes) {
  let bin = '';
  for (let b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

async function verifyPassword(password, salt, hash) {
  const computed = await hashPassword(password, salt);
  return computed === hash;
}

async function hashPassword(password, salt) {
  const keyMaterial = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), { name: 'PBKDF2' }, false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, keyMaterial, 256);
  return bytesToBase64(new Uint8Array(bits));
}

function makeSalt() {
  return crypto.getRandomValues(new Uint8Array(16));
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function roleLabel(role) {
  const labels = { owner: 'Owner', pm: 'Project Manager', site: 'Site Engineer', sales: 'Sales', accounts: 'Accounts', purchase: 'Purchase', hr: 'HR / Admin', viewer: 'Viewer (CA/Auditor)' };
  return labels[role] || role;
}

function safeUser(u) {
  const needsChoice = !!(u.can_choose_projects && u.role !== 'owner' && Number(u.project_count || 0) === 0);
  return {
    id: u.user_id ?? u.id, name: u.name, email: u.email, phone: u.phone, role: u.role,
    lang: u.lang, active: !!u.active, extra_roles: u.extra_roles,
    must_change_password: !!u.must_change_password,
    is_primary_owner: !!u.is_primary_owner,
    can_choose_projects: !!u.can_choose_projects,
    needs_project_choice: needsChoice,
    position: u.position || '', about: u.about || '', has_avatar: !!u.avatar_blob_id, avatar_v: u.avatar_updated_at || '',
  };
}

function makeId(len = 16) {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  let s = '';
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  for (let b of bytes) s += alphabet[b % alphabet.length];
  return s;
}


// ---------- Cron handler (§7.8 note 6) ----------
// 08:00 IST: tell Owner/PM about approvals expiring soon and queries nobody has answered for 5+ days (once per item per day).
async function approvalReminders(env) {
  const today = new Date(Date.now() + 19800000).toISOString().substring(0, 10);
  // Alert steps: days before expiry when everyone is reminded (setting apr.alert_days, default 30,15,7). Each step is sent once per expiry date.
  const raw = await getSetting(env, 'apr.alert_days');
  const parsed = String(raw == null ? '' : raw).split(/[,;\s]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0 && n <= 365);
  const steps = [...new Set(parsed.length ? parsed : [30, 15, 7])].sort((a, b) => a - b);
  const widest = Math.max(...steps);
  const due = await env.DB.prepare(`SELECT i.id, i.name, i.valid_till, i.owner_user_id, p.name AS project FROM apr_items i JOIN projects p ON p.id = i.project_id
    WHERE i.deleted_at IS NULL AND p.deleted_at IS NULL AND COALESCE(p.status,'') != 'archived' AND i.valid_till IS NOT NULL AND i.status NOT IN ('na', 'rejected')
    AND date(i.valid_till) <= date('now', '+' || ? || ' days')`).bind(widest).all();
  const stale = await env.DB.prepare(`SELECT i.id, i.name, p.name AS project FROM apr_items i JOIN projects p ON p.id = i.project_id WHERE i.deleted_at IS NULL AND p.deleted_at IS NULL AND i.status = 'query'
    AND COALESCE((SELECT MAX(created_at) FROM apr_events e WHERE e.item_id = i.id), i.created_at) < datetime('now', '-5 days')`).all();
  // All notes are collected and written with ONE statement (Owner and PM, plus the approval's own owner), so the run stays far below the 50-statement cap.
  const out = [];
  const note = (title, body, key, extraUser, once) => out.push({ t: title, b: body, k: key, x: extraUser || 0, o: once ? 1 : 0 });
  for (const r of due.results) {
    const days = Math.round((new Date(r.valid_till) - new Date(today)) / 86400000);
    if (days < 0) { note(`Expired: ${r.name}`, `${r.project} — valid till ${r.valid_till}. Confirm renewal dates with your CA/architect.`, `approvals#${r.id}`, r.owner_user_id, false); continue; }
    // the tightest step reached (for example 12 days left = the 15-day step); sent once for each expiry date
    const step = steps.find((s) => days <= s);
    if (step) note(`Expiring in ${days} days: ${r.name}`, `${r.project} — valid till ${r.valid_till}. Confirm renewal dates with your CA/architect.`, `approvals#${r.id}@${String(r.valid_till).slice(0, 10)}:T${step}`, r.owner_user_id, true);
  }
  for (const r of stale.results) note(`Query unanswered 5+ days: ${r.name}`, r.project, `approvals#q${r.id}`, null, false);
  // Mondays: the consultant follow-up messages are ready to send (nothing is sent automatically)
  if (new Date(Date.now() + 19800000).getUTCDay() === 1) note('Monday: consultant follow-ups are ready', 'Open Site board and tap WhatsApp next to each consultant to send the list of pending items.', `siteboard#monday:${today}`, null, true);
  if (out.length) await env.DB.prepare(`INSERT INTO notifications (user_id, title, body, link, created_at)
    SELECT u.id, json_extract(c.value, '$.t'), json_extract(c.value, '$.b'), json_extract(c.value, '$.k'), ?1 FROM json_each(?2) c
    JOIN users u ON u.active = 1 AND u.deleted_at IS NULL AND (u.role IN ('owner', 'pm') OR u.id = json_extract(c.value, '$.x'))
    WHERE NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = u.id AND n.link = json_extract(c.value, '$.k') AND (json_extract(c.value, '$.o') = 1 OR date(n.created_at) = ?3))`)
    .bind(nowStr(), JSON.stringify(out.slice(0, 300)), today).run();
}

// Hourly: a new lead nobody touched in 1 hour nudges its owner; after 4 hours the Owner/PM hear about it. Business hours only (09:00-19:00 IST).
async function leadSlaNudges(env) {
  const hour = new Date(Date.now() + 19800000).getUTCHours();
  if (hour < 9 || hour >= 19) return;
  // One statement however many leads and managers there are (it was two per lead per manager, which could pass the free-plan 50).
  // After 1 hour the salesperson is told; after 4 hours every Owner and PM. Each person is told once per lead and stage.
  await env.DB.prepare(`WITH late AS (
      SELECT id, name, assigned_to, created_at < datetime('now', '-4 hours') AS over4 FROM sal_leads
      WHERE deleted_at IS NULL AND status = 'new' AND first_contact_at IS NULL AND created_at < datetime('now', '-1 hours') ORDER BY created_at DESC LIMIT 200)
    INSERT INTO notifications (user_id, title, body, link, created_at)
    SELECT u.id, CASE WHEN l.over4 THEN 'Lead waiting 4+ hours: ' ELSE 'New lead not contacted yet: ' END || l.name, 'Please call or WhatsApp them.', 'lead#' || l.id || CASE WHEN l.over4 THEN ':4h' ELSE ':1h' END, ?1
    FROM late l JOIN users u ON CASE WHEN l.over4 THEN u.active = 1 AND u.deleted_at IS NULL AND u.role IN ('owner', 'pm') ELSE u.id = l.assigned_to END
    WHERE NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = u.id AND n.link = 'lead#' || l.id || CASE WHEN l.over4 THEN ':4h' ELSE ':1h' END)`).bind(nowStr()).run();
}

async function scheduled(event, rawEnv, ctx) {
  if (rawEnv.ENVIRONMENT === 'staging') return; // staging guard
  // Every active company gets its own run, one after another, each on its own database.
  // Sequential, so one company's run never competes with another's for connections.
  let tenants;
  try { tenants = cronTenants(rawEnv); } catch (e) { console.error('cron skipped: company list', e.message); return; }
  ctx.waitUntil((async () => {
    for (const tenant of tenants) {
      let env;
      try { env = tenantEnv(rawEnv, tenant); } catch (e) { console.error('cron skipped', tenant && tenant.slug, e.message); continue; }
      if (await isPaused(rawEnv, tenant)) continue;   // paused from the control panel: no nightly jobs, data kept
      await scheduledOne(event, Object.assign(Object.create(env), { DB: withLongInLists(env.DB) }));   // lists of more than 100 projects (core/db.js)
    }
  })());
}

function scheduledOne(event, env) {
  const cron = event.cron;
  const who = env.TENANT ? ` [${env.TENANT.slug}]` : '';

  if (env.QCOUNT_LOG) {   // test builds only: count the database statements one sweep run uses (the free plan allows about 50)
    const c = { n: 0 }; const t0 = Date.now();
    return runCron(cron, Object.assign(Object.create(env), { DB: countStatements(env.DB, c) })).then(() => console.log('QCRON', cron + who, c.n, Date.now() - t0)).catch((e) => console.error('cron failed', cron + who, e.message));
  }
  return runCron(cron, env).catch((e) => console.error('cron failed', cron + who, e.message));
}

async function runCron(cron, env) {
  // 30 2 * * * = 08:00 IST digest
  // 30 13 * * * = 19:00 IST DPR nudge
  // 30 * * * * = hourly reminder sweep + email retry
  // 30 20 * * * = 02:00 IST nightly backup
  // */15 * * * * = lead call-deadline check (the fifth and last free-plan cron)

  if (cron === '*/15 * * * *') {
    // Every 15 minutes: a new lead nobody has called within the SLA goes to the next executive (business hours only; 2 statements when nothing is late)
    await leadSlaReassign(env, getSetting, nowStr);
    return;
  }

  // Each step runs on its own: one that fails is written down for the Owner and the next one goes on (core/jobs.js).
  if (cron === '30 * * * *') await runSteps(env, 'hourly', HOURLY, { tellAt: 2 });   // one bad hour is normal: the Owner hears at the second
  else if (cron === '30 2 * * *') await runSteps(env, 'morning', MORNING);
  else if (cron === '30 13 * * *') await runSteps(env, 'evening', EVENING);
  else if (cron === '30 20 * * *') await runSteps(env, 'nightly', NIGHTLY);
}

// Hourly: email retries, reminders and dashboards.
const HOURLY = {
  email_retry: { label: 'Sending failed emails again', run: (env) => retryFailedEmails(env, { dueOnly: true }) },
  lead_reminders: { label: 'Reminders about new leads', run: (env) => leadSlaNudges(env) },
  holds: { label: 'Ending expired flat holds', run: (env) => expireHolds(env) },
  wastage: { label: 'Wastage check', run: (env) => wastageSweep(env, getSetting, nowStr) },
  ra_due: { label: 'Contractor bills due', run: (env) => raDueSweep(env, getSetting) },
  backup_parts: { label: 'Rest of the night backup', run: (env) => continueBackup(env) },
  low_stock: { label: 'Low stock', run: (env) => lowStockSweep(env) },
  party_docs: { label: 'Expiring party documents', run: (env) => partyDocsSweep(env) },
  handover: { label: 'Handovers due', run: (env) => handoverDueSweep(env) },
  rera: { label: 'RERA dates', run: (env) => reraSweep(env, getSetting) },
  feasibility: { label: 'Feasibility dates', run: (env) => feasibilitySweep(env, getSetting) },
  redevelopment: { label: 'Redevelopment dates', run: (env) => redevSweep(env, getSetting) },
  bank: { label: 'Bank checks', run: (env) => bankSweep(env, getSetting) },
  drawing_acks: { label: 'Drawings not yet seen', run: (env) => drawingAckSweep(env, getSetting) },
  dashboard: { label: 'Dashboard figures', run: (env) => dashSnapshotSweep(env, getSetting) },
  cubes: { label: 'Cube test dates', run: (env) => cubeSweep(env) },
  land: { label: 'Land and new project dates', run: (env) => bdSweep(env) },
};

// 08:00 IST: one report to every active Owner and PM, with the oldest ten open items across modules.
async function morningReport(env) {
  const [recipients, projects] = await env.DB.batch([
    env.DB.prepare("SELECT email FROM users WHERE role IN ('owner', 'pm') AND active = 1 AND deleted_at IS NULL"),
    env.DB.prepare("SELECT * FROM projects WHERE deleted_at IS NULL AND status != 'completed' ORDER BY name"),
  ]);
  if (!recipients.results.length) return;
  const queue = await buildWorkQueue(env, { role: 'owner', user_id: 0 }, projects.results.map((p) => p.id), 0, 0);
  const digest = await buildDigest(env, projects.results, queue);
  // One message to the whole management team: two database statements however many Owners and PMs there are.
  // A mail that cannot be sent is kept in the email log and tried again by the hourly job.
  await sendMail(env, recipients.results.map((r) => r.email), digest.subject, digest.html, { template: 'digest' });
}
const MORNING = {
  morning_report: { label: 'Morning report', run: morningReport },
  approval_reminders: { label: 'Approval reminders', run: (env) => approvalReminders(env) },
};
const EVENING = { missing_reports: { label: 'Missing site reports', run: (env) => notifyMissingDprs(env) } };   // 19:00 IST: projects with no report today
// 02:00 IST: used-up codes and sessions, old read messages, database size (core/growth.js), then the backup. A failed backup is kept in backup_log.
const NIGHTLY = {
  clean_up: { label: 'Nightly clean-up', run: async (env) => { const { bytes } = await tidyUp(env); await warnWhenBig(env, bytes, nowStr()); } },
  // before the backup, so that night's copy no longer holds them
  old_enquiries: { label: 'Erasing old website enquiries', run: (env) => eraseOldLeads(env, getSetting, nowStr()) },
  backup: { label: 'Night backup', run: (env) => nightlyBackup(env) },
};
const RUN_AGAIN = { ...HOURLY, ...MORNING, ...EVENING, ...NIGHTLY };

// ---------- Main fetch handler ----------
// Page addresses that reach the Worker first (run_worker_first in wrangler.toml) only so that plain http can be sent to https.
const PAGES = new Set(['/', '/index', '/login', '/print', '/trial', '/enquiry', '/complaint', '/signup-review', '/privacy', '/terms', '/cheatsheets']);

export default {
  async fetch(request, rawEnv, ctx) {
    const url = new URL(request.url);
    const secure = toHttps(request, url);
    if (secure) return secure;
    if (PAGES.has(url.pathname.replace(/\.html$/, ''))) return rawEnv.ASSETS.fetch(request);
    const refused = refuseForeign(request, url.pathname);
    const slowDown = refused || url.pathname === '/api/health' ? null : tooMany(request, rawEnv);   // core/overload.js
    return withSafetyHeaders(refused || slowDown || await answer(request, rawEnv, ctx, url), url.pathname);
  },
  scheduled,
};

async function answer(request, rawEnv, ctx, url) {
  const path = url.pathname;
  let env;
  try {
    // Which company is this address? Each company has its own database (core/tenants.js).
    const t = resolveTenant(rawEnv, url.hostname);
    if (t.mode === 'tenant' && path === '/api/storage/google/callback') t.tenant = tenantForGoogleCallback(rawEnv, t.tenant, url.searchParams.get('state'));   // shared Drive sign-in address
    if (t.mode === 'redirect') return Response.redirect(`https://${t.tenant.hosts[0]}${url.pathname}${url.search}`, 308);
    if (t.mode === 'tenant' && path !== '/api/health' && await isPaused(rawEnv, t.tenant)) return suspendedResponse(t.tenant, path);   // paused in TENANTS or from the control panel
    env = tenantEnv(rawEnv, t.tenant);
  } catch (err) {
    console.error('Company lookup failed:', err.message);
    return json({ ok: false, error: 'This address is not set up correctly. Please contact support.' }, 503);
  }
  // DB_MAIN: always the main database (sign-in and settings read it). DB: the same, or a read copy for lists (core/readcopies.js).
  // CTX: work that may finish after the reply (ctx.waitUntil).
  const raw = env.DB;
  const main = withLongInLists(raw);   // lists of more than 100 projects (core/db.js)
  env = Object.assign(Object.create(env), { DB: main, DB_MAIN: main, CTX: ctx });
  try {
    // Only one address serves the CRM: anything else (old workers.dev link, a bare IP, another domain) is sent to it.
    if (!env.TENANT && env.EXTERNAL_URL) {
      const want = new URL(env.EXTERNAL_URL);
      const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      if (!local && url.hostname !== want.hostname) return Response.redirect(`${want.origin}${url.pathname}${url.search}`, 308);
    }
    if (path === '/api/health') {
      return json({ ok: true, env: env.ENVIRONMENT || 'production', ...(env.TENANT ? { company: env.TENANT.slug } : {}) });
    }
    if (path === '/health' || path === '/api/health/full') {   // for an uptime service: is the database answering, are the jobs running (core/jobs.js)
      const h = await health(env, tenantKey(env));
      return Response.json(h, { status: h.ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } });
    }
    await ensureBootstrap(env);
    if (path.startsWith('/api/') || path.startsWith('/s/') || path.startsWith('/c/') || path.startsWith('/h/') || path.startsWith('/d/') || path.startsWith('/b/') || path.startsWith('/brand/')) {
      const copy = wantsReadCopies(env, request, path) ? openSession(raw, request) : null;
      if (copy) env = Object.assign(Object.create(env), { DB: withLongInLists(copy.db) });
      const handle = async (e) => {
        const resp = await heavyTurn(path, env.TENANT ? env.TENANT.slug : '', () => router.handle(request, e));   // big reports take turns (core/overload.js)
        const out = path.startsWith('/api/') ? await withApiCacheRules(request, resp) : resp;
        return copy ? copy.finish(out) : out;
      };
      // Test builds only (QCOUNT_LOG is set in .dev.vars / CI, never in production): report how many database statements a request used.
      if (env.QCOUNT_LOG) {
        const c = { n: 0 }; const t0 = Date.now();
        const resp = await handle(Object.assign(Object.create(env), { DB: countStatements(env.DB, c), DB_MAIN: countStatements(env.DB_MAIN, c) }));
        console.log('QC', request.method, path.replace(/\/\d+/g, '/:n'), c.n, Date.now() - t0, resp.status);
        const r2 = new Response(resp.body, resp); r2.headers.set('X-Query-Count', String(c.n)); r2.headers.set('X-Time-Ms', String(Date.now() - t0)); return r2;
      }
      return await handle(env);
    }
    return env.ASSETS.fetch(request);
  } catch (err) {
    console.error('Worker error:', err);
    return serverError(err, 'worker');
  }
}
