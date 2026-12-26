// signup-review.js — Owner approval/rejection page opened from the approval email link.
(async function () {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const params = new URLSearchParams(location.search);
  const token = params.get('token') || '';
  const actionHint = params.get('action') || '';
  const box = $('sr-box');

  if (!token) {
    box.innerHTML = '<div class="error">Missing approval token. Open Users &amp; access inside the CRM to review pending signups.</div>';
    return;
  }

  let data;
  try {
    const r = await fetch('/api/public/signup-review/' + encodeURIComponent(token));
    const j = await r.json();
    if (!r.ok || !j.ok) {
      box.innerHTML = `<div class="error">${esc((j && j.error) || 'This link is not valid.')}</div>`;
      return;
    }
    data = j.data;
  } catch (e) {
    box.innerHTML = '<div class="error">Could not load this request. Please try again.</div>';
    return;
  }

  if (data.status !== 'pending_approval') {
    box.innerHTML = `<div class="card"><p>This request for <b>${esc(data.name)}</b> (${esc(data.email)}) has already been <b>${esc(data.status)}</b>.</p></div>`;
    return;
  }

  const roles = data.roles || [];
  box.innerHTML = `
    <div class="card">
      <div class="kv">
        <span>Name</span><b>${esc(data.name)}</b>
        <span>Email</span><b>${esc(data.email)} (verified)</b>
        <span>Mobile</span><b>${esc(data.phone)} (verified)</b>
        <span>Requested role</span><b>${esc(data.requested_role_label || data.requested_role)}</b>
      </div>
    </div>
    <div class="field">
      <label for="sr-role">Confirm role</label>
      <select id="sr-role">${roles.map((r) => `<option value="${esc(r.key)}"${r.key === data.requested_role ? ' selected' : ''}>${esc(r.label)}</option>`).join('')}</select>
    </div>
    <div class="field">
      <label for="sr-reason">Rejection reason (only if rejecting, optional)</label>
      <input id="sr-reason" maxlength="300" placeholder="Optional note for the applicant">
    </div>
    <div class="error" id="sr-err" style="display:none"></div>
    <div class="row-btns">
      <button type="button" class="btn btn-primary" id="sr-approve">Approve &amp; add to team</button>
      <button type="button" class="btn" style="color:var(--danger)" id="sr-reject">Reject</button>
    </div>`;

  if (actionHint === 'reject') $('sr-reason').focus();

  const submit = async (decision) => {
    const err = $('sr-err');
    err.style.display = 'none';
    $('sr-approve').disabled = true;
    $('sr-reject').disabled = true;
    try {
      const r = await fetch('/api/public/signup-review/' + encodeURIComponent(token), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-NirmaanCRM': '1' },
        body: JSON.stringify({
          decision,
          role: $('sr-role').value,
          reason: $('sr-reason').value.trim(),
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) {
        err.textContent = (j && j.error) || 'Action failed.';
        err.style.display = 'block';
        $('sr-approve').disabled = false;
        $('sr-reject').disabled = false;
        return;
      }
      if (decision === 'approve') {
        box.innerHTML = `<div class="card" style="background:#f0fdf4"><h2>Approved</h2><p><b>${esc(data.name)}</b> has been added to your team. They have been emailed a link to sign in and choose which project to work on.</p></div>`;
      } else {
        box.innerHTML = `<div class="card"><h2>Rejected</h2><p>The signup request from <b>${esc(data.name)}</b> has been rejected.</p></div>`;
      }
    } catch (e) {
      err.textContent = 'Connection failed. Please try again.';
      err.style.display = 'block';
      $('sr-approve').disabled = false;
      $('sr-reject').disabled = false;
    }
  };

  $('sr-approve').onclick = () => submit('approve');
  $('sr-reject').onclick = () => submit('reject');
})();
