// routes/approvals_mobile.js - Phase 3L: one short, phone-sized list of everything waiting on your decision.
// Read-only. It selects the same pending rows the desktop queues show and never re-implements a rule:
// every Approve / Check / Reject button calls the existing endpoint, so limits, maker checks, PIN gates
// and delegation behave exactly as before. The list only decides what to put in front of you.
import { userCan } from '../core/permissions.js';
import { activeDelegation } from '../core/delegation.js';

const todayIST = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const ageOf = (since, today) => {
  const d = since ? String(since).slice(0, 10) : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const n = Math.round((Date.parse(today + 'T00:00:00Z') - Date.parse(d + 'T00:00:00Z')) / 86400000);
  return Number.isFinite(n) ? Math.max(0, n) : null;
};
const KIND_LABEL = {
  indent: 'Indent', po: 'Purchase order', wo: 'Work order', variation: 'Variation', debit_note: 'Debit note',
  ra: 'RA bill', receipt_request: 'Receipt', petty: 'Petty cash', approval: 'Approval',
};
const GROUP = { indent: 'money', po: 'money', wo: 'money', variation: 'money', debit_note: 'money', ra: 'money',
  receipt_request: 'money', petty: 'money', approval: 'compliance' };

export function registerApprovalsMobile(router, h) {
  const { withAuth, json, serverError, visibleProjectIds, getSetting } = h;

  router.get('/api/approvals/mobile', async (req, env) => withAuth(req, env, 'projects', 'V', async (req, env) => {
    try {
      // Newest projects first, so the 90 ids that fit in one statement always include the project you are working in.
      const ids = (await visibleProjectIds(env, req.user)).map(Number).sort((a, b) => b - a).slice(0, 90);
      if (!ids.length) return json({ ok: true, data: { items: [], counts: {}, total: 0 } });
      const P = ids.map(() => '?').join(',');
      const user = req.user;
      const owner = user.role === 'owner';
      // Cover (3J) widens only the approval step, for its module and dated window.
      const can = async (m, action = 'A') => userCan(user, m, action) || (action === 'A' && !!(await activeDelegation(env, user.user_id, m)));
      const poLimit = Number(await getSetting(env, 'po.pm_approval_limit_paise')) || 500000;
      const conLimit = Number(await getSetting(env, 'con.pm_approval_limit_paise')) || 50000000;
      const varLimit = Number(await getSetting(env, 'con.variation_owner_limit_paise')) || 50000000;
      const today = todayIST();
      const specs = [];
      const add = (kind, sql) => specs.push({ kind, sql });

      if (await can('procurement')) {
        add('indent', `SELECT 'indent' AS kind, i.id, i.project_id, p.name AS project, 'Indent ' || i.indent_no AS title,
            COALESCE(NULLIF(i.note, ''), 'Material indent') AS sub, i.needed_by AS due, i.created_at AS since,
            i.requested_by AS maker_id, mu.name AS maker, NULL AS amount_paise,
            (SELECT COUNT(*) FROM pro_indent_items x WHERE x.indent_id = i.id) AS item_count, 'approve' AS action
          FROM pro_indents i JOIN projects p ON p.id = i.project_id LEFT JOIN users mu ON mu.id = i.requested_by
          WHERE i.deleted_at IS NULL AND i.project_id IN (${P}) AND i.status = 'submitted'
          ORDER BY COALESCE(i.created_at, '9999') LIMIT 30`);
        add('po', `SELECT 'po' AS kind, po.id, po.project_id, p.name AS project, 'PO ' || po.po_no AS title,
            v.name AS sub, NULL AS due, po.created_at AS since, po.created_by AS maker_id, mu.name AS maker,
            po.total_paise AS amount_paise, NULL AS item_count, 'approve' AS action
          FROM pro_pos po JOIN pro_vendors v ON v.id = po.vendor_id JOIN projects p ON p.id = po.project_id
          LEFT JOIN users mu ON mu.id = po.created_by
          WHERE po.deleted_at IS NULL AND po.project_id IN (${P}) AND po.status = 'pending_approval'
          ORDER BY COALESCE(po.created_at, '9999') LIMIT 30`);
      }
      if (await can('contractors')) {
        add('wo', `SELECT 'wo' AS kind, w.id, w.project_id, p.name AS project, 'Work order ' || w.wo_no AS title,
            COALESCE(NULLIF(w.scope, ''), c.name) AS sub, NULL AS due, w.created_at AS since,
            w.created_by AS maker_id, mu.name AS maker, w.value_paise AS amount_paise, NULL AS item_count, 'approve' AS action
          FROM con_work_orders w JOIN con_contractors c ON c.id = w.contractor_id JOIN projects p ON p.id = w.project_id
          LEFT JOIN users mu ON mu.id = w.created_by
          WHERE w.deleted_at IS NULL AND w.project_id IN (${P}) AND w.status = 'pending_approval'
          ORDER BY COALESCE(w.created_at, '9999') LIMIT 30`);
        add('variation', `SELECT 'variation' AS kind, v.id, w.project_id, p.name AS project,
            'Variation ' || w.wo_no AS title, v.description AS sub, NULL AS due, v.created_at AS since,
            v.created_by AS maker_id, mu.name AS maker, v.amount_paise AS amount_paise, NULL AS item_count, 'approve' AS action
          FROM con_variations v JOIN con_work_orders w ON w.id = v.wo_id JOIN projects p ON p.id = w.project_id
          LEFT JOIN users mu ON mu.id = v.created_by
          WHERE w.project_id IN (${P}) AND v.status = 'pending'
          ORDER BY COALESCE(v.created_at, '9999') LIMIT 30`);
        add('debit_note', `SELECT 'debit_note' AS kind, d.id, w.project_id, p.name AS project,
            'Debit note ' || w.wo_no AS title, d.description AS sub, NULL AS due, d.created_at AS since,
            d.created_by AS maker_id, mu.name AS maker, d.amount_paise AS amount_paise, NULL AS item_count, 'approve' AS action
          FROM con_debit_notes d JOIN con_work_orders w ON w.id = d.wo_id JOIN projects p ON p.id = w.project_id
          LEFT JOIN users mu ON mu.id = d.created_by
          WHERE w.project_id IN (${P}) AND d.status = 'pending'
          ORDER BY COALESCE(d.created_at, '9999') LIMIT 30`);
        add('ra', `SELECT 'ra' AS kind, r.id, w.project_id, p.name AS project,
            'RA ' || r.ra_no || ' - ' || w.wo_no AS title,
            CASE WHEN r.status = 'draft' THEN 'Draft bill, needs a check' ELSE 'Checked, waiting for approval' END AS sub,
            r.due_date AS due, r.created_at AS since, r.created_by AS maker_id, mu.name AS maker,
            r.net_paise AS amount_paise, NULL AS item_count,
            CASE WHEN r.status = 'draft' THEN 'check' ELSE 'approve' END AS action,
            r.checked_by AS checked_by, r.gross_paise AS gross_paise
          FROM con_ra_bills r JOIN con_work_orders w ON w.id = r.wo_id JOIN projects p ON p.id = w.project_id
          LEFT JOIN users mu ON mu.id = r.created_by
          WHERE w.project_id IN (${P}) AND (r.status IN ('draft', 'checked'))
          ORDER BY COALESCE(r.created_at, '9999') LIMIT 30`);
      }
      if (await can('sales')) {
        add('receipt_request', `SELECT 'receipt_request' AS kind, rr.id, b.project_id, p.name AS project,
            'Receipt from ' || b.customer_name AS title,
            'Unit ' || COALESCE(i.wing || '-', '') || i.unit_no || COALESCE(' - ' || rr.mode, '') AS sub,
            NULL AS due, rr.created_at AS since, rr.requested_by AS maker_id, mu.name AS maker,
            rr.amount_paise AS amount_paise, NULL AS item_count, 'approve' AS action
          FROM sal_receipt_requests rr JOIN sal_bookings b ON b.id = rr.booking_id
          JOIN sal_inventory i ON i.id = b.unit_id JOIN projects p ON p.id = b.project_id
          LEFT JOIN users mu ON mu.id = rr.requested_by
          WHERE b.deleted_at IS NULL AND b.project_id IN (${P}) AND rr.status = 'pending'
          ORDER BY COALESCE(rr.created_at, '9999') LIMIT 30`);
      }
      if (await can('petty')) {
        add('petty', `SELECT 'petty' AS kind, e.id, f.project_id, p.name AS project,
            'Petty cash ' || e.kind AS title,
            COALESCE(NULLIF(e.narration, ''), NULLIF(e.category, ''), 'Cash entry') AS sub,
            NULL AS due, e.created_at AS since, e.created_by AS maker_id, mu.name AS maker,
            e.amount_paise AS amount_paise, NULL AS item_count, 'approve' AS action
          FROM pty_entries e JOIN pty_funds f ON f.id = e.fund_id JOIN projects p ON p.id = f.project_id
          LEFT JOIN users mu ON mu.id = e.created_by
          WHERE f.project_id IN (${P}) AND e.status = 'submitted'
          ORDER BY COALESCE(e.created_at, '9999') LIMIT 30`);
      }
      if (userCan(user, 'approvals', 'E')) {
        add('approval', `SELECT 'approval' AS kind, a.id, a.project_id, p.name AS project,
            a.name AS title, COALESCE(NULLIF(a.authority, ''), 'Authority approval') AS sub,
            a.target_date AS due, COALESCE(a.applied_on, a.created_at) AS since,
            NULL AS maker_id, mu.name AS maker, a.fee_paise AS amount_paise, NULL AS item_count, 'approve' AS action
          FROM apr_items a JOIN projects p ON p.id = a.project_id LEFT JOIN users mu ON mu.id = a.owner_user_id
          WHERE a.deleted_at IS NULL AND a.project_id IN (${P}) AND a.status IN ('applied', 'query')
          ORDER BY COALESCE(a.applied_on, a.created_at, '9999') LIMIT 30`);
      }

      const rows = (await Promise.all(specs.map((s) => env.DB.prepare(s.sql).bind(...ids).all()))).flatMap((r, i) => r.results.map((x) => ({ ...x, kind: specs[i].kind })));
      const me = user.user_id;
      const items = rows.map((x) => {
        const maker = x.maker_id != null && Number(x.maker_id) === Number(me);
        const amount = x.amount_paise == null ? null : Number(x.amount_paise);
        let may = true, why = '';
        if (!owner) {
          if (x.kind === 'approval') { may = userCan(user, 'approvals', 'E'); }
          else if (maker) { may = false; why = 'You raised this, so someone else must decide.'; }
          else if (x.kind === 'po' && amount != null && amount > poLimit) { may = false; why = 'Above your PO limit. The Owner must decide.'; }
          else if (['wo', 'ra'].includes(x.kind) && amount != null && amount > conLimit && !(x.kind === 'ra' && x.action === 'check')) { may = false; why = 'Above your approval limit. The Owner must decide.'; }
          else if (x.kind === 'variation' && amount != null && amount > varLimit) { may = false; why = 'This variation needs the Owner.'; }
          else if (x.kind === 'ra' && x.checked_by != null && Number(x.checked_by) === Number(me)) { may = false; why = 'You checked this bill, so someone else must approve it.'; }
        }
        return {
          kind: x.kind, kind_label: KIND_LABEL[x.kind] || x.kind, group: GROUP[x.kind] || 'money',
          id: Number(x.id), project_id: Number(x.project_id), project: x.project,
          title: x.title, sub: x.sub, due: x.due || null, since: x.since || null,
          age_days: ageOf(x.since, today), maker: x.maker || null,
          amount_paise: amount, item_count: x.item_count == null ? null : Number(x.item_count),
          action: x.action || 'approve', may, why, needs: x.kind === 'approval' ? 'letter' : null,
        };
      });
      const counts = {};
      for (const i of items) counts[i.kind] = (counts[i.kind] || 0) + 1;
      return json({ ok: true, data: { items, counts, total: items.length, today } });
    } catch (e) { return serverError(e, 'approvals-mobile'); }
  }));

  // One tiny read for the header badge: how many decisions are waiting. Same rules, same sources.
  router.get('/api/approvals/mobile/count', async (req, env) => withAuth(req, env, 'projects', 'V', async (req, env) => {
    try {
      // Newest projects first, so the 90 ids that fit in one statement always include the project you are working in.
      const ids = (await visibleProjectIds(env, req.user)).map(Number).sort((a, b) => b - a).slice(0, 90);
      if (!ids.length) return json({ ok: true, data: { total: 0 } });
      const P = ids.map(() => '?').join(',');
      const user = req.user;
      const can = async (m) => userCan(user, m, 'A') || !!(await activeDelegation(env, user.user_id, m));
      const parts = [];
      if (await can('procurement')) {
        parts.push({ sql: `SELECT COUNT(*) AS n FROM pro_indents WHERE deleted_at IS NULL AND project_id IN (${P}) AND status = 'submitted'`, v: ids });
        parts.push({ sql: `SELECT COUNT(*) AS n FROM pro_pos WHERE deleted_at IS NULL AND project_id IN (${P}) AND status = 'pending_approval'`, v: ids });
      }
      if (await can('contractors')) {
        parts.push({ sql: `SELECT COUNT(*) AS n FROM con_work_orders WHERE deleted_at IS NULL AND project_id IN (${P}) AND status = 'pending_approval'`, v: ids });
        parts.push({ sql: `SELECT COUNT(*) AS n FROM con_variations v JOIN con_work_orders w ON w.id = v.wo_id WHERE w.project_id IN (${P}) AND v.status = 'pending'`, v: ids });
        parts.push({ sql: `SELECT COUNT(*) AS n FROM con_debit_notes d JOIN con_work_orders w ON w.id = d.wo_id WHERE w.project_id IN (${P}) AND d.status = 'pending'`, v: ids });
        parts.push({ sql: `SELECT COUNT(*) AS n FROM con_ra_bills r JOIN con_work_orders w ON w.id = r.wo_id WHERE w.project_id IN (${P}) AND r.status IN ('draft', 'checked')`, v: ids });
      }
      if (await can('sales')) parts.push({ sql: `SELECT COUNT(*) AS n FROM sal_receipt_requests rr JOIN sal_bookings b ON b.id = rr.booking_id WHERE b.deleted_at IS NULL AND b.project_id IN (${P}) AND rr.status = 'pending'`, v: ids });
      if (await can('petty')) parts.push({ sql: `SELECT COUNT(*) AS n FROM pty_entries e JOIN pty_funds f ON f.id = e.fund_id WHERE f.project_id IN (${P}) AND e.status = 'submitted'`, v: ids });
      if (userCan(user, 'approvals', 'E')) parts.push({ sql: `SELECT COUNT(*) AS n FROM apr_items WHERE deleted_at IS NULL AND project_id IN (${P}) AND status IN ('applied', 'query')`, v: ids });
      if (!parts.length) return json({ ok: true, data: { total: 0 } });
      const rows = await Promise.all(parts.map((p) => env.DB.prepare(p.sql).bind(...p.v).first()));
      return json({ ok: true, data: { total: rows.reduce((a, r) => a + Number((r && r.n) || 0), 0) } });
    } catch (e) { return serverError(e, 'approvals-mobile-count'); }
  }));
}
