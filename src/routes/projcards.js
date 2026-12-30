// Project picker figures (multi-company phase 3).
// GET /api/projects/cards: a few figures for every project the person can see, for the cards on the Welcome page.
// One batch, at most 3 grouped statements whatever the number of projects; each figure only for roles that may see it.
import { visibleProjectIds, userCan } from '../core/permissions.js';

export function registerProjectCards(router, { withAuth, json, serverError }) {
  router.get('/api/projects/cards', async (req, env) => withAuth(req, env, 'projects', 'V', async (req, env) => {
    try {
      const ids = await visibleProjectIds(env, req.user);
      if (!ids.length) return json({ ok: true, data: { cards: {} } });
      const list = JSON.stringify(ids);
      const sales = userCan(req.user, 'sales', 'V'), site = userCan(req.user, 'site', 'V');
      const st = [], kinds = [];
      if (sales) {
        st.push(env.DB.prepare(`SELECT project_id AS p, COUNT(*) AS units, SUM(CASE WHEN status IN ('booked','possessed') THEN 1 ELSE 0 END) AS sold,
          SUM(CASE WHEN lower(type) LIKE 'shop%' THEN 1 ELSE 0 END) AS shops, SUM(CASE WHEN lower(type) LIKE 'shop%' AND status IN ('booked','possessed') THEN 1 ELSE 0 END) AS shops_sold
          FROM sal_inventory WHERE deleted_at IS NULL AND project_id IN (SELECT value FROM json_each(?)) GROUP BY project_id`).bind(list)); kinds.push('units');
        st.push(env.DB.prepare(`SELECT b.project_id AS p, COUNT(*) AS n, COALESCE(SUM(d.amount_paise + COALESCE(d.gst_paise, 0) - d.settled_paise), 0) AS paise
          FROM sal_demands d JOIN sal_bookings b ON b.id = d.booking_id
          WHERE b.project_id IN (SELECT value FROM json_each(?)) AND d.status NOT IN ('paid','cancelled') AND d.due_date < date('now', '+5 hours', '+30 minutes')
          GROUP BY b.project_id`).bind(list)); kinds.push('overdue');
      }
      if (site) {
        st.push(env.DB.prepare(`SELECT project_id AS p, MAX(report_date) AS last_dpr FROM site_dprs
          WHERE deleted_at IS NULL AND project_id IN (SELECT value FROM json_each(?)) GROUP BY project_id`).bind(list)); kinds.push('dpr');
      }
      const cards = {};
      const card = (p) => (cards[p] = cards[p] || {});
      const res = st.length ? await env.DB.batch(st) : [];
      res.forEach((r, i) => {
        for (const row of r.results || []) {
          const c = card(row.p);
          if (kinds[i] === 'units') { c.units = Number(row.units || 0); c.sold = Number(row.sold || 0); c.shops = Number(row.shops || 0); c.shops_sold = Number(row.shops_sold || 0); }   // units and sold count flats and shops together
          else if (kinds[i] === 'overdue') { c.overdue_count = Number(row.n || 0); c.overdue_paise = Number(row.paise || 0); }
          else if (kinds[i] === 'dpr') c.last_dpr = row.last_dpr || null;
        }
      });
      return json({ ok: true, data: { cards } });
    } catch (e) {
      return serverError(e, 'project cards');
    }
  }));

  const audited = (env, user, action, id, summary) => env.DB.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, 'projects', ?, ?, datetime('now'))`).bind(user.user_id, action, id, summary);

  // PUT /api/projects/:id/photo {doc_id}: the building picture on the project's card. The file goes up first through /api/files/upload (category project_photo). doc_id null = back to the stock photo.
  router.put('/api/projects/:id/photo', async (req, env) => withAuth(req, env, 'projects', 'E', async (req, env) => {
    try {
      const id = Number(req.params.id);
      if (!['owner', 'pm'].includes(req.user.role)) return json({ ok: false, error: 'Only the Owner or PM can change the project picture.' }, 403);
      if (!(await visibleProjectIds(env, req.user)).includes(id)) return json({ ok: false, error: 'Project not found.' }, 404);
      const b = await req.json().catch(() => ({}));
      let docId = null;
      if (b.doc_id) {
        const d = await env.DB.prepare("SELECT id, mime FROM documents WHERE id = ? AND project_id = ? AND category = 'project_photo' AND deleted_at IS NULL").bind(Number(b.doc_id), id).first();
        if (!d) return json({ ok: false, error: 'Upload the picture for this project first.' }, 400);
        if (!/^image\/(png|jpe?g|webp)$/i.test(d.mime || '')) return json({ ok: false, error: 'Choose a picture (JPG, PNG or WebP).' }, 400);
        docId = d.id;
      }
      await env.DB.batch([
        env.DB.prepare('UPDATE projects SET photo_doc_id = ? WHERE id = ? AND deleted_at IS NULL').bind(docId, id),
        audited(env, req.user, 'photo', id, docId ? `Project picture changed (file ${docId})` : 'Project picture removed'),
      ]);
      return json({ ok: true, data: { photo_doc_id: docId } });
    } catch (e) { return serverError(e, 'project photo'); }
  }));

  // PUT /api/projects/:id/price-basis {all_inclusive}: Owner only. Applies to new cost sheets and bookings; the ones already made stay as they are.
  router.put('/api/projects/:id/price-basis', async (req, env) => withAuth(req, env, 'projects', 'E', async (req, env) => {
    try {
      const id = Number(req.params.id);
      if (req.user.role !== 'owner') return json({ ok: false, error: 'Only the Owner can change how prices are read.' }, 403);
      if (!(await visibleProjectIds(env, req.user)).includes(id)) return json({ ok: false, error: 'Project not found.' }, 404);
      const b = await req.json().catch(() => ({}));
      if (![0, 1, true, false].includes(b.all_inclusive)) return json({ ok: false, error: 'Choose all inclusive or plus taxes.' }, 400);
      const v = b.all_inclusive ? 1 : 0;
      await env.DB.batch([
        env.DB.prepare('UPDATE projects SET price_all_inclusive = ? WHERE id = ? AND deleted_at IS NULL').bind(v, id),
        audited(env, req.user, 'price_basis', id, v ? 'Flat prices are now read as all inclusive (GST, stamp duty and registration inside)' : 'Flat prices are now read as agreement values, with taxes added on top'),
      ]);
      return json({ ok: true, data: { price_all_inclusive: v } });
    } catch (e) { return serverError(e, 'price basis'); }
  }));
}
