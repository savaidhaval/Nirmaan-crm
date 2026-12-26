// pages10.js — AI assistant: one section, "Ask me anything" (the daily brief plus free questions about the CRM).
// It opens from the floating button on every screen (pages49.js); #ai still works for old links. Everything it says is for a person to check.

const AI_SUGGEST = ['Which vendor bills are due this week?', 'What stock is running low?', 'Which leads need a follow-up?', 'What is over budget?', 'Which contracts expire soon?', 'Which approvals are pending?'];

// Fills `box` with the Ask me anything panel. `st` is GET /api/ai/status; `onGo` runs before moving to another screen (the floating panel closes).
async function aiAskPanel(box, st, onGo) {
  if (!st.enabled) {
    box.innerHTML = `<p>The AI assistant is switched off.</p><p class="muted">${currentUser.role === 'owner' ? 'Turn it on in More → Settings → “AI assistant”.' : 'Ask the Owner to switch it on.'}</p>`;
    return;
  }
  // Answers follow the project picked at the top of the app; with no project picked they cover all of the person's projects.
  const project_id = (typeof scopeProject !== 'undefined' && scopeProject) || undefined;
  let scopeName = '';
  if (project_id) { try { const p = (await getProjects()).find((x) => x.id === project_id); scopeName = p ? p.name : ''; } catch (e) { /* all projects */ } }
  const sugg = (st.suggestions && st.suggestions.length ? st.suggestions : AI_SUGGEST).slice(0, 6);
  box.innerHTML = `<p class="muted">${scopeName ? `Only for <b>${esc(scopeName)}</b>. Pick “All projects” at the top to see everything.` : 'Covers all the projects you are on.'} It never changes or sends anything.</p>
    <button class="btn btn-primary btn-full" data-ai="brief">What needs my attention today?</button>
    <div class="field" style="margin-top:12px"><input data-ai="q" placeholder="Ask about bills, stock, leads, approvals…" maxlength="400" aria-label="Your question"></div>
    <button class="btn btn-full" data-ai="ask">Ask</button>
    <div class="row-btns" style="margin-top:8px">${sugg.map((q) => `<button class="btn small" data-sug="${esc(q)}">${esc(q)}</button>`).join('')}</div>
    <div data-ai="out" aria-live="polite"></div>
    <p class="muted" style="margin-top:10px">Free daily allowance: ${st.used_today} of ${st.daily_limit} used today by the team. AI can make mistakes: check before you use it.</p>`;
  const el = (k) => box.querySelector(`[data-ai="${k}"]`); const out = el('out');
  const busy = (btn, on) => { btn.disabled = on; btn.dataset.t = btn.dataset.t || btn.textContent; btn.textContent = on ? 'Thinking…' : btn.dataset.t; };
  const factsBlock = (facts) => (facts && facts.length ? `<details style="margin-top:8px"><summary class="muted">The facts this is based on</summary>${facts.map((l) => `<p class="muted" style="margin:2px 0">${esc(l)}</p>`).join('')}</details>` : '');
  const show = (d) => {
    const links = (d.links || []).filter((l) => typeof PAGES !== 'undefined' && PAGES[l.route]);
    out.innerHTML = `<div class="card" style="margin-top:10px;background:var(--bg)">${d.project ? `<p class="muted">Project: ${esc(d.project)}</p>` : ''}<p style="white-space:pre-wrap">${esc(d.answer)}</p>${(d.warnings || []).map((w) => `<p style="color:var(--warning)"><b>⚠ ${esc(w)}</b></p>`).join('')}
      ${d.facts_only ? (d.facts || []).map((l) => `<p style="margin:2px 0">${esc(l)}</p>`).join('') : ''}
      ${d.model_used ? '<p class="muted">AI answer. Check important numbers against the facts below.</p>' : ''}${d.based_on && d.based_on.length ? `<p class="muted">Based on: ${esc(d.based_on.join(', '))}</p>` : ''}
      ${links.length ? `<div class="row-btns">${links.map((l) => `<button class="btn" data-go="${esc(l.route)}">Open ${esc(l.label)}</button>`).join('')}</div>` : ''}${d.facts_only ? '' : factsBlock(d.facts)}</div>`;
    out.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => { if (onGo) onGo(); navigate(b.dataset.go); }; });
  };
  const run = async (btn, body) => {
    busy(btn, true);
    try { show((await api('/api/ai/ask', { method: 'POST', body: { ...body, project_id } })).data); } catch (e) { out.innerHTML = `<div class="error" style="margin-top:8px">${esc(e.message)}</div>`; }
    busy(btn, false);
  };
  const doAsk = () => { const q = el('q').value.trim(); if (q.length < 3) { toast('Type your question first'); return; } run(el('ask'), { question: q }); };
  el('brief').onclick = () => run(el('brief'), { brief: true });
  el('ask').onclick = doAsk; el('q').onkeydown = (e) => { if (e.key === 'Enter') doAsk(); };
  box.querySelectorAll('[data-sug]').forEach((b) => { b.onclick = () => { el('q').value = b.dataset.sug; doAsk(); }; });
}

async function renderAi(main) {
  main.innerHTML = '<h1>Ask me anything</h1><div class="card" id="ai-body">Loading...</div>';
  try { await aiAskPanel($('ai-body'), (await api('/api/ai/status')).data); } catch (e) { $('ai-body').innerHTML = `<div class="error">${esc(e.message)}</div>`; }
}
