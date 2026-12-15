// tests/parties.mjs - Phase 3G: one party master across vendors, contractors, professionals and brokers.
// GSTIN and PAN are unique when present; name and phone only warn. Books one ledger per party.
const BASE = process.env.BASE || 'http://localhost:8787';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };
class C { constructor() { this.cookie = ''; }
  async call(m, p, b) { const h = { 'X-NirmaanCRM': '1' }; if (this.cookie) h.cookie = this.cookie; let body = b; if (b) { h['Content-Type'] = 'application/json'; body = JSON.stringify(b); }
    const r = await fetch(BASE + p, { method: m, headers: h, body, redirect: 'manual' }); const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0]; let d = null; try { d = await r.json(); } catch (e) { /* */ } return { status: r.status, data: d && d.data, err: d && d.error }; } }
const run = Date.now().toString(36); const digits = String(Date.now()).slice(-4);
const o = new C(); await o.call('POST', '/api/auth/login', { email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD });
let seq = 0;
const mkUser = async (role) => { const email = `zt-${role}-${++seq}-${run}@test.local`; const r = await o.call('POST', '/api/users', { name: 'zt ' + role, email, role, projects: [] }); const pw = 'ZtStrongPass-' + run; const c = new C(); await c.call('POST', '/api/auth/login', { email, password: r.data.temporaryPassword }); await c.call('POST', '/api/auth/change-password', { currentPassword: r.data.temporaryPassword, newPassword: pw }); return c; };
const pm = await mkUser('pm'); const site = await mkUser('site'); const viewer = await mkUser('viewer');

// A PAN and a GSTIN that are valid in shape and unique to this run.
const letters = run.replace(/[^a-z]/g, '').toUpperCase().padEnd(5, 'Z').slice(0, 5);
const pan1 = letters + digits + 'Q';
const gstin1 = '27' + letters + digits + 'A1Z5';
const phone1 = '98' + String(Date.now()).slice(-8);
const brokerPhone = '97' + String(Date.now()).slice(-8);

// ---------- create: unique tax identifiers, warning on a shared phone ----------
const vendor = await o.call('POST', '/api/procurement/vendors', { name: 'zz Party Vendor ' + run, gstin: gstin1, pan: pan1, phone: phone1 });
ok('a vendor is created and linked to a new party', vendor.status === 200 && vendor.data.party_id > 0, JSON.stringify(vendor));
const vendorId = vendor.data.id, vendorParty = vendor.data.party_id;
const sameGstin = await o.call('POST', '/api/procurement/vendors', { name: 'zz Party Vendor Twin ' + run, gstin: gstin1 });
ok('a second vendor with the same GSTIN joins the same party', sameGstin.status === 200 && sameGstin.data.party_id === vendorParty && /GSTIN/.test(sameGstin.data.warning || ''), JSON.stringify(sameGstin));
const samePan = await o.call('POST', '/api/contractors/contractors', { name: 'zz Party Contractor Twin ' + run, pan: pan1 });
ok('a contractor with the same PAN joins the same party', samePan.status === 200 && samePan.data.party_id === vendorParty && /PAN/.test(samePan.data.warning || ''), JSON.stringify(samePan));
const sharedPhone = await o.call('POST', '/api/contractors/contractors', { name: 'zz Party Contractor ' + run, phone: phone1, trade: 'civil' });
ok('a shared phone only warns and the contractor is still saved', sharedPhone.status === 200 && /phone/.test(sharedPhone.data.warning || ''), JSON.stringify(sharedPhone));
const conId = sharedPhone.data.id, conParty = sharedPhone.data.party_id;
ok('the contractor gets its own party, not the vendor party', conParty && conParty !== vendorParty);

// ---------- list, kinds and duplicates ----------
const found = (await o.call('GET', '/api/parties?q=' + encodeURIComponent('zz Party Vendor ' + run))).data.parties;
const row = found.find((p) => p.id === vendorParty);
ok('the party list shows the party as a vendor with its GSTIN', row && row.kinds.includes('Vendor') && row.gstin_norm === gstin1, JSON.stringify(row));
const dup = (await o.call('GET', '/api/parties/duplicates')).data;
ok('the duplicate report groups the shared phone', dup.duplicates.some((g) => g.on === 'phone' && g.value === phone1 && g.parties.length >= 2), JSON.stringify(dup.duplicates.filter((g) => g.on === 'phone').slice(0, 3)));

// ---------- ledger ----------
const led = await o.call('GET', `/api/parties/${vendorParty}/ledger`);
ok('the ledger names the party and its linked record', led.status === 200 && led.data.party.gstin_norm === gstin1 && led.data.links.some((l) => l.kind === 'vendor' && l.id === vendorId), JSON.stringify(led.data && led.data.links));
ok('an empty ledger starts at zero', led.data.totals.billed === 0 && led.data.totals.paid === 0 && led.data.totals.outstanding === 0);
ok('a missing party has no ledger', (await o.call('GET', '/api/parties/99999999/ledger')).status === 404);

// ---------- merge: a broker joins the vendor's party and can point at the vendor record ----------
const broker = await o.call('POST', '/api/sales/partners', { firm: 'zz Party Broker ' + run, phone: brokerPhone });
ok('a broker is created and gets a party', broker.status === 200 && broker.data.id > 0);
const brokerParty = (await o.call('GET', '/api/parties?q=' + encodeURIComponent('zz Party Broker ' + run))).data.parties[0];
ok('the broker party is found', brokerParty && brokerParty.kinds.includes('Broker'), JSON.stringify(brokerParty));
const stolen = await o.call('POST', `/api/parties/${vendorParty}/link`, { kind: 'broker', entity_id: broker.data.id, vendor_id: vendorId });
ok('a record on another party is not taken by linking', stolen.status === 400 && /already on/.test(stolen.err || ''), JSON.stringify(stolen));
const brokerMerge = await o.call('POST', `/api/parties/${vendorParty}/merge`, { from_id: brokerParty.id });
ok('the broker party merges into the vendor party', brokerMerge.status === 200, JSON.stringify(brokerMerge));
const led2 = await o.call('GET', `/api/parties/${vendorParty}/ledger`);
ok('the merged ledger now lists both the vendor and the broker', led2.data.links.some((l) => l.kind === 'vendor') && led2.data.links.some((l) => l.kind === 'broker'), JSON.stringify(led2.data.links));

// ---------- merge two whole parties ----------
const partyMerge = await o.call('POST', `/api/parties/${vendorParty}/merge`, { from_id: conParty });
ok('a duplicate party merges into the first and moves its records', partyMerge.status === 200 && partyMerge.data.moved >= 1, JSON.stringify(partyMerge));
ok('the merged-away party disappears from the list', !(await o.call('GET', '/api/parties?q=' + encodeURIComponent('zz Party Contractor ' + run))).data.parties.some((p) => p.id === conParty));
const gstin2 = '27' + letters + digits + 'B1Z5';
const other = await o.call('POST', '/api/procurement/vendors', { name: 'zz Party Other ' + run, gstin: gstin2 });
const wrongMerge = await o.call('POST', `/api/parties/${vendorParty}/merge`, { from_id: other.data.party_id });
ok('two parties with different GSTINs are not merged', wrongMerge.status === 400 && /different GSTINs/.test(wrongMerge.err || ''), JSON.stringify(wrongMerge));

// ---------- permissions ----------
ok('a viewer can read the party list', (await viewer.call('GET', '/api/parties')).status === 200);
ok('a site user cannot merge records', (await site.call('POST', `/api/parties/${vendorParty}/link`, { kind: 'contractor', entity_id: conId })).status === 403);
ok('a PM cannot run the Owner reconciliation', (await pm.call('POST', '/api/parties/sync', {})).status === 403);
const sync = await o.call('POST', '/api/parties/sync', {});
ok('the Owner reconciliation runs and counts records', sync.status === 200 && sync.data.checked >= 4 && Array.isArray(sync.data.conflicts), JSON.stringify(sync.data && { checked: sync.data.checked, conflicts: sync.data.conflicts.length }));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
