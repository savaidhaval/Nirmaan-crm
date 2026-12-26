// pages44.js — Team self-signup (email + mobile verification), Owner pending-signups UI, and post-approval project chooser.
// Loaded last after pages43.js.

(function () {
  const escHtml44 = (v) => esc(v);

  // ---------- Login screen: add "Sign up" button and support #signup / #choose-project hashes ----------
  const _renderLogin44 = renderLogin;
  renderLogin = function () {
    if (location.hash === '#signup') {
      renderSignup();
      return;
    }
    _renderLogin44();
    const card = document.querySelector('#app-main .login-card');
    if (!card) return;
    if (location.hash === '#choose-project') {
      const h1 = card.querySelector('h1');
      if (h1) {
        h1.insertAdjacentHTML('afterend', '<div class="card" style="background:var(--brand-soft);margin-bottom:14px"><b>Account approved!</b><p class="muted">Sign in below with your email and password to choose your project.</p></div>');
      }
    }
    const help = card.querySelector('p.help');
    const wrap = document.createElement('div');
    wrap.style.marginTop = '12px';
    wrap.innerHTML = '<button type="button" class="btn btn-full" id="go-signup">New to the team? Sign up</button>';
    if (help) card.insertBefore(wrap, help);
    else card.appendChild(wrap);
    $('go-signup').onclick = () => {
      try { history.replaceState(null, '', '#signup'); } catch (e) { /* ignore */ }
      renderSignup();
    };
  };

  // ---------- Self-signup flow (Details -> Email + Mobile OTP -> Waiting for Owner) ----------
  async function renderSignup() {
    document.body.classList.add('guest');
    document.title = 'Sign up — Nirman';
    let roles = [
      { key: 'site', label: 'Site Engineer', desc: 'Daily site reports, latest drawings, snags' },
      { key: 'pm', label: 'Project Manager', desc: 'Runs projects and approvals' },
      { key: 'sales', label: 'Sales', desc: 'Leads, visits, bookings' },
      { key: 'accounts', label: 'Accounts', desc: 'Receipts, bills, reports' },
      { key: 'purchase', label: 'Purchase', desc: 'Vendors, RFQs, POs' },
      { key: 'hr', label: 'HR / Admin', desc: 'Team & hiring' },
      { key: 'viewer', label: 'Viewer (CA/Auditor)', desc: 'Read-only access' },
    ];
    try {
      const cfg = (await api('/api/public/signup-config')).data;
      if (cfg && Array.isArray(cfg.roles) && cfg.roles.length) roles = cfg.roles;
    } catch (e) { /* fall back to default role list */ }

    const main = $('app-main');
    main.innerHTML = `
      <div class="login-card" style="max-width:480px">
        <img class="login-logo" src="/identity/logo-horizontal.png" alt="Nirman: Construction CRM" width="300" height="61">
        <h1>Join your team</h1>
        <p class="sub">Sign up for NirmaanCRM</p>
        <div id="su-step1">
          <div class="field"><label for="su-name">Full name</label><input id="su-name" autocomplete="name" maxlength="120" placeholder="e.g. Rohan Patil"></div>
          <div class="field"><label for="su-email">Email</label><input id="su-email" type="email" autocomplete="email" maxlength="200" placeholder="you@yourcompany.in"></div>
          <div class="field"><label for="su-phone">Mobile number</label><input id="su-phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" placeholder="10-digit mobile (+91)"></div>
          <div class="field"><label for="su-role">Role</label>
            <select id="su-role">${roles.map((r) => `<option value="${escHtml44(r.key)}">${escHtml44(r.label)}</option>`).join('')}</select>
            <p class="help" id="su-role-help"></p>
          </div>
          <div class="field"><label for="su-pw">Password (10+ characters)</label>
            <div class="password-input"><input type="password" id="su-pw" autocomplete="new-password"><button type="button" id="su-pw-tog">Show</button></div>
          </div>
          <div class="field"><label for="su-pw2">Confirm password</label><input type="password" id="su-pw2" autocomplete="new-password"></div>
          <div class="error" id="su-err1" style="display:none"></div>
          <button type="button" class="btn btn-primary btn-full" id="su-next">Verify email &amp; mobile</button>
          <p class="help" style="text-align:center;margin-top:14px"><a href="#" id="su-back-login">Already have an account? Sign in</a></p>
        </div>

        <div id="su-step2" style="display:none">
          <p class="help" id="su-verify-intro"></p>
          <div class="field" style="margin-top:12px">
            <label for="su-email-code">Email verification code (6 digits)</label>
            <input id="su-email-code" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="000000">
            <div class="row-btns" style="margin-top:6px"><button type="button" class="btn small" id="su-resend-email">Resend email code</button></div>
          </div>
          <div class="card" id="su-sms-preview" style="display:none;background:var(--brand-soft);margin-bottom:12px"></div>
          <div class="field">
            <label for="su-phone-code">Mobile verification code (6 digits)</label>
            <input id="su-phone-code" inputmode="numeric" maxlength="6" placeholder="000000">
            <div class="row-btns" style="margin-top:6px"><button type="button" class="btn small" id="su-resend-phone">New mobile code</button></div>
          </div>
          <div class="error" id="su-err2" style="display:none"></div>
          <button type="button" class="btn btn-primary btn-full" id="su-verify">Verify &amp; ask Owner for approval</button>
          <p class="help" style="text-align:center;margin-top:12px"><a href="#" id="su-edit-details">Change email or mobile</a></p>
        </div>

        <div id="su-step3" style="display:none">
          <div class="card" style="background:var(--success-bg)">
            <h2>Request sent to the Owner</h2>
            <p id="su-done-msg" style="margin-top:8px">Both your email and mobile number are verified. The Owner has received an email to approve your request. Once accepted, sign in and choose your project.</p>
          </div>
          <button type="button" class="btn btn-primary btn-full" id="su-done-login" style="margin-top:14px">Back to Sign In</button>
        </div>
      </div>`;

    const roleSel = $('su-role');
    const updateRoleHelp = () => {
      const r = roles.find((x) => x.key === roleSel.value);
      $('su-role-help').textContent = r && r.desc ? r.desc : '';
    };
    roleSel.onchange = updateRoleHelp;
    updateRoleHelp();

    $('su-pw-tog').onclick = () => {
      const p = $('su-pw');
      p.type = p.type === 'password' ? 'text' : 'password';
      $('su-pw-tog').textContent = p.type === 'password' ? 'Show' : 'Hide';
    };

    const goLogin = (e) => {
      if (e) e.preventDefault();
      try { history.replaceState(null, '', location.pathname); } catch (err) { /* ignore */ }
      renderLogin();
    };
    $('su-back-login').onclick = goLogin;
    $('su-done-login').onclick = goLogin;

    let requestId = 0;
    const showErr = (id, m) => { const el = $(id); el.textContent = m; el.style.display = m ? 'block' : 'none'; };

    const showSmsBox = (d) => {
      const box = $('su-sms-preview');
      if (d && d.sms_mode === 'manual' && d.phone_otp_preview) {
        box.style.display = 'block';
        box.innerHTML = `<b>Mobile code (test / manual SMS mode)</b><p class="muted" style="margin-top:4px">No paid SMS gateway is connected yet. Enter this code for <b>${escHtml44(d.phone || '')}</b>: <b style="font-size:1.1rem;letter-spacing:2px">${escHtml44(d.phone_otp_preview)}</b></p>`;
      } else {
        box.style.display = 'none';
      }
    };

    $('su-next').onclick = async () => {
      showErr('su-err1', '');
      const name = $('su-name').value.trim();
      const email = $('su-email').value.trim();
      const phone = $('su-phone').value.trim();
      const role = $('su-role').value;
      const password = $('su-pw').value;
      const pw2 = $('su-pw2').value;
      if (name.length < 2) { showErr('su-err1', 'Enter your full name.'); return; }
      const emailBad = formFieldError({ type: 'email', label: 'Email' }, email);
      if (emailBad) { showErr('su-err1', emailBad); return; }
      const phoneBad = formFieldError({ type: 'tel', label: 'Mobile number' }, phone);
      if (phoneBad) { showErr('su-err1', phoneBad); return; }
      if (password.length < 10) { showErr('su-err1', 'Password must be at least 10 characters.'); return; }
      if (password !== pw2) { showErr('su-err1', 'The two passwords do not match.'); return; }

      $('su-next').disabled = true;
      try {
        const res = (await api('/api/public/signup/start', {
          method: 'POST',
          body: { name, email, phone, role, password },
        })).data;
        requestId = res.request_id;
        $('su-verify-intro').textContent = `We emailed a 6-digit code to ${res.email}. Enter both codes below to verify your email and mobile number (${res.phone}).`;
        showSmsBox(res);
        $('su-step1').style.display = 'none';
        $('su-step2').style.display = 'block';
        $('su-email-code').focus();
      } catch (e) {
        showErr('su-err1', e.message || 'Could not start signup.');
      } finally {
        $('su-next').disabled = false;
      }
    };

    $('su-edit-details').onclick = (e) => {
      e.preventDefault();
      showErr('su-err2', '');
      $('su-step2').style.display = 'none';
      $('su-step1').style.display = 'block';
    };

    $('su-resend-email').onclick = async () => {
      showErr('su-err2', '');
      try {
        const r = await api('/api/public/signup/resend', { method: 'POST', body: { request_id: requestId, channel: 'email' } });
        toast(r.data.message || 'Email code sent.');
      } catch (e) { showErr('su-err2', e.message); }
    };

    $('su-resend-phone').onclick = async () => {
      showErr('su-err2', '');
      try {
        const r = await api('/api/public/signup/resend', { method: 'POST', body: { request_id: requestId, channel: 'phone' } });
        showSmsBox({ ...r.data, phone: $('su-phone').value.trim() });
        toast(r.data.message || 'New mobile code ready.');
      } catch (e) { showErr('su-err2', e.message); }
    };

    $('su-verify').onclick = async () => {
      showErr('su-err2', '');
      const email_code = $('su-email-code').value.trim();
      const phone_code = $('su-phone-code').value.trim();
      if (!/^\d{6}$/.test(email_code)) { showErr('su-err2', 'Enter the 6-digit email verification code.'); return; }
      if (!/^\d{6}$/.test(phone_code)) { showErr('su-err2', 'Enter the 6-digit mobile verification code.'); return; }
      $('su-verify').disabled = true;
      try {
        const r = (await api('/api/public/signup/verify', {
          method: 'POST',
          body: { request_id: requestId, email_code, phone_code },
        })).data;
        $('su-step2').style.display = 'none';
        $('su-step3').style.display = 'block';
        if (r && r.message) $('su-done-msg').textContent = r.message + ' Once accepted, sign in and choose which project to work for.';
      } catch (e) {
        showErr('su-err2', e.message || 'Verification failed.');
      } finally {
        $('su-verify').disabled = false;
      }
    };
  }

  // ---------- Post-approval project chooser (mandatory before working when can_choose_projects is on) ----------
  async function renderChooseProject(main) {
    document.body.classList.add('guest');
    document.title = 'Choose your project — Nirman';
    const first = String((currentUser && currentUser.name) || '').trim().split(/\s+/)[0] || 'there';
    main.innerHTML = `
      <div class="login-card" style="max-width:680px">
        <img class="login-logo" src="/identity/logo-horizontal.png" alt="Nirman: Construction CRM" width="300" height="61">
        <h1>Choose your project</h1>
        <p class="sub">Welcome, ${escHtml44(first)} (${escHtml44(currentUser.role)}). Pick which project you want to work for.</p>
        <div id="cp-list"><p class="muted">Loading available projects…</p></div>
        <p class="help" style="text-align:center;margin-top:16px"><a href="#" id="cp-logout">Log out</a></p>
      </div>`;
    $('cp-logout').onclick = (e) => { e.preventDefault(); logout(); };

    try {
      const projects = (await api('/api/access/available-projects')).data.projects || [];
      const listEl = $('cp-list');
      if (!listEl) return;
      if (!projects.length) {
        listEl.innerHTML = '<div class="empty-state"><p>No active projects are set up yet. Ask the Owner or Project Manager to create a project first.</p></div>';
        return;
      }
      const typeLabel = (p) => (p.type === 'redevelopment' ? 'Redevelopment' : 'New build');
      listEl.innerHTML = `<div class="grid">${projects.map((p) => `
        <div class="card">
          <h2>${escHtml44(p.name)}</h2>
          <p class="muted">${escHtml44(p.code || '')} · ${escHtml44(typeLabel(p))}${p.city ? ' · ' + escHtml44(p.city) : ''}</p>
          ${p.address ? `<p class="muted" style="margin-top:4px">${escHtml44(p.address)}</p>` : ''}
          <div class="row-btns"><button type="button" class="btn btn-primary btn-full" data-choose="${p.id}">Work on this project</button></div>
        </div>`).join('')}</div>`;
      listEl.querySelectorAll('[data-choose]').forEach((btn) => {
        btn.onclick = async () => {
          btn.disabled = true;
          try {
            const res = (await api('/api/access/choose-project', { method: 'POST', body: { project_id: Number(btn.dataset.choose) } })).data;
            document.body.classList.remove('guest');
            try { sessionStorage.setItem('nirmaan.welcomed', '1'); history.replaceState(null, '', location.pathname); } catch (e) { /* ignore */ }
            setScopeProject(res.project_id);
            projectCache = null;
            currentPage = 'home';
            toast(`Joined ${res.project_name}`);
            await loadUser();
          } catch (e) {
            btn.disabled = false;
            toast(e.message || 'Could not join project.', 5000);
          }
        };
      });
    } catch (e) {
      const listEl = $('cp-list');
      if (listEl) listEl.innerHTML = `<div class="error">${escHtml44(e.message)}</div>`;
    }
  }

  // ---------- Intercept loadUser() to route newly accepted users straight to the project chooser ----------
  const _loadUser44 = loadUser;
  loadUser = async function () {
    try {
      const data = await api('/api/auth/me');
      currentUser = data.data.user;
      window.COMPANY = data.data.company || null;   // this company's name and city (multi-company); same as pages.js loadUser
      window.IS_OPERATOR = !!data.data.operator;     // the NirmaanCRM operator sees Admin > Companies
      if (data.data.must_change_password) { renderChangePassword($('app-main'), true); return; }
      if (!data.data.mfa_enroll_required && data.data.needs_project_choice) {
        await loadBrandChrome();
        renderChooseProject($('app-main'));
        return;
      }
      await loadBrandChrome();
      renderApp();
      refreshBell();
      syncQueue();
      getProjects(true).catch(() => {});
    } catch (e) {
      currentUser = null;
      renderLogin();
    }
  };
  void _loadUser44;

  // ---------- Owner Users & access screen: show Pending Signups queue ----------
  const _loadUsers44 = loadUsers;
  loadUsers = async function () {
    await _loadUsers44();
    const list = $('users-list');
    if (!list || !currentUser || currentUser.role !== 'owner') return;
    let box = $('pending-signups');
    if (!box) {
      box = document.createElement('div');
      box.id = 'pending-signups';
      box.style.marginBottom = '18px';
      list.parentNode.insertBefore(box, list);
    }
    try {
      const d = (await api('/api/users/signups')).data;
      const pending = (d.signups || []).filter((s) => s.status === 'pending_approval');
      if (!pending.length) { box.innerHTML = ''; return; }
      const roles = d.roles || [];
      box.innerHTML = `<h2>Pending team signups (${pending.length})</h2>
        <div class="grid">${pending.map((s) => `
          <div class="card task-row late">
            <div class="row">
              <div>
                <b>${escHtml44(s.name)}</b>
                <p class="muted">${escHtml44(s.email)} (verified) · ${escHtml44(s.phone)} (verified)</p>
                <p class="muted">Requested: ${escHtml44(s.requested_role)} · ${escHtml44(dateIST(s.created_at))}</p>
              </div>
              ${chip('Pending', 'warn')}
            </div>
            <div class="field" style="margin-top:10px;margin-bottom:8px">
              <label for="sr-role-${s.id}">Role on approval</label>
              <select id="sr-role-${s.id}">${roles.map((r) => `<option value="${escHtml44(r.key)}"${r.key === s.requested_role ? ' selected' : ''}>${escHtml44(r.label)}</option>`).join('')}</select>
            </div>
            <div class="row-btns">
              <button type="button" class="btn small btn-primary" data-su-ok="${s.id}">Approve</button>
              <button type="button" class="btn small" style="color:var(--danger)" data-su-no="${s.id}" data-su-name="${escHtml44(s.name)}">Reject</button>
            </div>
          </div>`).join('')}</div>`;
      box.querySelectorAll('[data-su-ok]').forEach((b) => {
        b.onclick = async () => {
          const id = b.dataset.suOk;
          const role = $('sr-role-' + id).value;
          b.disabled = true;
          const r = await act(api(`/api/users/signups/${id}/approve`, { method: 'POST', body: { role } }), 'Approved — they can now sign in and choose a project');
          if (r) loadUsers(); else b.disabled = false;
        };
      });
      box.querySelectorAll('[data-su-no]').forEach((b) => {
        b.onclick = async () => {
          const v = await openForm({
            title: `Reject ${b.dataset.suName}`,
            fields: [{ name: 'reason', label: 'Reason (optional)' }],
            submit: 'Reject',
          });
          if (!v) return;
          if (await act(api(`/api/users/signups/${b.dataset.suNo}/reject`, { method: 'POST', body: { reason: v.reason } }), 'Rejected')) loadUsers();
        };
      });
    } catch (e) {
      box.innerHTML = '';
    }
  };

  // ---------- Notifications: tapping a signup notification opens Users & access ----------
  const _renderNotifications44 = renderNotifications;
  renderNotifications = PAGES.notifications = function (main) {
    _renderNotifications44(main);
    setTimeout(() => {
      api('/api/notifications').then((d) => {
        const cards = document.querySelectorAll('#notif-list .card');
        (d.data.notifications || []).forEach((n, i) => {
          if (String(n.link || '').split(/[#:]/)[0] === 'users' && cards[i]) {
            cards[i].classList.add('clickable');
            cards[i].onclick = () => navigate('users');
          }
        });
      }).catch(() => {});
    }, 450);
  };
})();
