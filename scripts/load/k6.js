// scripts/load/k6.js — load test: a working day of staff using the CRM at once. Free tool: https://k6.io (one program, no account).
//
//   k6 run -e BASE=http://localhost:8787 -e EMAIL=owner@test.local -e PASSWORD=... scripts/load/k6.js            30 people, 2 minutes
//   k6 run -e SHAPE=quick ...    5 people, 20 seconds       k6 run -e SHAPE=rush ...    up to 120 people, 4 minutes
//   k6 run -e WRITES=yes ...     also saves leads, named "Load test ...": only on a copy you can throw away
//
// Never against the live site: the free plan allows 100,000 calls a day for everyone together, and a rush run can use a large part of it.
// The script refuses crm.ssavai.com. Use a copy on your computer or staging (docs/OPERATIONS.md, "Load test").
import http from 'k6/http';
import { check, sleep, fail } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const BASE = (__ENV.BASE || 'http://localhost:8787').replace(/\/+$/, '');
if (/(^|\/\/|\.)ssavai\.com/i.test(BASE)) throw new Error('This is the live site. Run the load test on a local copy or on staging.');
const SHAPES = {
  quick: [{ duration: '5s', target: 5 }, { duration: '10s', target: 5 }, { duration: '5s', target: 0 }],
  day: [{ duration: '20s', target: 30 }, { duration: '80s', target: 30 }, { duration: '20s', target: 0 }],
  rush: [{ duration: '60s', target: 60 }, { duration: '60s', target: 120 }, { duration: '60s', target: 120 }, { duration: '60s', target: 0 }],
};
export const options = {
  stages: SHAPES[__ENV.SHAPE || 'day'],
  thresholds: {                                   // the run is marked as failed when one of these is not met
    'http_req_failed{kind:screen}': ['rate<0.01'],   // under 1 in 100 calls fail
    'http_req_duration{kind:screen}': ['p(95)<800'], // 95 of 100 answers within 0.8 seconds
    busy: ['rate<0.05'],                             // "too busy" answers under 5 in 100
  },
};
const busy = new Rate('busy'), heavy = new Trend('report_ms', true);
const H = { 'X-NirmaanCRM': '1', 'Content-Type': 'application/json' };

export function setup() {
  if (!__ENV.EMAIL || !__ENV.PASSWORD) fail('Give -e EMAIL=... and -e PASSWORD=...');
  const r = http.post(`${BASE}/api/auth/login`, JSON.stringify({ email: __ENV.EMAIL, password: __ENV.PASSWORD }), { headers: H });
  if (r.status !== 200) fail(`Sign-in failed (${r.status}): ${String(r.body).slice(0, 200)}`);
  const session = r.headers['Set-Cookie'].match(/(__Host-nirmaan_session=[^;]+)/)[1];
  const p = http.get(`${BASE}/api/projects`, { headers: { Cookie: session } }).json('data');
  const list = Array.isArray(p) ? p : (p.projects || []);
  return { session, project: list.length ? list[0].id : null };
}

// One person: opens a few screens, reads for a moment in between, now and then opens a report.
const SCREENS = [['/api/dashboard', '/api/tasks'], ['/api/projects', '/api/notifications'], ['/api/sales/leads', '/api/sales/inventory'], ['/api/procurement/pos', '/api/procurement/vendors'], ['/api/site/dprs', '/api/site/snags'], ['/api/drawings', '/api/approvals']];

export default function (d) {
  const params = { headers: { ...H, Cookie: d.session }, tags: { kind: 'screen' } };
  const at = (u) => `${BASE}${u}${d.project ? `?project_id=${d.project}` : ''}`;
  const screen = SCREENS[Math.floor(Math.random() * SCREENS.length)];
  for (const r of http.batch(screen.map((u) => ['GET', at(u), null, params]))) { busy.add(r.status === 429 || r.status === 503); check(r, { 'screen opens': (x) => x.status === 200 }); }
  if (Math.random() < 0.05) { const r = http.get(at('/api/reports/cashflow'), { ...params, tags: { kind: 'report' } }); heavy.add(r.timings.duration); busy.add(r.status === 503); }
  if (__ENV.WRITES === 'yes' && d.project && Math.random() < 0.1) {
    const r = http.post(`${BASE}/api/sales/leads`, JSON.stringify({ project_id: d.project, name: `Load test ${__VU}-${__ITER}`, phone: '9' + String(Math.floor(Math.random() * 1e9)).padStart(9, '0'), source: 'website' }), { ...params, tags: { kind: 'save' } });
    check(r, { 'lead is saved': (x) => x.status === 200 });
  }
  sleep(1 + Math.random() * 3);
}
