// core/delegation.js - Phase 3J: time-boxed cover for approvals, recorded on behalf of the approver.
// A delegate never gets the Owner's PIN and never gets an Owner-only action: those paths are refused here,
// and handlers that check `req.user.role === 'owner'` still refuse. This only widens the role check that
// `withAuth` would otherwise fail, for the dated window and the chosen module.
import { userCan } from './permissions.js';

export const DELEGATION_MODULES = [
  ['all', 'Every approval'],
  ['approvals', 'Approvals & compliance'],
  ['procurement', 'Procurement (indents, POs)'],
  ['contractors', 'Contractors (work orders, RA bills)'],
  ['petty', 'Petty cash'],
  ['stores', 'Stores'],
  ['site', 'Site & quality'],
  ['sales', 'Sales & collections'],
];
const ALLOWED_MODULES = DELEGATION_MODULES.map((m) => m[0]);

// Actions that need the Owner's approval PIN, or are Owner-only by rule. Cover never reaches these.
const PIN_REFUSED = [
  /^\/api\/sales\/cost-sheets\/\d+\/(approve|reject)$/,
  /^\/api\/sales\/waivers\/\d+\/(approve|reject)$/,
  /^\/api\/sales\/demands\/\d+\/interest-waiver$/,
  /^\/api\/redev\/rent-changes\/\d+\/(approve|reject)$/,
];

export const todayIST = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
export const isYmd = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));

export function windowProblem(startsOn, endsOn, today = todayIST()) {
  if (!isYmd(startsOn) || !isYmd(endsOn)) return 'Choose both dates.';
  if (endsOn < startsOn) return 'The cover cannot end before it starts.';
  if (endsOn < today) return 'That cover has already ended. Choose a future end date.';
  return null;
}

export function moduleCheck(module) {
  if (!ALLOWED_MODULES.includes(module)) return 'Pick a module for the cover.';
  return null;
}

// The active cover for this person and module today, if any.
export async function activeDelegation(env, toUserId, module, ymd = todayIST()) {
  return env.DB.prepare(`SELECT d.*, u.name AS from_name, u.role AS from_role, u.extra_roles AS from_extra_roles
    FROM approval_delegates d JOIN users u ON u.id = d.from_user
    WHERE d.to_user = ? AND d.active = 1 AND d.revoked_at IS NULL
      AND d.starts_on <= ? AND d.ends_on >= ? AND (d.module = ? OR d.module = 'all')
    ORDER BY CASE WHEN d.module = 'all' THEN 1 ELSE 0 END, d.ends_on, d.id DESC LIMIT 1`)
    .bind(Number(toUserId), ymd, ymd, module).first();
}

// The delegation (if any) that lets this user perform this approval. Only action "A" is widened;
// edits, creates and PIN-gated approvals keep the user's own role.
export async function delegationFor(env, user, module, action, path) {
  if (action !== 'A' || !ALLOWED_MODULES.includes(module)) return null;
  if (PIN_REFUSED.some((re) => re.test(String(path || '')))) return null;
  const row = await activeDelegation(env, user.user_id, module);
  if (!row) return null;
  if (!userCan({ role: row.from_role, extra_roles: row.from_extra_roles }, module, action)) return null;
  return { id: row.id, from_user: row.from_user, from_name: row.from_name, module: row.module, starts_on: row.starts_on, ends_on: row.ends_on };
}
