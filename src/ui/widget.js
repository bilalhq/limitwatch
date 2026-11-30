  let S = null;
  const w = document.getElementById('w');

  function ring(l) {
    const r = 40, c = 2 * Math.PI * r, p = Math.round(l.pct);
    return `<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="${r}" fill="none" stroke="var(--track)" stroke-width="12"/>
      <circle cx="50" cy="50" r="${r}" fill="none" stroke="${U.color(l.pct)}" stroke-width="12" stroke-linecap="round"
        stroke-dasharray="${(c * p) / 100} ${c}" transform="rotate(-90 50 50)"/>
      <text x="50" y="57" text-anchor="middle" font-size="22" font-weight="600" fill="var(--text)" font-family="Segoe UI">${p}%</text></svg>`;
  }

  function render() {
    if (!S) return;
    if (S.status === 'signed_out') { w.innerHTML = '<div class="msg">Signed out · <button id="si">Sign in</button></div>'; document.getElementById('si').onclick = () => peek.signIn(); return; }
    if (!S.limits.length) { w.innerHTML = `<div class="msg">${U.esc(S.error || 'Loading…')}</div>`; return; }
    const cfg = S.settings.widget, now = Date.now();
    let shown = S.limits.filter((l) => cfg.keys.includes(l.key));
    if (!shown.length) shown = S.limits.filter((l) => l.kind !== 'model');
    if (cfg.style === 'ring') {
      const lead = S.limits.find((l) => l.key === cfg.lead) || S.limits.find((l) => l.key === 'five_hour') || S.limits[0];
      const others = shown.filter((l) => l !== lead);
      w.innerHTML = `<div class="ring">${ring(lead)}<div class="side">
        <div><b>${U.esc(U.short(lead.label))}</b></div>
        <div class="muted">${lead.resetsAt ? 'Resets in ' + U.countdown(lead.resetsAt - now) : ''}</div>
        ${others.map((l) => `<div class="muted">${U.esc(U.short(l.label))} ${Math.round(l.pct)}%</div>`).join('')}
      </div></div>`;
    } else {
      w.innerHTML = shown.map((l) => `<div class="r">
          <span>${U.esc(U.short(l.label))}</span>
          <div class="bar"><div class="fill" style="width:${Math.round(l.pct)}%;background:${U.color(l.pct)}"></div>${
            S.settings.showPace && l.expectedPct != null ? `<div class="pace" style="left:calc(${l.expectedPct.toFixed(1)}% - 1px)"></div>` : ''}</div>
          <span class="n num">${Math.round(l.pct)}%</span>
          <span class="t num">${l.resetsAt ? 'Resets in ' + U.countdown(l.resetsAt - now) : ''}${
            S.settings.showPace && l.forecastAt ? ' · limit at ~' + U.clock(l.forecastAt) : ''}</span>
        </div>`).join('');
    }
  }

  w.addEventListener('dblclick', () => peek.openPopup());
  peek.onState((s) => { S = s; render(); });
  peek.getState().then((s) => { S = s; render(); });
  setInterval(render, 30e3);
