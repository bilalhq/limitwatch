const test = require('node:test');
const assert = require('node:assert/strict');
const { parseUsage, addPace, pickOrg, planName, pretty } = require('../src/lib/parse');
const { costOf, priceFor, familyOf } = require('../src/lib/spend');
const { clean, DEFAULTS } = require('../src/lib/store');
const { ringPng, makeIco } = require('../src/lib/png');

test('parseUsage keeps limits with utilization and orders them', () => {
  const limits = parseUsage({
    seven_day_opus: { utilization: 12, resets_at: '2026-12-07T14:00:00Z' },
    five_hour: { utilization: 41.5, resets_at: '2026-11-30T19:40:00Z' },
    seven_day: { utilization: 20, resets_at: '2026-12-07T14:00:00Z' },
    seven_day_oauth_apps: null,
    extra_usage: { is_enabled: false },
    seven_day_new_thing: { utilization: 150, resets_at: 'garbage' }
  });
  assert.deepEqual(limits.map((l) => l.key), ['five_hour', 'seven_day', 'seven_day_new_thing', 'seven_day_opus']);
  assert.equal(limits[0].label, 'Current session');
  assert.equal(limits[0].kind, 'session');
  assert.equal(limits[0].windowMs, 5 * 3600e3);
  assert.equal(limits[2].pct, 100, 'clamped to 100');
  assert.equal(limits[2].resetsAt, null, 'bad date becomes null');
  assert.equal(limits[2].label, 'Weekly · New thing');
});

test('parseUsage reads scoped limits from the limits list (Fable weekly)', () => {
  const resets = '2026-12-21T09:00:00+00:00';
  const limits = parseUsage({
    five_hour: { utilization: 14, resets_at: '2026-12-17T12:00:00+00:00' },
    seven_day: { utilization: 30, resets_at: resets },
    seven_day_opus: null,
    limits: [
      { kind: 'session', group: 'session', percent: 14, resets_at: '2026-12-17T12:00:00+00:00', scope: null },
      { kind: 'weekly_all', group: 'weekly', percent: 30, resets_at: resets, scope: null },
      { kind: 'weekly_scoped', group: 'weekly', percent: 49, percent_precise: 48.1, resets_at: resets,
        scope: { model: { id: null, display_name: 'Fable' }, surface: null }, scope_key: 'fable' },
      { kind: 'weekly_scoped', group: 'weekly', percent: 5, resets_at: resets,
        scope: { model: null, surface: { display_name: 'Claude Design' } }, scope_key: 'new_surface' },
      { kind: 'weekly_scoped', group: 'weekly', percent: null, scope_key: 'broken' },
      'junk'
    ]
  });
  assert.deepEqual(limits.map((l) => l.key), ['five_hour', 'seven_day', 'seven_day_new_surface', 'seven_day_fable']);
  const fable = limits.find((l) => l.key === 'seven_day_fable');
  assert.equal(fable.label, 'Weekly · Fable');
  assert.equal(fable.kind, 'model');
  assert.equal(fable.pct, 49);
  assert.equal(fable.windowMs, 7 * 86400e3);
  assert.equal(fable.resetsAt, Date.parse(resets));
  assert.equal(limits[2].label, 'Weekly · Claude Design');
});

test('parseUsage prefers the top-level field when both forms exist', () => {
  const limits = parseUsage({
    seven_day_fable: { utilization: 40, resets_at: null },
    limits: [{ kind: 'weekly_scoped', group: 'weekly', percent: 49, scope_key: 'fable' }]
  });
  assert.deepEqual(limits.map((l) => [l.key, l.pct]), [['seven_day_fable', 40]]);
});

test('parseUsage tolerates junk', () => {
  assert.deepEqual(parseUsage(null), []);
  assert.deepEqual(parseUsage('x'), []);
  assert.deepEqual(parseUsage({ a: { utilization: NaN } }), []);
});

test('pretty labels', () => {
  assert.equal(pretty('seven_day_cowork'), 'Weekly · Cowork');
  assert.equal(pretty('five_hour_opus'), 'Session · Opus');
});

test('addPace: forecast when burning fast, none when slow', () => {
  const now = Date.parse('2026-11-30T12:00:00Z');
  const base = { kind: 'session', windowMs: 5 * 3600e3, resetsAt: now + 4 * 3600e3 }; // 1h elapsed
  const fast = addPace({ ...base, pct: 50 }, now);
  assert.equal(Math.round(fast.expectedPct), 20);
  assert.equal(fast.forecastAt, now + 3600e3, '50% per hour -> 100% in 1 more hour');
  assert.equal(fast.ahead, true);
  const slow = addPace({ ...base, pct: 10 }, now);
  assert.equal(slow.forecastAt, undefined);
  assert.equal(slow.ahead, false);
});

test('pickOrg prefers a paid org, planName maps capabilities', () => {
  const orgs = [{ uuid: 'a', capabilities: ['api'] }, { uuid: 'b', capabilities: ['chat', 'claude_max'] }];
  assert.equal(pickOrg(orgs).uuid, 'b');
  assert.equal(planName(orgs[1]), 'Max');
  assert.equal(planName({ capabilities: ['chat', 'claude_pro'] }), 'Pro');
  assert.equal(planName({}), 'Free');
  assert.throws(() => pickOrg([]));
});

test('spend pricing and cost math', () => {
  assert.equal(familyOf('claude-opus-5-5'), 'opus');
  assert.equal(priceFor('claude-sonnet-5-5').input, 2);
  assert.equal(priceFor('claude-sonnet-5').read, 0.2);
  assert.equal(priceFor('claude-opus-4-1-20250805').input, 15);
  assert.equal(priceFor('claude-opus-9').input, 4, 'unknown model falls back to family');
  assert.equal(priceFor('gpt-4'), null);
  // 1M each of input, output, cache read, 1h write on Opus 5.5: 4 + 20 + 0.2 + 8
  const c = costOf('claude-opus-5-5', {
    input_tokens: 1e6, output_tokens: 1e6, cache_read_input_tokens: 1e6,
    cache_creation_input_tokens: 1e6, cache_creation: { ephemeral_1h_input_tokens: 1e6, ephemeral_5m_input_tokens: 0 }
  });
  assert.equal(Math.round(c * 100) / 100, 32.2);
  // no breakdown -> treated as 5-minute writes (1.25x)
  assert.equal(costOf('claude-opus-5-5', { cache_creation_input_tokens: 1e6 }), 5);
});

test('settings are validated against defaults', () => {
  const s = clean(DEFAULTS, {
    refreshMinutes: 0, trayMetric: 'nope', showPace: 'yes', evil: 1,
    alerts: { warn: 500, forward: { slack: { webhook: 'http://insecure' }, discord: { webhook: 'https://discord.com/api/webhooks/1' } } },
    widget: { keys: ['five_hour', '<script>'], bounds: { x: 1, y: 2, width: 3, height: 4 }, style: 'ring' }
  });
  assert.equal(s.refreshMinutes, 1);
  assert.equal(s.trayMetric, 'auto');
  assert.equal(s.showPace, true);
  assert.equal('evil' in s, false);
  assert.equal(s.alerts.warn, 100);
  assert.equal(s.alerts.forward.slack.webhook, '');
  assert.equal(s.alerts.forward.discord.webhook, 'https://discord.com/api/webhooks/1');
  assert.deepEqual(s.widget.keys, ['five_hour']);
  assert.deepEqual(s.widget.bounds, { x: 1, y: 2, width: 3, height: 4 });
  assert.equal(s.widget.style, 'ring');
});

test('png and ico encoders produce valid headers', () => {
  const png = ringPng(50, { size: 16 });
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  const ico = makeIco([{ size: 16, data: png }, { size: 256, data: ringPng(50, { size: 256 }) }]);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 2);
  assert.equal(ico[16 + 6], 0, '256px entry stores 0 as its size');
});
