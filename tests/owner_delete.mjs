// tests/owner_delete.mjs — Verifies Owner-only soft-delete across all modules, 403 for non-owners,
// 409 parent-dependency blocking, list removal, and audit logging.
const BASE = process.env.BASE || 'http://localhost:8787';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };

class C {
  constructor() { this.cookie = ''; }
  async call(m, p, b) {
    const h = { 'X-NirmaanCRM': '1' };
    if (this.cookie) h.cookie = this.cookie;
    if (b && !(b instanceof FormData)) h['Content-Type'] = 'application/json';
    const res = await fetch(BASE + p, { method: m, headers: h, body: b ? (b instanceof FormData ? b : JSON.stringify(b)) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    let d = null; try { d = await res.json(); } catch (e) { /* */ }
    return { status: res.status, data: d && d.data, err: d && d.error, q: Number(res.headers.get('X-Query-Count') || 0) };
  }
}

const run = Date.now().toString(36);
const digits = String(Date.now()).slice(-8);
const o = new C();
await o.call('POST', '/api/auth/login', { email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD });

// Configure test environment cleanly and restore afterwards.
const origGate = (await o.call('GET', '/api/settings')).data?.settings?.['projects.start_gate'];
await o.call('POST', '/api/settings/projects.start_gate', { value: 'off' });
await o.call('POST', '/api/settings/con.enabled', { value: 'on' });
await o.call('POST', '/api/settings/con.compliance_gate', { value: 'off' });
await o.call('POST', '/api/settings/site.dual_signoff', { value: 'off' });

let seq = 0;
const mkUser = async (role, projects) => {
  const email = `od-${role}-${++seq}-${run}@test.local`;
  const r = await o.call('POST', '/api/users', { name: 'od ' + role, email, role, projects });
  const c = new C();
  await c.call('POST', '/api/auth/login', { email, password: r.data.temporaryPassword });
  await c.call('POST', '/api/auth/change-password', { currentPassword: r.data.temporaryPassword, newPassword: 'OdStrongPass-' + run });
  return c;
};
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89, 0, 0, 0, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0xf8, 0xff, 0xff, 0x3f, 0, 5, 0xfe, 2, 0xfe, 0xa7, 0x35, 0x81, 0x84, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
const upDoc = async (pid, title) => {
  const fd = new FormData(); fd.append('file', new Blob([PNG], { type: 'image/png' }), 'x.png');
  fd.append('project_id', String(pid)); fd.append('title', title); fd.append('category', 'other'); fd.append('module', 'projects'); fd.append('audience', 'internal');
  return (await o.call('POST', '/api/files/upload', fd)).data.id;
};

try {
  const pid = (await o.call('POST', '/api/projects', { name: 'zz-od Main ' + run, code: 'OD1' + run.toUpperCase().slice(-4), type: 'redevelopment', rera_no: 'P518000TEST' })).data.id;
  const pidEmpty = (await o.call('POST', '/api/projects', { name: 'zz-od Empty ' + run, code: 'OD2' + run.toUpperCase().slice(-4), type: 'new_build', rera_no: 'P518000TEST' })).data.id;
  const [pm, site, sales, acc, pur, hr] = await Promise.all([
    mkUser('pm', [pid, pidEmpty]), mkUser('site', [pid]), mkUser('sales', [pid]),
    mkUser('accounts', [pid]), mkUser('purchase', [pid]), mkUser('hr', [pid]),
  ]);

  // ---------- Module 1: BD, Feasibility, Approvals, Redevelopment ----------
  const bdId = (await o.call('POST', '/api/bd/opportunities', { name: 'BD Test ' + run, kind: 'society' })).data.id;
  ok('BD delete refused for PM', (await pm.call('DELETE', `/api/bd/opportunities/${bdId}`)).status === 403);
  const bdDel = await o.call('DELETE', `/api/bd/opportunities/${bdId}`);
  ok('BD delete allowed for Owner under 50 queries', bdDel.status === 200 && bdDel.q < 50, `${bdDel.status} q=${bdDel.q}`);
  ok('deleted BD gone from list', !(await o.call('GET', '/api/bd/opportunities')).data.opportunities.some((x) => x.id === bdId));

  const f1 = (await o.call('POST', '/api/feasibility', { project_id: pid, title: 'v1', est_cost_paise: 1000000 })).data.id;
  const f2 = (await o.call('POST', '/api/feasibility', { project_id: pid, title: 'v2', est_cost_paise: 1200000 })).data.id;
  ok('Feasibility delete refused for PM', (await pm.call('DELETE', `/api/feasibility/${f2}`)).status === 403);
  ok('Feasibility delete allowed for Owner', (await o.call('DELETE', `/api/feasibility/${f2}`)).status === 200);
  const f3 = await o.call('POST', '/api/feasibility', { project_id: pid, title: 'v3', est_cost_paise: 1300000 });
  ok('adding feasibility version after delete increments cleanly without unique conflict', f3.status === 200 && f3.data.version === 3 && (await o.call('GET', `/api/feasibility?project_id=${pid}`)).data.versions.length === 2, JSON.stringify(f3));

  const a1 = (await o.call('POST', '/api/approvals', { project_id: pid, name: 'Test Approval ' + run })).data.id;
  const aDoc = await upDoc(pid, 'Approval ' + run);
  const aApp = (await o.call('POST', '/api/approvals', { project_id: pid, name: 'Approved Apr ' + run })).data.id;
  await o.call('POST', `/api/approvals/${aApp}/event`, { event: 'applied', applied_on: '2026-01-01' });
  await o.call('POST', `/api/approvals/${aApp}/event`, { event: 'approved', letter_no: 'L-1', letter_date: '2026-01-02', letter_doc_id: aDoc });
  ok('Approval delete refused for PM', (await pm.call('DELETE', `/api/approvals/${a1}`)).status === 403);
  ok('approved approval cannot be deleted (409)', (await o.call('DELETE', `/api/approvals/${aApp}`)).status === 409);
  ok('pending approval deleted by Owner', (await o.call('DELETE', `/api/approvals/${a1}`)).status === 200);

  const socId = (await o.call('POST', '/api/redev/societies', { project_id: pid, name: 'Od Society ' + run })).data.id;
  const memId = (await o.call('POST', `/api/redev/societies/${socId}/members`, { unit_label: '101', member_name: 'Member One', consent_status: 'pending' })).data.id;
  const mtId = (await o.call('POST', `/api/redev/societies/${socId}/meetings`, { kind: 'committee', held_on: '2026-01-05', agenda: 'Test' })).data.id;
  ok('Society delete blocked while members/meetings exist', (await o.call('DELETE', `/api/redev/societies/${socId}`)).status === 409);
  ok('Meeting delete refused for PM', (await pm.call('DELETE', `/api/redev/meetings/${mtId}`)).status === 403);
  ok('Meeting deleted by Owner', (await o.call('DELETE', `/api/redev/meetings/${mtId}`)).status === 200);
  await o.call('POST', `/api/redev/members/${memId}/remove`, { reason: 'cleanup' });
  ok('Society delete refused for PM', (await pm.call('DELETE', `/api/redev/societies/${socId}`)).status === 403);
  ok('Empty society deleted by Owner', (await o.call('DELETE', `/api/redev/societies/${socId}`)).status === 200);

  // ---------- Module 2: Pre-Sales & Inventory ----------
  const leadFree = (await o.call('POST', '/api/sales/leads', { project_id: pid, name: 'Free Lead', phone: '91' + digits })).data.id;
  const visitId = (await o.call('POST', `/api/sales/leads/${leadFree}/visit`, { visit_at: '2026-12-20T11:00' })).data.id;
  ok('Visit delete refused for Sales and PM', (await sales.call('DELETE', `/api/sales/visits/${visitId}`)).status === 403 && (await pm.call('DELETE', `/api/sales/visits/${visitId}`)).status === 403);
  ok('Visit deleted by Owner', (await o.call('DELETE', `/api/sales/visits/${visitId}`)).status === 200);
  ok('Lead delete refused for Sales and PM', (await sales.call('DELETE', `/api/sales/leads/${leadFree}`)).status === 403 && (await pm.call('DELETE', `/api/sales/leads/${leadFree}`)).status === 403);
  ok('Unbooked lead deleted by Owner', (await o.call('DELETE', `/api/sales/leads/${leadFree}`)).status === 200);

  const unitFree = (await o.call('POST', '/api/sales/inventory', { project_id: pid, wing: 'A', floor: 1, unit_no: 'F1-' + run.slice(-3), type: '2BHK', price_paise: 10000000 })).data.id;
  const unitBooked = (await o.call('POST', '/api/sales/inventory', { project_id: pid, wing: 'A', floor: 2, unit_no: 'B2-' + run.slice(-3), type: '2BHK', price_paise: 10000000 })).data.id;
  await o.call('POST', '/api/sales/plan-stages', { project_id: pid, stages: [{ stage_name: 'On booking', pct_bp: 10000 }] });
  const leadBooked = (await o.call('POST', '/api/sales/leads', { project_id: pid, name: 'Booked Lead', phone: '92' + digits })).data.id;
  await o.call('POST', '/api/sales/bookings', { unit_id: unitBooked, lead_id: leadBooked, customer_name: 'Buyer One', phone: '92' + digits, token_paise: 100000 });
  ok('Booked flat delete blocked (409)', (await o.call('DELETE', `/api/sales/inventory/${unitBooked}`)).status === 409);
  ok('Booked lead delete blocked (409)', (await o.call('DELETE', `/api/sales/leads/${leadBooked}`)).status === 409);
  ok('Available flat delete refused for Sales/PM', (await sales.call('DELETE', `/api/sales/inventory/${unitFree}`)).status === 403 && (await pm.call('DELETE', `/api/sales/inventory/${unitFree}`)).status === 403);
  ok('Available flat deleted by Owner', (await o.call('DELETE', `/api/sales/inventory/${unitFree}`)).status === 200);
  ok('Project with active booking cannot be deleted (409)', (await o.call('DELETE', `/api/projects/${pid}`)).status === 409);

  const partId = (await o.call('POST', '/api/sales/partners', { firm: 'Partner ' + run, phone: '93' + digits })).data.id;
  ok('Partner delete refused for Accounts/PM', (await acc.call('DELETE', `/api/sales/partners/${partId}`)).status === 403 && (await pm.call('DELETE', `/api/sales/partners/${partId}`)).status === 403);
  ok('Unused partner deleted by Owner', (await o.call('DELETE', `/api/sales/partners/${partId}`)).status === 200);

  // ---------- Module 3: Drawings, Site, Quality, Stores, Procurement, Contractors ----------
  const drwId = (await o.call('POST', '/api/drawings', { project_id: pid, code: 'STR-' + run.slice(-4), title: 'Beam layout' })).data.id;
  ok('Drawing delete refused for PM', (await pm.call('DELETE', `/api/drawings/${drwId}`)).status === 403);
  ok('Unused drawing deleted by Owner', (await o.call('DELETE', `/api/drawings/${drwId}`)).status === 200);

  const msId = (await o.call('POST', '/api/site/milestones', { project_id: pid, name: 'Test Slab ' + run })).data.id;
  ok('Milestone delete refused for PM', (await pm.call('DELETE', `/api/site/milestones/${msId}`)).status === 403);
  ok('Pending milestone deleted by Owner', (await o.call('DELETE', `/api/site/milestones/${msId}`)).status === 200);

  const dprId = (await o.call('POST', '/api/site/dprs', { project_id: pid, report_date: '2026-01-10', work_summary: 'PCC work', labour_count: 5 })).data.id;
  ok('DPR delete refused for Site/PM', (await site.call('DELETE', `/api/site/dprs/${dprId}`)).status === 403 && (await pm.call('DELETE', `/api/site/dprs/${dprId}`)).status === 403);
  ok('DPR deleted by Owner', (await o.call('DELETE', `/api/site/dprs/${dprId}`)).status === 200);

  const snagId = (await o.call('POST', '/api/site/snags', { project_id: pid, title: 'Plaster crack ' + run })).data.id;
  ok('Snag delete refused for Site/PM', (await site.call('DELETE', `/api/site/snags/${snagId}`)).status === 403 && (await pm.call('DELETE', `/api/site/snags/${snagId}`)).status === 403);
  ok('Snag deleted by Owner', (await o.call('DELETE', `/api/site/snags/${snagId}`)).status === 200);

  const pourId = (await o.call('POST', '/api/qa/pours', { project_id: pid, element: 'slab', grade: 'M25', qty_cum: 10 })).data.id;
  ok('Pour delete refused for Site/PM', (await site.call('DELETE', `/api/qa/pours/${pourId}`)).status === 403 && (await pm.call('DELETE', `/api/qa/pours/${pourId}`)).status === 403);
  ok('Requested pour deleted by Owner', (await o.call('DELETE', `/api/qa/pours/${pourId}`)).status === 200);

  const ncrId = (await o.call('POST', '/api/qa/ncrs', { project_id: pid, title: 'Site NCR ' + run })).data.id;
  ok('NCR delete refused for Site/PM', (await site.call('DELETE', `/api/qa/ncrs/${ncrId}`)).status === 403 && (await pm.call('DELETE', `/api/qa/ncrs/${ncrId}`)).status === 403);
  ok('Site NCR deleted by Owner', (await o.call('DELETE', `/api/qa/ncrs/${ncrId}`)).status === 200);

  const stkId = (await o.call('POST', '/api/stores/items', { name: 'Od Cement ' + run, unit: 'bags' })).data.id;
  ok('Store item delete refused for Purchase/PM', (await pur.call('DELETE', `/api/stores/items/${stkId}`)).status === 403 && (await pm.call('DELETE', `/api/stores/items/${stkId}`)).status === 403);
  ok('Unused store item deleted by Owner', (await o.call('DELETE', `/api/stores/items/${stkId}`)).status === 200);

  const vendUsed = (await o.call('POST', '/api/procurement/vendors', { name: 'Used Vendor ' + run })).data.id;
  const vendFree = (await o.call('POST', '/api/procurement/vendors', { name: 'Free Vendor ' + run })).data.id;
  const indFree = (await o.call('POST', '/api/procurement/indents', { project_id: pid, note: 'Test', items: [{ description: 'Steel', qty: 1, unit: 'MT' }] })).data.id;
  ok('Indent delete refused for Purchase/PM', (await pur.call('DELETE', `/api/procurement/indents/${indFree}`)).status === 403 && (await pm.call('DELETE', `/api/procurement/indents/${indFree}`)).status === 403);
  ok('Open indent deleted by Owner', (await o.call('DELETE', `/api/procurement/indents/${indFree}`)).status === 200);

  const rfqFree = (await o.call('POST', '/api/procurement/rfqs', { project_id: pid, title: 'Free RFQ ' + run })).data.id;
  ok('RFQ delete refused for Purchase/PM', (await pur.call('DELETE', `/api/procurement/rfqs/${rfqFree}`)).status === 403 && (await pm.call('DELETE', `/api/procurement/rfqs/${rfqFree}`)).status === 403);
  ok('Empty RFQ deleted by Owner', (await o.call('DELETE', `/api/procurement/rfqs/${rfqFree}`)).status === 200);

  const poDraft = (await o.call('POST', '/api/procurement/pos', { project_id: pid, vendor_id: vendUsed, items: [{ description: 'Sand', qty: 2, unit: 'brass', rate_paise: 500000 }] })).data.id;
  const poSub = (await o.call('POST', '/api/procurement/pos', { project_id: pid, vendor_id: vendUsed, items: [{ description: 'Sand', qty: 1, unit: 'brass', rate_paise: 500000 }] })).data.id;
  await o.call('POST', `/api/procurement/pos/${poSub}/submit`, {});
  ok('Vendor with PO cannot be deleted (409)', (await o.call('DELETE', `/api/procurement/vendors/${vendUsed}`)).status === 409);
  ok('Pending PO cannot be deleted (409)', (await o.call('DELETE', `/api/procurement/pos/${poSub}`)).status === 409);
  ok('Draft PO delete refused for Purchase/PM', (await pur.call('DELETE', `/api/procurement/pos/${poDraft}`)).status === 403 && (await pm.call('DELETE', `/api/procurement/pos/${poDraft}`)).status === 403);
  ok('Draft PO deleted by Owner', (await o.call('DELETE', `/api/procurement/pos/${poDraft}`)).status === 200);
  ok('Vendor delete refused for Purchase/PM', (await pur.call('DELETE', `/api/procurement/vendors/${vendFree}`)).status === 403 && (await pm.call('DELETE', `/api/procurement/vendors/${vendFree}`)).status === 403);
  ok('Unused vendor deleted by Owner', (await o.call('DELETE', `/api/procurement/vendors/${vendFree}`)).status === 200);

  const conUsed = (await o.call('POST', '/api/contractors/contractors', { name: 'Used Con ' + run, trade: 'RCC' })).data.id;
  const conFree = (await o.call('POST', '/api/contractors/contractors', { name: 'Free Con ' + run, trade: 'Paint' })).data.id;
  const woDraft = (await o.call('POST', '/api/contractors/work-orders', { project_id: pid, contractor_id: conUsed, scope: 'Draft scope', basis: 'lump_sum', value_paise: 500000 })).data.id;
  const woSub = (await o.call('POST', '/api/contractors/work-orders', { project_id: pid, contractor_id: conUsed, scope: 'Live scope', basis: 'lump_sum', value_paise: 500000 })).data.id;
  await o.call('POST', `/api/contractors/work-orders/${woSub}/submit`, {});
  ok('Contractor with WO cannot be deleted (409)', (await o.call('DELETE', `/api/contractors/contractors/${conUsed}`)).status === 409);
  ok('Pending WO cannot be deleted (409)', (await o.call('DELETE', `/api/contractors/work-orders/${woSub}`)).status === 409);
  ok('Draft WO delete refused for PM/Purchase', (await pm.call('DELETE', `/api/contractors/work-orders/${woDraft}`)).status === 403 && (await pur.call('DELETE', `/api/contractors/work-orders/${woDraft}`)).status === 403);
  ok('Draft WO deleted by Owner', (await o.call('DELETE', `/api/contractors/work-orders/${woDraft}`)).status === 200);
  ok('Contractor delete refused for PM', (await pm.call('DELETE', `/api/contractors/contractors/${conFree}`)).status === 403);
  ok('Unused contractor deleted by Owner', (await o.call('DELETE', `/api/contractors/contractors/${conFree}`)).status === 200);

  // ---------- Module 5, Professionals, People, Empty Project ----------
  const dlpId = (await o.call('POST', '/api/dlp/tickets', { project_id: pid, title: 'DLP Tap ' + run, category: 'plumbing' })).data.id;
  ok('DLP ticket delete refused for PM/Site', (await pm.call('DELETE', `/api/dlp/tickets/${dlpId}`)).status === 403 && (await site.call('DELETE', `/api/dlp/tickets/${dlpId}`)).status === 403);
  ok('DLP ticket deleted by Owner', (await o.call('DELETE', `/api/dlp/tickets/${dlpId}`)).status === 200);

  const profId = (await o.call('POST', '/api/professionals', { name: 'Arch ' + run, profession: 'Architect' })).data.id;
  ok('Professional delete refused for PM/Accounts', (await pm.call('DELETE', `/api/professionals/${profId}`)).status === 403 && (await acc.call('DELETE', `/api/professionals/${profId}`)).status === 403);
  ok('Professional deleted by Owner', (await o.call('DELETE', `/api/professionals/${profId}`)).status === 200);

  const posId = (await o.call('POST', '/api/people/hiring', { position: 'Site Sup ' + run, project_id: pid })).data.id;
  const candId = (await o.call('POST', `/api/people/hiring/${posId}/candidates`, { name: 'Cand ' + run, phone: '94' + digits })).data.id;
  ok('Position with candidates blocked (409)', (await o.call('DELETE', `/api/people/hiring/${posId}`)).status === 409);
  ok('Candidate delete refused for HR', (await hr.call('DELETE', `/api/people/candidates/${candId}`)).status === 403);
  ok('Candidate deleted by Owner', (await o.call('DELETE', `/api/people/candidates/${candId}`)).status === 200);
  ok('Position delete refused for HR', (await hr.call('DELETE', `/api/people/hiring/${posId}`)).status === 403);
  ok('Empty position deleted by Owner', (await o.call('DELETE', `/api/people/hiring/${posId}`)).status === 200);

  ok('Project delete refused for PM', (await pm.call('DELETE', `/api/projects/${pidEmpty}`)).status === 403);
  ok('Project delete without the typed name is refused (400)', (await o.call('DELETE', `/api/projects/${pidEmpty}`)).status === 400);
  ok('Project delete with the wrong typed name is refused (400)', (await o.call('DELETE', `/api/projects/${pidEmpty}`, { confirm_name: 'something else' })).status === 400);
  ok('Empty project deleted by Owner', (await o.call('DELETE', `/api/projects/${pidEmpty}`, { confirm_name: 'zz-od Empty ' + run })).status === 200);
  ok('Project delete is in the audit log with its name', ((await o.call('GET', '/api/audit?entity=projects&action=delete')).data?.audit || []).some((a) => a.entity_id === pidEmpty && a.summary.includes('zz-od Empty')));

  const logs = (await o.call('GET', '/api/audit?action=delete')).data?.audit || [];
  ok('audit_log records delete entries', logs.length >= 20 && logs.every((l) => l.action === 'delete'), String(logs.length));
} finally {
  await o.call('POST', '/api/settings/projects.start_gate', { value: origGate || 'on' }).catch(() => {});
  await o.call('POST', '/api/settings/site.dual_signoff', { value: 'on' }).catch(() => {});
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
