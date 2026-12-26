// pages45.js — Owner-only Delete UI controls across all modules. Loaded after pages44.js.

(function () {
  const isOwner = () => typeof currentUser !== 'undefined' && currentUser && currentUser.role === 'owner';

  function delBtn(label, url, msg, onDone) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn small';
    b.dataset.ownerDel = url;
    b.style.color = 'var(--danger)';
    b.textContent = label || 'Delete';
    b.onclick = async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!confirm(msg)) return;
      const r = await act(api(url, { method: 'DELETE' }), 'Deleted');
      if (r && onDone) onDone(r);
    };
    return b;
  }

  function rowBtns(card) {
    let rb = card.querySelector('.row-btns');
    if (!rb) {
      rb = document.createElement('div');
      rb.className = 'row-btns';
      card.appendChild(rb);
    }
    return rb;
  }

  function addModalDel(ov, label, url, msg, onDone) {
    const acts = ov && ov.querySelector('.modal-actions');
    if (!acts || acts.querySelector('[data-owner-del]')) return;
    acts.insertBefore(delBtn(label, url, msg, () => { ov.remove(); if (onDone) onDone(); }), acts.firstChild);
  }

  // ---------- Projects ----------
  if (typeof loadProjects === 'function') {
    const _lp = loadProjects;
    loadProjects = async function () {
      await _lp.apply(this, arguments);
      if (!isOwner()) return;
      const list = $('projects-list'); if (!list) return;
      list.querySelectorAll('.card').forEach((c) => {
        if (c.querySelector('[data-owner-del]')) return;
        const b = c.querySelector('[data-arch],[data-tpl],[data-rest]');
        if (!b) return;
        const pid = b.dataset.arch || b.dataset.tpl || b.dataset.rest;
        const name = (c.querySelector('h2, b') || {}).textContent || 'this project';
        const btn = delBtn('Delete', `/api/projects/${pid}`, `Permanently delete project “${name}”? Projects with bookings, POs or work orders are blocked.`, () => {
          projectCache = null; if (typeof brandsLoaded !== 'undefined') brandsLoaded = false;
          renderProjects($('app-main'));
        });
        const rb = c.querySelector('.row-btns');
        if (rb) rb.appendChild(btn); else c.querySelector('.row')?.appendChild(btn);
      });
    };
  }

  // ---------- Documents & Brochures ----------
  if (typeof loadDocuments === 'function') {
    const _ld = loadDocuments;
    loadDocuments = function () {
      const el = $('docs-list');
      if (isOwner() && el) {
        const obs = new MutationObserver(async () => {
          obs.disconnect();
          try {
            const docs = (await api('/api/documents')).data.documents;
            [...el.querySelectorAll('.card')].forEach((c, i) => {
              const d = docs[i]; if (!d || c.querySelector('[data-owner-del]')) return;
              rowBtns(c).appendChild(delBtn('Delete', `/api/documents/${d.id}`, `Delete document “${d.title}”?`, () => loadDocuments()));
            });
          } catch (e) { /* ignore */ }
        });
        obs.observe(el, { childList: true });
      }
      return _ld.apply(this, arguments);
    };
  }

  if (typeof loadBrochures === 'function') {
    const _lb = loadBrochures;
    loadBrochures = async function () {
      await _lb.apply(this, arguments);
      if (!isOwner()) return;
      const el = $('brochures-list'); if (!el) return;
      try {
        const items = (await api('/api/brochures')).data.items;
        [...el.querySelectorAll('.card')].forEach((c, i) => {
          const b = items[i]; if (!b || c.querySelector('[data-owner-del]')) return;
          rowBtns(c).appendChild(delBtn('Delete', `/api/documents/${b.id}`, `Delete brochure “${b.title}”?`, () => loadBrochures()));
        });
      } catch (e) { /* ignore */ }
    };
  }

  // ---------- Module 1: BD, Feasibility, Approvals, Redevelopment ----------
  if (typeof bdDetail === 'function') {
    const _bd = bdDetail;
    bdDetail = async function (id) {
      await _bd.apply(this, arguments);
      if (!isOwner()) return;
      const main = $('app-main'); if (!main) return;
      const back = main.querySelector('#bd-back'); if (!back || main.querySelector('[data-owner-del]')) return;
      if (main.querySelector('#bd-open-project')) return; // converted deals keep project linkage
      const name = (main.querySelector('h1, h2') || {}).textContent || 'this opportunity';
      const btn = delBtn('Delete opportunity', `/api/bd/opportunities/${id}`, `Delete opportunity “${name}”?`, () => renderBd(main));
      btn.style.marginLeft = '8px';
      back.after(btn);
    };
  }

  if (typeof loadFeasibility === 'function') {
    const _lf = loadFeasibility;
    loadFeasibility = async function (pid) {
      await _lf.apply(this, arguments);
      if (!isOwner()) return;
      const body = $('fea-body'); if (!body) return;
      try {
        const list = (await api(`/api/feasibility?project_id=${pid}`)).data.versions;
        [...body.querySelectorAll('.card.fea-ver')].forEach((c, i) => {
          const v = list[i]; if (!v || c.querySelector('[data-owner-del]')) return;
          rowBtns(c).appendChild(delBtn('Delete version', `/api/feasibility/${v.id}`, `Delete feasibility version ${v.version}?`, () => loadFeasibility(pid)));
        });
      } catch (e) { /* ignore */ }
    };
  }

  if (typeof approvalDetail === 'function') {
    const _ad = approvalDetail;
    approvalDetail = async function (id) {
      await _ad.apply(this, arguments);
      if (!isOwner()) return;
      const ov = [...document.querySelectorAll('.modal-overlay')].pop();
      addModalDel(ov, 'Delete', `/api/approvals/${id}`, 'Delete this approval item?', () => loadApprovals());
    };
  }

  if (typeof rdList === 'function') {
    const _rdl = rdList;
    rdList = async function () {
      await _rdl.apply(this, arguments);
      if (!isOwner()) return;
      const body = $('rd-body'); if (!body) return;
      body.querySelectorAll('.card[data-soc]').forEach((c) => {
        if (c.querySelector('[data-owner-del]')) return;
        const sid = c.dataset.soc;
        const name = (c.querySelector('h3') || {}).textContent || 'this society';
        rowBtns(c).appendChild(delBtn('Delete society', `/api/redev/societies/${sid}`, `Delete society “${name}”? Societies with members or meetings are blocked.`, () => rdList()));
      });
    };
  }

  if (typeof rdMeetings === 'function') {
    const _rdm = rdMeetings;
    rdMeetings = async function (pane) {
      await _rdm.apply(this, arguments);
      if (!isOwner() || !pane) return;
      try {
        const list = (await api(`/api/redev/societies/${RD.soc}/meetings`)).data.meetings;
        [...pane.querySelectorAll('.card')].forEach((c, i) => {
          const m = list[i]; if (!m || c.querySelector('[data-owner-del]')) return;
          rowBtns(c).appendChild(delBtn('Delete meeting', `/api/redev/meetings/${m.id}`, `Delete meeting from ${m.held_on || ''}?`, () => rdMeetings(pane)));
        });
      } catch (e) { /* ignore */ }
    };
  }

  // ---------- Module 2: Sales (Leads, Visits, Flats, Partners) ----------
  if (typeof leadDetail === 'function') {
    const _ldtl = leadDetail;
    leadDetail = async function (id) {
      await _ldtl.apply(this, arguments);
      if (!isOwner()) return;
      const ov = [...document.querySelectorAll('.modal-overlay')].pop(); if (!ov) return;
      ov.querySelectorAll('[data-vs="cancelled"][data-id]').forEach((b) => {
        const rb = b.closest('.row-btns'); if (!rb || rb.querySelector('[data-owner-del]')) return;
        rb.appendChild(delBtn('Delete visit', `/api/sales/visits/${b.dataset.id}`, 'Delete this site visit record?', () => { ov.remove(); leadDetail(id); }));
      });
      addModalDel(ov, 'Delete lead', `/api/sales/leads/${id}`, 'Delete this lead? Leads with bookings are blocked.', () => { if ($('sales-list')) loadSales(); });
    };
  }

  if (typeof loadSales === 'function') {
    const _ls = loadSales;
    loadSales = async function () {
      await _ls.apply(this, arguments);
      if (!isOwner()) return;
      const el = $('sales-list'); if (!el) return;
      el.querySelectorAll('[data-book]').forEach((b) => {
        const c = b.closest('.card'); if (!c || c.querySelector('[data-owner-del]')) return;
        rowBtns(c).appendChild(delBtn('Delete flat', `/api/sales/inventory/${b.dataset.book}`, 'Delete this available flat from inventory?', () => loadSales()));
      });
    };
  }

  if (typeof decorateSales === 'function') {
    const _ds = decorateSales;
    decorateSales = async function (el) {
      await _ds.apply(this, arguments);
      if (!isOwner() || !el) return;
      el.querySelectorAll('[data-kyc]').forEach((b) => {
        const c = b.closest('.card'); if (!c || c.querySelector('[data-owner-del]')) return;
        rowBtns(c).appendChild(delBtn('Delete', `/api/sales/partners/${b.dataset.kyc}`, 'Delete this channel partner? Partners with bookings or leads are blocked.', () => loadSales()));
      });
    };
  }

  if (typeof unitDetail === 'function') {
    const _ud = unitDetail;
    unitDetail = async function (u) {
      await _ud.apply(this, arguments);
      if (!isOwner() || !u) return;
      const ov = [...document.querySelectorAll('.modal-overlay')].pop();
      if (u.state === 'available') addModalDel(ov, 'Delete flat', `/api/sales/inventory/${u.id}`, `Delete flat ${u.wing ? u.wing + '-' : ''}${u.unit_no}?`, () => loadStacking());
    };
  }

  // ---------- Module 3: Drawings, Site, Quality, Stores, Procurement, Contractors ----------
  if (typeof drawingDetail === 'function') {
    const _dd = drawingDetail;
    drawingDetail = async function (d) {
      await _dd.apply(this, arguments);
      if (!isOwner() || !d) return;
      const ov = [...document.querySelectorAll('.modal-overlay')].pop();
      addModalDel(ov, 'Delete drawing', `/api/drawings/${d.id}`, `Delete drawing ${d.code}? Drawings used in work orders or pours are blocked.`, () => loadDrawings());
    };
  }

  if (typeof loadSite === 'function') {
    const _lsite = loadSite;
    loadSite = async function () {
      await _lsite.apply(this, arguments);
      if (!isOwner()) return;
      const el = $('site-list'); if (!el) return;
      el.querySelectorAll('[data-ph^="site_dprs:"]').forEach((b) => {
        const c = b.closest('.card'); if (!c || c.querySelector('[data-owner-del]')) return;
        const id = b.dataset.ph.split(':')[1];
        rowBtns(c).appendChild(delBtn('Delete', `/api/site/dprs/${id}`, 'Delete this daily site report?', () => loadSite()));
      });
      el.querySelectorAll('[data-ph^="site_snags:"]').forEach((b) => {
        const c = b.closest('.card'); if (!c || c.querySelector('[data-owner-del]')) return;
        const id = b.dataset.ph.split(':')[1];
        rowBtns(c).appendChild(delBtn('Delete', `/api/site/snags/${id}`, 'Delete this snag?', () => loadSite()));
      });
      try {
        const ms = (await api('/api/site/milestones')).data.milestones;
        const h3 = [...el.querySelectorAll('h3')].find((h) => h.textContent.includes('Milestone'));
        if (h3) {
          let cur = h3.nextElementSibling, idx = 0;
          while (cur && cur.tagName !== 'H3') {
            if (cur.classList.contains('card') && ms[idx]) {
              const m = ms[idx];
              if (m.status !== 'done' && !cur.querySelector('[data-owner-del]')) {
                rowBtns(cur).appendChild(delBtn('Delete', `/api/site/milestones/${m.id}`, `Delete milestone “${m.name}”?`, () => loadSite()));
              }
              idx++;
            }
            cur = cur.nextElementSibling;
          }
        }
      } catch (e) { /* ignore */ }
    };
  }

  if (typeof renderSnags === 'function') {
    const _rsn = renderSnags;
    renderSnags = async function (main) {
      await _rsn.apply(this, arguments);
      if (!isOwner() || !main) return;
      main.querySelectorAll('[data-ph^="site_snags:"]').forEach((b) => {
        const c = b.closest('.card'); if (!c || c.querySelector('[data-owner-del]')) return;
        const id = b.dataset.ph.split(':')[1];
        rowBtns(c).appendChild(delBtn('Delete', `/api/site/snags/${id}`, 'Delete this snag?', () => renderSnags(main)));
      });
    };
    if (typeof PAGES !== 'undefined' && PAGES.snags) PAGES.snags = (m) => renderSnags(m);
  }

  if (typeof qaPours === 'function') {
    const _qp = qaPours;
    qaPours = async function (el) {
      await _qp.apply(this, arguments);
      if (!isOwner() || !el) return;
      try {
        const list = (await api(`/api/qa/pours?project_id=${QA.pid}`)).data.pours;
        [...el.querySelectorAll('.card')].forEach((c, i) => {
          const p = list[i]; if (!p || p.status === 'poured' || c.querySelector('[data-owner-del]')) return;
          rowBtns(c).appendChild(delBtn('Delete', `/api/qa/pours/${p.id}`, `Delete pour card (${p.element} ${p.grade})?`, () => qaLoad()));
        });
      } catch (e) { /* ignore */ }
    };
  }

  if (typeof qaNcrs === 'function') {
    const _qn = qaNcrs;
    qaNcrs = async function (el) {
      await _qn.apply(this, arguments);
      if (!isOwner() || !el) return;
      try {
        const rows = (await api(`/api/qa/ncrs?project_id=${QA.pid}`)).data.ncrs;
        [...el.querySelectorAll('.card')].forEach((c, i) => {
          const n = rows[i]; if (!n || n.cube_id || c.querySelector('[data-owner-del]')) return;
          rowBtns(c).appendChild(delBtn('Delete', `/api/qa/ncrs/${n.id}`, `Delete NCR “${n.title}”?`, () => qaLoad()));
        });
      } catch (e) { /* ignore */ }
    };
  }

  if (typeof loadStores === 'function') {
    const _lstk = loadStores;
    loadStores = async function (pid) {
      await _lstk.apply(this, arguments);
      if (!isOwner()) return;
      const body = $('stk-body'); if (!body) return;
      body.querySelectorAll('[data-reorder]').forEach((b) => {
        const c = b.closest('.card'); if (!c || c.querySelector('[data-owner-del]')) return;
        rowBtns(c).appendChild(delBtn('Delete item', `/api/stores/items/${b.dataset.reorder}`, `Delete store item “${b.dataset.name}”? Items with stock or movements are blocked.`, () => loadStores(pid)));
      });
    };
  }

  if (typeof loadProcurement === 'function') {
    const _lpr = loadProcurement;
    loadProcurement = async function () {
      await _lpr.apply(this, arguments);
      if (!isOwner()) return;
      const el = $('procurement-list'); if (!el) return;
      el.querySelectorAll('[data-ind-view]').forEach((b) => {
        const rb = b.closest('.row-btns'); if (!rb || rb.querySelector('[data-owner-del]')) return;
        rb.appendChild(delBtn('Delete', `/api/procurement/indents/${b.dataset.indView}`, 'Delete this indent? Indents converted to RFQs are blocked.', () => loadProcurement()));
      });
      el.querySelectorAll('[data-po="submit"][data-id]').forEach((b) => {
        const rb = b.closest('.row-btns'); if (!rb || rb.querySelector('[data-owner-del]')) return;
        rb.appendChild(delBtn('Delete draft', `/api/procurement/pos/${b.dataset.id}`, 'Delete this draft purchase order?', () => loadProcurement()));
      });
      el.querySelectorAll('.card[data-rfq]').forEach((c) => {
        if (c.querySelector('[data-owner-del]')) return;
        rowBtns(c).appendChild(delBtn('Delete', `/api/procurement/rfqs/${c.dataset.rfq}`, 'Delete this RFQ? RFQs with quotes or POs are blocked.', () => loadProcurement()));
      });
      el.querySelectorAll('.card[data-vendor-led]').forEach((c) => {
        if (c.querySelector('[data-owner-del]')) return;
        rowBtns(c).appendChild(delBtn('Delete', `/api/procurement/vendors/${c.dataset.vendorLed}`, 'Delete this vendor? Vendors with POs, quotes or bills are blocked.', () => loadProcurement()));
      });
    };
  }

  if (typeof rfqDetail === 'function') {
    const _rfq = rfqDetail;
    rfqDetail = async function (id) {
      await _rfq.apply(this, arguments);
      if (!isOwner()) return;
      const ov = [...document.querySelectorAll('.modal-overlay')].pop();
      addModalDel(ov, 'Delete RFQ', `/api/procurement/rfqs/${id}`, 'Delete this RFQ?', () => loadProcurement());
    };
  }

  if (typeof vendorLedger === 'function') {
    const _vl = vendorLedger;
    vendorLedger = async function (id) {
      await _vl.apply(this, arguments);
      if (!isOwner()) return;
      const ov = [...document.querySelectorAll('.modal-overlay')].pop();
      addModalDel(ov, 'Delete vendor', `/api/procurement/vendors/${id}`, 'Delete this vendor?', () => loadProcurement());
    };
  }

  if (typeof loadContractors === 'function') {
    const _lcon = loadContractors;
    loadContractors = async function () {
      await _lcon.apply(this, arguments);
      if (!isOwner()) return;
      const el = $('con-list'); if (!el) return;
      el.querySelectorAll('.card[data-wo]').forEach((c) => {
        if (c.querySelector('[data-owner-del]') || !/\bdraft\b/i.test(c.textContent)) return;
        rowBtns(c).appendChild(delBtn('Delete draft', `/api/contractors/work-orders/${c.dataset.wo}`, 'Delete this draft work order?', () => loadContractors()));
      });
      el.querySelectorAll('.card[data-con]').forEach((c) => {
        if (c.querySelector('[data-owner-del]')) return;
        rowBtns(c).appendChild(delBtn('Delete', `/api/contractors/contractors/${c.dataset.con}`, 'Delete this contractor? Contractors with work orders or tickets are blocked.', () => loadContractors()));
      });
    };
  }

  if (typeof woDetail === 'function') {
    const _wo = woDetail;
    woDetail = async function (id) {
      await _wo.apply(this, arguments);
      if (!isOwner()) return;
      const ov = [...document.querySelectorAll('.modal-overlay')].pop();
      if (ov && ov.querySelector('#wo-submit')) {
        addModalDel(ov, 'Delete draft', `/api/contractors/work-orders/${id}`, 'Delete this draft work order?', () => loadContractors());
      }
    };
  }

  if (typeof contractorLedger === 'function') {
    const _cl = contractorLedger;
    contractorLedger = async function (id) {
      await _cl.apply(this, arguments);
      if (!isOwner()) return;
      const ov = [...document.querySelectorAll('.modal-overlay')].pop();
      addModalDel(ov, 'Delete contractor', `/api/contractors/contractors/${id}`, 'Delete this contractor?', () => loadContractors());
    };
  }

  // ---------- Module 5: DLP Tickets ----------
  if (typeof renderDlp === 'function') {
    const _rdlp = renderDlp;
    renderDlp = async function (main) {
      await _rdlp.apply(this, arguments);
      if (!isOwner() || !main) return;
      try {
        const pid = scopeProject || '';
        const all = (await api('/api/dlp/tickets' + (pid ? '?project_id=' + pid : ''))).data.tickets;
        const live = (t) => ['open', 'assigned'].includes(t.status);
        const list = all.filter((t) => DLP_TAB === 'all' || (DLP_TAB === 'open' ? live(t) : DLP_TAB === 'fixed' ? t.status === 'fixed' : ['verified', 'rejected'].includes(t.status)));
        if (!list.length) return;
        const cards = [...main.querySelectorAll('.card')].slice(0, list.length);
        cards.forEach((c, i) => {
          const t = list[i]; if (!t || t.backcharge_status || t.debit_no || c.querySelector('[data-owner-del]')) return;
          rowBtns(c).appendChild(delBtn('Delete', `/api/dlp/tickets/${t.id}`, `Delete defect ticket “${t.title}”?`, () => renderDlp(main)));
        });
      } catch (e) { /* ignore */ }
    };
    if (typeof PAGES !== 'undefined' && PAGES.dlp) PAGES.dlp = (m) => renderDlp(m);
  }

  // ---------- Professionals & People ----------
  if (typeof loadProfessionals === 'function') {
    const _lpf = loadProfessionals;
    loadProfessionals = async function () {
      await _lpf.apply(this, arguments);
      if (!isOwner()) return;
      const box = $('pf-list'); if (!box) return;
      box.querySelectorAll('[data-pdocs]').forEach((b) => {
        const c = b.closest('.card'); if (!c || c.querySelector('[data-owner-del]')) return;
        rowBtns(c).appendChild(delBtn('Delete', `/api/professionals/${b.dataset.pdocs}`, 'Delete this professional? Professionals with party documents are blocked.', () => loadProfessionals()));
      });
    };
  }

  if (typeof loadPositions === 'function') {
    const _lpos = loadPositions;
    loadPositions = async function () {
      await _lpos.apply(this, arguments);
      if (!isOwner()) return;
      const el = $('people-list'); if (!el) return;
      el.querySelectorAll('.card[data-pos]').forEach((c) => {
        if (c.querySelector('[data-owner-del]')) return;
        rowBtns(c).appendChild(delBtn('Delete', `/api/people/hiring/${c.dataset.pos}`, 'Delete this open position? Positions with candidates are blocked.', () => loadPositions()));
      });
    };
  }

  if (typeof candidatesModal === 'function') {
    const _cm = candidatesModal;
    candidatesModal = async function (pos) {
      await _cm.apply(this, arguments);
      if (!isOwner() || !pos) return;
      const ov = [...document.querySelectorAll('.modal-overlay')].pop(); if (!ov) return;
      ov.querySelectorAll('[data-cs]').forEach((sel) => {
        const c = sel.closest('.card'); if (!c || c.querySelector('[data-owner-del]') || sel.value === 'hired') return;
        rowBtns(c).appendChild(delBtn('Delete', `/api/people/candidates/${sel.dataset.cs}`, 'Delete this candidate?', () => { ov.remove(); candidatesModal(pos); loadPositions(); }));
      });
      addModalDel(ov, 'Delete position', `/api/people/hiring/${pos.id}`, `Delete position “${pos.position}”?`, () => loadPositions());
    };
  }
})();
