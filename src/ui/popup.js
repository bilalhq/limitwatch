let S = null;
let view = 'main';
const $ = (id) => document.getElementById(id);

function getPath(obj, k) { return k.split('.').reduce((o, p) => (o == null ? o : o[p]), obj); }
function patchFor(k, v) { return k.split('.').reduceRight((acc, p) => ({ [p]: acc }), v); }

function limitHtml(l, showPace) {
  const pct = Math.round(l.pct);
  const now = Date.now();
  const reset = l.resetsAt
    ? `<span>Resets in ${U.countdown(l.resetsAt - now)}</span><span>${U.clock(l.resetsAt)}</span>`
    : '<span>No reset time reported</span>';
  const pace = showPace && l.expectedPct != null ? `<div class="pace" style="left:calc(${l.expectedPct.toFixed(1)}% - 1px)" title="Even pace to reset"></div>` : '';
  let warn = '';
  if (showPace && l.forecastAt) warn = `<div class="warn">At this pace: limit at ~${U.clock(l.forecastAt)}</div>`;
  else if (showPace && l.ahead) warn = `<div class="warn">Running ahead of an even pace</div>`;
  return `<div class="limit">
    <div class="row"><span class="label">${U.esc(l.label)}</span><span class="pct num">${pct}%</span></div>
    <div class="bar"><div class="fill" style="width:${pct}%;background:${U.color(l.pct)}"></div>${pace}</div>
    <div class="sub num">${reset}</div>${warn}
  </div>`;
}

function spendHtml(sp) {
  if (!sp) return '<div class="note">Reading Claude Code logs…</div>';
  if (!sp.available) return '<div class="note">No Claude Code logs found in %USERPROFILE%\\.claude\\projects.</div>';
  const max = Math.max(...sp.daily.map((d) => d.cost), 0.0001);
  const bars = sp.daily.map((d) => `<div style="height:${Math.max(2, (d.cost / max) * 44)}px" title="${d.date}: ${U.money(d.cost)}"></div>`).join('');
  const labels = sp.daily.map((d) => `<span>${new Date(d.date + 'T12:00').toLocaleDateString([], { weekday: 'narrow' })}</span>`).join('');
  const fams = Object.entries(sp.byFamily).sort((a, b) => b[1].cost - a[1].cost)
    .map(([f, v]) => `<div class="fam"><span>${f[0].toUpperCase() + f.slice(1)}</span><span class="num muted">${U.tokens(v.tokens)} tok · ${U.money(v.cost)}</span></div>`).join('');
  return `<div class="spend">
      <div class="stat"><div class="v num">${U.money(sp.today.cost)}</div><div class="k">Today · ${U.tokens(sp.today.tokens)} tokens</div></div>
      <div class="stat"><div class="v num">${U.money(sp.week.cost)}</div><div class="k">Last 7 days · ${U.tokens(sp.week.tokens)} tokens</div></div>
    </div>
    <div class="days">${bars}</div><div class="daylabels">${labels}</div>
    <div style="margin-top:8px">${fams}</div>
    <div class="note" style="margin-top:6px">What this work would cost at API prices. Not a bill.</div>`;
}

function renderMain() {
  const m = $('viewMain');
  if (!S) { m.innerHTML = '<div class="empty muted">Loading…</div>'; return; }
  let html = '';
  if (S.update && S.update.state === 'ready') {
    html += `<div class="update"><span>Version ${U.esc(S.update.version)} is ready</span><button id="btnInstall">Restart to update</button></div>`;
  }
  if (S.status === 'signed_out') {
    const ghost = ['Current session', 'Weekly · all models'].map((label) =>
      `<div class="limit"><div class="row"><span class="label">${label}</span><span class="pct muted">–</span></div><div class="bar"></div></div>`).join('');
    html += ghost + `<div class="empty"><p class="muted">Sign in to claude.ai to see your limits.</p><button class="primary" id="btnSignIn">Sign in</button></div>`;
  } else if (S.status === 'loading' && !S.limits.length) {
    html += '<div class="empty muted">Loading your limits…</div>';
  } else {
    if (S.error) html += `<div class="error">${U.esc(S.error)}</div>`;
    html += S.limits.map((l) => limitHtml(l, S.settings.showPace)).join('');
  }
  html += `<h3>Claude Code spend (estimate)</h3>${spendHtml(S.spend)}`;
  m.innerHTML = html;
  const b = $('btnSignIn'); if (b) b.onclick = () => peek.signIn();
  const i = $('btnInstall'); if (i) i.onclick = () => peek.installUpdate();
}

function updateText(u) {
  if (!u) return '';
  switch (u.state) {
    case 'checking': return 'Checking for updates…';
    case 'downloading': return `Downloading ${u.version || 'update'}… ${u.progress || 0}%`;
    case 'ready': return `Version ${u.version} ready, restart to install`;
    case 'none': return 'You have the latest version';
    case 'error': return u.error || 'Update check failed';
    case 'off': return 'Automatic updates are off';
    case 'unsupported': return 'Updates: download new versions from GitHub';
    default: return '';
  }
}

function renderSettings() {
  const s = S.settings;
  document.querySelectorAll('#viewSettings [data-k]').forEach((el) => {
    if (document.activeElement === el) return;
    const v = getPath(s, el.dataset.k);
    if (el.type === 'checkbox') el.checked = !!v; else el.value = v ?? '';
  });
  $('fwd').classList.toggle('hidden', !s.alerts.forward.enabled);
  const keys = S.limits.length ? S.limits : [{ key: 'five_hour', label: 'Current session' }, { key: 'seven_day', label: 'Weekly · all models' }];
  $('widgetKeys').innerHTML = keys.map((l) =>
    `<label><input type="checkbox" data-wkey="${U.esc(l.key)}" ${s.widget.keys.includes(l.key) ? 'checked' : ''}> ${U.esc(U.short(l.label))}</label>`).join('');
  $('widgetKeys').querySelectorAll('input').forEach((el) => {
    el.onchange = () => {
      const sel = [...$('widgetKeys').querySelectorAll('input:checked')].map((x) => x.dataset.wkey);
      peek.setSettings({ widget: { keys: sel } });
    };
  });
  $('widgetLead').innerHTML = keys.map((l) => `<option value="${U.esc(l.key)}" ${s.widget.lead === l.key ? 'selected' : ''}>${U.esc(U.short(l.label))}</option>`).join('');
  const signedIn = S.status !== 'signed_out';
  $('acct').textContent = signedIn ? (S.org ? `${S.org.name} · ${S.org.plan}` : 'Signed in') : 'Signed out';
  $('btnAcct').textContent = signedIn ? 'Sign out' : 'Sign in';
  $('ver').textContent = `Version ${S.version}` + (updateText(S.update) ? ` · ${updateText(S.update)}` : '');
  const canCheck = S.update && !['unsupported', 'checking', 'downloading'].includes(S.update.state);
  $('btnCheck').classList.toggle('hidden', !canCheck);
  if (S.update && S.update.state === 'ready') { $('btnCheck').textContent = 'Restart now'; $('btnCheck').classList.remove('hidden'); }
  else $('btnCheck').textContent = 'Check for updates';
}

function render() {
  $('viewMain').classList.toggle('hidden', view !== 'main');
  $('viewSettings').classList.toggle('hidden', view !== 'settings');
  if (!S) return renderMain();
  $('title').innerHTML = view === 'settings' ? 'Settings'
    : `Limitwatch${S.org ? `<span class="plan">${U.esc(S.org.plan)}</span>` : ''}`;
  $('updated').textContent = S.updatedAt ? `Updated ${U.ago(S.updatedAt)}` : '';
  $('btnWidget').textContent = S.settings.widget.visible ? 'Hide widget' : 'Show widget';
  if (view === 'main') renderMain(); else renderSettings();
}

// settings inputs
document.querySelectorAll('#viewSettings [data-k]').forEach((el) => {
  el.addEventListener('change', () => {
    let v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value.trim();
    if (el.type === 'number' && !Number.isFinite(v)) return;
    peek.setSettings(patchFor(el.dataset.k, v));
  });
});

$('btnRefresh').onclick = async () => { $('btnRefresh').disabled = true; await peek.refresh(); $('btnRefresh').disabled = false; };
$('btnSettings').onclick = () => { view = view === 'main' ? 'settings' : 'main'; render(); };
$('btnWidget').onclick = () => peek.toggleWidget();
$('btnWeb').onclick = () => peek.openExternal('https://claude.ai/settings/usage');
$('btnTest').onclick = async () => { $('testResult').textContent = 'Sending…'; $('testResult').textContent = await peek.testAlert(); };
$('btnAcct').onclick = () => (S.status === 'signed_out' ? peek.signIn() : peek.signOut());
$('btnQuit').onclick = () => peek.quit();
$('btnCheck').onclick = () => (S.update && S.update.state === 'ready' ? peek.installUpdate() : peek.checkUpdate());
$('btnRepo').onclick = () => peek.openExternal('https://github.com/bilalhq/limitwatch');
$('btnPrivacy').onclick = () => peek.openExternal('https://github.com/bilalhq/limitwatch/blob/main/PRIVACY.md');
$('btnLogs').onclick = () => peek.openLogs();
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') peek.hidePopup(); });

peek.onState((s) => { S = s; render(); });
peek.getState().then((s) => { S = s; render(); });
setInterval(render, 30e3);
