// pwreset.js — "Forgot password?" on the sign-in screen (Dec 2026).
// Step 1: the person types their email and gets a one-time link (30 minutes) from this company's own address.
// Step 2: the link opens /#reset=<secret>; the secret is taken out of the address bar at once and the person picks a new password.
// The server answers the same way whether or not the email has an account. Loaded just before oneproject.js (which must stay last).

(function () {
  const ICON_MAIL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/></svg>';
  const ICON_KEY = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 8.2-8.2M16 7l3 3M14 9l2 2"/></svg>';
  const ICON_OK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
  const LOGO = '<img class="login-logo" src="/identity/logo-horizontal.png" alt="Nirman: Construction CRM" width="300" height="61">';

  let resetToken = null;
  // Read the link's secret before anything else draws, then clear it from the address bar and history.
  if (/^#reset=/.test(location.hash)) {
    resetToken = location.hash.slice(7);
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* ignore */ }
  }

  const showErr = (id, m) => { const el = $(id); if (!el) return; el.textContent = m || ''; el.style.display = m ? 'block' : 'none'; };
  // Back from these screens: the app if this browser is still signed in, else the sign-in screen.
  const backToLogin = (e) => { if (e) e.preventDefault(); resetToken = null; loadUser(); };

  // A reset link opened in a browser that is still signed in shows the reset screen too (it signs every device out).
  const _loadUserPw = loadUser;
  loadUser = async function () {
    if (resetToken) { renderResetPassword(); return; }
    return _loadUserPw.apply(this, arguments);
  };

  const _renderLoginPw = renderLogin;
  renderLogin = function () {
    if (resetToken) { renderResetPassword(); return; }
    if (location.hash === '#forgot') { try { history.replaceState(null, '', location.pathname); } catch (e) { /* ignore */ } renderForgotPassword(''); return; }
    _renderLoginPw();
    const block = $('login-pw-block');
    const errEl = $('login-error');
    if (!block || !errEl || $('login-forgot')) return;
    const row = document.createElement('div');
    row.className = 'ap-forgot-row';
    row.innerHTML = '<button type="button" class="ap-linkbtn" id="login-forgot">Forgot password?</button>';
    block.insertBefore(row, errEl);
    $('login-forgot').onclick = () => renderForgotPassword($('login-email').value.trim());
  };

  function renderForgotPassword(prefill) {
    document.body.classList.add('guest');
    document.title = 'Forgot password — Nirman';
    $('app-main').innerHTML = `
      <div class="login-card">
        ${LOGO}
        <div id="fp-form">
          <div class="ap-reset-icon">${ICON_KEY}</div>
          <h1 style="text-align:center">Forgot your password?</h1>
          <p class="sub" style="text-align:center">Type the email you sign in with. We will email you a link to choose a new password.</p>
          <div class="field"><label for="fp-email">Email</label><input type="email" id="fp-email" autocomplete="username" inputmode="email" placeholder="you@yourcompany.in" maxlength="200"></div>
          <div class="error" id="fp-error" style="display:none"></div>
          <button type="button" class="btn btn-primary btn-full" id="fp-send">Email me a reset link</button>
        </div>
        <div id="fp-done" class="ap-reset-done" style="display:none">
          <div class="ap-reset-icon">${ICON_MAIL}</div>
          <h1>Check your email</h1>
          <p id="fp-done-msg"></p>
          <p class="help">No email after a few minutes? Look in Spam, or ask your Owner to reset your password from Users &amp; access.</p>
        </div>
        <p style="text-align:center;margin-top:12px"><button type="button" class="ap-linkbtn" id="fp-back">Back to sign in</button></p>
      </div>`;
    const input = $('fp-email');
    input.value = prefill || '';
    input.focus();
    $('fp-back').onclick = backToLogin;
    const send = async () => {
      const email = input.value.trim();
      showErr('fp-error', '');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showErr('fp-error', 'Please type the email you sign in with.'); return; }
      const btn = $('fp-send');
      btn.disabled = true; btn.textContent = 'Sending…';
      try {
        const r = await api('/api/auth/password/forgot', { method: 'POST', body: { email } });
        $('fp-done-msg').textContent = r.data.message;
        $('fp-form').style.display = 'none';
        $('fp-done').style.display = 'block';
      } catch (e) {
        showErr('fp-error', e.message);
        btn.disabled = false; btn.textContent = 'Email me a reset link';
      }
    };
    $('fp-send').onclick = send;
    input.onkeydown = (e) => { if (e.key === 'Enter') send(); };
  }

  function renderResetPassword() {
    document.body.classList.add('guest');
    document.title = 'Choose a new password — Nirman';
    $('app-main').innerHTML = `
      <div class="login-card">
        ${LOGO}
        <div id="rp-form">
          <div class="ap-reset-icon">${ICON_KEY}</div>
          <h1 style="text-align:center">Choose a new password</h1>
          <p class="sub" style="text-align:center">Use at least 10 characters. After this you are signed out on every device.</p>
          <div class="field"><label for="rp-pw">New password</label>
            <div class="password-input"><input type="password" id="rp-pw" autocomplete="new-password" maxlength="200"><button type="button" id="rp-tog">Show</button></div>
            <div class="ap-pw-meter" id="rp-meter" aria-hidden="true"><i></i></div>
            <p class="help" id="rp-count">0 of 10 characters</p>
          </div>
          <div class="field"><label for="rp-pw2">Type it again</label><input type="password" id="rp-pw2" autocomplete="new-password" maxlength="200"></div>
          <div class="error" id="rp-error" style="display:none"></div>
          <button type="button" class="btn btn-primary btn-full" id="rp-save">Save new password</button>
        </div>
        <div id="rp-done" class="ap-reset-done" style="display:none">
          <div class="ap-reset-icon">${ICON_OK}</div>
          <h1>Password changed</h1>
          <p>Sign in with your new password.</p>
          <button type="button" class="btn btn-primary btn-full" id="rp-login">Sign in</button>
        </div>
        <div id="rp-bad" class="ap-reset-done" style="display:none">
          <h1>This link has expired</h1>
          <p id="rp-bad-msg"></p>
          <button type="button" class="btn btn-primary btn-full" id="rp-again">Email me a new link</button>
        </div>
        <p style="text-align:center;margin-top:12px"><button type="button" class="ap-linkbtn" id="rp-back">Back to sign in</button></p>
      </div>`;
    const pw = $('rp-pw'), pw2 = $('rp-pw2');
    pw.focus();
    $('rp-back').onclick = backToLogin;
    $('rp-login').onclick = backToLogin;
    $('rp-again').onclick = () => { resetToken = null; renderForgotPassword(''); };
    $('rp-tog').onclick = () => { const t = pw.type === 'password' ? 'text' : 'password'; pw.type = t; pw2.type = t; $('rp-tog').textContent = t === 'password' ? 'Show' : 'Hide'; };
    pw.oninput = () => {
      const n = pw.value.length;
      $('rp-meter').firstChild.style.width = Math.min(100, n * 10) + '%';
      $('rp-meter').classList.toggle('ok', n >= 10);
      $('rp-count').textContent = n >= 10 ? 'Long enough' : `${n} of 10 characters`;
    };
    const save = async () => {
      showErr('rp-error', '');
      if (pw.value.length < 10) { showErr('rp-error', 'Your new password must be at least 10 characters.'); return; }
      if (pw.value !== pw2.value) { showErr('rp-error', 'The two passwords are not the same. Type them again.'); return; }
      const btn = $('rp-save');
      btn.disabled = true; btn.textContent = 'Saving…';
      try {
        await api('/api/auth/password/reset', { method: 'POST', body: { token: resetToken, newPassword: pw.value } });
        resetToken = null;
        $('rp-form').style.display = 'none';
        $('rp-done').style.display = 'block';
        $('rp-back').parentNode.style.display = 'none';
      } catch (e) {
        btn.disabled = false; btn.textContent = 'Save new password';
        if (/expired|already used/i.test(e.message)) {
          $('rp-bad-msg').textContent = e.message;
          $('rp-form').style.display = 'none';
          $('rp-bad').style.display = 'block';
        } else showErr('rp-error', e.message);
      }
    };
    $('rp-save').onclick = save;
    pw2.onkeydown = (e) => { if (e.key === 'Enter') save(); };
  }
})();
