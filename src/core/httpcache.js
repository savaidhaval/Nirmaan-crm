// httpcache.js — cache rules for API answers.
// Every /api answer is private to the signed-in person, so nothing between the Worker and the browser may keep it (no-store).
// JSON reads also carry a fingerprint (ETag). When the screen already holds the same answer it sends the fingerprint back and
// the Worker replies "304, unchanged" with no body, so a phone on 4G does not download the same list again.

export async function withApiCacheRules(request, res) {
  const headers = new Headers(res.headers);
  if (!headers.has('Cache-Control')) headers.set('Cache-Control', 'private, no-store');
  const plain = request.method === 'GET' && res.status === 200 && /application\/json/i.test(headers.get('Content-Type') || '') && !headers.has('Content-Disposition');
  if (!plain) return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  const body = await res.arrayBuffer();
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', body));
  const tag = Array.from(sum.slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
  headers.set('ETag', `W/"${tag}"`);
  if (String(request.headers.get('If-None-Match') || '').includes(tag)) {
    headers.delete('Content-Type'); headers.delete('Content-Length');
    return new Response(null, { status: 304, headers });
  }
  return new Response(body, { status: 200, headers });
}
