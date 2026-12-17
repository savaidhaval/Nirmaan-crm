// brandstudio.js — Branding page as a Canva-style editor ("Brand studio").
// Left: a rail of tools (Company, Registrations, Bank, Signature, Colours, Layout, Uploads).
// Middle: the chosen tool's panel. Right: a live A4 letter that changes as you type.
// Same data, same /api/branding save and /api/files/upload pictures as before (pages2.js);
// only the screen is new. Loaded after pages2.js, so it replaces renderBranding.
(function () {
  const TOOLS = [
    ['company', 'Company', 'M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6'],
    ['reg', 'Registrations', 'M9 12l2 2 4-4M7 3h10a2 2 0 012 2v14l-7-3-7 3V5a2 2 0 012-2z'],
    ['bank', 'Bank', 'M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 21h18'],
    ['sign', 'Signature', 'M3 17c3 0 4-8 7-8s1 8 4 8 3-4 7-4M3 21h18'],
    ['colour', 'Colours', 'M12 3a9 9 0 100 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.3-.5-.8-.5-1.2 0-1.1.9-2 2-2h2.3A3.7 3.7 0 0021 11c0-4.4-4-8-9-8z'],
    ['layout', 'Layout', 'M4 4h16v16H4zM4 9h16M9 9v11'],
    ['uploads', 'Uploads', 'M12 16V4m-5 5l5-5 5 5M4 20h16'],
  ];
  // Ready-made colours: deep shades that keep text readable on white (4.5:1 or better).
  const SWATCHES = ['#0F2537', '#1D4ED8', '#0071E3', '#B8501A', '#B42318', '#9D174D', '#6D28D9', '#047857', '#0E7490', '#3F3F46', '#7C4A03', '#1E3A8A'];
  const STYLES = [
    ['generated', 'Simple header', 'Name, details and a colour line. No artwork needed.'],
    ['bands', 'Header + footer', 'Your own header and footer pictures.'],
    ['image', 'Full page', 'A ready-made letterhead picture behind the text.'],
  ];
  let tool = 'company';
  let zoom = 0; // 0 = fit
  const svg = (d, s = 22) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  const val = (id) => { const e = document.getElementById('b-' + id); return e ? e.value : ''; };

  async function render(main) {
    const owner = currentUser.role === 'owner'; const canEdit = owner;
    main.innerHTML = `<div class="cv-editor" id="cv-editor"><div class="cv-top" id="brandbar">Loading…</div><div class="cv-body"><div class="error" hidden id="cv-err"></div></div></div>`;
    let brands = [];
    try { brands = (await api('/api/brands')).data.brands; } catch (e) { main.innerHTML = `<h1>Branding</h1><div class="error">${esc(e.message)}</div>`; return; }
    if (!brands.some((b) => b.id === brandSel)) brandSel = (brands.find((b) => b.is_default) || brands[0] || { id: 1 }).id;
    const cur = brands.find((b) => b.id === brandSel) || {};
    let r;
    try { r = await api(`/api/branding?brand_id=${brandSel}`); } catch (e) { if ($('cv-editor')) main.innerHTML = `<h1>Branding</h1><div class="error">${esc(e.message)}</div>`; return; }
    if (!$('cv-editor')) return; // moved to another screen while loading
    const b = r.data.branding || {};
    const pics = b.pictures || [];
    const dis = canEdit ? '' : ' disabled';
    const f = (id, label, v, type = 'text', help = '') => `<div class="field"><label for="b-${id}">${label}</label><input id="b-${id}" type="${type}" value="${esc(v == null ? '' : v)}"${dis}>${help ? `<p class="help">${help}</p>` : ''}</div>`;
    const slider = (id, label, v, min, max) => `<div class="field cv-slider"><label for="b-${id}">${label} <b id="b-${id}-v">${v} mm</b></label><input id="b-${id}" type="range" min="${min}" max="${max}" step="1" value="${v}"${dis}></div>`;
    const colour = b.colour_primary || '#1d4ed8';

    $('brandbar').innerHTML = `<div class="cv-title"><h1>Brand studio</h1>
        ${brands.length > 1 || owner ? `<select id="brand-sel" aria-label="Brand">${brands.map((x) => `<option value="${x.id}"${x.id === brandSel ? ' selected' : ''}>${esc(x.name)}${x.is_default ? ' (default)' : ''} · ${x.projects} project${x.projects === 1 ? '' : 's'}</option>`).join('')}</select>` : ''}</div>
      <div class="cv-actions">
        ${owner ? `<button class="btn small" id="brand-new">+ New brand</button><button class="btn small" id="brand-rename">Rename</button>${cur.is_default ? '' : '<button class="btn small" id="brand-default">Make default</button><button class="btn small danger" id="brand-del">Remove</button>'}` : ''}
        <a class="btn small" href="/print.html?k=sample&brand=${brandSel}" target="_blank" rel="noopener">Print preview</a>
        ${canEdit ? '<button class="btn btn-primary" id="b-save">Save</button>' : ''}
      </div>`;

    const panels = {
      company: `<h2>Company</h2>${f('legal_name', 'Legal name', b.legal_name)}${f('trade_name', 'Name shown in the app', b.trade_name)}${f('tagline', 'Tagline', b.tagline)}${f('address', 'Address', b.address)}${f('phone', 'Phone', b.phone, 'tel')}${f('email', 'Email', b.email, 'email')}${f('website', 'Website', b.website)}`,
      reg: `<h2>Registrations</h2>${f('gstin', 'GSTIN', b.gstin)}${f('cin_or_llpin', 'CIN / LLPIN', b.cin_or_llpin)}${f('promoter_rera_ref', 'Promoter RERA reference', b.promoter_rera_ref)}
        ${owner ? f('pan', 'PAN' + (b.pan_masked ? ` (saved ${b.pan_masked})` : ''), '', 'text', 'Stored encrypted. Only the Owner can see it. Leave blank to keep.') : ''}`,
      bank: `<h2>Bank</h2><p class="help">Printed on demand letters.</p>${f('bank_account_name', 'Account name', b.bank_account_name)}${f('bank_name', 'Bank', b.bank_name)}${f('bank_branch', 'Branch', b.bank_branch)}${f('bank_ifsc', 'IFSC', b.bank_ifsc)}
        ${owner ? f('bank_account', 'Account number' + (b.bank_account_masked ? ` (saved ${b.bank_account_masked})` : ''), '', 'text', 'Stored encrypted; never printed. Leave blank to keep.') : ''}`,
      sign: `<h2>Signature & footer</h2>${f('signatory_name', 'Signatory name', b.signatory_name)}${f('signatory_title', 'Title', b.signatory_title)}${f('footer_text', 'Footer line on letters', b.footer_text)}${f('wa_intro_text', 'WhatsApp intro text', b.wa_intro_text)}`,
      colour: `<h2>Colours</h2><p class="help">Tap a colour. It is used for the letter heading and line.</p>
        <div class="cv-swatches">${SWATCHES.map((c) => `<button type="button" class="cv-sw${c.toLowerCase() === colour.toLowerCase() ? ' on' : ''}" data-sw="${c}" style="background:${c}" aria-label="Colour ${c}"${dis}></button>`).join('')}</div>
        <div class="field"><label for="b-colour_primary">Your own colour</label><input id="b-colour_primary" type="color" value="${esc(colour)}"${dis}><p class="help" id="b-contrast"></p></div>`,
      layout: `<h2>Layout</h2><input type="hidden" id="b-letterhead_mode" value="${esc(b.letterhead_mode || 'generated')}">
        <div class="cv-styles">${STYLES.map(([k, l, h]) => `<button type="button" class="cv-style${(b.letterhead_mode || 'generated') === k ? ' on' : ''}" data-style="${k}"${dis}><span class="cv-mini cv-mini-${k}"><i></i><i></i><i></i></span><b>${l}</b><small>${h}</small></button>`).join('')}</div>
        ${slider('margin_top_mm', 'Top space', b.margin_top_mm || 45, 10, 90)}${slider('margin_bottom_mm', 'Bottom space', b.margin_bottom_mm || 30, 10, 70)}${slider('margin_side_mm', 'Side space', b.margin_side_mm || 20, 10, 40)}`,
      uploads: `<h2>Uploads</h2><p class="help">PNG, JPG or SVG. Signature and stamp are only ever shown to signed-in staff.</p>
        <div class="cv-uploads">${PICS.map(([k, l, h]) => `<div class="cv-up">${pics.includes(k) ? `<img src="/api/print/asset/${k}?brand=${brandSel}&t=${Date.now()}" alt="${esc(l)}" loading="lazy">` : `<span class="cv-up-empty">${svg('M12 16V4m-5 5l5-5 5 5M4 20h16', 26)}</span>`}
          <div><b>${l}</b>${pics.includes(k) ? ' ' + chip('Uploaded', 'good') : ''}<p class="muted">${h}</p>${canEdit ? `<label class="btn small">${pics.includes(k) ? 'Replace' : 'Choose'}<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" data-pic="${k}" hidden></label>` : ''}</div></div>`).join('')}</div>`,
    };

    $('cv-editor').querySelector('.cv-body').innerHTML = `
      <nav class="cv-rail" aria-label="Brand tools">${TOOLS.map(([k, l, d]) => `<button type="button" class="cv-tool${k === tool ? ' on' : ''}" data-tool="${k}" aria-pressed="${k === tool}">${svg(d)}<span>${l}</span></button>`).join('')}</nav>
      <section class="cv-panel">${Object.entries(panels).map(([k, h]) => `<div class="cv-pane" data-pane="${k}"${k === tool ? '' : ' hidden'}>${h}</div>`).join('')}</section>
      <section class="cv-stage" aria-label="Live letter preview">
        <div class="cv-zoom"><button type="button" class="btn small" data-zoom="-1" aria-label="Zoom out">−</button><button type="button" class="btn small" data-zoom="0">Fit</button><button type="button" class="btn small" data-zoom="1" aria-label="Zoom in">+</button></div>
        <div class="cv-scroll"><div class="cv-page-wrap"><div class="cv-page" id="cv-page"></div></div></div>
      </section>`;

    const paint = () => paintPage(b, pics);
    const ed = $('cv-editor');
    ed.querySelectorAll('[data-tool]').forEach((t) => { t.onclick = () => {
      tool = t.dataset.tool;
      ed.querySelectorAll('[data-tool]').forEach((x) => { x.classList.toggle('on', x === t); x.setAttribute('aria-pressed', x === t); });
      ed.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== tool; });
    }; });
    ed.querySelectorAll('.cv-panel input').forEach((i) => { i.addEventListener('input', paint); });
    ed.querySelectorAll('.cv-slider input').forEach((i) => { i.addEventListener('input', () => { $(i.id + '-v').textContent = i.value + ' mm'; }); });
    ed.querySelectorAll('[data-sw]').forEach((s) => { s.onclick = () => { $('b-colour_primary').value = s.dataset.sw; showContrast(); paint(); }; });
    ed.querySelectorAll('[data-style]').forEach((s) => { s.onclick = () => {
      $('b-letterhead_mode').value = s.dataset.style;
      ed.querySelectorAll('[data-style]').forEach((x) => x.classList.toggle('on', x === s)); paint();
    }; });
    ed.querySelectorAll('[data-zoom]').forEach((z) => { z.onclick = () => {
      const d = Number(z.dataset.zoom); zoom = d === 0 ? 0 : Math.min(2, Math.max(0.4, (zoom || fitScale()) + d * 0.15)); fit();
    }; });
    const showContrast = () => {
      const c = contrastOnWhite($('b-colour_primary').value);
      $('b-contrast').textContent = c < 4.5 ? `Contrast against white is ${c.toFixed(1)}:1, below 4.5:1, so small text may be hard to read. Pick a darker shade.` : `Contrast ${c.toFixed(1)}:1, easy to read.`;
      ed.querySelectorAll('[data-sw]').forEach((x) => x.classList.toggle('on', x.dataset.sw.toLowerCase() === $('b-colour_primary').value.toLowerCase()));
    };
    $('b-colour_primary').addEventListener('input', showContrast); showContrast();
    paint(); fit();
    if (!window.__cvResize) { window.__cvResize = true; window.addEventListener('resize', () => { if ($('cv-page')) fit(); }); }

    if ($('brand-sel')) $('brand-sel').onchange = () => { brandSel = Number($('brand-sel').value); render(main); };
    if (owner) {
      $('brand-new').onclick = async () => { const v = await openForm({ title: 'New brand', intro: 'A brand has its own company details, bank, signature, stamp and letterhead. Assign projects to it under Projects → Change brand.', fields: [{ name: 'name', label: 'Brand name', required: true }] }); if (v) { const x = await act(api('/api/brands', { method: 'POST', body: v }), 'Brand added'); if (x) { brandSel = x.data.id; brandsLoaded = false; render(main); } } };
      $('brand-rename').onclick = async () => { const v = await openForm({ title: 'Rename brand', fields: [{ name: 'name', label: 'Brand name', value: cur.name, required: true }] }); if (v && await act(api(`/api/brands/${brandSel}`, { method: 'PUT', body: v }), 'Renamed')) { brandsLoaded = false; render(main); } };
      if ($('brand-default')) $('brand-default').onclick = async () => { if (await act(api(`/api/brands/${brandSel}`, { method: 'PUT', body: { is_default: true } }), 'Default brand changed')) { brandChrome = null; await loadBrandChrome(); paintChrome(); render(main); } };
      if ($('brand-del')) $('brand-del').onclick = async () => { if (confirm(`Remove brand “${cur.name}”?`) && await act(api(`/api/brands/${brandSel}`, { method: 'DELETE' }), 'Removed')) { brandSel = 0; brandsLoaded = false; render(main); } };
    }
    if (canEdit) {
      $('b-save').onclick = async () => {
        const body = { brand_id: brandSel };
        for (const k of ['legal_name', 'trade_name', 'tagline', 'address', 'phone', 'email', 'website', 'gstin', 'cin_or_llpin', 'promoter_rera_ref', 'pan', 'bank_account_name', 'bank_name', 'bank_branch', 'bank_ifsc', 'bank_account', 'signatory_name', 'signatory_title', 'footer_text', 'wa_intro_text', 'colour_primary', 'letterhead_mode', 'margin_top_mm', 'margin_bottom_mm', 'margin_side_mm']) { const e = $('b-' + k); if (e) body[k] = e.value; }
        if (await act(api('/api/branding', { method: 'POST', body }), 'Saved')) { brandChrome = null; await loadBrandChrome(); paintChrome(); render($('app-main')); }
      };
      ed.querySelectorAll('[data-pic]').forEach((inp) => {
        inp.onchange = async () => {
          let file = inp.files[0]; if (!file) return;
          try {
            if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)) file = new File([await svgToPng(file)], file.name.replace(/\.svg$/i, '.png'), { type: 'image/png' });
            else file = await compressFile(file, 1800, 0.9);
            if (file.size > 1400000) { toast('That picture is too big (max about 1.4 MB). Use a smaller one.', 5000); return; }
            const fd = new FormData(); fd.append('file', file, file.name || inp.dataset.pic + '.png'); fd.append('title', inp.dataset.pic); fd.append('series_key', `brand:${brandSel}:${inp.dataset.pic}`); fd.append('category', 'brand');
            if (await act(api('/api/files/upload', { method: 'POST', body: fd }), 'Picture saved')) { brandChrome = null; render($('app-main')); }
          } catch (e) { toast(e.message, 5000); }
        };
      });
    }
  }

  // The live A4 letter, drawn from what is typed right now (not yet saved). 1 mm = 1 unit of --mm.
  function paintPage(b, pics) {
    const page = $('cv-page'); if (!page) return;
    const has = (k) => pics.includes(k);
    const src = (k) => `/api/print/asset/${k}?brand=${brandSel}`;
    const col = /^#[0-9a-fA-F]{6}$/.test(val('colour_primary')) ? val('colour_primary') : '#1d4ed8';
    const mode = val('letterhead_mode') || 'generated';
    const top = Number(val('margin_top_mm')) || 45, bottom = Number(val('margin_bottom_mm')) || 30, side = Number(val('margin_side_mm')) || 20;
    const name = val('trade_name') || val('legal_name') || 'Your company name';
    const meta = [val('legal_name'), val('address'), val('phone'), val('email'), val('gstin') && 'GSTIN ' + val('gstin'), val('promoter_rera_ref') && 'RERA ' + val('promoter_rera_ref')].filter(Boolean).map(esc).join(' · ');
    let head = '', foot = '', bg = '';
    if (mode === 'image') {
      bg = has('letterhead') ? `<img class="cv-bg" src="${src('letterhead')}" alt="">` : '<div class="cv-ph cv-ph-full">Upload a full-page letterhead in Uploads</div>';
    } else if (mode === 'bands') {
      head = has('header') ? `<img class="cv-band" src="${src('header')}" alt="">` : '<div class="cv-ph cv-ph-band">Header picture</div>';
      foot = has('footer') ? `<img class="cv-band cv-band-foot" src="${src('footer')}" alt="">` : (val('footer_text') ? `<div class="cv-foot">${esc(val('footer_text'))}</div>` : '<div class="cv-ph cv-ph-band cv-band-foot">Footer picture</div>');
    } else {
      head = `<div class="cv-lh" style="border-bottom-color:${col};margin:0 calc(${side} * var(--mm)) 0">${has('logo') ? `<img src="${src('logo')}" alt="">` : ''}<div class="cv-name" style="color:${col}">${esc(name)}</div>${val('tagline') ? `<div class="cv-tag">${esc(val('tagline'))}</div>` : ''}<div class="cv-meta">${meta}</div></div>`;
      foot = val('footer_text') ? `<div class="cv-foot" style="border-top-color:${col}">${esc(val('footer_text'))}</div>` : '';
    }
    const padTop = mode === 'generated' ? 8 : (mode === 'bands' ? 8 : top);
    page.style.setProperty('--side', side);
    page.innerHTML = `${bg}<div class="cv-head" style="${mode === 'generated' ? 'padding-top:calc(14 * var(--mm))' : ''}">${head}</div>
      <div class="cv-text" style="padding:calc(${padTop} * var(--mm)) calc(${side} * var(--mm)) calc(${bottom} * var(--mm))">
        <p class="cv-date">${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
        <p class="cv-subj" style="color:${col}">Sample letter</p>
        <p>Dear Sir / Madam,</p>
        <p>This is how your letters, demand notes and receipts will look. Change anything on the left and this page updates at once. Nothing is saved until you press Save.</p>
        <p>Check that the text stays clear of your logo, header and footer artwork when printed on A4.</p>
        <div class="cv-signoff"><p>Yours faithfully,</p>
          <div class="cv-marks">${has('signature') ? `<img src="${src('signature')}" alt="Signature">` : '<span class="cv-ph cv-ph-mark">Signature</span>'}${has('stamp') ? `<img src="${src('stamp')}" alt="Stamp">` : ''}</div>
          <b>${esc(val('signatory_name') || 'Signatory name')}</b><br><span>${esc(val('signatory_title') || 'Title')}${val('legal_name') ? ', ' + esc(val('legal_name')) : ''}</span></div>
      </div>${foot ? `<div class="cv-footer" style="padding:0 calc(${side} * var(--mm))">${foot}</div>` : ''}`;
  }

  function fitScale() {
    const sc = document.querySelector('.cv-scroll'); if (!sc) return 1;
    return Math.max(0.3, Math.min(1.2, (sc.clientWidth - 32) / 794));
  }
  // The page is drawn at A4 size (794 x 1123 px at 96 dpi) and scaled to fit the stage.
  function fit() {
    const page = $('cv-page'); const wrap = page && page.parentElement; if (!page) return;
    const s = zoom || fitScale();
    page.style.transform = `scale(${s})`;
    wrap.style.width = (794 * s) + 'px'; wrap.style.height = (1123 * s) + 'px';
  }

  renderBranding = PAGES.branding = render; // eslint-disable-line no-global-assign
})();
