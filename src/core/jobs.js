// jobs.js — runs the hourly and nightly jobs so that one failing job never stops the others, and nothing fails in silence.
//
// - Each step runs on its own. A failure is written to system_faults (the "dead letter" list) and the next step goes on.
// - When a step works again, its fault is marked solved by itself. The Owner can also press "Run again" (routes/system.js).
// - Owners get one message: at once for a daily job, at the second failure in a row for an hourly one (a single hiccup is normal).
// - After each run a time stamp is kept in counters ("job.hourly"), so /health can tell when the jobs have stopped altogether.
// Cost: 2 statements when all is well, 4 when something failed.

const stamp = (ms = Date.now()) => new Date(ms).toISOString().replace('T', ' ').substring(0, 19);

// steps: { key: { label, run(env) } }. Returns the list of failures.
export async function runSteps(env, group, steps, { tellAt = 1 } = {}) {
  const failed = [], fine = [];
  for (const [key, step] of Object.entries(steps)) {
    try { await step.run(env); fine.push(key); } catch (e) {
      const error = String((e && e.message) || e).slice(0, 300);
      console.error(`job failed: ${group}/${key}`, e && e.stack ? e.stack : error);
      failed.push({ key, label: step.label, error });
    }
  }
  const now = stamp();
  const work = [env.DB.prepare(`INSERT INTO counters (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(`job.${group}`, Math.floor(Date.now() / 1000))];
  try {
    if (failed.length) {
      work.push(env.DB.prepare(`INSERT INTO system_faults (kind, name, error, first_at, last_at) SELECT 'job', value ->> 'key', value ->> 'error', ?2, ?2 FROM json_each(?1) WHERE true
        ON CONFLICT(kind, name) DO UPDATE SET error = excluded.error, last_at = excluded.last_at, solved_at = NULL, solved_by = NULL,
          times = CASE WHEN status = 'open' THEN times + 1 ELSE 1 END, first_at = CASE WHEN status = 'open' THEN first_at ELSE excluded.first_at END, status = 'open'`).bind(JSON.stringify(failed), now));
      work.push(env.DB.prepare(`INSERT INTO notifications (user_id, title, body, link, created_at)
        SELECT u.id, 'A background job failed: ' || (j.value ->> 'label'), 'Open Storage and see System check. Reason: ' || (j.value ->> 'error'), 'storage', ?2
        FROM json_each(?1) j JOIN system_faults f ON f.kind = 'job' AND f.name = j.value ->> 'key' AND f.times = ?3 JOIN users u ON u.role = 'owner' AND u.active = 1 AND u.deleted_at IS NULL`).bind(JSON.stringify(failed), now, tellAt));
    }
    await env.DB.batch(work);
    // only when something was open: an indexed look-up that normally changes nothing
    if (fine.length) await env.DB.prepare(`UPDATE system_faults SET status = 'solved', solved_at = ?2 WHERE status = 'open' AND kind = 'job' AND name IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(fine), now).run();
  } catch (e) { console.error(`job log not written: ${group}`, e.message); }
  return failed;
}

// ---------- /health: is the CRM really working? ----------
// For an uptime service: 200 when people can work, 503 when they cannot or the jobs have stopped. Says nothing about the company's data.
// One statement, and the answer is reused for 30 seconds, so nobody can load the database through it.
const HOURLY_LATE_S = 3 * 3600, BACKUP_LATE_MS = 50 * 3600000;
const kept = new Map();

export async function health(env, company, now = Date.now()) {
  const old = kept.get(company);
  if (old && now - old.at < 30000) return old.answer;
  let answer;
  try {
    let timer;
    const row = await Promise.race([
      env.DB.prepare(`SELECT (SELECT value FROM counters WHERE key = 'job.hourly') AS hourly,
        (SELECT MAX(COALESCE(finished_at, started_at)) FROM backup_log WHERE status = 'ok') AS backup, (SELECT COUNT(*) FROM backup_log) AS backups`).first(),
      new Promise((_, no) => { timer = setTimeout(() => no(new Error('The database did not answer in 5 seconds.')), 5000); }),
    ]).finally(() => clearTimeout(timer));
    const jobs = !row.hourly ? 'not started' : (now / 1000 - Number(row.hourly) > HOURLY_LATE_S ? 'late' : 'ok');
    const backup = !row.backups ? 'not started' : (!row.backup || now - Date.parse(row.backup.replace(' ', 'T') + 'Z') > BACKUP_LATE_MS ? 'late' : 'ok');
    // a late backup is told to the Owner inside the CRM; the site itself is up, so it is not an alarm for the uptime service
    answer = { ok: jobs !== 'late', status: jobs === 'late' ? 'jobs stopped' : (backup === 'late' ? 'backup late' : 'ok'), checks: { database: 'ok', hourly_jobs: jobs, nightly_backup: backup } };
  } catch (e) {
    console.error('health check:', e.message);
    answer = { ok: false, status: 'database not answering', checks: { database: 'failed' } };
  }
  kept.set(company, { at: now, answer });
  return answer;
}
