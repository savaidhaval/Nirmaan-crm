// routes/kpi.js - Phase 3I: a read-only "Process health" report built from rows that already exist.
// Each metric is one statement; the medians, 90th percentile and SLA share are worked out in JS.
// No new table, no new cron and no change to any money or approval rule.
import { userCan } from '../core/permissions.js';

const DAY = 86400000;
const todayIST = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const addDays = (ymd, n) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);

export const KPI_METRICS = [
  { key: 'lead_contact', label: 'Enquiry to first contact', unit: 'hours', targetKey: 'kpi.lead_hours', person: true, from: 'lead created', to: 'first contact' },
  { key: 'lead_visit', label: 'Enquiry to first site visit', unit: 'hours', person: true, from: 'lead created', to: 'first visit' },
  { key: 'lead_booking', label: 'Enquiry to booking', unit: 'hours', person: true, from: 'lead created', to: 'booking' },
  { key: 'booking_afs', label: 'Booking to AFS registered', unit: 'days', from: 'booking', to: 'AFS registered' },
  { key: 'booking_demand', label: 'Booking to first demand', unit: 'days', from: 'booking', to: 'first demand sent' },
  { key: 'approval_cycle', label: 'Approval applied to approved', unit: 'days', targetKey: 'kpi.approval_days', person: true, from: 'applied', to: 'approved' },
  { key: 'milestone_cert', label: 'Milestone ready to certified', unit: 'days', person: true, from: 'milestone ready', to: 'first sign-off' },
  { key: 'po_grn', label: 'PO to first receipt', unit: 'days', person: true, from: 'PO approved', to: 'first GRN' },
  { key: 'po_bill', label: 'Receipt to vendor bill', unit: 'days', from: 'first GRN', to: 'bill received' },
  { key: 'indent_approval', label: 'Indent to approval', unit: 'days', person: true, from: 'indent raised', to: 'approved' },
  { key: 'indent_rfq', label: 'Indent approval to RFQ', unit: 'days', person: true, from: 'indent approved', to: 'RFQ raised' },
  { key: 'ra_cycle', label: 'RA bill to approval', unit: 'days', targetKey: 'kpi.ra_days', person: true, from: 'RA draft', to: 'approved' },
  { key: 'ra_paid', label: 'RA approval to payment', unit: 'days', person: true, from: 'RA approved', to: 'first payment' },
  { key: 'snag_fix', label: 'Snag opened to fixed', unit: 'days', person: true, from: 'snag opened', to: 'fixed' },
  { key: 'snag_cycle', label: 'Snag opened to verified', unit: 'days', targetKey: 'kpi.snag_days', person: true, from: 'snag opened', to: 'verified' },
  { key: 'demand_receipt', label: 'Demand sent to first receipt', unit: 'days', from: 'demand sent', to: 'first receipt' },
];

// Nearest-rank percentile: the smallest value at or above the asked share of the sorted list.
export function percentile(list, share) {
  const a = [...list].sort((x, y) => x - y);
  if (!a.length) return null;
  const at = Math.min(a.length - 1, Math.max(0, Math.ceil(share * a.length) - 1));
  return a[at];
}
export function median(list) { return percentile(list, 0.5); }
const round1 = (n) => (n == null ? null : Math.round(n * 10) / 10);

const stats = (hours, unit) => {
  const list = hours.filter((h) => Number.isFinite(h) && h >= 0);
  const div = unit === 'days' ? 24 : 1;
  return { n: list.length, median: round1(list.length ? median(list) / div : null), p90: round1(list.length ? percentile(list, 0.9) / div : null), raw: list };
};

export function registerKpi(router, { withAuth, json, serverError, visibleProjectIds, getSetting, csvBom }) {
  router.get('/api/reports/process-kpi', async (req, env) => withAuth(req, env, 'reports', 'V', async (req, env) => {
    try {
      const q = new URL(req.url).searchParams;
      const wantCsv = (q.get('format') || '') === 'csv';
      if (wantCsv && !userCan(req.user, 'reports', 'X')) return json({ ok: false, error: 'You cannot export reports.' }, 403);
      const to = /^\d{4}-\d{2}-\d{2}$/.test(q.get('to') || '') ? q.get('to') : todayIST();
      const from = /^\d{4}-\d{2}-\d{2}$/.test(q.get('from') || '') ? q.get('from') : addDays(to, -89);
      if (from > to) return json({ ok: false, error: 'The start date is after the end date.' }, 400);
      const ids = await visibleProjectIds(env, req.user);
      const want = Number(q.get('project_id')) || 0;
      if (want && !ids.includes(want)) return json({ ok: false, error: 'Not allowed.' }, 403);
      const projects = (want ? [want] : ids).map(Number).filter((n) => n > 0);
      if (!projects.length) {
        if (wantCsv) return new Response(csvBom([['Metric', 'Unit', 'Count', 'Median', '90th percentile', 'Target', 'Within target (%)']]), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="process-health-${to}.csv"` } });
        return json({ ok: true, data: { from, to, metrics: [], by_project: [], by_person: [], targets: {} } });
      }
      const list = JSON.stringify(projects);
      const args = [from, to, list];

      const sql = {
        lead_contact: `SELECT l.project_id, l.assigned_to AS person_id, u.name AS person_name,
            (julianday(l.first_contact_at) - julianday(l.created_at)) * 24 AS hours
          FROM sal_leads l LEFT JOIN users u ON u.id = l.assigned_to
          WHERE l.deleted_at IS NULL AND l.first_contact_at IS NOT NULL AND l.first_contact_at <> ''
            AND date(l.first_contact_at) BETWEEN date(?1) AND date(?2) AND l.project_id IN (SELECT value FROM json_each(?3))`,
        lead_visit: `SELECT l.project_id, l.assigned_to AS person_id, u.name AS person_name,
            (julianday(v.first_at) - julianday(l.created_at)) * 24 AS hours
          FROM sal_leads l
            JOIN (SELECT lead_id, MIN(visit_at) AS first_at FROM sal_visits WHERE deleted_at IS NULL GROUP BY lead_id) v ON v.lead_id = l.id
            LEFT JOIN users u ON u.id = l.assigned_to
          WHERE l.deleted_at IS NULL AND date(v.first_at) BETWEEN date(?1) AND date(?2)
            AND l.project_id IN (SELECT value FROM json_each(?3))`,
        lead_booking: `SELECT l.project_id, l.assigned_to AS person_id, u.name AS person_name,
            (julianday(b.booking_date) - julianday(l.created_at)) * 24 AS hours
          FROM sal_leads l JOIN sal_bookings b ON b.lead_id = l.id AND b.deleted_at IS NULL
            LEFT JOIN users u ON u.id = l.assigned_to
          WHERE l.deleted_at IS NULL AND b.booking_date IS NOT NULL AND b.booking_date <> ''
            AND date(b.booking_date) BETWEEN date(?1) AND date(?2) AND l.project_id IN (SELECT value FROM json_each(?3))`,
        booking_afs: `SELECT b.project_id, NULL AS person_id, NULL AS person_name,
            (julianday(COALESCE(b.registration_date, b.agreement_date)) - julianday(b.booking_date)) * 24 AS hours
          FROM sal_bookings b
          WHERE b.deleted_at IS NULL AND b.booking_date IS NOT NULL AND b.booking_date <> ''
            AND COALESCE(b.registration_date, b.agreement_date) IS NOT NULL AND COALESCE(b.registration_date, b.agreement_date) <> ''
            AND date(COALESCE(b.registration_date, b.agreement_date)) BETWEEN date(?1) AND date(?2)
            AND b.project_id IN (SELECT value FROM json_each(?3))`,
        booking_demand: `SELECT b.project_id, NULL AS person_id, NULL AS person_name,
            (julianday(d.first_at) - julianday(b.booking_date)) * 24 AS hours
          FROM sal_bookings b
            JOIN (SELECT booking_id, MIN(sent_at) AS first_at FROM sal_demands WHERE sent_at IS NOT NULL AND sent_at <> '' GROUP BY booking_id) d ON d.booking_id = b.id
          WHERE b.deleted_at IS NULL AND b.booking_date IS NOT NULL AND b.booking_date <> ''
            AND date(d.first_at) BETWEEN date(?1) AND date(?2) AND b.project_id IN (SELECT value FROM json_each(?3))`,
        approval_cycle: `SELECT a.project_id, a.owner_user_id AS person_id, u.name AS person_name,
            (julianday(a.approved_on) - julianday(COALESCE(a.applied_on, a.created_at))) * 24 AS hours
          FROM apr_items a LEFT JOIN users u ON u.id = a.owner_user_id
          WHERE a.deleted_at IS NULL AND a.approved_on IS NOT NULL AND a.approved_on <> ''
            AND date(a.approved_on) BETWEEN date(?1) AND date(?2) AND a.project_id IN (SELECT value FROM json_each(?3))`,
        milestone_cert: `SELECT m.project_id, so.uploaded_by AS person_id, u.name AS person_name,
            (julianday(s.first_at) - julianday(m.ready_at)) * 24 AS hours
          FROM site_milestones m
            JOIN (SELECT milestone_id, MIN(uploaded_at) AS first_at FROM site_ms_signoffs WHERE superseded = 0 GROUP BY milestone_id) s ON s.milestone_id = m.id
            LEFT JOIN site_ms_signoffs so ON so.milestone_id = s.milestone_id AND so.uploaded_at = s.first_at AND so.superseded = 0
            LEFT JOIN users u ON u.id = so.uploaded_by
          WHERE m.deleted_at IS NULL AND m.ready_at IS NOT NULL AND m.ready_at <> ''
            AND date(s.first_at) BETWEEN date(?1) AND date(?2) AND m.project_id IN (SELECT value FROM json_each(?3))`,
        po_grn: `SELECT p.project_id, p.created_by AS person_id, u.name AS person_name,
            (julianday(g.first_at) - julianday(COALESCE(p.approved_at, p.created_at))) * 24 AS hours
          FROM pro_pos p
            JOIN (SELECT po_id, MIN(received_on) AS first_at FROM pro_grns WHERE deleted_at IS NULL GROUP BY po_id) g ON g.po_id = p.id
            LEFT JOIN users u ON u.id = p.created_by
          WHERE p.deleted_at IS NULL AND date(g.first_at) BETWEEN date(?1) AND date(?2)
            AND p.project_id IN (SELECT value FROM json_each(?3))`,
        po_bill: `SELECT p.project_id, NULL AS person_id, NULL AS person_name,
            (julianday(b.first_at) - julianday(g.first_at)) * 24 AS hours
          FROM pro_pos p
            JOIN (SELECT po_id, MIN(received_on) AS first_at FROM pro_grns WHERE deleted_at IS NULL GROUP BY po_id) g ON g.po_id = p.id
            JOIN (SELECT po_id, MIN(created_at) AS first_at FROM pro_bills WHERE po_id IS NOT NULL GROUP BY po_id) b ON b.po_id = p.id
          WHERE p.deleted_at IS NULL AND date(b.first_at) BETWEEN date(?1) AND date(?2)
            AND p.project_id IN (SELECT value FROM json_each(?3))`,
        indent_approval: `SELECT i.project_id, i.requested_by AS person_id, u.name AS person_name,
            (julianday(i.decided_at) - julianday(i.created_at)) * 24 AS hours
          FROM pro_indents i LEFT JOIN users u ON u.id = i.requested_by
          WHERE i.deleted_at IS NULL AND i.decided_at IS NOT NULL AND i.decided_at <> ''
            AND date(i.decided_at) BETWEEN date(?1) AND date(?2) AND i.project_id IN (SELECT value FROM json_each(?3))`,
        indent_rfq: `SELECT i.project_id, i.requested_by AS person_id, u.name AS person_name,
            (julianday(r.first_at) - julianday(i.decided_at)) * 24 AS hours
          FROM pro_indents i
            JOIN (SELECT indent_id, MIN(created_at) AS first_at FROM pro_rfqs WHERE deleted_at IS NULL AND indent_id IS NOT NULL GROUP BY indent_id) r ON r.indent_id = i.id
            LEFT JOIN users u ON u.id = i.requested_by
          WHERE i.deleted_at IS NULL AND i.decided_at IS NOT NULL AND i.decided_at <> ''
            AND date(r.first_at) BETWEEN date(?1) AND date(?2) AND i.project_id IN (SELECT value FROM json_each(?3))`,
        ra_cycle: `SELECT w.project_id, r.approved_by AS person_id, u.name AS person_name,
            (julianday(r.approved_at) - julianday(r.created_at)) * 24 AS hours
          FROM con_ra_bills r JOIN con_work_orders w ON w.id = r.wo_id LEFT JOIN users u ON u.id = r.approved_by
          WHERE w.deleted_at IS NULL AND r.approved_at IS NOT NULL AND r.approved_at <> ''
            AND date(r.approved_at) BETWEEN date(?1) AND date(?2) AND w.project_id IN (SELECT value FROM json_each(?3))`,
        ra_paid: `SELECT w.project_id, r.approved_by AS person_id, u.name AS person_name,
            (julianday(p.first_at) - julianday(r.approved_at)) * 24 AS hours
          FROM con_ra_bills r JOIN con_work_orders w ON w.id = r.wo_id
            JOIN (SELECT ra_id, MIN(paid_on) AS first_at FROM con_payments WHERE reversed_at IS NULL AND ra_id IS NOT NULL GROUP BY ra_id) p ON p.ra_id = r.id
            LEFT JOIN users u ON u.id = r.approved_by
          WHERE w.deleted_at IS NULL AND r.approved_at IS NOT NULL AND r.approved_at <> ''
            AND date(p.first_at) BETWEEN date(?1) AND date(?2) AND w.project_id IN (SELECT value FROM json_each(?3))`,
        snag_cycle: `SELECT s.project_id, s.assigned_to AS person_id, u.name AS person_name,
            (julianday(s.closed_at) - julianday(s.created_at)) * 24 AS hours
          FROM site_snags s LEFT JOIN users u ON u.id = s.assigned_to
          WHERE s.deleted_at IS NULL AND s.closed_at IS NOT NULL AND s.closed_at <> '' AND s.status = 'verified'
            AND date(s.closed_at) BETWEEN date(?1) AND date(?2) AND s.project_id IN (SELECT value FROM json_each(?3))`,
        snag_fix: `SELECT s.project_id, s.assigned_to AS person_id, u.name AS person_name,
            (julianday(s.fixed_at) - julianday(s.created_at)) * 24 AS hours
          FROM site_snags s LEFT JOIN users u ON u.id = s.assigned_to
          WHERE s.deleted_at IS NULL AND s.fixed_at IS NOT NULL AND s.fixed_at <> ''
            AND date(s.fixed_at) BETWEEN date(?1) AND date(?2) AND s.project_id IN (SELECT value FROM json_each(?3))`,
        demand_receipt: `SELECT b.project_id, NULL AS person_id, NULL AS person_name,
            (julianday(r.first_at) - julianday(d.sent_at)) * 24 AS hours
          FROM sal_demands d JOIN sal_bookings b ON b.id = d.booking_id AND b.deleted_at IS NULL
            JOIN (SELECT demand_id, MIN(received_on) AS first_at FROM sal_receipts WHERE reversed_at IS NULL AND demand_id IS NOT NULL GROUP BY demand_id) r ON r.demand_id = d.id
          WHERE d.sent_at IS NOT NULL AND d.sent_at <> ''
            AND date(r.first_at) BETWEEN date(?1) AND date(?2) AND b.project_id IN (SELECT value FROM json_each(?3))`,
      };

      const stmts = KPI_METRICS.map((m) => env.DB.prepare(sql[m.key]).bind(...args));
      stmts.push(env.DB.prepare('SELECT id, name FROM projects'));
      const res = await env.DB.batch(stmts);
      const projectName = new Map((res[res.length - 1].results || []).map((p) => [Number(p.id), p.name]));

      const targets = {
        lead_contact: Number(await getSetting(env, 'kpi.lead_hours')) || 24,
        approval_cycle: Number(await getSetting(env, 'kpi.approval_days')) || 7,
        ra_cycle: Number(await getSetting(env, 'kpi.ra_days')) || 7,
        snag_cycle: Number(await getSetting(env, 'kpi.snag_days')) || 7,
      };

      const metrics = [];
      const byProject = [];
      const byPerson = [];
      KPI_METRICS.forEach((m, i) => {
        const rows = (res[i].results || []).map((r) => ({ ...r, hours: Number(r.hours) })).filter((r) => Number.isFinite(r.hours) && r.hours >= 0);
        const s = stats(rows.map((r) => r.hours), m.unit);
        const target = m.targetKey ? targets[m.key] : null;
        const within = target == null ? null : s.raw.filter((h) => h / (m.unit === 'days' ? 24 : 1) <= target).length;
        metrics.push({ key: m.key, label: m.label, unit: m.unit, from: m.from, to: m.to, count: s.n, median: s.median, p90: s.p90, target, within, compliance: target != null && s.n ? Math.round((within / s.n) * 100) : null, has_person: !!m.person });

        const pg = new Map();
        for (const r of rows) { const k = Number(r.project_id); if (!pg.has(k)) pg.set(k, []); pg.get(k).push(r.hours); }
        byProject.push({ key: m.key, label: m.label, unit: m.unit, rows: [...pg.entries()].map(([pid, list]) => { const st = stats(list, m.unit); return { project_id: pid, project: projectName.get(pid) || 'Project ' + pid, count: st.n, median: st.median, p90: st.p90 }; }).sort((a, b) => b.count - a.count) });

        const pr = new Map();
        for (const r of rows) { if (!r.person_id) continue; const k = Number(r.person_id); if (!pr.has(k)) pr.set(k, { name: r.person_name || 'User ' + k, list: [] }); pr.get(k).list.push(r.hours); }
        byPerson.push({ key: m.key, label: m.label, unit: m.unit, rows: [...pr.entries()].map(([pid, v]) => { const st = stats(v.list, m.unit); return { person_id: pid, person: v.name, count: st.n, median: st.median, p90: st.p90 }; }).sort((a, b) => b.count - a.count) });
      });

      if (wantCsv) {
        const lines = [['Metric', 'Unit', 'Count', 'Median', '90th percentile', 'Target', 'Within target (%)']];
        for (const m of metrics) lines.push([m.label, m.unit, m.count, m.median, m.p90, m.target == null ? '' : m.target, m.compliance == null ? '' : m.compliance]);
        lines.push([]); lines.push(['By project', 'Metric', 'Median', 'Count']);
        for (const g of byProject) for (const r of g.rows) lines.push([r.project, g.label, r.median, r.count]);
        lines.push([]); lines.push(['By person', 'Metric', 'Median', 'Count']);
        for (const g of byPerson) for (const r of g.rows) lines.push([r.person, g.label, r.median, r.count]);
        const csv = csvBom(lines);
        return new Response(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="process-health-${to}.csv"` } });
      }

      return json({ ok: true, data: { from, to, metrics, by_project: byProject, by_person: byPerson, targets } });
    } catch (e) { return serverError(e, 'process-kpi'); }
  }));
}
