// Shared formatting helpers for the popup and widget.
const U = {
  color(pct) { return pct >= 85 ? 'var(--red)' : pct >= 60 ? 'var(--amber)' : 'var(--green)'; },
  countdown(ms) {
    if (ms == null) return '';
    ms = Math.max(0, ms);
    const h = Math.floor(ms / 3600e3), m = Math.floor((ms % 3600e3) / 60e3);
    if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h`;
    return h ? `${h}h ${m}m` : `${m}m`;
  },
  clock(ts) {
    const d = new Date(ts), now = new Date();
    const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (d.toDateString() === now.toDateString()) return t;
    return `${d.toLocaleDateString([], { weekday: 'short' })} ${t}`;
  },
  ago(ts) {
    if (!ts) return 'never';
    const s = Math.round((Date.now() - ts) / 1000);
    if (s < 10) return 'just now';
    if (s < 60) return `${s}s ago`;
    return `${Math.round(s / 60)}m ago`;
  },
  money(n) { return n >= 100 ? `$${Math.round(n).toLocaleString()}` : `$${n.toFixed(2)}`; },
  tokens(n) {
    if (n >= 1e9) return (n / 1e9).toFixed(1) + 'B';
    if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return (n / 1e3).toFixed(0) + 'K';
    return String(n);
  },
  short(label) { return label.replace('Current session', 'Session').replace('Weekly · all models', 'Weekly').replace('Weekly · ', ''); },
  esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
};
