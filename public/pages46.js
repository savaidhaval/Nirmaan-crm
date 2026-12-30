// pages46.js — Architectural Limestone & Brushed Brass module/submodule photography layer.
// Loaded last. Keeps existing DOM handlers intact while displaying copyright-free visuals across every module and submodule.

(function () {
  const ROUTE_META = {
    home: { img: '/img/photos/home.webp', mod: 'Nirmaan Studio', title: 'Development & Construction Control', desc: 'Track every active project, municipal clearance, site concrete pour, RERA escrow rupee, and handover key from one workspace.', tag: 'Mumbai Operations' },
    welcome: { img: '/img/photos/welcome.webp', mod: 'Portfolio', title: 'Select an Active Development', desc: 'Open a project workspace or review your pending approvals, tasks, and company modules.', tag: 'Active Portfolio' },
    dashboard: { img: '/img/photos/dashboard.webp', mod: 'Executive View', title: 'Live Cost, Collections & Site Telemetry', desc: 'Owner overview combining receivables, contractor bills due, pending purchase orders, and yesterday’s site reports.', tag: 'Owner Dashboard' },

    // 1. Land & Approvals
    bd: { img: '/img/photos/bd.webp', mod: '1. Land & Approvals', title: 'Business Development & Land Acquisition', desc: 'Evaluate society redevelopment offers, 79A milestones, land deals, and feasibility before project kickoff.', tag: 'Acquisition Desk' },
    projects: { img: '/img/photos/projects.webp', mod: '1. Land & Approvals', title: 'Projects & Start Gates', desc: 'Manage active developments, scanned start papers, approvals templates, and multi-brand assignment.', tag: 'Project Registry' },
    tasks: { img: '/img/photos/tasks.webp', mod: '1. Land & Approvals', title: 'Tasks & Approvals Queue', desc: 'Track overdue follow-ups, pending concrete approvals, bills on hold, and team action items.', tag: 'Work Queue' },
    approvals: { img: '/img/photos/approvals.webp', mod: '1. Land & Approvals', title: 'Approvals, IOD, CC & NOCs', desc: 'Monitor statutory clearance dependencies, CC floor limits, expiry reminders, and consultant follow-ups.', tag: 'Statutory Gate' },
    redevelopment: { img: '/img/photos/redevelopment.webp', mod: '1. Land & Approvals', title: 'Society Redevelopment & 79A', desc: 'Track member consent percentage, rehab flat entitlement, transit rent schedules, and corpus disbursements.', tag: 'Society Consent' },
    siteboard: { img: '/img/photos/siteboard.webp', mod: '1. Land & Approvals', title: 'Inspection Board', desc: 'Wing-by-wing display of approved CC floors, latest IFC drawings, and municipal clearance proofs.', tag: 'Field Display' },
    feasibility: { img: '/img/photos/feasibility.webp', mod: '1. Land & Approvals', title: 'Feasibility Studies', desc: 'Compare versioned cost, revenue, saleable area, and net project margin over time.', tag: 'Financial Model' },

    // 2. Pre-Sales & Inventory
    sales: { img: '/img/photos/sales.webp', mod: '2. Pre-Sales & Inventory', title: 'Sales, Bookings & Partners', desc: 'Manage buyer leads, site visits, confirmed flat bookings, payment schedules, and channel partner brokerage.', tag: 'Sales Lounge' },
    reception: { img: '/img/photos/reception.webp', mod: '2. Pre-Sales & Inventory', title: 'Reception & Caller Check', desc: 'Verify walk-in buyer phone numbers immediately to attribute channel partners or existing leads.', tag: 'Front Desk' },
    tokens: { img: '/img/photos/tokens.webp', mod: '2. Pre-Sales & Inventory', title: 'Token Holds', desc: 'Track 48-hour flat locks with UTR/cheque proof waiting for Accounts confirmation.', tag: 'Reservation Lock' },
    updates: { img: '/img/photos/updates.webp', mod: '2. Pre-Sales & Inventory', title: 'Customer Progress Updates', desc: 'Share construction milestones and verified progress photos cleanly with flat purchasers.', tag: 'Buyer Updates' },
    stacking: { img: '/img/photos/stacking.webp', mod: '2. Pre-Sales & Inventory', title: 'Interactive Stacking Plan', desc: 'Visual wing × floor flat matrix separated into Sale, Rehab, and Landowner buckets.', tag: 'Unit Matrix' },
    pricing: { img: '/img/photos/pricing.webp', mod: '2. Pre-Sales & Inventory', title: 'Pricing & Cost Sheets', desc: 'Compute total buyer outflow with stamp duty, metro cess, registration, and GST rates.', tag: 'Cost Sheet' },
    brochures: { img: '/img/photos/brochures.webp', mod: '2. Pre-Sales & Inventory', title: 'Brochures & Floor Plans', desc: 'Publish customer-ready sales packs and share tracked private links via WhatsApp.', tag: 'Sales Library' },
    enquiryform: { img: '/img/photos/enquiryform.webp', mod: '2. Pre-Sales & Inventory', title: 'Public Enquiry Form & QR', desc: 'Capture verified buyer enquiries directly from your website or hoarding QR code.', tag: 'Lead Capture' },

    // 3. Site & Contractors
    drawings: { img: '/img/photos/drawings.webp', mod: '3. Site & Contractors', title: 'Structural & Architectural Drawings', desc: 'Ensure site pours and work orders always reference the current Issued-For-Construction (IFC) revision.', tag: 'IFC Control' },
    site: { img: '/img/photos/site.webp', mod: '3. Site & Contractors', title: 'Daily Site Work & Milestones', desc: 'Log daily labour counts, toolbox safety checks, and dual engineer/consultant slab certifications.', tag: 'Site Engineering' },
    quality: { img: '/img/photos/quality.webp', mod: '3. Site & Contractors', title: 'Concrete Quality, Cubes & NCRs', desc: 'Verify pre-pour checklists, log 7/28-day concrete cube strength results, and close non-conformance reports.', tag: 'QA Lab' },
    stores: { img: '/img/photos/stores.webp', mod: '3. Site & Contractors', title: 'Site Stores & Stock', desc: 'Control cement, steel, and material stock on hand with automated reorder alerts and contractor free-issue tracking.', tag: 'Material Yard' },
    procurement: { img: '/img/photos/procurement.webp', mod: '3. Site & Contractors', title: 'Procurement, RFQs & POs', desc: 'Convert site indents into 3-quote RFQs, POs, gate-photo GRNs, and vendor bills.', tag: '3-Quote Control' },
    gatephotos: { img: '/img/photos/gatephotos.webp', mod: '3. Site & Contractors', title: 'Gate Photos & Material Receipts', desc: 'Every challan paired with truck plate & material gate photos before vendor bills are released.', tag: 'Gate Intake' },
    contractors: { img: '/img/photos/contractors.webp', mod: '3. Site & Contractors', title: 'Contractors, Work Orders & RA Bills', desc: 'Enforce BOCW/PF compliance, measured quantities, GST holds, retention, and advance recovery.', tag: 'Contractor Billing' },
    budget: { img: '/img/photos/budget.webp', mod: '3. Site & Contractors', title: 'Project Budget Heads', desc: 'Compare committed POs and contractor work orders against approved construction cost heads.', tag: 'Budget Watch' },
    costmeter: { img: '/img/photos/costmeter.webp', mod: '3. Site & Contractors', title: 'Cost Meter', desc: 'Visual burn-rate and overrun meter across steel, concrete, labour, and finishing.', tag: 'Cost Telemetry' },
    boq: { img: '/img/photos/boq.webp', mod: '3. Site & Contractors', title: 'BOQ Quantities & Rates', desc: 'Prevent excess billing by tying PO lines and work orders directly to approved BOQ quantities.', tag: 'BOQ Guard' },
    petty: { img: '/img/photos/petty.webp', mod: '3. Site & Contractors', title: 'Site Petty Cash', desc: 'Record day-to-day site imprest vouchers with bill photos and Owner/Accounts reconciliation.', tag: 'Site Imprest' },

    // 4. Collections & RERA
    demandletters: { img: '/img/photos/demandletters.webp', mod: '4. Collections & RERA', title: 'Bulk Demand Letters', desc: 'Generate milestone-linked customer demand runs cleanly across an entire project wing.', tag: 'Bulk Demands' },
    collections: { img: '/img/photos/collections.webp', mod: '4. Collections & RERA', title: 'Collections, Receipts & TDS', desc: 'Record customer receipts, reconcile Section 194-IA TDS challans, and track overdue stages.', tag: 'Receivables' },
    letters: { img: '/img/photos/letters.webp', mod: '4. Collections & RERA', title: 'Demand & Allotment Templates', desc: 'Manage custom Word or HTML templates per payment stage for instant PDF/email dispatch.', tag: 'Buyer Letters' },
    rera: { img: '/img/photos/rera.webp', mod: '4. Collections & RERA', title: 'MahaRERA 70/30 Escrow Ledger', desc: 'Verify 70% designated account deposits, allowable withdrawals, and quarterly CA Form 1–3 filings.', tag: 'RERA Escrow' },
    bank: { img: '/img/photos/bank.webp', mod: '4. Collections & RERA', title: 'Bank Statement Imports', desc: 'Import CSV statements and auto-match inward customer UTRs against open demand schedules.', tag: 'Reconciliation' },
    tally: { img: '/img/photos/tally.webp', mod: '4. Collections & RERA', title: 'Tally Accounting Export', desc: 'Export structured Tally XML vouchers for receipts, supplier bills, and contractor payments.', tag: 'Tally Sync' },
    finance: { img: '/img/photos/finance.webp', mod: '4. Collections & RERA', title: 'Finance Rules & Interest', desc: 'Configure SBI MCLR+2% late interest, cancellation waterfall defaults, and GST periods.', tag: 'Treasury Rules' },
    reports: { img: '/img/photos/reports.webp', mod: '4. Collections & RERA', title: 'MIS Reports & CSV Exports', desc: 'Download cashflow projections, aging buckets, TDS registers, and full Excel reports.', tag: 'Analytics' },

    // 5. Handover & Society
    possession: { img: '/img/photos/possession.webp', mod: '5. Handover & Society', title: 'Flat Handover Chain', desc: 'Clear six-point no-dues, send formal notices, schedule buyer key-collection slots, and issue fit-out NOCs.', tag: 'Key Handover' },
    snags: { img: '/img/photos/snags.webp', mod: '5. Handover & Society', title: 'Snags & 5-Year DLP Helpdesk', desc: 'Pin flat inspection defects on floor plans, route QR resident complaints, and raise contractor back-charges.', tag: 'Defect Inspection' },
    dlp: { img: '/img/photos/dlp.webp', mod: '5. Handover & Society', title: 'Defect Liability Helpdesk', desc: 'Track post-possession repairs within statutory SLA deadlines and recover vendor repair costs.', tag: '5-Year DLP' },
    chs: { img: '/img/photos/chs.webp', mod: '5. Handover & Society', title: 'Society Papers & Conveyance', desc: 'Manage provisional/registered CHS milestones, managing committee, CA expenses & handover ZIP binder.', tag: 'CHS Conveyance' },

    // People, Library & Admin
    people: { img: '/img/photos/people.webp', mod: 'People & Team', title: 'Staff Directory & Hiring', desc: 'Manage engineering & site staff, open positions, and candidate interview schedules.', tag: 'Team & HR' },
    professionals: { img: '/img/photos/professionals.webp', mod: 'Consultants Vault', title: 'Professionals & Retainers', desc: 'Maintain architect, structural engineer, advocate, and CA contracts with expiry reminders.', tag: 'External Advisors' },
    documents: { img: '/img/photos/documents.webp', mod: 'Library', title: 'Project Document Vault', desc: 'Central archive of sanctioned drawings, legal agreements, and Google Drive synced backups.', tag: 'Archive' },
    share: { img: '/img/photos/share.webp', mod: 'Client Portal', title: 'Expiring Customer Share Links', desc: 'Monitor and revoke private links shared with flat buyers and society members.', tag: 'Customer Access' },
    users: { img: '/img/photos/users.webp', mod: 'Administration', title: 'Users, Signups & Access', desc: 'Approve OTP-verified team join requests, configure roles, and assign project access.', tag: 'Access Control' },
    branding: { img: '/img/photos/branding.webp', mod: 'Branding', title: 'Company Identity & Letterheads', desc: 'Customize company logos, colours, and project-specific letterhead signatures.', tag: 'Brand Atelier' },
    settings: { img: '/img/photos/settings.webp', mod: 'Administration', title: 'Workspace Settings & Gates', desc: 'Configure approval limits, CC blocks, compliance gates, and default templates.', tag: 'Control Center' },
    audit: { img: '/img/photos/audit.webp', mod: 'Governance', title: 'Audit Log & Owner Controls', desc: 'Immutable record of approvals, waivers, overrides, and Owner-only deletions.', tag: 'Audit Trail' },
    expiry: { img: '/img/photos/expiry.webp', mod: 'Compliance Radar', title: 'Upcoming Expiries', desc: 'Rolling 60-day calendar of NOCs, contractor licences, vendor agreements, and insurances.', tag: 'Compliance' },
    ai: { img: '/img/photos/ai.webp', mod: 'Intelligence', title: 'Ask Nirmaan AI', desc: 'Query live receivables, pending site work, and procurement status in plain English.', tag: 'Live Insights' },
    platform: { img: '/img/photos/platform.webp', mod: 'NirmaanCRM Operator', title: 'Companies', desc: 'Every company renting the CRM: users, projects, backups, pause and limits.', tag: 'Control Panel' },
    storage: { img: '/img/photos/storage.webp', mod: 'Cloud Backup', title: 'Google Drive & Export', desc: 'Manage connected cloud backup folders and full database recovery archives.', tag: 'Data Safety' },
  };

  const HOME_THUMBS = {
    '1.': '/img/photos/card-land.webp',
    '2.': '/img/photos/card-sales.webp',
    '3.': '/img/photos/card-site.webp',
    '4.': '/img/photos/card-accounts.webp',
    '5.': '/img/photos/card-possession.webp',
    People: '/img/photos/card-people.webp',
    Library: '/img/photos/card-library.webp',
    Admin: '/img/photos/card-admin.webp',
  };

  function getSubNavRoutes(route) {
    if (typeof NAV_MODULES === 'undefined' || !currentUser || typeof sidebarItems !== 'function') return [];
    const allowed = new Map();
    sidebarItems(currentUser.role).flatMap(([, items]) => items).forEach((i) => allowed.set(i.route, i));
    const mod = NAV_MODULES.find(([, , rs]) => rs.includes(route));
    if (mod) return mod[2].map((r) => allowed.get(r)).filter(Boolean);
    return [];
  }

  function paintBanner() {
    if (typeof currentUser === 'undefined' || !currentUser) return;
    const content = document.querySelector('.content');
    const main = $('app-main');
    if (!content || !main) return;

    let wrap = $('ls-module-hero');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'ls-module-hero';
      content.insertBefore(wrap, main);
    }

    const page = typeof currentPage !== 'undefined' ? currentPage : 'home';
    const meta = ROUTE_META[page] || ROUTE_META.home;
    const subs = getSubNavRoutes(page);

    wrap.innerHTML = `<div class="ls-hero-card">
      <div class="ls-hero-copy">
        <div>
          <span class="ls-eyebrow">${esc(meta.mod)}</span>
          <h2 class="ls-hero-title" style="margin-top:8px">${esc(t(meta.title))}</h2>
          <p class="ls-hero-desc" style="margin-top:4px">${esc(meta.desc)}</p>
        </div>
        ${subs.length > 1 ? `<div class="ls-sub-pills">${subs.map((s) => `<button type="button" class="ls-sub-pill${s.route === page ? ' on' : ''}" data-lsnav="${esc(s.route)}">${esc(t(s.label))}</button>`).join('')}</div>` : ''}
      </div>
      <div class="ls-hero-media">
        <img src="${esc(meta.img.replace('.webp', '-800.webp'))}" srcset="${esc(meta.img.replace('.webp', '-800.webp'))} 800w, ${esc(meta.img)} 1600w" sizes="(min-width: 900px) 40vw, 100vw" alt="${esc(meta.title)}" loading="lazy">
        <span class="ls-media-tag">${esc(meta.tag)}</span>
      </div>
    </div>`;

    wrap.querySelectorAll('[data-lsnav]').forEach((b) => {
      b.onclick = () => navigate(b.dataset.lsnav);
    });
  }

  function enhanceCards() {
    const main = $('app-main');
    if (!main || typeof currentPage === 'undefined') return;
    if (!['home', 'welcome', 'projects'].includes(currentPage)) return;
    let projIdx = 0;
    main.querySelectorAll('.card').forEach((c) => {
      if (c.querySelector('.ls-card-thumb') || c.classList.contains('task-row') || c.id === 'ph-start') return;
      const titleEl = c.querySelector('h2, b');
      if (!titleEl) return;
      const txt = titleEl.textContent || '';
      let src = '', own = '';
      if (currentPage === 'projects' || c.classList.contains('proj-card')) {
        const proj = (typeof projectCache !== 'undefined' && projectCache || []).find((p) => String(p.id) === String(c.dataset.pick || c.dataset.proj));
        own = typeof projectPhotoUrl === 'function' ? projectPhotoUrl(proj) : '';   // the building's own picture, when one was uploaded
        // each project card gets the next photo of the set, so cards side by side never match
        src = /redevelopment/i.test(c.textContent) ? '/img/photos/project-redev.webp' : `/img/photos/project-${(projIdx++ % 8) + 1}.webp`;
      } else {
        const prefix = Object.keys(HOME_THUMBS).find((k) => txt.startsWith(k) || txt.includes(k));
        if (prefix) src = HOME_THUMBS[prefix];
      }
      if (!src) return;
      const img = document.createElement('img');
      const stock = src.replace('.webp', '-800.webp');
      img.src = own || stock;
      if (own) img.onerror = () => { img.onerror = null; img.classList.remove('own'); img.src = stock; };
      img.alt = own ? `${txt.slice(0, 60)}, the building` : txt.slice(0, 60);
      img.className = own ? 'ls-card-thumb own' : 'ls-card-thumb';
      img.loading = 'lazy';
      c.insertBefore(img, c.firstChild);
    });
  }

  // the project list arrives after the screen is drawn: put the pictures in once it is there
  if (typeof loadProjects === 'function') {
    const _lp46 = loadProjects;
    loadProjects = async function () { const r = await _lp46.apply(this, arguments); enhanceCards(); return r; };
  }

  if (typeof renderApp === 'function') {
    const _ra46 = renderApp;
    renderApp = function () {
      const res = _ra46.apply(this, arguments);
      paintBanner();
      setTimeout(enhanceCards, 40);
      return res;
    };
  }

  function paintLoginBanner() {
    const lc = document.querySelector('.login-card');
    if (lc && !lc.querySelector('.ls-login-banner')) {
      const box = document.createElement('div');
      box.className = 'ls-login-banner';
      box.innerHTML = '<img src="/img/photos/login-800.webp" srcset="/img/photos/login-800.webp 800w, /img/photos/login.webp 1600w" sizes="(min-width: 600px) 480px, 100vw" alt="Residential tower"><div class="ls-login-cap">NIRMAN CONSTRUCTION CRM</div>';
      fetch('/api/public/company').then((r) => r.json()).then((r) => {
        const d = r && r.data; const cap = box.querySelector('.ls-login-cap');
        if (cap && d && (d.name || d.city)) cap.textContent = [d.name, d.city].filter(Boolean).join(' · ').toUpperCase();
      }).catch(() => {});
      const br = lc.querySelector('.brand');
      if (br) br.after(box); else lc.insertBefore(box, lc.firstChild);
    }
  }

  if (typeof renderLogin === 'function') {
    const _rl46 = renderLogin;
    renderLogin = function () {
      const res = _rl46.apply(this, arguments);
      paintLoginBanner();
      return res;
    };
  }

  document.addEventListener('DOMContentLoaded', () => {
    const main = $('app-main');
    if (main) {
      const obs = new MutationObserver(() => enhanceCards());
      obs.observe(main, { childList: true });
    }
    paintLoginBanner();
  });
})();
// pages46.js - Phase 3G: the party master, duplicate report and one ledger for a party.
// One firm or person is one party, whether it is used as a vendor, contractor, professional or broker.
const PARTY_KINDS = { vendor: 'Vendor', contractor: 'Contractor', professional: 'Professional', broker: 'Broker' };
const PARTY_TONE = { purchase: 'warn', contractor: 'warn', brokerage: 'good' };

function partyKinds(p) {
  return Object.keys(PARTY_KINDS).filter((k) => Number(p[k + 's']) > 0);
}

function partyCardHtml(p) {
  const kinds = partyKinds(p);
  return `<div class="card clickable" data-party="${p.id}">
    <div class="row"><div><b>${esc(p.name)}</b>
      <p class="muted">${p.gstin_norm ? 'GSTIN ' + esc(p.gstin_norm) : 'No GSTIN'}${p.pan_last4 ? ' · PAN ends ' + esc(p.pan_last4) : ''}${p.phone_norm ? ' · ' + esc(p.phone_norm) : ''}</p></div>
      <div>${kinds.map((k) => chip(PARTY_KINDS[k], '')).join(' ')}</div></div></div>`;
}

function ledgerRowHtml(b) {
  const what = b.source === 'purchase' ? 'Purchase bill' : b.source === 'contractor' ? 'RA bill' : 'Brokerage';
  const status = String(b.status || '').replace(/_/g, ' ');
  return `<div class="card"><div class="row"><div><b>${esc(b.ref || what)}</b>
    <p class="muted">${what}${b.project ? ' · ' + esc(b.project) : ''}${b.due_date ? ' · due ' + esc(b.due_date) : ''}${b.paid_on ? ' · paid ' + esc(b.paid_on) : ''}</p></div>
    <div style="text-align:right"><b>${moneyP(b.amount_paise)}</b><br>${chip(status, PARTY_TONE[b.source] || '')}</div></div></div>`;
}

async function partyLedger(id) {
  let d;
  try { d = (await api(`/api/parties/${id}/ledger`)).data; } catch (e) { toast(e.message, 4000); return; }
  const p = d.party;
  const ov = document.createElement('div'); ov.className = 'modal-overlay';
  const writable = ['owner', 'pm', 'accounts'].includes(currentUser.role);
  ov.innerHTML = `<div class="modal"><h2>${esc(p.name)}</h2>
    <p class="muted">${p.gstin_norm ? 'GSTIN ' + esc(p.gstin_norm) : 'No GSTIN'}${p.pan_last4 ? ' · PAN ends ' + esc(p.pan_last4) : ''}${p.phone_norm ? ' · ' + esc(p.phone_norm) : ''}</p>
    <div class="grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">
      <div class="card"><b>${moneyP(d.totals.billed)}</b><p class="muted">Billed</p></div>
      <div class="card"><b>${moneyP(d.totals.paid)}</b><p class="muted">Paid</p></div>
      <div class="card"><b>${moneyP(d.totals.outstanding)}</b><p class="muted">Outstanding</p></div></div>
    <h3>Records</h3>${d.links.map((l) => `<div class="card"><div class="row"><div><b>${esc(l.name)}</b><p class="muted">${esc(PARTY_KINDS[l.kind] || l.kind)}</p></div></div></div>`).join('') || '<p class="muted">No register entry is linked yet.</p>'}
    <h3>Bills and payments</h3>${d.bills.map(ledgerRowHtml).join('') || '<p class="muted">Nothing billed or paid yet.</p>'}
    ${writable ? `<h3>Merge a record into this party</h3>
      <p class="muted">Use this when the same firm was added twice. The record's GSTIN and PAN must not already belong to another party.</p>
      <div class="grid"><div class="field"><label>Record type</label><select id="pl-kind">${Object.entries(PARTY_KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
      <div class="field"><label>Which record</label><select id="pl-entity"><option value="">Loading…</option></select></div>
      ${d.links.some((l) => l.kind === 'vendor') ? `<div class="field"><label>Use vendor record (optional)</label><select id="pl-vendor"><option value="">No vendor link</option>${d.links.filter((l) => l.kind === 'vendor').map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('')}</select></div>` : ''}</div>
      <div class="row-btns"><button class="btn small btn-primary" id="pl-save">Link this record</button></div>` : ''}
    <div id="pl-merge"></div>
    <div class="modal-actions"><button class="btn" id="pl-close">Close</button></div></div>`;
  document.body.appendChild(ov);
  ov.querySelector('#pl-close').onclick = () => ov.remove();
  ov.onclick = (e) => { if (e.target === ov) ov.remove(); };

  if (!writable) return;
  const lists = {};
  const load = async (kind) => {
    if (lists[kind]) return lists[kind];
    const path = { vendor: '/api/procurement/vendors', contractor: '/api/contractors/contractors', professional: '/api/professionals', broker: '/api/sales/partners' }[kind];
    const key = { vendor: 'vendors', contractor: 'contractors', professional: 'professionals', broker: 'partners' }[kind];
    try { lists[kind] = ((await api(path)).data)[key] || []; } catch (e) { lists[kind] = []; }
    return lists[kind];
  };
  const fill = async () => {
    const kind = ov.querySelector('#pl-kind').value;
    const sel = ov.querySelector('#pl-entity');
    const rows = await load(kind);
    sel.innerHTML = rows.map((r) => `<option value="${r.id}">${esc(r.name || r.firm)}${r.gstin ? ' · ' + esc(r.gstin) : ''}</option>`).join('') || '<option value="">No records</option>';
  };
  ov.querySelector('#pl-kind').onchange = fill;
  fill();
  ov.querySelector('#pl-save').onclick = async () => {
    const kind = ov.querySelector('#pl-kind').value;
    const entityId = Number(ov.querySelector('#pl-entity').value);
    if (!entityId) { toast('Pick a record first.'); return; }
    const vSel = ov.querySelector('#pl-vendor');
    const body = { kind, entity_id: entityId };
    if (vSel && vSel.value) body.vendor_id = Number(vSel.value);
    const r = await act(api(`/api/parties/${id}/link`, { method: 'POST', body }), 'Linked to this party');
    if (r) { ov.remove(); partyLedger(id); }
  };

  // Merge a second party that is very likely the same firm (same normalised name or phone).
  const pNorm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  try {
    const all = (await api('/api/parties')).data.parties;
    const cand = all.filter((x) => x.id !== id && ((pNorm(x.name) && pNorm(x.name) === pNorm(p.name)) || (x.phone_norm && x.phone_norm === p.phone_norm)));
    if (cand.length) {
      const box = ov.querySelector('#pl-merge');
      box.innerHTML = `<h3>Merge another party into this one</h3>
        <p class="muted">The same firm may have been created twice. Both must share a GSTIN and PAN, or only one of them may have one.</p>
        <div class="grid"><div class="field"><label>Other party</label><select id="pm-from">${cand.map((x) => `<option value="${x.id}">${esc(x.name)}${x.gstin_norm ? ' · ' + esc(x.gstin_norm) : ''}</option>`).join('')}</select></div></div>
        <div class="row-btns"><button class="btn small" id="pm-save">Merge into this party</button></div>`;
      box.querySelector('#pm-save').onclick = async () => {
        const from = Number(box.querySelector('#pm-from').value);
        if (!from) return;
        if (!confirm('Move every record from that party into this one and close the other party?')) return;
        const r = await act(api(`/api/parties/${id}/merge`, { method: 'POST', body: { from_id: from } }), 'Parties merged');
        if (r) { ov.remove(); partyLedger(id); }
      };
    }
  } catch (e) { /* merging is optional */ }
}

async function renderParties(main) {
  main.innerHTML = `<h1>Parties</h1>
    <p class="help">One record per firm or person behind vendors, contractors, professionals and brokers. GSTIN and PAN are unique when present, so the same tax number cannot sit on two parties. The ledger brings purchase bills, RA bills and brokerage together.</p>
    <div class="grid"><div class="field"><label>Search</label><input id="pt-q" placeholder="Name, GSTIN or phone"></div>
      <div class="field"><label>Show</label><select id="pt-kind"><option value="">All parties</option>${Object.entries(PARTY_KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div></div>
    <div class="row-btns" style="margin:10px 0">${currentUser.role === 'owner' ? '<button class="btn small" id="pt-sync">Check PANs and duplicates</button>' : ''}<span id="pt-note" class="muted"></span></div>
    <div id="pt-dup"></div><div id="pt-body">Loading.</div>`;
  let rows = [];
  const paint = () => {
    const kind = $('pt-kind').value;
    const list = kind ? rows.filter((p) => Number(p[kind + 's']) > 0) : rows;
    $('pt-body').innerHTML = list.map(partyCardHtml).join('') || '<div class="empty-state"><p>No parties yet. Add a vendor, contractor, professional or broker and it appears here.</p></div>';
    $('pt-body').querySelectorAll('[data-party]').forEach((c) => { c.onclick = () => partyLedger(Number(c.dataset.party)); });
  };
  const duplicates = async () => {
    try { const d = (await api('/api/parties/duplicates')).data;
      $('pt-dup').innerHTML = d.duplicates.length ? `<div class="card" style="border-left:4px solid var(--warning-line)"><b>${d.duplicates.length} possible duplicate group${d.duplicates.length === 1 ? '' : 's'}</b><p class="muted">These parties share a name or phone. Open one and merge the other record if they are the same firm.</p>${d.duplicates.map((g) => `<p>${esc(g.value)} — ${g.parties.map((p) => `<a href="#" data-party-open="${p.id}">${esc(p.name)}</a>`).join(', ')}</p>`).join('')}</div>` : '';
      $('pt-dup').querySelectorAll('[data-party-open]').forEach((a) => { a.onclick = (e) => { e.preventDefault(); partyLedger(Number(a.dataset.partyOpen)); }; });
    } catch (e) { /* the list still works without the report */ }
  };
  const load = async () => {
    const q = $('pt-q').value.trim();
    try { rows = (await api('/api/parties' + (q ? '?q=' + encodeURIComponent(q) : ''))).data.parties; paint(); }
    catch (e) { $('pt-body').innerHTML = `<div class="error">${esc(e.message)}</div>`; }
  };
  $('pt-q').oninput = () => { clearTimeout(renderParties._t); renderParties._t = setTimeout(load, 250); };
  $('pt-kind').onchange = paint;
  if ($('pt-sync')) $('pt-sync').onclick = async () => {
    $('pt-note').textContent = 'Checking…';
    try {
      // The check is capped per request to stay under the free-plan statement budget; repeat until it is done.
      const sum = { checked: 0, created: 0, linked: 0, pan_set: 0, conflicts: [], duplicates: [], more: false };
      for (let round = 1; round <= 12; round++) {
        if (round > 1) $('pt-note').textContent = `Checking… (part ${round})`;
        const r = (await api('/api/parties/sync', { method: 'POST', body: {} })).data;
        sum.checked = r.checked;
        sum.created += r.created; sum.linked += r.linked; sum.pan_set += r.pan_set;
        sum.conflicts = r.conflicts; sum.duplicates = r.duplicates; sum.more = r.more;
        if (!r.more) break;
      }
      const r = sum;
      $('pt-note').textContent = `${r.checked} records checked · ${r.created} new · ${r.linked} linked · ${r.pan_set} PANs added · ${r.conflicts.length} conflict${r.conflicts.length === 1 ? '' : 's'} · ${r.duplicates.length} duplicate group${r.duplicates.length === 1 ? '' : 's'}${r.more ? ' · press again to continue' : ''}`;
      if (r.conflicts.length) toast(r.conflicts[0].reason, 6000);
      await load(); duplicates();
    } catch (e) { $('pt-note').textContent = ''; toast(e.message, 5000); }
  };
  await load(); duplicates();
}
PAGES.parties = (m) => renderParties(m);
Object.assign(ROUTE_TITLES, { parties: 'Parties' });
Object.assign(ICONS, { parties: 'M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75' });

const _sidebarItemsParties = sidebarItems;
sidebarItems = function (role) {
  const groups = _sidebarItemsParties(role);
  if (['owner', 'pm', 'accounts', 'purchase'].includes(role) && !groups.some(([, items]) => items.some((i) => i.route === 'parties'))) {
    const g = groups.find((x) => x[0] === 'Admin') || groups.find((x) => x[0] === 'Money') || groups.find((x) => x[0] === null);
    if (g) g[1].splice(Math.max(0, g[1].length - 1), 0, { label: 'Parties', route: 'parties', icon: 'parties' });
  }
  return groups;
};
