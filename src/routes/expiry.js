// routes/expiry.js — one read-only calendar of everything in the app that carries an expiry date.
// Sources: approval items, project RERA, vendor/contractor/professional documents, transit-rent bank
// guarantees, broker RERA and the society (CHS) vault. No writes and no new cron: the existing
// approval and party-document sweeps still send the reminders; this only puts them on one page.
import { userCan } from '../core/permissions.js';

const DAY = 86400000;
export const expiryToday = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const addDays = (ymd, n) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const asDate = (v) => { const d = v ? String(v).slice(0, 10) : ''; return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null; };

export function expiryBucket(days) {
  if (days == null) return 'unknown';
  if (days < 0) return 'expired';
  if (days <= 7) return '0-7';
  if (days <= 15) return '8-15';
  if (days <= 30) return '16-30';
  return '31+';
}

// One shape for every source, with days-left and a bucket, soonest first. The caller never has to know
// which table a row came from.
export function normaliseExpiry(rows, today = expiryToday()) {
  const t = Date.parse(today + 'T00:00:00Z');
  return (rows || [])
    .map((r) => {
      const due = asDate(r.due);
      const days = due ? Math.round((Date.parse(due + 'T00:00:00Z') - t) / DAY) : null;
      return { ...r, due, days, bucket: expiryBucket(days) };
    })
    .filter((r) => r.days != null)
    .sort((a, b) => (a.due === b.due ? String(a.title || '').localeCompare(String(b.title || '')) : (a.due < b.due ? -1 : 1)));
}

// Read every allowed source in one batch. `ids` is already narrowed to the caller's projects; `projectId`
// is the picked project (0 = all), used to keep vendor/contractor documents to parties actually used there.
export async function collectExpiry(env, { ids = [], horizon = 30, projectId = 0, can = () => true, today = expiryToday() } = {}) {
  const projects = (ids || []).map(Number).filter((n) => n > 0);
  if (!projects.length) return [];
  const limit = addDays(today, horizon);
  const list = JSON.stringify(projects);
  const stmts = [];

  if (can('approvals', 'V')) {
    stmts.push(env.DB.prepare(`SELECT 'approval' AS type, NULL AS subtype, i.id AS id, i.project_id AS project_id,
      p.name AS project, i.name AS title, COALESCE(i.holder_designation, '') AS party, i.valid_till AS due,
      'Approval · ' || i.status AS detail
      FROM apr_items i JOIN projects p ON p.id = i.project_id
      WHERE i.deleted_at IS NULL AND i.valid_till IS NOT NULL AND i.valid_till != ''
        AND i.project_id IN (SELECT value FROM json_each(?1)) AND i.valid_till <= ?2
      ORDER BY i.valid_till LIMIT 200`).bind(list, limit));
  }

  if (can('projects', 'V')) {
    stmts.push(env.DB.prepare(`SELECT 'project_rera' AS type, NULL AS subtype, p.id AS id, p.id AS project_id,
      p.name AS project, 'RERA ' || COALESCE(NULLIF(p.rera_no, ''), 'certificate') AS title, '' AS party,
      p.rera_expiry AS due, 'Project registration' AS detail
      FROM projects p
      WHERE p.deleted_at IS NULL AND p.rera_expiry IS NOT NULL AND p.rera_expiry != ''
        AND p.id IN (SELECT value FROM json_each(?1)) AND p.rera_expiry <= ?2
      ORDER BY p.rera_expiry LIMIT 200`).bind(list, limit));
  }

  const types = [];
  if (can('procurement', 'V')) types.push('vendor');
  if (can('contractors', 'V')) types.push('contractor');
  if (can('professionals', 'V')) types.push('professional');
  // Professionals are firm-wide, so they are left out when one project is picked.
  const useTypes = projectId > 0 ? types.filter((t) => t !== 'professional') : types;
  if (useTypes.length) {
    let sql = `SELECT 'party_doc' AS type, d.party_type AS subtype, d.id AS id, NULL AS project_id, NULL AS project,
      d.doc_type || ' · ' || COALESCE(NULLIF(d.party_label, ''), 'Party') AS title,
      COALESCE(d.party_label, '') AS party, d.valid_till AS due,
      CASE d.party_type WHEN 'vendor' THEN 'Vendor document' WHEN 'contractor' THEN 'Contractor document' WHEN 'professional' THEN 'Professional document' ELSE 'Document' END AS detail
      FROM pro_party_docs d
      WHERE d.deleted_at IS NULL AND d.superseded_by IS NULL
        AND d.valid_till IS NOT NULL AND d.valid_till != ''
        AND d.party_type IN (${useTypes.map(() => '?').join(',')}) AND d.valid_till <= ?`;
    const binds = [...useTypes, limit];
    if (projectId > 0) {
      sql += ` AND ((d.party_type = 'vendor' AND EXISTS (SELECT 1 FROM pro_pos po WHERE po.vendor_id = d.party_id AND po.deleted_at IS NULL AND po.project_id = ?))
        OR (d.party_type = 'contractor' AND EXISTS (SELECT 1 FROM con_work_orders w WHERE w.contractor_id = d.party_id AND w.deleted_at IS NULL AND w.project_id = ?)))`;
      binds.push(projectId, projectId);
    }
    sql += ' ORDER BY d.valid_till LIMIT 200';
    stmts.push(env.DB.prepare(sql).bind(...binds));
  }

  // Phase 2C: the dates recorded on the contractor and on a vendor agreement. Like party documents,
  // they are firm-wide; a picked project keeps only the contractors/vendors used on that project.
  if (can('contractors', 'V')) {
    let sql = `SELECT * FROM (
      SELECT 'contractor_compliance' AS type, 'bocw' AS subtype, c.id AS id, NULL AS project_id, NULL AS project,
        'BOCW licence · ' || c.name AS title, c.name AS party, c.bocw_expiry AS due, 'Contractor licence' AS detail
        FROM con_contractors c WHERE c.deleted_at IS NULL AND c.active = 1 AND c.bocw_expiry IS NOT NULL AND c.bocw_expiry != ''
      UNION ALL
      SELECT 'contractor_compliance', 'wc', c.id, NULL, NULL, 'Workmen compensation · ' || c.name, c.name, c.wc_expiry, 'Contractor policy'
        FROM con_contractors c WHERE c.deleted_at IS NULL AND c.active = 1 AND c.wc_expiry IS NOT NULL AND c.wc_expiry != ''
      UNION ALL
      SELECT 'contractor_compliance', 'agreement', c.id, NULL, NULL, 'Contractor agreement · ' || c.name, c.name, c.agreement_valid_till, 'Contractor agreement'
        FROM con_contractors c WHERE c.deleted_at IS NULL AND c.active = 1 AND c.agreement_valid_till IS NOT NULL AND c.agreement_valid_till != ''
    ) cc WHERE cc.due <= ?`;
    const binds = [limit];
    if (projectId > 0) { sql += ` AND EXISTS (SELECT 1 FROM con_work_orders w WHERE w.contractor_id = cc.id AND w.deleted_at IS NULL AND w.project_id = ?)`; binds.push(projectId); }
    sql += ' ORDER BY cc.due LIMIT 200';
    stmts.push(env.DB.prepare(sql).bind(...binds));
  }
  if (can('procurement', 'V')) {
    let sql = `SELECT 'vendor_agreement' AS type, NULL AS subtype, v.id AS id, NULL AS project_id, NULL AS project,
      'Vendor agreement · ' || v.name AS title, v.name AS party, v.agreement_valid_till AS due, 'Vendor agreement' AS detail
      FROM pro_vendors v
      WHERE v.deleted_at IS NULL AND v.agreement_valid_till IS NOT NULL AND v.agreement_valid_till != '' AND v.agreement_valid_till <= ?`;
    const binds = [limit];
    if (projectId > 0) { sql += ` AND EXISTS (SELECT 1 FROM pro_pos po WHERE po.vendor_id = v.id AND po.deleted_at IS NULL AND po.project_id = ?)`; binds.push(projectId); }
    sql += ' ORDER BY v.agreement_valid_till LIMIT 200';
    stmts.push(env.DB.prepare(sql).bind(...binds));
  }

  if (can('redevelopment', 'V')) {
    stmts.push(env.DB.prepare(`SELECT 'bank_guarantee' AS type, NULL AS subtype, t.id AS id, so.project_id AS project_id,
      p.name AS project, 'Bank guarantee · ' || COALESCE(NULLIF(t.bg_ref, ''), 'Transit rent') AS title,
      COALESCE(m.member_name, '') AS party, t.bg_expiry AS due, 'Transit rent BG' AS detail
      FROM red_transit_terms t
      JOIN red_members m ON m.id = t.member_id
      JOIN red_societies so ON so.id = m.society_id
      JOIN projects p ON p.id = so.project_id
      WHERE m.deleted_at IS NULL AND so.deleted_at IS NULL AND p.deleted_at IS NULL
        AND t.bg_expiry IS NOT NULL AND t.bg_expiry != ''
        AND so.project_id IN (SELECT value FROM json_each(?1)) AND t.bg_expiry <= ?2
      ORDER BY t.bg_expiry LIMIT 200`).bind(list, limit));
  }

  if (can('sales', 'V')) {
    stmts.push(env.DB.prepare(`SELECT 'broker_rera' AS type, NULL AS subtype, s.id AS id, NULL AS project_id,
      NULL AS project, 'Broker · ' || s.firm AS title, s.firm AS party, s.rera_valid_till AS due,
      'RERA registration' AS detail
      FROM sal_partners s
      WHERE s.deleted_at IS NULL AND s.active = 1
        AND s.rera_valid_till IS NOT NULL AND s.rera_valid_till != '' AND s.rera_valid_till <= ?1
      ORDER BY s.rera_valid_till LIMIT 200`).bind(limit));
    stmts.push(env.DB.prepare(`SELECT 'vault' AS type, NULL AS subtype, v.id AS id, v.project_id AS project_id,
      p.name AS project, v.label AS title, '' AS party, v.valid_till AS due, 'Society vault · ' || v.kind AS detail
      FROM chs_vault_items v JOIN projects p ON p.id = v.project_id
      WHERE v.deleted_at IS NULL AND v.valid_till IS NOT NULL AND v.valid_till != ''
        AND v.project_id IN (SELECT value FROM json_each(?1)) AND v.valid_till <= ?2
      ORDER BY v.valid_till LIMIT 200`).bind(list, limit));
  }

  if (!stmts.length) return [];
  const out = [];
  for (const r of await env.DB.batch(stmts)) out.push(...(r.results || []));
  return normaliseExpiry(out, today);
}

export function registerExpiry(router, { withAuth, json, serverError, visibleProjectIds }) {
  router.get('/api/expiry', async (req, env) => {
    return withAuth(req, env, 'reports', 'V', async (req, env) => {
      try {
        const user = req.user;
        const asked = Number(new URL(req.url).searchParams.get('days'));
        const horizon = [30, 60, 90].includes(asked) ? asked : 30;
        const ids = await visibleProjectIds(env, user);
        const projectId = Number(user.scopeProject) || 0;
        const items = await collectExpiry(env, { ids, horizon, projectId, can: (m, a = 'V') => userCan(user, m, a) });
        const counts = { expired: 0, '0-7': 0, '8-15': 0, '16-30': 0, '31+': 0 };
        for (const it of items) if (counts[it.bucket] != null) counts[it.bucket]++;
        return json({ ok: true, data: { today: expiryToday(), horizon, items, counts, total: items.length } });
      } catch (e) {
        return serverError(e, 'expiry');
      }
    });
  });
}
