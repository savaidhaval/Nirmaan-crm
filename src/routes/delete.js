// routes/delete.js — Owner-only soft-delete endpoints across all CRM modules.
// Financial ledger records (receipts, bills, demands, payments, bookings, petty cash, RERA entries) are never deleted
// — they remain Cancel/Reverse only. Operational records block deletion (409) when child or money records depend on them.

export function registerDelete(router, h) {
  const { withAuth, json, serverError, visibleProjectIds, nowStr } = h;
  const bad = (msg, status = 400) => json({ ok: false, error: msg }, status);

  // Every route in this file requires the Owner role regardless of module matrix shortcuts.
  const ownerOnly = (mod, fn) => (req, env) => withAuth(req, env, mod, 'X', async (req, env) => {
    if (req.user.role !== 'owner') return bad('Only the Owner can delete this.', 403);
    try {
      return await fn(req, env);
    } catch (e) {
      return serverError(e, `del-${mod}`);
    }
  });

  const auditStmt = (env, user, entity, id, summary) =>
    env.DB.prepare('INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(user.user_id, 'delete', entity, id || 0, String(summary).slice(0, 300), nowStr());

  async function softDelete(env, user, table, id, summary, extra = []) {
    await env.DB.batch([
      env.DB.prepare(`UPDATE ${table} SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL`).bind(nowStr(), id),
      ...extra,
      auditStmt(env, user, table, id, summary),
    ]);
    return json({ ok: true, data: { id } });
  }

  async function loadProjectScoped(env, req, table, id, cols = 'id, project_id') {
    const row = await env.DB.prepare(`SELECT ${cols} FROM ${table} WHERE id = ? AND deleted_at IS NULL`).bind(Number(id)).first();
    if (!row) return { err: bad('Not found.', 404) };
    if (!(await visibleProjectIds(env, req.user)).includes(row.project_id)) return { err: bad('Not allowed.', 403) };
    return { row };
  }

  // ---------- Module 1: Business Development, Feasibility, Approvals, Redevelopment ----------
  router.delete('/api/bd/opportunities/:id', ownerOnly('bd', async (req, env) => {
    const id = Number(req.params.id);
    const row = await env.DB.prepare('SELECT id, name, project_id FROM bd_opportunities WHERE id = ? AND deleted_at IS NULL').bind(id).first();
    if (!row) return bad('Opportunity not found.', 404);
    if (row.project_id) return bad('This opportunity has already become a project and cannot be deleted.', 409);
    return softDelete(env, req.user, 'bd_opportunities', id, `Deleted BD opportunity: ${row.name}`);
  }));

  router.delete('/api/feasibility/:id', ownerOnly('feasibility', async (req, env) => {
    const { row, err } = await loadProjectScoped(env, req, 'fea_versions', req.params.id, 'id, project_id, version, title');
    if (err) return err;
    return softDelete(env, req.user, 'fea_versions', row.id, `Deleted feasibility v${row.version}${row.title ? ' (' + row.title + ')' : ''}`);
  }));

  router.delete('/api/approvals/:id', ownerOnly('approvals', async (req, env) => {
    const { row, err } = await loadProjectScoped(env, req, 'apr_items', req.params.id, 'id, project_id, name, status');
    if (err) return err;
    if (row.status === 'approved') return bad('An approved clearance cannot be deleted because construction and RERA gates depend on it.', 409);
    const dep = await env.DB.prepare('SELECT 1 AS x FROM apr_deps WHERE depends_on_id = ? LIMIT 1').bind(row.id).first();
    if (dep) return bad('Other approvals depend on this item. Remove those dependencies first.', 409);
    return softDelete(env, req.user, 'apr_items', row.id, `Deleted approval: ${row.name}`, [
      env.DB.prepare('DELETE FROM apr_deps WHERE item_id = ?').bind(row.id),
    ]);
  }));

  router.delete('/api/redev/societies/:id', ownerOnly('redevelopment', async (req, env) => {
    const { row, err } = await loadProjectScoped(env, req, 'red_societies', req.params.id, 'id, project_id, name');
    if (err) return err;
    const blk = await env.DB.prepare(`SELECT CASE
      WHEN EXISTS (SELECT 1 FROM red_members WHERE society_id = ?1 AND deleted_at IS NULL) THEN 'This society still has members. Remove them first.'
      WHEN EXISTS (SELECT 1 FROM red_meetings WHERE society_id = ?1 AND deleted_at IS NULL) THEN 'This society still has meeting records. Delete them first.'
      WHEN EXISTS (SELECT 1 FROM red_payout_batches WHERE society_id = ?1) THEN 'This society has payout batches recorded and cannot be deleted.'
      END AS msg`).bind(row.id).first();
    if (blk && blk.msg) return bad(blk.msg, 409);
    return softDelete(env, req.user, 'red_societies', row.id, `Deleted society: ${row.name}`);
  }));

  router.delete('/api/redev/meetings/:id', ownerOnly('redevelopment', async (req, env) => {
    const row = await env.DB.prepare('SELECT m.id, m.held_on, m.next_action, s.project_id FROM red_meetings m JOIN red_societies s ON s.id = m.society_id WHERE m.id = ? AND m.deleted_at IS NULL').bind(Number(req.params.id)).first();
    if (!row) return bad('Meeting not found.', 404);
    if (!(await visibleProjectIds(env, req.user)).includes(row.project_id)) return bad('Not allowed.', 403);
    return softDelete(env, req.user, 'red_meetings', row.id, `Deleted society meeting (${row.held_on || row.id})`);
  }));

  // ---------- Module 2: Pre-Sales & Inventory ----------
  router.delete('/api/sales/leads/:id', ownerOnly('sales', async (req, env) => {
    const { row, err } = await loadProjectScoped(env, req, 'sal_leads', req.params.id, 'id, project_id, name');
    if (err) return err;
    const blk = await env.DB.prepare('SELECT 1 AS x FROM sal_bookings WHERE lead_id = ? AND deleted_at IS NULL LIMIT 1').bind(row.id).first();
    if (blk) return bad('This lead has a booking attached and cannot be deleted.', 409);
    return softDelete(env, req.user, 'sal_leads', row.id, `Deleted lead: ${row.name}`);
  }));

  router.delete('/api/sales/visits/:id', ownerOnly('sales', async (req, env) => {
    const { row, err } = await loadProjectScoped(env, req, 'sal_visits', req.params.id, 'id, project_id, visit_at');
    if (err) return err;
    return softDelete(env, req.user, 'sal_visits', row.id, `Deleted site visit #${row.id}`);
  }));

  router.delete('/api/sales/inventory/:id', ownerOnly('sales', async (req, env) => {
    const { row, err } = await loadProjectScoped(env, req, 'sal_inventory', req.params.id, 'id, project_id, wing, unit_no, status');
    if (err) return err;
    if (row.status !== 'available') return bad('Only available flats can be deleted (release holds or cancel bookings first).', 409);
    const blk = await env.DB.prepare(`SELECT CASE
      WHEN EXISTS (SELECT 1 FROM sal_bookings WHERE unit_id = ?1 AND deleted_at IS NULL) THEN 'This flat has a booking record and cannot be deleted.'
      WHEN EXISTS (SELECT 1 FROM dlp_tickets WHERE unit_id = ?1 AND deleted_at IS NULL) THEN 'This flat has defect tickets attached and cannot be deleted.'
      END AS msg`).bind(row.id).first();
    if (blk && blk.msg) return bad(blk.msg, 409);
    return softDelete(env, req.user, 'sal_inventory', row.id, `Deleted flat: ${row.wing ? row.wing + '-' : ''}${row.unit_no}`);
  }));

  router.delete('/api/sales/partners/:id', ownerOnly('sales', async (req, env) => {
    const id = Number(req.params.id);
    const row = await env.DB.prepare('SELECT id, firm FROM sal_partners WHERE id = ? AND deleted_at IS NULL').bind(id).first();
    if (!row) return bad('Channel partner not found.', 404);
    const blk = await env.DB.prepare(`SELECT CASE
      WHEN EXISTS (SELECT 1 FROM sal_bookings WHERE channel_partner_id = ?1 AND deleted_at IS NULL) THEN 'This partner is linked to bookings and cannot be deleted.'
      WHEN EXISTS (SELECT 1 FROM sal_brokerage_payments WHERE partner_id = ?1) THEN 'This partner has brokerage payments recorded and cannot be deleted.'
      WHEN EXISTS (SELECT 1 FROM sal_leads WHERE channel_partner_id = ?1 AND deleted_at IS NULL) THEN 'This partner is linked to active leads and cannot be deleted.'
      END AS msg`).bind(id).first();
    if (blk && blk.msg) return bad(blk.msg, 409);
    return softDelete(env, req.user, 'sal_partners', id, `Deleted channel partner: ${row.firm}`);
  }));

  // ---------- Module 3: Drawings, Site, Quality, Stores, Procurement, Contractors ----------
  router.delete('/api/drawings/:id', ownerOnly('drawings', async (req, env) => {
    const { row, err } = await loadProjectScoped(env, req, 'drw_drawings', req.params.id, 'id, project_id, code, title');
    if (err) return err;
    const blk = await env.DB.prepare(`SELECT CASE
      WHEN EXISTS (SELECT 1 FROM con_wo_items i JOIN con_work_orders w ON w.id = i.wo_id WHERE i.drawing_id = ?1 AND w.deleted_at IS NULL) THEN 'Work orders reference this drawing. Delete or update those draft work orders first.'
      WHEN EXISTS (SELECT 1 FROM qa_pours WHERE drawing_id = ?1 AND deleted_at IS NULL) THEN 'Concrete pour cards reference this drawing and cannot be deleted.'
      END AS msg`).bind(row.id).first();
    if (blk && blk.msg) return bad(blk.msg, 409);
    return softDelete(env, req.user, 'drw_drawings', row.id, `Deleted drawing: ${row.code} ${row.title}`);
  }));

  router.delete('/api/site/milestones/:id', ownerOnly('site', async (req, env) => {
    const { row, err } = await loadProjectScoped(env, req, 'site_milestones', req.params.id, 'id, project_id, name, milestone_key, status');
    if (err) return err;
    if (row.status === 'done') return bad('A certified milestone cannot be deleted.', 409);
    const blk = await env.DB.prepare(`SELECT CASE
      WHEN EXISTS (SELECT 1 FROM site_ms_signoffs WHERE milestone_id = ?1) THEN 'This milestone has sign-off proof attached and cannot be deleted.'
      WHEN ?2 IS NOT NULL AND EXISTS (SELECT 1 FROM sal_plan_stages WHERE project_id = ?3 AND milestone_key = ?2 AND retired = 0) THEN 'A sales payment schedule stage uses this milestone and cannot be deleted.'
      END AS msg`).bind(row.id, row.milestone_key || null, row.project_id).first();
    if (blk && blk.msg) return bad(blk.msg, 409);
    return softDelete(env, req.user, 'site_milestones', row.id, `Deleted milestone: ${row.name}`);
  }));

  router.delete('/api/site/dprs/:id', ownerOnly('site', async (req, env) => {
    const { row, err } = await loadProjectScoped(env, req, 'site_dprs', req.params.id, 'id, project_id, report_date');
    if (err) return err;
    return softDelete(env, req.user, 'site_dprs', row.id, `Deleted DPR for ${row.report_date}`);
  }));

  router.delete('/api/site/snags/:id', ownerOnly('site', async (req, env) => {
    const { row, err } = await loadProjectScoped(env, req, 'site_snags', req.params.id, 'id, project_id, title');
    if (err) return err;
    return softDelete(env, req.user, 'site_snags', row.id, `Deleted snag: ${row.title}`);
  }));

  router.delete('/api/qa/pours/:id', ownerOnly('site', async (req, env) => {
    const { row, err } = await loadProjectScoped(env, req, 'qa_pours', req.params.id, 'id, project_id, element, grade, status');
    if (err) return err;
    if (row.status === 'poured') return bad('A poured concrete card cannot be deleted because cube tests depend on it.', 409);
    const blk = await env.DB.prepare(`SELECT CASE
      WHEN EXISTS (SELECT 1 FROM qa_cubes WHERE pour_id = ?1 AND deleted_at IS NULL) THEN 'This pour has cube test records and cannot be deleted.'
      WHEN EXISTS (SELECT 1 FROM qa_ncrs WHERE pour_id = ?1 AND deleted_at IS NULL) THEN 'This pour has NCR records linked and cannot be deleted.'
      END AS msg`).bind(row.id).first();
    if (blk && blk.msg) return bad(blk.msg, 409);
    return softDelete(env, req.user, 'qa_pours', row.id, `Deleted pour card: ${row.element} ${row.grade}`);
  }));

  router.delete('/api/qa/ncrs/:id', ownerOnly('site', async (req, env) => {
    const { row, err } = await loadProjectScoped(env, req, 'qa_ncrs', req.params.id, 'id, project_id, title, cube_id');
    if (err) return err;
    if (row.cube_id) return bad('Cube-test NCRs are tied to lab results and must be closed with correction proof.', 409);
    return softDelete(env, req.user, 'qa_ncrs', row.id, `Deleted NCR: ${row.title}`);
  }));

  router.delete('/api/stores/items/:id', ownerOnly('stores', async (req, env) => {
    const id = Number(req.params.id);
    const row = await env.DB.prepare('SELECT id, name FROM stk_items WHERE id = ? AND active = 1').bind(id).first();
    if (!row) return bad('Store item not found.', 404);
    const blk = await env.DB.prepare(`SELECT CASE
      WHEN EXISTS (SELECT 1 FROM stk_balance WHERE item_id = ?1 AND qty > 0) THEN 'Stock is still on hand for this item.'
      WHEN EXISTS (SELECT 1 FROM stk_moves WHERE item_id = ?1) THEN 'This item has stock receipts or issues recorded and cannot be deleted.'
      WHEN EXISTS (SELECT 1 FROM pro_po_items pi JOIN pro_pos p ON p.id = pi.po_id WHERE pi.stock_item_id = ?1 AND p.deleted_at IS NULL) THEN 'Purchase orders link to this store item.'
      WHEN EXISTS (SELECT 1 FROM con_wo_items wi JOIN con_work_orders w ON w.id = wi.wo_id WHERE wi.stock_item_id = ?1 AND w.deleted_at IS NULL) THEN 'Work orders link to this store item.'
      END AS msg`).bind(id).first();
    if (blk && blk.msg) return bad(blk.msg, 409);
    await env.DB.batch([
      env.DB.prepare('UPDATE stk_items SET active = 0 WHERE id = ? AND active = 1').bind(id),
      auditStmt(env, req.user, 'stk_items', id, `Deleted store item: ${row.name}`),
    ]);
    return json({ ok: true, data: { id } });
  }));

  router.delete('/api/procurement/vendors/:id', ownerOnly('procurement', async (req, env) => {
    const id = Number(req.params.id);
    const row = await env.DB.prepare('SELECT id, name FROM pro_vendors WHERE id = ? AND deleted_at IS NULL').bind(id).first();
    if (!row) return bad('Vendor not found.', 404);
    const blk = await env.DB.prepare(`SELECT CASE
      WHEN EXISTS (SELECT 1 FROM pro_pos WHERE vendor_id = ?1 AND deleted_at IS NULL) THEN 'This vendor has purchase orders and cannot be deleted.'
      WHEN EXISTS (SELECT 1 FROM pro_quotes WHERE vendor_id = ?1) THEN 'This vendor has quotations recorded and cannot be deleted.'
      WHEN EXISTS (SELECT 1 FROM pro_bills WHERE vendor_id = ?1) THEN 'This vendor has bills recorded and cannot be deleted.'
      END AS msg`).bind(id).first();
    if (blk && blk.msg) return bad(blk.msg, 409);
    return softDelete(env, req.user, 'pro_vendors', id, `Deleted vendor: ${row.name}`);
  }));

  router.delete('/api/procurement/indents/:id', ownerOnly('procurement', async (req, env) => {
    const { row, err } = await loadProjectScoped(env, req, 'pro_indents', req.params.id, 'id, project_id, indent_no, rfq_id');
    if (err) return err;
    const rfq = row.rfq_id || (await env.DB.prepare('SELECT 1 AS x FROM pro_rfqs WHERE indent_id = ? AND deleted_at IS NULL LIMIT 1').bind(row.id).first());
    if (rfq) return bad('This indent has been converted to an RFQ and cannot be deleted.', 409);
    return softDelete(env, req.user, 'pro_indents', row.id, `Deleted indent: ${row.indent_no || row.id}`);
  }));

  router.delete('/api/procurement/rfqs/:id', ownerOnly('procurement', async (req, env) => {
    const { row, err } = await loadProjectScoped(env, req, 'pro_rfqs', req.params.id, 'id, project_id, title');
    if (err) return err;
    const blk = await env.DB.prepare(`SELECT CASE
      WHEN EXISTS (SELECT 1 FROM pro_pos WHERE rfq_id = ?1 AND deleted_at IS NULL) THEN 'This RFQ already has purchase orders and cannot be deleted.'
      WHEN EXISTS (SELECT 1 FROM pro_quotes WHERE rfq_id = ?1) THEN 'This RFQ has vendor quotes recorded and cannot be deleted.'
      END AS msg`).bind(row.id).first();
    if (blk && blk.msg) return bad(blk.msg, 409);
    return softDelete(env, req.user, 'pro_rfqs', row.id, `Deleted RFQ: ${row.title}`);
  }));

  router.delete('/api/procurement/pos/:id', ownerOnly('procurement', async (req, env) => {
    const { row, err } = await loadProjectScoped(env, req, 'pro_pos', req.params.id, 'id, project_id, po_no, status');
    if (err) return err;
    if (row.status !== 'draft') return bad('Only unused draft purchase orders can be deleted.', 409);
    const blk = await env.DB.prepare(`SELECT CASE
      WHEN EXISTS (SELECT 1 FROM pro_grns WHERE po_id = ?1 AND deleted_at IS NULL) THEN 'This PO has goods receipts and cannot be deleted.'
      WHEN EXISTS (SELECT 1 FROM pro_bills WHERE po_id = ?1) THEN 'This PO has bills and cannot be deleted.'
      END AS msg`).bind(row.id).first();
    if (blk && blk.msg) return bad(blk.msg, 409);
    return softDelete(env, req.user, 'pro_pos', row.id, `Deleted draft PO: ${row.po_no}`);
  }));

  router.delete('/api/contractors/contractors/:id', ownerOnly('contractors', async (req, env) => {
    const id = Number(req.params.id);
    const row = await env.DB.prepare('SELECT id, name FROM con_contractors WHERE id = ? AND deleted_at IS NULL').bind(id).first();
    if (!row) return bad('Contractor not found.', 404);
    const blk = await env.DB.prepare(`SELECT CASE
      WHEN EXISTS (SELECT 1 FROM con_work_orders WHERE contractor_id = ?1 AND deleted_at IS NULL) THEN 'This contractor has work orders and cannot be deleted.'
      WHEN EXISTS (SELECT 1 FROM dlp_tickets WHERE contractor_id = ?1 AND deleted_at IS NULL) THEN 'This contractor is assigned to defect tickets and cannot be deleted.'
      WHEN EXISTS (SELECT 1 FROM qa_ncrs WHERE contractor_id = ?1 AND deleted_at IS NULL) THEN 'This contractor is linked to NCRs and cannot be deleted.'
      END AS msg`).bind(id).first();
    if (blk && blk.msg) return bad(blk.msg, 409);
    return softDelete(env, req.user, 'con_contractors', id, `Deleted contractor: ${row.name}`);
  }));

  router.delete('/api/contractors/work-orders/:id', ownerOnly('contractors', async (req, env) => {
    const { row, err } = await loadProjectScoped(env, req, 'con_work_orders', req.params.id, 'id, project_id, wo_no, status');
    if (err) return err;
    if (row.status !== 'draft') return bad('Only unused draft work orders can be deleted.', 409);
    const blk = await env.DB.prepare(`SELECT CASE
      WHEN EXISTS (SELECT 1 FROM con_ra_bills WHERE wo_id = ?1) THEN 'This work order has RA bills and cannot be deleted.'
      WHEN EXISTS (SELECT 1 FROM con_measurements WHERE wo_id = ?1) THEN 'This work order has measurements and cannot be deleted.'
      WHEN EXISTS (SELECT 1 FROM con_variations WHERE wo_id = ?1) THEN 'This work order has variations and cannot be deleted.'
      WHEN EXISTS (SELECT 1 FROM con_payments WHERE wo_id = ?1) OR EXISTS (SELECT 1 FROM con_ledger WHERE wo_id = ?1) THEN 'This work order has financial entries and cannot be deleted.'
      WHEN EXISTS (SELECT 1 FROM stk_moves WHERE wo_id = ?1) THEN 'Store materials were issued against this work order.'
      WHEN EXISTS (SELECT 1 FROM dlp_tickets WHERE wo_id = ?1 AND deleted_at IS NULL) THEN 'Defect tickets are linked to this work order.'
      END AS msg`).bind(row.id).first();
    if (blk && blk.msg) return bad(blk.msg, 409);
    return softDelete(env, req.user, 'con_work_orders', row.id, `Deleted draft work order: ${row.wo_no}`);
  }));

  // ---------- Module 5 & People ----------
  router.delete('/api/dlp/tickets/:id', ownerOnly('site', async (req, env) => {
    const { row, err } = await loadProjectScoped(env, req, 'dlp_tickets', req.params.id, 'id, project_id, title, backcharge_status, debit_no');
    if (err) return err;
    if (row.backcharge_status || row.debit_no) return bad('This defect ticket has a contractor back-charge or debit note and cannot be deleted.', 409);
    return softDelete(env, req.user, 'dlp_tickets', row.id, `Deleted defect ticket: ${row.title}`);
  }));

  router.delete('/api/professionals/:id', ownerOnly('professionals', async (req, env) => {
    const id = Number(req.params.id);
    const row = await env.DB.prepare('SELECT id, name FROM pro_professionals WHERE id = ? AND deleted_at IS NULL').bind(id).first();
    if (!row) return bad('Professional not found.', 404);
    const doc = await env.DB.prepare("SELECT 1 AS x FROM pro_party_docs WHERE party_type = 'professional' AND party_id = ? AND deleted_at IS NULL LIMIT 1").bind(id).first();
    if (doc) return bad('Remove this professional’s party documents before deleting.', 409);
    return softDelete(env, req.user, 'pro_professionals', id, `Deleted professional: ${row.name}`);
  }));

  router.delete('/api/people/hiring/:id', ownerOnly('people', async (req, env) => {
    const id = Number(req.params.id);
    const row = await env.DB.prepare('SELECT id, position FROM ppl_hiring WHERE id = ? AND deleted_at IS NULL').bind(id).first();
    if (!row) return bad('Position not found.', 404);
    const cand = await env.DB.prepare('SELECT 1 AS x FROM ppl_candidates WHERE hiring_id = ? AND deleted_at IS NULL LIMIT 1').bind(id).first();
    if (cand) return bad('Delete active candidates under this position first.', 409);
    return softDelete(env, req.user, 'ppl_hiring', id, `Deleted open position: ${row.position}`);
  }));

  router.delete('/api/people/candidates/:id', ownerOnly('people', async (req, env) => {
    const id = Number(req.params.id);
    const row = await env.DB.prepare('SELECT id, name, status FROM ppl_candidates WHERE id = ? AND deleted_at IS NULL').bind(id).first();
    if (!row) return bad('Candidate not found.', 404);
    if (row.status === 'hired') return bad('A hired candidate cannot be deleted — deactivate their staff record if needed.', 409);
    return softDelete(env, req.user, 'ppl_candidates', id, `Deleted candidate: ${row.name}`);
  }));
}
