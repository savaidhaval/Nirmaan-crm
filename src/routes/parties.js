// routes/parties.js - the party master: one screen and a ledger for every vendor, contractor,
// professional and broker. Reads are open to anyone who can see reports; merging and syncing are
// limited to the Owner, PM and Accounts.
import { normGstin, normName, linkSource, mergeParties, partySync } from '../core/parties.js';

const WRITE_ROLES = ['owner', 'pm', 'accounts'];

export function registerParties(router, h) {
  const { withAuth, json, serverError, nowStr, decryptSetting } = h;

  // ---------- list ----------
  router.get('/api/parties', async (req, env) => withAuth(req, env, 'reports', 'V', async (req, env) => {
    try {
      const q = new URL(req.url).searchParams;
      const term = String(q.get('q') || '').trim();
      const like = '%' + term.toLowerCase() + '%';
      const g = normGstin(term);
      const digitsTerm = term.replace(/\D/g, '');
      const conds = []; const args = [];
      if (term) {
        conds.push('lower(p.name) LIKE ?'); args.push(like);
        if (g.length >= 4) { conds.push('p.gstin_norm LIKE ?'); args.push('%' + g + '%'); }
        if (digitsTerm.length >= 4) { conds.push('p.phone_norm LIKE ?'); args.push('%' + digitsTerm + '%'); }
      }
      const rows = (await env.DB.prepare(`SELECT p.id, p.name, p.gstin_norm, p.pan_last4, p.phone_norm,
          (SELECT COUNT(*) FROM pro_vendors x WHERE x.party_id = p.id AND x.deleted_at IS NULL) AS vendors,
          (SELECT COUNT(*) FROM con_contractors x WHERE x.party_id = p.id AND x.deleted_at IS NULL) AS contractors,
          (SELECT COUNT(*) FROM pro_professionals x WHERE x.party_id = p.id AND x.deleted_at IS NULL) AS professionals,
          (SELECT COUNT(*) FROM sal_partners x WHERE x.party_id = p.id AND x.deleted_at IS NULL) AS brokers
        FROM parties p
        WHERE p.deleted_at IS NULL${conds.length ? ' AND (' + conds.join(' OR ') + ')' : ''}
        ORDER BY lower(p.name) LIMIT 500`).bind(...args).all()).results;
      const kinds = { vendor: 'Vendor', contractor: 'Contractor', professional: 'Professional', broker: 'Broker' };
      for (const p of rows) p.kinds = Object.keys(kinds).filter((k) => Number(p[k + 's']) > 0).map((k) => kinds[k]);
      return json({ ok: true, data: { parties: rows } });
    } catch (e) { return serverError(e, 'parties-list'); }
  }));

  // ---------- duplicate report (read-only) ----------
  router.get('/api/parties/duplicates', async (req, env) => withAuth(req, env, 'reports', 'V', async (req, env) => {
    try {
      const all = (await env.DB.prepare('SELECT id, name, gstin_norm, pan_last4, phone_norm FROM parties WHERE deleted_at IS NULL ORDER BY id').all()).results;
      const groups = new Map();
      for (const p of all) {
        if (p.phone_norm) { const k = 'phone:' + p.phone_norm; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); }
        const n = normName(p.name);
        if (n) { const k = 'name:' + n; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); }
      }
      const duplicates = [];
      for (const [key, list] of groups) if (list.length > 1) duplicates.push({ on: key.slice(0, key.indexOf(':')), value: key.slice(key.indexOf(':') + 1), parties: list });
      return json({ ok: true, data: { duplicates, checked: all.length } });
    } catch (e) { return serverError(e, 'parties-duplicates'); }
  }));

  // ---------- Owner reconciliation: fills PAN hashes and links unmatched rows ----------
  router.post('/api/parties/sync', async (req, env) => withAuth(req, env, 'users_settings', 'E', async (req, env) => {
    try {
      if (req.user.role !== 'owner') return json({ ok: false, error: 'Only the Owner can check the party master.' }, 403);
      const result = await partySync(env, { decryptSetting, nowStr });
      await env.DB.prepare('INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(req.user.user_id, 'sync', 'parties', 0, `Party master checked: ${result.checked} records, ${result.created} new, ${result.linked} linked, ${result.pan_set} PANs added, ${result.conflicts.length} conflicts, ${result.duplicates.length} duplicate groups`, nowStr()).run();
      return json({ ok: true, data: result });
    } catch (e) { return serverError(e, 'parties-sync'); }
  }));

  // ---------- link or merge one record into a party ----------
  router.post('/api/parties/:id/link', async (req, env) => withAuth(req, env, 'procurement', 'E', async (req, env) => {
    try {
      if (!WRITE_ROLES.includes(req.user.role)) return json({ ok: false, error: 'Only the Owner, PM or Accounts can merge a party.' }, 403);
      const id = Number(req.params.id);
      const party = await env.DB.prepare('SELECT id, name FROM parties WHERE id = ? AND deleted_at IS NULL').bind(id).first();
      if (!party) return json({ ok: false, error: 'Party not found.' }, 404);
      const b = await req.json().catch(() => ({}));
      const r = await linkSource(env, { partyId: id, table: b.kind, id: Number(b.entity_id), vendorId: b.vendor_id ? Number(b.vendor_id) : undefined });
      if (r.error) return json({ ok: false, error: r.error }, 400);
      await env.DB.prepare('INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(req.user.user_id, 'link', 'parties', id, `Linked ${b.kind} "${r.name}" to party "${party.name}"`, nowStr()).run();
      return json({ ok: true, data: { name: r.name } });
    } catch (e) { return serverError(e, 'parties-link'); }
  }));

  // ---------- merge a whole party into this one ----------
  router.post('/api/parties/:id/merge', async (req, env) => withAuth(req, env, 'procurement', 'E', async (req, env) => {
    try {
      if (!WRITE_ROLES.includes(req.user.role)) return json({ ok: false, error: 'Only the Owner, PM or Accounts can merge a party.' }, 403);
      const id = Number(req.params.id);
      const b = await req.json().catch(() => ({}));
      const r = await mergeParties(env, { targetId: id, fromId: Number(b.from_id), nowStr });
      if (r.error) return json({ ok: false, error: r.error }, 400);
      await env.DB.prepare('INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(req.user.user_id, 'merge', 'parties', id, `Merged party "${r.name}" into party #${id} (${r.moved} record${r.moved === 1 ? '' : 's'} moved)`, nowStr()).run();
      return json({ ok: true, data: r });
    } catch (e) { return serverError(e, 'parties-merge'); }
  }));

  // ---------- one ledger across purchase bills, RA bills and brokerage ----------
  router.get('/api/parties/:id/ledger', async (req, env) => withAuth(req, env, 'reports', 'V', async (req, env) => {
    try {
      const id = Number(req.params.id);
      const party = await env.DB.prepare('SELECT id, name, gstin_norm, pan_last4, phone_norm, created_at FROM parties WHERE id = ? AND deleted_at IS NULL').bind(id).first();
      if (!party) return json({ ok: false, error: 'Party not found.' }, 404);

      const links = (await env.DB.prepare(`SELECT 'vendor' AS kind, id, name FROM pro_vendors WHERE party_id = ?1 AND deleted_at IS NULL
        UNION ALL SELECT 'contractor', id, name FROM con_contractors WHERE party_id = ?1 AND deleted_at IS NULL
        UNION ALL SELECT 'professional', id, name FROM pro_professionals WHERE party_id = ?1 AND deleted_at IS NULL
        UNION ALL SELECT 'broker', id, firm FROM sal_partners WHERE party_id = ?1 AND deleted_at IS NULL`).bind(id).all()).results;

      const bills = (await env.DB.prepare(`SELECT 'purchase' AS source, b.id AS id, COALESCE(b.bill_no, 'Bill ' || b.id) AS ref,
          b.amount_paise AS amount_paise, COALESCE(b.paid_on, '') AS paid_on, b.status AS status, COALESCE(b.due_date, '') AS due_date,
          COALESCE(b.created_at, '') AS created_at, COALESCE(pr.name, '') AS project
        FROM pro_bills b JOIN pro_vendors v ON v.id = b.vendor_id
          LEFT JOIN pro_pos po ON po.id = b.po_id LEFT JOIN projects pr ON pr.id = COALESCE(b.project_id, po.project_id)
        WHERE v.party_id = ?1
        UNION ALL
        SELECT 'contractor', r.id, 'RA bill ' || r.ra_no, r.net_paise, '', r.status, COALESCE(r.due_date, ''),
          COALESCE(r.created_at, ''), COALESCE(pr.name, '')
        FROM con_ra_bills r JOIN con_work_orders w ON w.id = r.wo_id JOIN con_contractors c ON c.id = w.contractor_id
          LEFT JOIN projects pr ON pr.id = w.project_id
        WHERE c.party_id = ?1
        UNION ALL
        SELECT 'brokerage', x.id, 'Booking ' || x.booking_id, x.amount_paise, x.paid_on,
          CASE WHEN x.reversed_at IS NULL THEN 'paid' ELSE 'reversed' END, '', COALESCE(x.created_at, ''), COALESCE(pr.name, '')
        FROM sal_brokerage_payments x JOIN sal_partners s ON s.id = x.partner_id
          LEFT JOIN sal_bookings bk ON bk.id = x.booking_id LEFT JOIN projects pr ON pr.id = bk.project_id
        WHERE s.party_id = ?1
        ORDER BY created_at DESC LIMIT 300`).bind(id).all()).results;

      const paid = async (sql) => Number((await env.DB.prepare(sql).bind(id).first()).paid || 0);
      const purchasePaid = await paid(`SELECT COALESCE(SUM(pay.amount_paise), 0) AS paid FROM pro_payments pay
        JOIN pro_bills b ON b.id = pay.bill_id JOIN pro_vendors v ON v.id = b.vendor_id WHERE v.party_id = ? AND pay.reversed_at IS NULL`);
      const contractorPaid = await paid(`SELECT COALESCE(SUM(pay.amount_paise), 0) AS paid FROM con_payments pay
        JOIN con_work_orders w ON w.id = pay.wo_id JOIN con_contractors c ON c.id = w.contractor_id WHERE c.party_id = ? AND pay.reversed_at IS NULL`);
      const brokerPaid = await paid(`SELECT COALESCE(SUM(x.amount_paise), 0) AS paid FROM sal_brokerage_payments x
        JOIN sal_partners s ON s.id = x.partner_id WHERE s.party_id = ? AND x.reversed_at IS NULL`);

      const sumBy = (source) => bills.filter((b) => b.source === source && b.status !== 'cancelled' && b.status !== 'reversed')
        .reduce((t, b) => t + Number(b.amount_paise || 0), 0);
      const billed = { purchase: sumBy('purchase'), contractor: sumBy('contractor'), broker: sumBy('brokerage') };
      const paidTotals = { purchase: purchasePaid, contractor: contractorPaid, broker: brokerPaid };
      const totalBilled = billed.purchase + billed.contractor + billed.broker;
      const totalPaid = paidTotals.purchase + paidTotals.contractor + paidTotals.broker;

      return json({ ok: true, data: { party, links, bills, billed, paid: paidTotals, totals: { billed: totalBilled, paid: totalPaid, outstanding: Math.max(0, totalBilled - totalPaid) } } });
    } catch (e) { return serverError(e, 'parties-ledger'); }
  }));
}
