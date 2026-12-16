// routes/buyer_link.js - Phase 3K: an expiring, revocable link to a booking's staff-entered buyer file.
// It shows the payment schedule, receipts, AFS status and possession steps. It never selects the PAN,
// Aadhaar, address or any KYC document, and no live ledger is exposed: every figure is read from the records.
// Staff create or turn off a link; the buyer opens /b/<token> without a login.
const sha256hex = async (s) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))), (b) => b.toString(16).padStart(2, '0')).join('');
const newToken = () => { const a = crypto.getRandomValues(new Uint8Array(24)); return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const todayIST = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const MAY = ['owner', 'pm', 'accounts', 'sales'];

export function registerBuyerLinks(router, h) {
  const { withAuth, json, serverError, visibleProjectIds, nowStr, getSetting, printBrand, clientIp, checkRateLimit } = h;
  const bad = (m, s = 400) => json({ ok: false, error: m }, s);
  const state = `CASE WHEN l.revoked_at IS NOT NULL THEN 'revoked' WHEN l.expires_at <= datetime('now') THEN 'expired' ELSE 'active' END`;

  // The booking with only the fields a buyer may see. No phone, email, address, PAN or Aadhaar is read here.
  async function bookingOf(env, req, id) {
    const b = await env.DB.prepare(`SELECT b.id, b.project_id, b.customer_name, b.agreed_price_paise, b.booking_date, b.status,
        b.agreement_date, b.registration_date, b.afs_reg_no, i.wing, i.unit_no, p.name AS project_name
      FROM sal_bookings b JOIN sal_inventory i ON i.id = b.unit_id JOIN projects p ON p.id = b.project_id
      WHERE b.id = ? AND b.deleted_at IS NULL`).bind(Number(id)).first();
    if (!b) return { err: bad('Booking not found.', 404) };
    if (!(await visibleProjectIds(env, req.user)).includes(b.project_id)) return { err: bad('Not allowed.', 403) };
    return { b };
  }

  router.get('/api/sales/bookings/:id/buyer-links', async (req, env) => withAuth(req, env, 'sales', 'V', async (req, env) => {
    try {
      if (!MAY.includes(req.user.role)) return bad('Not allowed.', 403);
      const { b, err } = await bookingOf(env, req, req.params.id); if (err) return err;
      const rows = (await env.DB.prepare(`SELECT l.id, l.expires_at, l.view_count, l.last_viewed_at, l.revoked_at, l.created_at, ${state} AS state, u.name AS by_name
        FROM sal_buyer_links l LEFT JOIN users u ON u.id = l.created_by WHERE l.booking_id = ? ORDER BY l.id DESC LIMIT 20`).bind(b.id).all()).results;
      return json({ ok: true, data: { links: rows } });
    } catch (e) { return serverError(e, 'buyer-links'); }
  }));

  router.post('/api/sales/bookings/:id/buyer-link', async (req, env) => withAuth(req, env, 'sales', 'E', async (req, env) => {
    try {
      if (!MAY.includes(req.user.role)) return bad('Only Sales, Accounts, the PM or the Owner can share a buyer file.', 403);
      const { b, err } = await bookingOf(env, req, req.params.id); if (err) return err;
      if (b.status === 'cancelled') return bad('This booking was cancelled.', 409);
      const body = await req.json().catch(() => ({}));
      const days = Math.min(90, Math.max(1, Math.round(Number(body.days) || Number(await getSetting(env, 'share.default_expiry_days')) || 14)));
      const expires = new Date(Date.now() + days * 86400000).toISOString().replace('T', ' ').substring(0, 19);
      const token = newToken();
      const r = await env.DB.prepare('INSERT INTO sal_buyer_links (booking_id, token_hash, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, ?)')
        .bind(b.id, await sha256hex(token), expires, req.user.user_id, nowStr()).run();
      await env.DB.prepare("INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'share', 'sal_buyer_links', ?, ?, ?)")
        .bind(req.user.user_id, r.meta.last_row_id, `Shared the buyer file for ${b.customer_name} (${b.wing ? b.wing + '-' : ''}${b.unit_no}), valid ${days} days`, nowStr()).run();
      return json({ ok: true, data: { id: r.meta.last_row_id, url: `/b/${token}`, expires_at: expires, days } });
    } catch (e) { return serverError(e, 'buyer-link'); }
  }));

  router.post('/api/sales/buyer-links/:id/revoke', async (req, env) => withAuth(req, env, 'sales', 'E', async (req, env) => {
    try {
      if (!MAY.includes(req.user.role)) return bad('Not allowed.', 403);
      const l = await env.DB.prepare(`SELECT l.id, b.project_id, b.customer_name, i.wing, i.unit_no
        FROM sal_buyer_links l JOIN sal_bookings b ON b.id = l.booking_id JOIN sal_inventory i ON i.id = b.unit_id
        WHERE l.id = ?`).bind(Number(req.params.id)).first();
      if (!l) return bad('Link not found.', 404);
      if (!(await visibleProjectIds(env, req.user)).includes(l.project_id)) return bad('Not allowed.', 403);
      const r = await env.DB.prepare('UPDATE sal_buyer_links SET revoked_at = ?, revoked_by = ? WHERE id = ? AND revoked_at IS NULL')
        .bind(nowStr(), req.user.user_id, l.id).run();
      if (!r.meta.changes) return bad('This link was already turned off.', 409);
      await env.DB.prepare("INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, 'revoke', 'sal_buyer_links', ?, ?, ?)")
        .bind(req.user.user_id, l.id, `Turned off the buyer file link for ${l.customer_name}`, nowStr()).run();
      return json({ ok: true });
    } catch (e) { return serverError(e, 'buyer-link-revoke'); }
  }));

  // The buyer's page. One page for every state; the token never appears in the page title.
  router.get('/b/:token', async (req, env) => env.ASSETS.fetch(new Request(`${new URL(req.url).origin}/b`, { method: 'GET', headers: req.headers })));

  router.get('/api/public/buyer/:token', async (req, env) => {
    try {
      const rl = await checkRateLimit(env, `buyer-ip:${clientIp(req)}`, 60, 20); if (!rl.allowed) return bad('Too many tries. Please wait a few minutes.', 429);
      const hash = await sha256hex(String(req.params.token || ''));
      const l = await env.DB.prepare(`SELECT l.id, l.expires_at, l.revoked_at, l.view_count,
          b.id AS booking_id, b.customer_name, b.agreed_price_paise, b.booking_date, b.status AS bk_status,
          b.agreement_date, b.registration_date, b.afs_reg_no, b.project_id, i.wing, i.unit_no, p.name AS project_name
        FROM sal_buyer_links l JOIN sal_bookings b ON b.id = l.booking_id JOIN sal_inventory i ON i.id = b.unit_id JOIN projects p ON p.id = b.project_id
        WHERE l.token_hash = ?`).bind(hash).first();
      if (!l || l.bk_status === 'cancelled') return json({ ok: true, data: { state: 'invalid' } });
      if (l.revoked_at) return json({ ok: true, data: { state: 'revoked' } });
      if (l.expires_at <= nowStr()) return json({ ok: true, data: { state: 'expired' } });

      const [dem, rcp, ho] = await Promise.all([
        env.DB.prepare(`SELECT label, amount_paise, gst_paise, due_date, settled_paise, status
          FROM sal_demands WHERE booking_id = ? AND status <> 'cancelled' ORDER BY COALESCE(due_date, '9999-12-31'), id`).bind(l.booking_id).all(),
        env.DB.prepare(`SELECT amount_paise, tds_paise, mode, ref_no, received_on
          FROM sal_receipts WHERE booking_id = ? AND reversed_at IS NULL AND kind = 'principal' ORDER BY received_on, id`).bind(l.booking_id).all(),
        env.DB.prepare('SELECT id, status, possession_offered_on, possession_given_on, notice_on, keys_released_on FROM sal_handover WHERE booking_id = ?').bind(l.booking_id).first(),
      ]);
      const steps = ho ? (await env.DB.prepare('SELECT label, done, done_on FROM sal_handover_items WHERE handover_id = ? ORDER BY sort_order, id').bind(ho.id).all()).results : [];

      const today = todayIST();
      let demanded = 0, settled = 0, overdue = 0;
      const demands = dem.results.map((d) => {
        const amount = Number(d.amount_paise) + Number(d.gst_paise || 0);
        const paid = Number(d.settled_paise || 0);
        demanded += amount; settled += paid;
        if (d.due_date && d.due_date < today && !['paid', 'cancelled', 'scheduled'].includes(d.status)) overdue += Math.max(0, amount - paid);
        return { label: d.label, amount_paise: amount, due_date: d.due_date || null, paid_paise: paid, status: d.status };
      });
      const receipts = rcp.results.map((r) => ({ amount_paise: Number(r.amount_paise) + Number(r.tds_paise || 0), mode: r.mode || '', ref_no: r.ref_no || '', received_on: r.received_on }));
      const received = receipts.reduce((a, r) => a + r.amount_paise, 0);

      const brand = await printBrand(env, l.project_id).catch(() => ({}));
      await env.DB.prepare('UPDATE sal_buyer_links SET view_count = view_count + 1, last_viewed_at = ? WHERE id = ?').bind(nowStr(), l.id).run();

      const payment_state = l.agreement_date && l.registration_date ? 'registered' : l.agreement_date ? 'signed' : 'not_signed';
      return json({ ok: true, data: {
        state: 'open',
        company: brand.trade_name || brand.legal_name || '',
        phone: brand.phone || '', email: brand.email || '',
        project: l.project_name, customer: String(l.customer_name).split(' ')[0], flat: (l.wing ? l.wing + '-' : '') + l.unit_no,
        booking_date: l.booking_date, status: l.bk_status, agreed_price_paise: l.agreed_price_paise,
        afs: { state: payment_state, agreement_date: l.agreement_date, registration_date: l.registration_date, reg_no: l.afs_reg_no || null },
        demands, receipts,
        totals: { demanded_paise: demanded, received_paise: received, outstanding_paise: Math.max(0, demanded - settled), overdue_paise: overdue },
        possession: { status: ho ? ho.status : 'not_started', offered_on: ho ? ho.possession_offered_on : null, given_on: ho ? ho.possession_given_on : null,
          notice_on: ho ? ho.notice_on : null, keys_released_on: ho ? ho.keys_released_on : null, steps: steps.map((s) => ({ label: s.label, done: !!s.done, done_on: s.done_on || null })) },
      } });
    } catch (e) { return serverError(e, 'buyer-file'); }
  });
}
