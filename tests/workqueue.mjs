// tests/workqueue.mjs — the derived work queue: role gating, project scoping, aging, grouping, statement budget.
// Pure Node test (no Worker needed): the database is a stub that returns one row per kind named in the SQL.
// Exported as runWorkQueue() so tests/units.mjs (which CI runs) also runs it; `node tests/workqueue.mjs` still works alone.
import { pathToFileURL } from 'node:url';
import { buildWorkQueue, summarizeQueue, applyEscalations } from '../src/core/workqueue.js';

export async function runWorkQueue() {
  let pass = 0, fail = 0;
  const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  ' + extra}`); };

  const kindsIn = (sql) => [...sql.matchAll(/'([a-z_]+)' AS kind/g)].map((m) => m[1]);
  const oneEach = (sql) => kindsIn(sql).map((kind) => ({ kind, id: 1, project_id: 7, title: kind, status: 'open', due: null, user_id: null, in_charge: null, detail: null, since: '2026-11-01', kind_total: 1 }));

  function fakeDb(rowsFor = oneEach) {
    const state = { calls: 0, sql: '', args: [], bound: [] };
    const db = {
      prepare(sql) {
        state.calls++; state.sql = sql;
        return {
          bind(...args) {
            state.args = args; state.bound.push({ sql, args });
            const run = async () => ({ results: rowsFor(sql, args).filter((r) => kindsIn(sql).includes(r.kind)) });
            return { all: run, run };
          },
        };
      },
      async batch(stmts) {
        const out = [];
        for (const st of stmts) out.push(await st.all());
        return out;
      },
    };
    return { db, state };
  }

  const run = async (role, opts = {}) => {
    const { db, state } = fakeDb(opts.rowsFor);
    const rows = await buildWorkQueue({ DB: db }, { role, user_id: opts.user_id || 9 }, opts.ids || [7], opts.pid || 0, opts.mine || 0);
    return { rows, state, kinds: rows.map((r) => r.kind) };
  };

  // ---------- role matrix ----------
  const ALL = ['approval', 'step', 'milestone', 'snag', 'ncr', 'cube', 'dlp', 'indent', 'po', 'grn', 'bill',
    'wo', 'variation', 'measurement', 'ra', 'debit_note', 'receipt_request', 'hold_token', 'tds', 'handover', 'meeting'];
  const SITE = ['approval', 'step', 'milestone', 'snag', 'ncr', 'cube', 'dlp', 'indent', 'grn',
    'wo', 'variation', 'measurement', 'ra', 'debit_note'];
  const SALES = ['milestone', 'snag', 'ncr', 'cube', 'dlp', 'receipt_request', 'hold_token', 'tds', 'handover'];
  const PURCHASE = ['milestone', 'snag', 'ncr', 'cube', 'dlp', 'indent', 'grn', 'po', 'bill', 'wo', 'variation', 'measurement', 'ra', 'debit_note'];
  const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

  for (const [role, expected] of [['owner', ALL], ['pm', ALL], ['accounts', ALL], ['viewer', ALL], ['site', SITE], ['sales', SALES], ['purchase', PURCHASE], ['hr', []]]) {
    const r = await run(role);
    ok(`${role} sees the right groups`, same(r.kinds, expected), `got ${r.kinds.join(',')}`);
    ok(`${role} uses at most five database statements`, r.state.calls <= 5, `used ${r.state.calls}`);
  }

  // ---------- empty state: no projects means no query at all ----------
  {
    const { db, state } = fakeDb();
    const rows = await buildWorkQueue({ DB: db }, { role: 'owner', user_id: 1 }, [], 0, 0);
    ok('no projects gives an empty queue without a query', rows.length === 0 && state.calls === 0);
  }

  // ---------- project scoping: one JSON parameter, narrowed to the picked project ----------
  {
    const r = await run('owner', { ids: [7, 8], pid: 8 });
    ok('picking a project narrows the queue to it', JSON.parse(r.state.args[0]).join(',') === '8', r.state.args[0]);
    const all = await run('owner', { ids: [7, 8] });
    ok('no pick includes every project once', JSON.parse(all.state.args[0]).join(',') === '7,8', all.state.args[0]);
  }

  // ---------- only mine: person kinds are filtered, kinds with nobody to filter are left out ----------
  {
    const r = await run('owner', { mine: 42 });
    ok('"only mine" filters the person kinds', !r.kinds.includes('cube') && !r.kinds.includes('tds') && r.kinds.length === ALL.length - 2, r.kinds.join(','));
    ok('"only mine" binds the person once per statement that filters', r.state.bound.some((b) => b.args.length === 2 && b.args[1] === 42) && r.state.bound.every((b) => b.args.length === (b.sql.includes('?2') ? 2 : 1)), JSON.stringify(r.state.bound.map((b) => b.args.length)));
    const everyone = await run('owner');
    ok('everyone binds only the project list', everyone.state.bound.every((b) => b.args.length === 1), JSON.stringify(everyone.state.bound.map((b) => b.args.length)));
  }

  // ---------- oldest first and age buckets ----------
  {
    const now = new Date(Date.now() + 19800000);
    const ago = (d) => new Date(now.getTime() - d * 86400000).toISOString().slice(0, 10);
    const rowsFor = () => [
      { kind: 'snag', id: 1, project_id: 7, title: 'new snag', status: 'open', due: null, user_id: null, in_charge: null, detail: null, since: ago(0), kind_total: 1 },
      { kind: 'po', id: 2, project_id: 7, title: 'old PO', status: 'pending_approval', due: null, user_id: null, in_charge: null, detail: null, since: ago(40), kind_total: 1 },
      { kind: 'approval', id: 3, project_id: 7, title: 'middle approval', status: 'applied', due: null, user_id: null, in_charge: null, detail: null, since: ago(10), kind_total: 1 },
    ];
    const r = await run('owner', { rowsFor });
    ok('oldest work comes first', r.rows[0].kind === 'po' && r.rows[1].kind === 'approval' && r.rows[2].kind === 'snag', r.rows.map((x) => x.kind).join(','));
    ok('age buckets are worked out', r.rows[0].age_bucket === '30+' && r.rows[1].age_bucket === '8-30' && r.rows[2].age_bucket === '0-2', r.rows.map((x) => x.age_bucket).join(','));
  }

  // ---------- summary: full counts from each kind, oldest age, top five ----------
  {
    // Dates are relative to today so the check does not drift as the calendar moves.
    const rowsFor = () => {
      const today = new Date(Date.now() + 19800000);
      const ago = (d) => new Date(today.getTime() - d * 86400000).toISOString().slice(0, 10);
      return [
        ...Array.from({ length: 6 }, (_, i) => ({ kind: 'approval', id: i + 1, project_id: 7, title: `a${i}`, status: 'applied', due: null, user_id: null, in_charge: null, detail: null, since: ago(30), kind_total: 6, group_key: 'approvals', group: 'Approvals & compliance', label: 'Approval', route: 'approvals', assignable: true })),
        ...Array.from({ length: 3 }, (_, i) => ({ kind: 'snag', id: i + 1, project_id: 7, title: `s${i}`, status: 'open', due: null, user_id: null, in_charge: null, detail: null, since: ago(61), kind_total: 3, group_key: 'site', group: 'Site & quality', label: 'Snag', route: 'site', assignable: true })),
      ];
    };
    const r = await run('owner', { rowsFor });
    const s = summarizeQueue(r.rows);
    ok('summary totals every open item, not just the shown five', s.total === 9, String(s.total));
    ok('summary keeps the oldest five in each group', s.groups.find((g) => g.key === 'approvals').tasks.length === 5 && s.groups.find((g) => g.key === 'site').tasks.length === 3);
    ok('summary reports the oldest age', s.oldest_days === 61, String(s.oldest_days));
  }

  {
    const groups = [{ key: 'approvals', oldest_days: 9 }, { key: 'site', oldest_days: 2 }];
    const map = { after_days: 7, by_group: { approvals: { name: 'Asha' }, site: { name: 'Bala' } } };
    applyEscalations(groups, map);
    ok('a group past the escalation days names its owner', groups[0].escalation && groups[0].escalation.name === 'Asha');
    ok('a younger group is not escalated', !groups[1].escalation);
    ok('no map leaves the groups unchanged', !applyEscalations([{ key: 'approvals', oldest_days: 9 }], null)[0].escalation);
  }

  return { pass, fail };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { pass, fail } = await runWorkQueue();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
