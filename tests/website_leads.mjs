// tests/website_leads.mjs — enquiries sent by ssavai.com to the signed lead address. Same env vars as security.mjs; WEBHOOK_SECRET=testwebhooksecret.
// Runs first in CI, while the company has no salesperson yet: that is the case where a new lead used to arrive without anyone being told.
import { createHmac } from 'node:crypto';
const BASE = process.env.BASE || 'http://localhost:8787';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };
let cookie = '';
const call = async (m, p, b) => {
  const r = await fetch(BASE + p, { method: m, headers: { 'X-NirmaanCRM': '1', cookie, ...(b && { 'Content-Type': 'application/json' }) }, body: b && JSON.stringify(b) });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const d = await r.json().catch(() => ({})); return { status: r.status, data: d.data, err: d.error };
};
const send = async (body) => {
  const raw = JSON.stringify(body), ts = Math.floor(Date.now() / 1000);
  const r = await fetch(BASE + '/api/webhooks/leads/website', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Timestamp': String(ts), 'X-Signature': createHmac('sha256', 'testwebhooksecret').update(`${ts}.${raw}`).digest('hex') }, body: raw });
  const d = await r.json().catch(() => ({})); return { status: r.status, data: d.data, err: d.error };
};
const run = Date.now().toString(36), digits = String(Date.now()).slice(-8), code = 'WL' + run.toUpperCase().slice(-6);
await call('POST', '/api/auth/login', { email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD });
const pid = (await call('POST', '/api/projects', { name: 'zz-wl ' + run, code, rera_no: 'P518000TEST' })).data.id;
const lead = { id: 'site-' + run, name: 'Web Lead ' + run, phone: '+9196' + digits, email: `w-${run}@example.com`, project_code: code, source_detail: 'Google search', consent: true, consent_at: '2026-12-29 20:37:21', message: 'Ssavai Apartments, 1 BHK. Budget: 30 to 45 L' };
const all = async () => (await call('GET', '/api/sales/leads')).data.leads;
const told = async () => JSON.stringify((await call('GET', '/api/notifications')).data);

const a = await send(lead);
ok('a website enquiry becomes a lead', a.status === 200 && !!a.data.id, JSON.stringify(a));
const l = (await all()).find((x) => x.id === a.data.id) || {};
ok('on the right project, from the website, with where it came from and what was asked', l.project_id === pid && l.source === 'website' && l.source_detail === 'Google search' && /1 BHK/.test(l.notes), JSON.stringify(l));
const one = JSON.stringify((await call('GET', `/api/sales/leads/${a.data.id}`)).data);
ok('consent is kept with the time the person gave it', one.includes('2026-12-29 20:37:21'), one.slice(0, 400));
if (!l.assigned_to) ok('with no salesperson, the Owner is told', (await told()).includes(`New website lead: Web Lead ${run}`));
else console.log('SKIP  the Owner is told: this database already has a salesperson');

const count = (await all()).length;
const again = await send(lead);
ok('the same enquiry sent twice makes one lead and no note', again.data.duplicate === true && (await all()).length === count && !JSON.stringify((await call('GET', `/api/sales/leads/${a.data.id}`)).data).includes('Enquired again'));
const second = await send({ ...lead, id: 'site2-' + run, message: 'Please call after 6 pm' });
const note = JSON.stringify((await call('GET', `/api/sales/leads/${a.data.id}`)).data);
ok('a new enquiry from the same number adds a note to the first lead', second.data.duplicate === true && (await all()).length === count && note.includes('Enquired again through the website') && note.includes('after 6 pm'), note.slice(0, 500));

const bad = await send({ ...lead, id: 'site3-' + run, phone: '12' });
const fixed = await send({ ...lead, id: 'site3-' + run, phone: '95' + digits });
ok('an enquiry that was refused can be sent again under the same number and is not lost', bad.status === 400 && fixed.status === 200 && !!fixed.data.id && !fixed.data.duplicate, JSON.stringify([bad, fixed]));
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
