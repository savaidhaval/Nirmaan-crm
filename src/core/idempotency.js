// idempotency.js — "the same press never saves twice".
//
// On a weak signal a phone can send an entry, lose the reply, and send it again. The browser (public/ui.js) puts the same
// Idempotency-Key on both tries. The first try is remembered for a day; a second try with that key gets the first answer
// back instead of saving a second receipt, bill or booking.
// Only a successful answer is remembered: a refused entry (wrong amount, missing PIN) can be corrected and sent again.
// Cost: two small statements per remembered entry.

// The money and record-keeping routes. Left out on purpose: routes that hand back a password or a secret link (their answers
// are never stored) and the bulk letter sender (it is called again and again with the same body by design).
const COVERED = /^\/api\/(sales|procurement|contractors|petty|redev|stores|rera|bank|budget|chs|dlp|marketing|qa|site|bd|projects|approvals|drawings)(\/|$)/;
const LEFT_OUT = /\/process$|link|token|share|checkin|import|upload|\/hv/;
const KEY_RE = /^[A-Za-z0-9_-]{16,80}$/;
const MAX_ANSWER = 20000;
const SECRET_ANSWER = /password|token|secret|"[a-z_]*(link|url)"\s*:/i;

export function idempotencyKey(req) {
  if (req.method !== 'POST') return null;
  const key = req.headers.get('Idempotency-Key');
  if (!key || !KEY_RE.test(key)) return null;
  const path = new URL(req.url).pathname;
  return COVERED.test(path) && !LEFT_OUT.test(path) ? { key, route: path } : null;
}

// Runs save() once per person and key. json(data, status) builds an answer.
export async function saveOnce(env, userId, { key, route }, json, save) {
  const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
  let first;
  try {
    first = await env.DB.prepare('INSERT OR IGNORE INTO idempotency_keys (user_id, key, route, status, created_at) VALUES (?, ?, ?, 0, ?)').bind(userId, key, route, now).run();
  } catch (e) {
    console.error('idempotency skipped:', e.message);   // never block real work because of the safety net
    return save();
  }
  if (!first.meta || first.meta.changes !== 1) {
    const old = await env.DB.prepare('SELECT route, status, response FROM idempotency_keys WHERE user_id = ? AND key = ?').bind(userId, key).first();
    if (old && old.route === route && old.status) {
      const again = old.response ? JSON.parse(old.response) : { ok: true, data: { already_saved: true } };
      return new Response(JSON.stringify(again), { status: old.status, headers: { 'Content-Type': 'application/json', 'Idempotent-Replay': '1' } });
    }
    return json({ ok: false, error: 'This entry was already sent and may still be saving. Check the list before sending it again.', code: 'already_sent' }, 409);
  }
  const forget = () => env.DB.prepare('DELETE FROM idempotency_keys WHERE user_id = ? AND key = ?').bind(userId, key).run().catch(() => {});
  let res;
  try { res = await save(); } catch (e) { await forget(); throw e; }
  if (!res.ok) { await forget(); return res; }
  const text = await res.clone().text();
  const answer = text.length <= MAX_ANSWER && !SECRET_ANSWER.test(text) ? text : null;
  await env.DB.prepare('UPDATE idempotency_keys SET status = ?, response = ? WHERE user_id = ? AND key = ?').bind(res.status, answer, userId, key).run()
    .catch((e) => console.error('idempotency answer not kept:', e.message));   // the entry itself is saved: never report that as a failure
  return res;
}
