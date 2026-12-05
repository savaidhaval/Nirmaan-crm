// pages46.js — Architectural Limestone & Brushed Brass module/submodule photography layer.
// Loaded last. Keeps existing DOM handlers intact while displaying copyright-free visuals across every module and submodule.

(function () {
  const ROUTE_META = {
    home: { img: '/img/modules/hero.jpg', mod: 'Nirmaan Studio', title: 'Development & Construction Control', desc: 'Track every active project, municipal clearance, site concrete pour, RERA escrow rupee, and handover key from one workspace.', tag: 'Mumbai Operations' },
    welcome: { img: '/img/modules/hero.jpg', mod: 'Portfolio', title: 'Select an Active Development', desc: 'Open a project workspace or review your pending approvals, tasks, and company modules.', tag: 'Active Portfolio' },
    dashboard: { img: '/img/modules/hero.jpg', mod: 'Executive View', title: 'Live Cost, Collections & Site Telemetry', desc: 'Owner overview combining receivables, contractor bills due, pending purchase orders, and yesterday’s site reports.', tag: 'Owner Dashboard' },

    // 1. Land & Approvals
    bd: { img: '/img/modules/m1-land.jpg', mod: '1. Land & Approvals', title: 'Business Development & Land Acquisition', desc: 'Evaluate society redevelopment offers, 79A milestones, land deals, and feasibility before project kickoff.', tag: 'Acquisition Desk' },
    projects: { img: '/img/modules/hero.jpg', mod: '1. Land & Approvals', title: 'Projects & Start Gates', desc: 'Manage active developments, scanned start papers, approvals templates, and multi-brand assignment.', tag: 'Project Registry' },
    tasks: { img: '/img/modules/people-team.jpg', mod: '1. Land & Approvals', title: 'Tasks & Approvals Queue', desc: 'Track overdue follow-ups, pending concrete approvals, bills on hold, and team action items.', tag: 'Work Queue' },
    approvals: { img: '/img/modules/m1-land.jpg', mod: '1. Land & Approvals', title: 'Approvals, IOD, CC & NOCs', desc: 'Monitor statutory clearance dependencies, CC floor limits, expiry reminders, and consultant follow-ups.', tag: 'Statutory Gate' },
    redevelopment: { img: '/img/modules/m5-snags.jpg', mod: '1. Land & Approvals', title: 'Society Redevelopment & 79A', desc: 'Track member consent percentage, rehab flat entitlement, transit rent schedules, and corpus disbursements.', tag: 'Society Consent' },
    siteboard: { img: '/img/modules/m3-drawings.jpg', mod: '1. Land & Approvals', title: 'Inspection Board', desc: 'Wing-by-wing display of approved CC floors, latest IFC drawings, and municipal clearance proofs.', tag: 'Field Display' },
    feasibility: { img: '/img/modules/m4-finance.jpg', mod: '1. Land & Approvals', title: 'Feasibility Studies', desc: 'Compare versioned cost, revenue, saleable area, and net project margin over time.', tag: 'Financial Model' },

    // 2. Pre-Sales & Inventory
    sales: { img: '/img/modules/m2-presales.jpg', mod: '2. Pre-Sales & Inventory', title: 'Sales, Bookings & Partners', desc: 'Manage buyer leads, site visits, confirmed flat bookings, payment schedules, and channel partner brokerage.', tag: 'Sales Lounge' },
    reception: { img: '/img/modules/m2-presales.jpg', mod: '2. Pre-Sales & Inventory', title: 'Reception & Caller Check', desc: 'Verify walk-in buyer phone numbers immediately to attribute channel partners or existing leads.', tag: 'Front Desk' },
    tokens: { img: '/img/modules/m2-presales.jpg', mod: '2. Pre-Sales & Inventory', title: 'Token Holds', desc: 'Track 48-hour flat locks with UTR/cheque proof waiting for Accounts confirmation.', tag: 'Reservation Lock' },
    updates: { img: '/img/modules/hero.jpg', mod: '2. Pre-Sales & Inventory', title: 'Customer Progress Updates', desc: 'Share construction milestones and verified progress photos cleanly with flat purchasers.', tag: 'Buyer Updates' },
    stacking: { img: '/img/modules/m2-presales.jpg', mod: '2. Pre-Sales & Inventory', title: 'Interactive Stacking Plan', desc: 'Visual wing × floor flat matrix separated into Sale, Rehab, and Landowner buckets.', tag: 'Unit Matrix' },
    pricing: { img: '/img/modules/m4-finance.jpg', mod: '2. Pre-Sales & Inventory', title: 'Pricing & Cost Sheets', desc: 'Compute total buyer outflow with stamp duty, metro cess, registration, and GST rates.', tag: 'Cost Sheet' },
    brochures: { img: '/img/modules/m5-possession.jpg', mod: '2. Pre-Sales & Inventory', title: 'Brochures & Floor Plans', desc: 'Publish customer-ready sales packs and share tracked private links via WhatsApp.', tag: 'Sales Library' },
    enquiryform: { img: '/img/modules/m2-presales.jpg', mod: '2. Pre-Sales & Inventory', title: 'Public Enquiry Form & QR', desc: 'Capture verified buyer enquiries directly from your website or hoarding QR code.', tag: 'Lead Capture' },

    // 3. Site & Contractors
    drawings: { img: '/img/modules/m3-drawings.jpg', mod: '3. Site & Contractors', title: 'Structural & Architectural Drawings', desc: 'Ensure site pours and work orders always reference the current Issued-For-Construction (IFC) revision.', tag: 'IFC Control' },
    site: { img: '/img/modules/m3-site.jpg', mod: '3. Site & Contractors', title: 'Daily Site Work & Milestones', desc: 'Log daily labour counts, toolbox safety checks, and dual engineer/consultant slab certifications.', tag: 'Site Engineering' },
    quality: { img: '/img/modules/m3-drawings.jpg', mod: '3. Site & Contractors', title: 'Concrete Quality, Cubes & NCRs', desc: 'Verify pre-pour checklists, log 7/28-day concrete cube strength results, and close non-conformance reports.', tag: 'QA Lab' },
    stores: { img: '/img/modules/m3-stores.jpg', mod: '3. Site & Contractors', title: 'Site Stores & Stock', desc: 'Control cement, steel, and material stock on hand with automated reorder alerts and contractor free-issue tracking.', tag: 'Material Yard' },
    procurement: { img: '/img/modules/m3-stores.jpg', mod: '3. Site & Contractors', title: 'Procurement, RFQs & POs', desc: 'Convert site indents into 3-quote RFQs, POs, gate-photo GRNs, and vendor bills.', tag: '3-Quote Control' },
    gatephotos: { img: '/img/modules/m3-stores.jpg', mod: '3. Site & Contractors', title: 'Gate Photos & Material Receipts', desc: 'Every challan paired with truck plate & material gate photos before vendor bills are released.', tag: 'Gate Intake' },
    contractors: { img: '/img/modules/m3-site.jpg', mod: '3. Site & Contractors', title: 'Contractors, Work Orders & RA Bills', desc: 'Enforce BOCW/PF compliance, measured quantities, GST holds, retention, and advance recovery.', tag: 'Contractor Billing' },
    budget: { img: '/img/modules/m4-finance.jpg', mod: '3. Site & Contractors', title: 'Project Budget Heads', desc: 'Compare committed POs and contractor work orders against approved construction cost heads.', tag: 'Budget Watch' },
    costmeter: { img: '/img/modules/m3-drawings.jpg', mod: '3. Site & Contractors', title: 'Cost Meter', desc: 'Visual burn-rate and overrun meter across steel, concrete, labour, and finishing.', tag: 'Cost Telemetry' },
    boq: { img: '/img/modules/m3-drawings.jpg', mod: '3. Site & Contractors', title: 'BOQ Quantities & Rates', desc: 'Prevent excess billing by tying PO lines and work orders directly to approved BOQ quantities.', tag: 'BOQ Guard' },
    petty: { img: '/img/modules/m4-finance.jpg', mod: '3. Site & Contractors', title: 'Site Petty Cash', desc: 'Record day-to-day site imprest vouchers with bill photos and Owner/Accounts reconciliation.', tag: 'Site Imprest' },

    // 4. Collections & RERA
    demandletters: { img: '/img/modules/m4-finance.jpg', mod: '4. Collections & RERA', title: 'Bulk Demand Letters', desc: 'Generate milestone-linked customer demand runs cleanly across an entire project wing.', tag: 'Bulk Demands' },
    collections: { img: '/img/modules/m4-finance.jpg', mod: '4. Collections & RERA', title: 'Collections, Receipts & TDS', desc: 'Record customer receipts, reconcile Section 194-IA TDS challans, and track overdue stages.', tag: 'Receivables' },
    letters: { img: '/img/modules/m4-finance.jpg', mod: '4. Collections & RERA', title: 'Demand & Allotment Templates', desc: 'Manage custom Word or HTML templates per payment stage for instant PDF/email dispatch.', tag: 'Buyer Letters' },
    rera: { img: '/img/modules/m4-finance.jpg', mod: '4. Collections & RERA', title: 'MahaRERA 70/30 Escrow Ledger', desc: 'Verify 70% designated account deposits, allowable withdrawals, and quarterly CA Form 1–3 filings.', tag: 'RERA Escrow' },
    bank: { img: '/img/modules/m4-finance.jpg', mod: '4. Collections & RERA', title: 'Bank Statement Imports', desc: 'Import CSV statements and auto-match inward customer UTRs against open demand schedules.', tag: 'Reconciliation' },
    tally: { img: '/img/modules/m4-finance.jpg', mod: '4. Collections & RERA', title: 'Tally Accounting Export', desc: 'Export structured Tally XML vouchers for receipts, supplier bills, and contractor payments.', tag: 'Tally Sync' },
    finance: { img: '/img/modules/m4-finance.jpg', mod: '4. Collections & RERA', title: 'Finance Rules & Interest', desc: 'Configure SBI MCLR+2% late interest, cancellation waterfall defaults, and GST periods.', tag: 'Treasury Rules' },
    reports: { img: '/img/modules/m1-land.jpg', mod: '4. Collections & RERA', title: 'MIS Reports & CSV Exports', desc: 'Download cashflow projections, aging buckets, TDS registers, and full Excel reports.', tag: 'Analytics' },

    // 5. Possession & Society
    possession: { img: '/img/modules/m5-possession.jpg', mod: '5. Possession & Society', title: 'Possession & Handover Chain', desc: 'Clear six-point no-dues, send formal notices, schedule buyer key-collection slots, and issue fit-out NOCs.', tag: 'Key Handover' },
    snags: { img: '/img/modules/m5-snags.jpg', mod: '5. Possession & Society', title: 'Snags & 5-Year DLP Helpdesk', desc: 'Pin flat inspection defects on floor plans, route QR resident complaints, and raise contractor back-charges.', tag: 'Defect Inspection' },
    dlp: { img: '/img/modules/m5-snags.jpg', mod: '5. Possession & Society', title: 'Defect Liability Helpdesk', desc: 'Track post-possession repairs within statutory SLA deadlines and recover vendor repair costs.', tag: '5-Year DLP' },
    chs: { img: '/img/modules/m5-possession.jpg', mod: '5. Possession & Society', title: 'Society Vault & Conveyance', desc: 'Manage provisional/registered CHS milestones, managing committee, CA expenses & handover ZIP binder.', tag: 'CHS Conveyance' },

    // People, Library & Admin
    people: { img: '/img/modules/people-team.jpg', mod: 'People & Team', title: 'Staff Directory & Hiring', desc: 'Manage engineering & site staff, open positions, and candidate interview schedules.', tag: 'Team & HR' },
    professionals: { img: '/img/modules/m1-land.jpg', mod: 'Consultants Vault', title: 'Professionals & Retainers', desc: 'Maintain architect, structural engineer, advocate, and CA contracts with expiry reminders.', tag: 'External Advisors' },
    documents: { img: '/img/modules/m1-land.jpg', mod: 'Library', title: 'Project Document Vault', desc: 'Central archive of sanctioned drawings, legal agreements, and Google Drive synced backups.', tag: 'Archive' },
    share: { img: '/img/modules/m5-possession.jpg', mod: 'Client Portal', title: 'Expiring Customer Share Links', desc: 'Monitor and revoke private links shared with flat buyers and society members.', tag: 'Customer Access' },
    users: { img: '/img/modules/people-team.jpg', mod: 'Administration', title: 'Users, Signups & Access', desc: 'Approve OTP-verified team join requests, configure roles, and assign project access.', tag: 'Access Control' },
    branding: { img: '/img/modules/m2-presales.jpg', mod: 'Branding', title: 'Company Identity & Letterheads', desc: 'Customize company logos, colours, and project-specific letterhead signatures.', tag: 'Brand Atelier' },
    settings: { img: '/img/modules/people-team.jpg', mod: 'Administration', title: 'Workspace Settings & Gates', desc: 'Configure approval limits, CC blocks, compliance gates, and default templates.', tag: 'Control Center' },
    audit: { img: '/img/modules/hero.jpg', mod: 'Governance', title: 'Audit Log & Owner Controls', desc: 'Immutable record of approvals, waivers, overrides, and Owner-only deletions.', tag: 'Audit Trail' },
    expiry: { img: '/img/modules/m1-land.jpg', mod: 'Compliance Radar', title: 'Upcoming Expiries', desc: 'Rolling 60-day calendar of NOCs, contractor licences, vendor agreements, and insurances.', tag: 'Compliance' },
    ai: { img: '/img/modules/m3-drawings.jpg', mod: 'Intelligence', title: 'Ask Nirmaan AI', desc: 'Query live receivables, pending site work, and procurement status in plain English.', tag: 'Live Insights' },
    storage: { img: '/img/modules/m3-stores.jpg', mod: 'Cloud Backup', title: 'Google Drive & Export', desc: 'Manage connected cloud backup folders and full database recovery archives.', tag: 'Data Safety' },
  };

  const HOME_THUMBS = {
    '1.': '/img/modules/m1-land.jpg',
    '2.': '/img/modules/m2-presales.jpg',
    '3.': '/img/modules/m3-site.jpg',
    '4.': '/img/modules/m4-finance.jpg',
    '5.': '/img/modules/m5-possession.jpg',
    People: '/img/modules/people-team.jpg',
    Library: '/img/modules/m1-land.jpg',
    Admin: '/img/modules/hero.jpg',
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
        <img src="${esc(meta.img)}" alt="${esc(meta.title)}" loading="lazy">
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
    main.querySelectorAll('.card').forEach((c) => {
      if (c.querySelector('.ls-card-thumb') || c.classList.contains('task-row') || c.id === 'ph-start') return;
      const titleEl = c.querySelector('h2, b');
      if (!titleEl) return;
      const txt = titleEl.textContent || '';
      let src = '';
      if (currentPage === 'projects' || c.classList.contains('proj-card')) {
        src = /redevelopment/i.test(c.textContent) ? '/img/modules/m5-snags.jpg' : '/img/modules/hero.jpg';
      } else {
        const prefix = Object.keys(HOME_THUMBS).find((k) => txt.startsWith(k) || txt.includes(k));
        if (prefix) src = HOME_THUMBS[prefix];
      }
      if (!src) return;
      const img = document.createElement('img');
      img.src = src;
      img.alt = txt.slice(0, 60);
      img.className = 'ls-card-thumb';
      img.loading = 'lazy';
      c.insertBefore(img, c.firstChild);
    });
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
      box.innerHTML = '<img src="/img/modules/hero.jpg" alt="Nirman construction project tower"><div class="ls-login-cap">NIRMAN CONSTRUCTION ERP · MUMBAI</div>';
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
