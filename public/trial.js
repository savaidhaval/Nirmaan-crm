// trial.js: the public "Request a trial" form (multi-company phase 5). No login. Cloudflare Turnstile as on the enquiry form.
(async function () {
  const $ = (id) => document.getElementById(id);
  let cfg; try { cfg = (await (await fetch('/api/public/trial-config')).json()).data; } catch (e) { cfg = { enabled: false }; }
  if (!cfg || !cfg.enabled) { $('tr-form').hidden = true; $('tr-off').hidden = false; return; }
  let token = cfg.site_key === 'mock' ? 'ok-token' : '', widget = null;
  if (cfg.site_key !== 'mock') {
    const s = document.createElement('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.async = true;
    s.onload = () => { widget = window.turnstile.render('#tr-turnstile', { sitekey: cfg.site_key, callback: (t) => { token = t; }, 'expired-callback': () => { token = ''; } }); };
    document.head.appendChild(s);
  }
  const err = (m) => { $('tr-error').textContent = m; $('tr-error').hidden = !m; };
  $('tr-form').onsubmit = async (e) => {
    e.preventDefault(); err('');
    if (!$('tr-consent').checked) { err('Please tick the box to say we may contact you.'); return; }
    if (!token) { err('Please tick the check box above ("I am human") first.'); return; }
    $('tr-send').disabled = true;
    try {
      const r = await fetch('/api/public/trial-request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ company_name: $('tr-company').value, contact_name: $('tr-name').value, phone: $('tr-phone').value, email: $('tr-email').value, city: $('tr-city').value, project_count: $('tr-projects').value === '' ? null : Number($('tr-projects').value), message: $('tr-msg').value, website: $('tr-trap').value, consent: true, token }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { err(d.error || 'Something went wrong. Please try again.'); $('tr-send').disabled = false; if (widget !== null && window.turnstile) { window.turnstile.reset(widget); token = ''; } return; }
      $('tr-form').hidden = true; $('tr-done').hidden = false;
    } catch (x) { err('No connection. Please try again.'); $('tr-send').disabled = false; }
  };
})();
