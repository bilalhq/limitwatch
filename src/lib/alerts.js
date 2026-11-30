// Threshold alerts (desktop + optional ntfy / Slack / Discord forwarding).
const { Notification } = require('electron');
const store = require('./store');

function fmtIn(ms) {
  if (ms == null) return '';
  ms = Math.max(0, ms);
  const h = Math.floor(ms / 3600e3), m = Math.floor((ms % 3600e3) / 60e3);
  if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h`;
  return h ? `${h}h${String(m).padStart(2, '0')}m` : `${m}m`;
}

async function forward(title, body, priority = 3) {
  const f = store.get('alerts').forward;
  if (!f.enabled) return [];
  const text = `${title}: ${body}`;
  const jobs = [];
  if (f.ntfy.enabled && f.ntfy.topic) {
    const url = `${f.ntfy.server.replace(/\/+$/, '')}/${encodeURIComponent(f.ntfy.topic)}`;
    jobs.push(['ntfy', fetch(url, { method: 'POST', body, headers: { Title: title, Priority: String(priority), Tags: 'bar_chart' }, signal: AbortSignal.timeout(10000) })]);
  }
  if (f.slack.enabled && f.slack.webhook) {
    jobs.push(['Slack', fetch(f.slack.webhook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(10000) })]);
  }
  if (f.discord.enabled && f.discord.webhook) {
    jobs.push(['Discord', fetch(f.discord.webhook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: text }), signal: AbortSignal.timeout(10000) })]);
  }
  const results = [];
  for (const [name, p] of jobs) {
    try { const r = await p; results.push(`${name}: ${r.ok ? 'sent' : 'HTTP ' + r.status}`); }
    catch (e) { results.push(`${name}: ${e.message}`); }
  }
  return results;
}

function notify(title, body, priority) {
  if (Notification.isSupported()) new Notification({ title, body, silent: false }).show();
  forward(title, body, priority).catch(() => {});
}

// Called after every successful usage refresh.
function check(limits) {
  const cfg = store.get('alerts');
  const st = store.getState('alertState') || {};
  const now = Date.now();
  for (const l of limits) {
    let rec = st[l.key];
    // A reset happened if the reset time jumped forward by more than 30 minutes.
    if (rec && l.resetsAt && rec.resetsAt && l.resetsAt - rec.resetsAt > 30 * 60e3) {
      if (cfg.enabled && cfg.resetNote && rec.level > 0 && cfg.kinds[l.kind]) {
        notify('Limit reset', `${l.label} is back to ${Math.round(l.pct)}%`, 3);
      }
      rec = null;
    }
    if (!rec) rec = { resetsAt: l.resetsAt, level: 0 };
    rec.resetsAt = l.resetsAt || rec.resetsAt;
    const level = l.pct >= cfg.critical ? 2 : l.pct >= cfg.warn ? 1 : 0;
    if (level > rec.level && cfg.enabled && cfg.kinds[l.kind]) {
      const title = level === 2 ? 'Critical' : 'Warning';
      const body = `${l.label} · ${Math.round(l.pct)}%${l.resetsAt ? ' · Resets in ' + fmtIn(l.resetsAt - now) : ''}`;
      notify(title, body, level === 2 ? 5 : 4);
    }
    rec.level = Math.max(rec.level, level);
    st[l.key] = rec;
  }
  store.setState('alertState', st);
}

async function test() {
  const title = 'Test alert';
  const body = 'Limitwatch alerts are working';
  if (Notification.isSupported()) new Notification({ title, body }).show();
  const r = await forward(title, body, 3);
  return r.length ? r.join(' · ') : 'Desktop notification sent (no forwarding targets enabled)';
}

module.exports = { check, test };
