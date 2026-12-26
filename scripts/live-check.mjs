// scripts/live-check.mjs — is the live CRM well? Used after each release and every 15 minutes (.github/workflows/deploy.yml, uptime.yml).
// First it asks /health like any visitor. Cloudflare often shows GitHub's machines a robot check ("Just a moment...") instead of the CRM.
// That is no fault of the CRM, so then the check goes through Cloudflare's own door: does the database answer, and did the hourly job run?
// Exit 0 = well, 1 = not well. The last line of the output says why, in plain words. It never prints the token.
import { readFileSync } from 'node:fs';
const URL_ = process.env.LIVE_URL || 'https://crm.ssavai.com/health', API = process.env.CF_API || 'https://api.cloudflare.com/client/v4';
const TRIES = Number(process.env.TRIES || 3), WAIT = Number(process.env.WAIT_SECONDS || 60), LATE = 3 * 3600;
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));

async function outside() {
  try {
    const res = await fetch(URL_, { signal: AbortSignal.timeout(20000) });
    if (res.headers.get('cf-mitigated') === 'challenge') { await res.body?.cancel(); return { challenged: true }; }
    const j = await res.json().catch(() => null);
    return { ok: res.status === 200 && j?.ok === true, why: `answer ${res.status}, ${String(j?.status || 'no readable answer').replace(/[^a-z ]/gi, '').slice(0, 60)}` };
  } catch { return { ok: false, why: 'no answer at all' }; }
}
async function inside() {
  const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account } = process.env;
  if (!token || !account) return { ok: false, why: 'robot check shown, and the Cloudflare secrets are missing' };
  const id = /database_name\s*=\s*"nirmaan-db"\s*\n\s*database_id\s*=\s*"([0-9a-f-]+)"/.exec(readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8'))?.[1];
  try {
    const res = await fetch(`${API}/accounts/${account}/d1/database/${id}/query`, { method: 'POST', signal: AbortSignal.timeout(20000),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ sql: "SELECT value FROM counters WHERE key = 'job.hourly'" }) });
    const j = await res.json().catch(() => null);
    if (res.status !== 200 || !j?.success) return { ok: false, why: `database not answering, answer ${res.status}` };
    const at = j.result?.[0]?.results?.[0]?.value;
    if (at && Date.now() / 1000 - at > LATE) return { ok: false, why: 'jobs stopped' };
    return { ok: true, why: at ? 'database answers, hourly job is on time' : 'database answers, hourly job has not run yet' };
  } catch { return { ok: false, why: 'database not answering' }; }
}
let last;
for (let i = 1; i <= TRIES; i++) {
  last = await outside();
  if (last.challenged) last = await inside();
  if (last.ok) break;
  console.log(`try ${i}: ${last.why}`);
  if (i < TRIES) await sleep(WAIT);
}
console.log(last.ok ? `well${last.why ? `: ${last.why}` : ''}` : last.why);
process.exitCode = last.ok ? 0 : 1;
