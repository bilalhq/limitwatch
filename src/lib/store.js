// JSON settings store in the app's userData folder. Every write is checked against DEFAULTS,
// so a renderer can only set known keys with the right types.
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  refreshMinutes: 2,
  trayMetric: 'auto',
  showPace: true,
  startAtLogin: true,
  autoUpdate: true,
  alerts: {
    enabled: true,
    warn: 80,
    critical: 95,
    kinds: { session: true, weekly: true, model: true },
    resetNote: true,
    forward: {
      enabled: false,
      ntfy: { enabled: false, server: 'https://ntfy.sh', topic: '' },
      slack: { enabled: false, webhook: '' },
      discord: { enabled: false, webhook: '' }
    }
  },
  widget: {
    visible: false,
    style: 'bars',
    lead: 'five_hour',
    keys: ['five_hour', 'seven_day'],
    bounds: null
  }
};

const ENUMS = { trayMetric: ['auto', 'session', 'weekly'], 'widget.style': ['bars', 'ring'] };
const RANGES = { refreshMinutes: [1, 60], 'alerts.warn': [1, 100], 'alerts.critical': [1, 100] };
const URL_KEYS = new Set(['alerts.forward.ntfy.server', 'alerts.forward.slack.webhook', 'alerts.forward.discord.webhook']);

function clean(base, over, prefix = '') {
  if (over === undefined) return base;
  const key = prefix.slice(0, -1);
  if (key === 'widget.bounds') {
    if (over === null) return null;
    const b = {};
    for (const k of ['x', 'y', 'width', 'height']) { if (!Number.isFinite(over?.[k])) return base; b[k] = Math.round(over[k]); }
    return b;
  }
  if (key === 'widget.keys') {
    return Array.isArray(over) ? over.filter((k) => typeof k === 'string' && /^[a-z0-9_]{1,64}$/.test(k)).slice(0, 20) : base;
  }
  if (base !== null && typeof base === 'object') {
    if (!over || typeof over !== 'object' || Array.isArray(over)) return base;
    const out = { ...base };
    for (const k of Object.keys(base)) out[k] = clean(base[k], over[k], prefix + k + '.');
    return out;
  }
  if (typeof base === 'boolean') return typeof over === 'boolean' ? over : base;
  if (typeof base === 'number') {
    const n = Number(over);
    if (!Number.isFinite(n)) return base;
    const [lo, hi] = RANGES[key] || [-Infinity, Infinity];
    return Math.min(hi, Math.max(lo, Math.round(n)));
  }
  if (typeof base === 'string') {
    if (typeof over !== 'string') return base;
    const v = over.trim().slice(0, 500);
    if (ENUMS[key]) return ENUMS[key].includes(v) ? v : base;
    if (URL_KEYS.has(key) && v && !/^https:\/\/[^\s]+$/i.test(v)) return base;
    return v;
  }
  return base;
}

let dir, data, extra;

function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } }
function writeJson(f, obj) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, f); // atomic replace, so a crash can't leave half a file
}

function load(userData) {
  dir = userData;
  data = clean(DEFAULTS, readJson(path.join(dir, 'settings.json')));
  extra = readJson(path.join(dir, 'state.json'));
  return data;
}

module.exports = {
  DEFAULTS,
  clean,
  load,
  all: () => data,
  get: (k) => data[k],
  patch(p) { data = clean(data, p); writeJson(path.join(dir, 'settings.json'), data); return data; },
  // internal state that renderers never see or write (alert history etc.)
  getState: (k) => extra[k],
  setState(k, v) { extra[k] = v; writeJson(path.join(dir, 'state.json'), extra); }
};
