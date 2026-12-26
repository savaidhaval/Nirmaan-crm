// readcopies.js — reads from a nearby copy of the database, writes to the main one (D1 read replication, Sessions API).
//
// Cloudflare can keep read-only copies of a D1 database. A copy may be a moment behind, so:
//   - lists and reports (GET /api/...) may be answered by a copy;
//   - every save goes to the main database;
//   - after a save the browser gets a small marker (a D1 "bookmark") for five minutes, and a copy must have caught up with that
//     marker before it answers. A person always sees their own entry at once;
//   - sign-in, sessions and settings always read the main database (env.DB_MAIN), so signing out or switching off a person
//     works at once. Customer links (/s/, /api/public/) also stay on the main one.
// Off unless DB_READ_COPIES = "on" (wrangler.toml), and it does nothing until copies are switched on for the database itself.
// How to switch it on, and when that is worth it: docs/OPERATIONS.md.

const MARK = '__Host-nirmaan_seen';
const MARK_RE = /^[0-9a-f]{8}-[0-9a-f]{8}-[0-9a-f]{8}-[0-9a-f]{32}$/i;
const MARK_SECONDS = 300;

export function wantsReadCopies(env, request, path) {
  // the header works in test builds only (QCOUNT_LOG is never set in production)
  const on = env.DB_READ_COPIES === 'on' || (env.QCOUNT_LOG && request.headers.get('X-Read-Copies') === 'on');
  return !!on && path.startsWith('/api/') && !path.startsWith('/api/public/') && !path.startsWith('/api/webhooks/');
}

const isRead = (sql) => /^\s*SELECT\b/i.test(sql) || (/^\s*WITH\b/i.test(sql) && !/\b(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql));

// Returns { db, finish(response) }: db stands in for env.DB, finish adds the marker when something was saved.
export function openSession(db, request) {
  if (typeof db.withSession !== 'function') return { db, finish: (res) => res };
  const seen = (request.headers.get('cookie') || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(MARK + '='));
  const mark = seen ? seen.slice(MARK.length + 1) : '';
  const start = request.method !== 'GET' ? 'first-primary' : (MARK_RE.test(mark) ? mark : 'first-unconstrained');
  const session = db.withSession(start);
  let saved = false;
  return {
    db: {
      prepare(sql) { if (!isRead(sql)) saved = true; return session.prepare(sql); },
      batch: (statements) => session.batch(statements),
    },
    finish(res) {
      const b = saved ? session.getBookmark() : null;
      if (!b || !MARK_RE.test(b)) return res;
      const out = new Response(res.body, res);
      out.headers.append('Set-Cookie', `${MARK}=${b}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${MARK_SECONDS}`);
      return out;
    },
  };
}
