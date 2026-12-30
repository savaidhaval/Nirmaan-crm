// tests/lead_erase_unit.mjs — website enquiries are erased N months after the last contact, and nothing else is. Needs no server:
// the real migrations run in a database in memory.
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { eraseOldLeads } from '../src/routes/privacy.js';
let pass = 0, fail = 0; const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };

const sql = new DatabaseSync(':memory:');
const dir = new URL('../migrations/', import.meta.url);
for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) sql.exec(readFileSync(new URL(f, dir), 'utf8'));
sql.exec('PRAGMA foreign_keys = OFF');
let statements = 0;
const prepare = (text, args = []) => ({ bind: (...a) => prepare(text, a), all: async () => { statements++; return { results: sql.prepare(text).all(...args) }; }, go: () => { statements++; sql.prepare(text).run(...args); } });
const env = { DB: { prepare, batch: async (list) => list.forEach((s) => s.go()) } };

const NOW = '2028-12-30 20:30:00', OLD = '2026-12-29 10:00:00', RECENT = '2027-06-01 10:00:00';
let n = 0;
const lead = (more = {}) => {
  const row = { id: ++n, name: 'Asha Rao', phone: '+9198200' + String(10000 + n), phone_norm: '98200' + (10000 + n), email: 'asha@example.com', source: 'website', source_detail: 'Google search', notes: 'Asha wants 2 BHK', status: 'contacted', created_at: OLD, ...more };
  sql.prepare(`INSERT INTO sal_leads (${Object.keys(row)}) VALUES (${Object.keys(row).map(() => '?')})`).run(...Object.values(row));
  return row.id;
};
const add = (table, row) => sql.prepare(`INSERT INTO ${table} (${Object.keys(row)}) VALUES (${Object.keys(row).map(() => '?')})`).run(...Object.values(row));
const get = (id) => sql.prepare('SELECT * FROM sal_leads WHERE id = ?').get(id);

const due = lead();
add('sal_activities', { lead_id: due, type: 'call', note: 'Spoke to Asha', created_at: OLD });
add('sal_visits', { lead_id: due, project_id: 1, visit_at: '2026-12-29T11:00', status: 'done', feedback: 'Asha liked it', created_at: OLD });
add('sal_checkins', { project_id: 1, phone_norm: '9820010001', name: 'Asha Rao', lead_id: due, created_at: OLD, expires_at: OLD });
for (const link of [`lead#${due}`, `lead#${due}:4h`, `lead#${due}9`]) add('notifications', { user_id: 1, title: 'New website lead: Asha Rao', body: 'Call', link, created_at: OLD });
const deleted = lead({ deleted_at: OLD });
const keep = {
  'added by hand': lead({ source: 'walk_in' }),
  'less than 24 months old': lead({ created_at: '2026-12-31 10:00:00' }),
  'spoken to since': lead({ last_contact_at: RECENT }),
  'follow-up planned': lead({ next_followup_at: '2029-01-05T11:00' }),
  'enquired again since': lead(),
  'visited since': lead(),
  'booked': lead({ status: 'booked' }),
  'has a booking, even a cancelled one': lead({ status: 'lost' }),
  'holds a flat': lead(),
  'paid a token': lead(),
};
add('sal_activities', { lead_id: keep['enquired again since'], type: 'note', note: 'Enquired again', created_at: RECENT });
add('sal_visits', { lead_id: keep['visited since'], project_id: 1, visit_at: '2027-06-01T11:00', status: 'done', created_at: OLD });
sql.prepare("INSERT INTO sal_bookings (project_id, unit_id, lead_id, customer_name, agreed_price_paise, status) VALUES (1, 1, ?, 'Asha', 1, 'cancelled')").run(keep['has a booking, even a cancelled one']);
sql.prepare("INSERT INTO sal_inventory (project_id, unit_no, hold_lead_id) VALUES (1, '101', ?)").run(keep['holds a flat']);
add('sal_hold_tokens', { unit_id: 1, lead_id: keep['paid a token'], hold_at: OLD, mode: 'upi', ref_no: 'x', created_at: OLD });

const all = () => JSON.stringify(sql.prepare('SELECT * FROM sal_leads').all());
const before = all();
for (const off of [null, '', 0, '0', 'abc', -5]) await eraseOldLeads(env, async () => off, NOW);
ok('nothing is erased while the setting is empty, 0 or not a number', all() === before);

statements = 0;
ok('the two old website enquiries are erased', await eraseOldLeads(env, async () => 24, NOW) === 2);
ok('it takes 7 statements', statements === 7, String(statements));
const e = get(due);
ok('name, number, email and notes are gone; the row stays', e.name === `Erased #${due}` && e.phone === '' && e.phone_norm === null && e.email === '' && e.notes === '' && e.source_detail === '' && e.erased_at === NOW && e.status === 'lost', JSON.stringify(e));
ok('a lead that was deleted from the screens is erased too', get(deleted).phone === '');
const rest = JSON.stringify(['sal_activities', 'sal_visits', 'sal_checkins'].map((t) => sql.prepare(`SELECT * FROM ${t} WHERE lead_id = ?`).all(due)));
ok('call notes, visit feedback and the reception entry no longer name the person', !/Asha|98200/.test(rest), rest);
const told = sql.prepare('SELECT link, title FROM notifications ORDER BY id').all();
ok('messages about that lead are cleaned, those of another lead are not', !/Asha/.test(told[0].title + told[1].title) && /Asha/.test(told[2].title), JSON.stringify(told));
ok('each erasure is in the activity log, without the name', sql.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'privacy_erase' AND summary LIKE '%24 months%' AND summary NOT LIKE '%Asha%'").get().n === 2);
for (const [why, id] of Object.entries(keep)) ok(`kept: ${why}`, get(id).name === 'Asha Rao' && !get(id).erased_at);

statements = 0;
ok('the next night finds nothing and needs 1 statement', await eraseOldLeads(env, async () => 24, NOW) === 0 && statements === 1);
const year = lead({ created_at: '2028-06-30 10:00:00' });
await eraseOldLeads(env, async () => 1, NOW);
ok('a setting under 12 months counts as 12', !get(year).erased_at);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
