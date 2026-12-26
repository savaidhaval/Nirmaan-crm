// overload.js — keeps the CRM answering when too much arrives at once (backpressure).
//
// 1. tooMany: one signed-in browser may make 600 calls a minute and one network 3,000. A person tapping fast makes under 100;
//    a stuck page or a script makes thousands. Counted in memory, so it costs no database statement. Each Cloudflare machine
//    counts for itself, so this is a brake, not an exact figure. The exact limits (sign-in, codes, public forms) stay in the
//    database: checkRateLimit in auth.js.
// 2. heavyTurn: big reports and exports take turns. A company's database answers one question at a time, so ten exports
//    together would make every other screen wait. Four run; the next waits up to 2 seconds, then is asked to come back.
// 3. databaseBusy: recognises the database's own "too busy" and "daily limit" faults, so people get a plain sentence and the
//    browser knows it may try again.

const MINUTE = 60000;
const KEEP = 5000;               // counters kept in memory
const PER_NETWORK = 5;           // an office shares one address: five times the limit of one browser
const counters = new Map();

function count(key, limit, now) {
  let c = counters.get(key);
  if (!c || now - c.at >= MINUTE) {
    counters.delete(key);
    if (counters.size >= KEEP) counters.delete(counters.keys().next().value);   // oldest first
    c = { at: now, n: 0 }; counters.set(key, c);
  }
  c.n++;
  return c.n > limit ? Math.max(1, Math.ceil((c.at + MINUTE - now) / 1000)) : 0;
}

const wait = (seconds, error, status) => Response.json({ ok: false, error, code: 'busy' }, { status, headers: { 'Retry-After': String(seconds) } });

// Returns a 429 answer, or null when the call may go on. API_PER_MINUTE changes the limit (the test suites need a higher one).
export function tooMany(request, env, now = Date.now()) {
  const limit = Number(env.API_PER_MINUTE) || 600;
  const who = (request.headers.get('cookie') || '').match(/nirmaan_session=([A-Za-z0-9_-]{20,})/);
  const ip = request.headers.get('cf-connecting-ip');
  const s = Math.max(who ? count('s:' + who[1], limit, now) : 0, ip ? count('i:' + ip, limit * PER_NETWORK, now) : 0);
  return s ? wait(s, `Too many requests in one minute. Please wait ${s} second${s === 1 ? '' : 's'} and try again.`, 429) : null;
}

const HEAVY = /^\/api\/(export-all|export\/|privacy\/export|reports\/|redev\/reports?(\/|$)|bank\/report$|(procurement|sales|contractors|site)\/reports\/)/;
const AT_ONCE = 4;
const GIVE_UP_MS = 30000;        // a turn whose person closed the page is taken back after this
const running = new Map();       // company -> Map(turn -> started)

// Runs work() when there is room.
export async function heavyTurn(path, company, work, { patience = 2000, step = 200 } = {}) {
  if (!HEAVY.test(path)) return work();
  if (!running.has(company)) running.set(company, new Map());
  const mine = running.get(company);
  const from = Date.now();
  for (;;) {
    const now = Date.now();
    for (const [k, at] of mine) if (now - at > GIVE_UP_MS) mine.delete(k);
    if (mine.size < AT_ONCE) break;
    if (now - from >= patience) return wait(3, 'Several big reports are being made at this moment. Please try again in a few seconds.', 503);
    await new Promise((r) => setTimeout(r, step));
  }
  const turn = Symbol('turn');
  mine.set(turn, Date.now());
  try { return await work(); } finally { mine.delete(turn); }
}

// The database's own words, from Cloudflare's D1 error list. Returns the answer to give, or null for any other fault.
export function databaseBusy(e) {
  const m = String((e && e.message) || e || '') + ' ' + String((e && e.cause && e.cause.message) || '');
  if (/exceeded D1's free tier daily/i.test(m)) return wait(3600, 'The CRM has used up its free database allowance for today. It starts again at 5:30 in the morning. Please tell the Owner.', 503);
  if (/exceeded maximum DB size/i.test(m)) return wait(3600, 'The database is full, so nothing new can be saved. Please tell the Owner.', 503);
  if (/overloaded|too many requests queued|storage operation exceeded timeout|caused object to be reset|transient issue on remote node|network connection lost/i.test(m)) return wait(3, 'The CRM is very busy at this moment. Please try again in a few seconds.', 503);
  return null;
}
