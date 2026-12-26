// retry.js — calls to other companies' servers (Google Drive, the email service) that try again politely.
//
// The wait doubles each time and is partly random ("backoff with jitter"), so a hundred phones refused at the same moment
// do not all come back at the same moment. If the other server says how long to wait (Retry-After), that is respected; if it
// asks for longer than a person would wait, we stop and give the answer as it is.
// A call is repeated only when that cannot do the work twice:
//   - 429 and 503 mean "not done, too busy": any call may be repeated.
//   - other server faults and lost connections: only calls that are safe to repeat (reads, deletes, moves, or opts.repeatable).
// Each try is one of the 50 outside calls a request may make, so there are at most three.

const SAFE = ['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE'];

export const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// Full jitter: anywhere between a fifth and the whole of base * 2^try, never above cap.
export function backoffMs(attempt, base = 400, cap = 4000, random = Math.random) {
  const top = Math.min(cap, base * 2 ** attempt);
  return Math.round(top * (0.2 + 0.8 * random()));
}

// Retry-After is a number of seconds or a date. Returns milliseconds, or null when absent or unreadable.
export function retryAfterMs(value, now = Date.now()) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const s = Number(value);
  if (Number.isFinite(s)) return Math.max(0, s * 1000);
  const t = Date.parse(value);
  return Number.isFinite(t) ? Math.max(0, t - now) : null;
}

// opts: tries (3), base, cap, timeoutMs (time allowed until the answer starts; null for none), repeatable (this POST may be
// sent twice), busy(res) (an answer that means "too busy" under another number, such as Google's 403).
export async function fetchRetry(url, init = {}, opts = {}) {
  const { tries = 3, base = 400, cap = 4000, timeoutMs = 20000, busy = null } = opts;
  const method = (init.method || 'GET').toUpperCase();
  const streamed = init.body && typeof init.body === 'object' && typeof init.body.getReader === 'function';
  const repeatable = opts.repeatable !== undefined ? opts.repeatable : SAFE.includes(method);
  const last = streamed ? 0 : tries - 1;   // a streamed body is used up by the first try
  for (let n = 0; ; n++) {
    let res = null, wait = null;
    const ctl = timeoutMs ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(new Error('The other server took too long to answer.')), timeoutMs) : null;
    try {
      res = await fetch(url, ctl ? { ...init, signal: ctl.signal } : init);
    } catch (e) {
      if (n >= last || !repeatable) throw e;
    } finally { if (timer) clearTimeout(timer); }   // only until the answer starts: a long download is never cut off
    if (res) {
      const notDone = res.status === 429 || res.status === 503 || (busy ? await busy(res) : false);
      if (n >= last || !(notDone || (res.status >= 500 && repeatable))) return res;
      wait = retryAfterMs(res.headers.get('Retry-After'));
      if (wait !== null && wait > cap) return res;
      if (res.body) await res.body.cancel().catch(() => {});   // frees the connection
    }
    await pause(Math.max(wait || 0, backoffMs(n, base, cap)));
  }
}
