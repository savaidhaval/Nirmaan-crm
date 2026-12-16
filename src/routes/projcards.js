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
        st.push(env.DB.prepare(`SELECT project_id AS p, COUNT(*) AS units, SUM(CASE WHEN status IN ('booked','possessed') THEN 1 ELSE 0 END) AS sold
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
          if (kinds[i] === 'units') { c.units = Number(row.units || 0); c.sold = Number(row.sold || 0); }
          else if (kinds[i] === 'overdue') { c.overdue_count = Number(row.n || 0); c.overdue_paise = Number(row.paise || 0); }
          else if (kinds[i] === 'dpr') c.last_dpr = row.last_dpr || null;
        }
      });
      return json({ ok: true, data: { cards } });
    } catch (e) {
      return serverError(e, 'project cards');
    }
  }));
}
