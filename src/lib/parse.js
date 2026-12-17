// Pure functions that turn claude.ai responses into limits. No Electron, so they are unit-tested.

const LABELS = {
  five_hour: 'Current session',
  seven_day: 'Weekly · all models',
  seven_day_opus: 'Weekly · Opus',
  seven_day_sonnet: 'Weekly · Sonnet',
  seven_day_fable: 'Weekly · Fable',
  seven_day_haiku: 'Weekly · Haiku',
  seven_day_design: 'Weekly · Claude Design',
  seven_day_oauth_apps: 'Weekly · OAuth apps'
};

function pretty(key) {
  let s = key.replace(/^seven_day_?/, 'Weekly · ').replace(/^five_hour_?/, 'Session · ').replace(/_/g, ' ').trim();
  s = s.replace(/· (\w)/, (_m, c) => '· ' + c.toUpperCase()).replace(/ ·$/, '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function toLimit(key, pct, resetsAtRaw, label) {
  const windowMs = key.startsWith('five_hour') ? 5 * 3600e3 : key.startsWith('seven_day') ? 7 * 86400e3 : null;
  const kind = key === 'five_hour' ? 'session' : key === 'seven_day' ? 'weekly' : 'model';
  const resetsAt = resetsAtRaw ? Date.parse(resetsAtRaw) : NaN;
  return {
    key, kind, windowMs,
    label: LABELS[key] || label || pretty(key),
    pct: Math.max(0, Math.min(100, pct)),
    resetsAt: Number.isFinite(resetsAt) ? resetsAt : null
  };
}

// Newer responses list per-model limits (e.g. Fable) only in `limits`, as
// { kind: 'weekly_scoped', group: 'weekly', percent, resets_at, scope_key, scope: { model|surface: { display_name } } }.
const GROUP_PREFIX = { session: 'five_hour', weekly: 'seven_day' };
const PLAIN_KIND = { session: 'five_hour', weekly_all: 'seven_day' };

function scopedKey(e) {
  if (PLAIN_KIND[e.kind]) return PLAIN_KIND[e.kind];
  const prefix = GROUP_PREFIX[e.group];
  const scope = typeof e.scope_key === 'string' ? e.scope_key.toLowerCase().replace(/[^a-z0-9_]/g, '_') : '';
  return prefix && scope ? `${prefix}_${scope}` : null;
}

function scopedLabel(e) {
  const s = e.scope || {};
  const name = (s.model && s.model.display_name) || (s.surface && s.surface.display_name);
  if (typeof name !== 'string' || !name) return null;
  return (e.group === 'session' ? 'Session · ' : 'Weekly · ') + name;
}

function parseUsage(obj) {
  const out = [];
  if (!obj || typeof obj !== 'object') return out;
  for (const [key, v] of Object.entries(obj)) {
    if (!v || typeof v !== 'object' || typeof v.utilization !== 'number' || !Number.isFinite(v.utilization)) continue;
    out.push(toLimit(key, v.utilization, v.resets_at));
  }
  if (Array.isArray(obj.limits)) {
    const seen = new Set(out.map((l) => l.key));
    for (const e of obj.limits) {
      if (!e || typeof e !== 'object' || typeof e.percent !== 'number' || !Number.isFinite(e.percent)) continue;
      const key = scopedKey(e);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(toLimit(key, e.percent, e.resets_at, scopedLabel(e)));
    }
  }
  const rank = { session: 0, weekly: 1, model: 2 };
  return out.sort((a, b) => rank[a.kind] - rank[b.kind] || a.label.localeCompare(b.label));
}

// Pace: where an even pace would put you now, and when you'd hit 100% at the current rate.
function addPace(l, now = Date.now()) {
  if (!l.resetsAt || !l.windowMs) return l;
  const start = l.resetsAt - l.windowMs;
  const elapsed = Math.min(Math.max(now - start, 0), l.windowMs);
  l.expectedPct = (elapsed / l.windowMs) * 100;
  if (l.pct > 0 && l.pct < 100 && elapsed > 60e3) {
    const hitAt = now + ((100 - l.pct) / l.pct) * elapsed;
    if (hitAt < l.resetsAt) l.forecastAt = hitAt;
  }
  const margin = l.kind === 'session' ? 10 : 0;
  l.ahead = l.pct >= 5 && l.pct > l.expectedPct + margin;
  return l;
}

function pickOrg(orgs) {
  if (!Array.isArray(orgs) || orgs.length === 0) throw new Error('No organizations on this account');
  const caps = (o) => (Array.isArray(o.capabilities) ? o.capabilities : []);
  const paid = orgs.find((o) => caps(o).some((c) => /max|pro|team|enterprise|raven/i.test(c)));
  const chat = orgs.find((o) => caps(o).includes('chat'));
  return paid || chat || orgs[0];
}

function planName(org) {
  const caps = Array.isArray(org.capabilities) ? org.capabilities : [];
  if (caps.some((c) => /max/i.test(c))) return 'Max';
  if (caps.some((c) => /raven|team/i.test(c))) return 'Team';
  if (caps.some((c) => /enterprise/i.test(c))) return 'Enterprise';
  if (caps.some((c) => /pro/i.test(c))) return 'Pro';
  return 'Free';
}

module.exports = { parseUsage, addPace, pickOrg, planName, pretty };
