// Estimates what Claude Code work would cost on the API, from local session logs.
// Reads only ~/.claude/projects/**/*.jsonl, no network.
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');

// USD per million tokens: [input, output, cache read]. Cache writes: 5m = 1.25x input, 1h = 2x input.
const PRICES = [
  ['fable-5-2', 8, 40, 0.2], ['mythos-5-2', 8, 40, 0.2],
  ['fable-5-1', 10, 50, 0.25], ['mythos-5-1', 10, 50, 0.25],
  ['fable-5', 10, 50, 1], ['mythos-5', 10, 50, 1],
  ['opus-5-5', 4, 20, 0.2], ['opus-5', 5, 25, 0.5],
  ['opus-4-8', 5, 25, 0.5], ['opus-4-7', 5, 25, 0.5], ['opus-4-6', 5, 25, 0.5], ['opus-4-5', 5, 25, 0.5],
  ['opus-4-1', 15, 75, 1.5], ['opus-4', 15, 75, 1.5],
  ['sonnet-5-5', 2, 10, 0.1], ['sonnet-5', 2, 10, 0.2],
  ['sonnet-4', 3, 15, 0.3], ['3-7-sonnet', 3, 15, 0.3],
  ['haiku-5-5', 0.1, 0.5, 0.01], ['haiku-4-5', 1, 5, 0.1], ['3-5-haiku', 0.8, 4, 0.08],
  // family fallbacks for models newer than this table
  ['fable', 8, 40, 0.2], ['mythos', 8, 40, 0.2], ['opus', 4, 20, 0.2], ['sonnet', 2, 10, 0.1], ['haiku', 0.1, 0.5, 0.01]
];

function priceFor(model) {
  const m = (model || '').toLowerCase();
  const row = PRICES.find(([k]) => m.includes(k));
  return row ? { input: row[1], output: row[2], read: row[3] } : null;
}

function familyOf(model) {
  const m = (model || '').toLowerCase();
  return ['fable', 'mythos', 'opus', 'sonnet', 'haiku'].find((f) => m.includes(f)) || 'other';
}

function costOf(model, u) {
  const p = priceFor(model);
  if (!p) return 0;
  const cc = u.cache_creation || {};
  let w5 = cc.ephemeral_5m_input_tokens, w1h = cc.ephemeral_1h_input_tokens;
  if (w5 == null && w1h == null) { w5 = u.cache_creation_input_tokens || 0; w1h = 0; }
  return ((u.input_tokens || 0) * p.input + (u.output_tokens || 0) * p.output +
    (u.cache_read_input_tokens || 0) * p.read + (w5 || 0) * p.input * 1.25 + (w1h || 0) * p.input * 2) / 1e6;
}

function dayKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const fileCache = new Map(); // path -> { mtimeMs, size, rows: Map<day|family, {cost,tokens}> }

async function parseFile(file) {
  const rows = new Map();
  const seen = new Set();
  const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.includes('"usage"')) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    const msg = e.message;
    if (e.type !== 'assistant' || !msg || !msg.usage || !e.timestamp) continue;
    const model = msg.model || '';
    if (model.startsWith('<')) continue; // <synthetic>
    const id = `${msg.id}|${e.requestId}`;
    if (seen.has(id)) continue; seen.add(id);
    const u = msg.usage;
    const tokens = (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
    const k = `${dayKey(e.timestamp)}|${familyOf(model)}`;
    const r = rows.get(k) || { cost: 0, tokens: 0 };
    r.cost += costOf(model, u); r.tokens += tokens;
    rows.set(k, r);
  }
  return rows;
}

async function listJsonl(dir, sinceMs, out = []) {
  let entries; try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const ent of entries) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) await listJsonl(p, sinceMs, out);
    else if (ent.name.endsWith('.jsonl')) {
      try { const st = await fs.promises.stat(p); if (st.mtimeMs >= sinceMs) out.push({ p, st }); } catch {}
    }
  }
  return out;
}

async function computeSpend(days = 7) {
  const root = path.join(os.homedir(), '.claude', 'projects');
  if (!fs.existsSync(root)) return { available: false };
  const since = Date.now() - (days + 1) * 86400e3;
  const files = await listJsonl(root, since);
  const live = new Set(files.map((f) => f.p));
  for (const p of fileCache.keys()) if (!live.has(p)) fileCache.delete(p); // drop files that aged out
  const totals = new Map();
  for (const { p, st } of files) {
    let c = fileCache.get(p);
    if (!c || c.mtimeMs !== st.mtimeMs || c.size !== st.size) {
      c = { mtimeMs: st.mtimeMs, size: st.size, rows: await parseFile(p) };
      fileCache.set(p, c);
    }
    for (const [k, v] of c.rows) {
      const t = totals.get(k) || { cost: 0, tokens: 0 };
      t.cost += v.cost; t.tokens += v.tokens; totals.set(k, t);
    }
  }
  const dayList = [];
  for (let i = days - 1; i >= 0; i--) dayList.push(dayKey(Date.now() - i * 86400e3));
  const today = dayList[dayList.length - 1];
  const inRange = new Set(dayList);
  const res = { available: true, today: { cost: 0, tokens: 0 }, week: { cost: 0, tokens: 0 }, byFamily: {}, daily: dayList.map((d) => ({ date: d, cost: 0 })) };
  for (const [k, v] of totals) {
    const [day, fam] = k.split('|');
    if (!inRange.has(day)) continue;
    res.week.cost += v.cost; res.week.tokens += v.tokens;
    if (day === today) { res.today.cost += v.cost; res.today.tokens += v.tokens; }
    const f = res.byFamily[fam] || (res.byFamily[fam] = { cost: 0, tokens: 0 });
    f.cost += v.cost; f.tokens += v.tokens;
    res.daily.find((x) => x.date === day).cost += v.cost;
  }
  return res;
}

module.exports = { computeSpend, costOf, priceFor, familyOf };
