// core/shield.js — protections that apply to every request and every answer, whatever the route.
// 1. toHttps: a page or call that arrives over plain http is sent to https.
// 2. refuseForeign: a change (POST, PUT, PATCH, DELETE) must come from the CRM's own pages, not from another website.
// 3. withSafetyHeaders: browser protections on answers made by the Worker. Page files get theirs from public/_headers.
// Cost: no database query.

const CHANGES = ['POST', 'PUT', 'PATCH', 'DELETE'];
const OPEN_TO_OUTSIDE = ['/api/public/', '/api/webhooks/'];   // no sign-in behind these: public forms and lead webhooks (they check a signature)

// cf-ray is added by Cloudflare to every real visit, so local test runs over http are left alone.
export function toHttps(request, url) {
  if (url.protocol !== 'http:' || !request.headers.has('cf-ray')) return null;
  const to = new URL(url); to.protocol = 'https:';
  return Response.redirect(to.toString(), 308);
}

// The session cookie is SameSite=Lax, so browsers do not send it with another site's POST. This is the second lock:
// our pages add X-NirmaanCRM, which another website cannot add, and the browser itself says where the call comes from.
// "same-site" is refused too: another company's address under the same domain is not this CRM.
export function refuseForeign(request, path) {
  if (!CHANGES.includes(request.method) || !path.startsWith('/api/') || OPEN_TO_OUTSIDE.some((p) => path.startsWith(p))) return null;
  const from = request.headers.get('Sec-Fetch-Site');
  if (request.headers.get('X-NirmaanCRM') === '1' && (!from || from === 'same-origin' || from === 'none')) return null;
  return Response.json({ ok: false, error: 'Invalid request.' }, { status: 403 });
}

// The few small pages the Worker writes itself (Drive connected, account paused, link expired) have inline styles and no scripts.
const PLAIN_PAGE = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const DATA = "default-src 'none'; frame-ancestors 'none'";
const FILE = "frame-ancestors 'self'";   // the CRM shows PDFs in a frame of its own

export function withSafetyHeaders(res, path) {
  const h = new Headers(res.headers);
  const put = (k, v) => { if (!h.has(k)) h.set(k, v); };
  const type = h.get('Content-Type') || '';
  put('X-Content-Type-Options', 'nosniff');
  put('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  put('Referrer-Policy', 'no-referrer');
  put('Content-Security-Policy', /text\/html/i.test(type) ? PLAIN_PAGE : (/json/i.test(type) ? DATA : FILE));
  put('X-Frame-Options', /html|json/i.test(type) ? 'DENY' : 'SAMEORIGIN');
  if (path.startsWith('/api/')) put('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}
