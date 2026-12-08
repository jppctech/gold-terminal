import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CHART_STYLE_ICON_MAP,
  CHART_STYLE_SECTIONS,
  CHART_STYLES,
  KINDS,
  transformBarsForKind
} from '../lib/chart-styles.mjs';
import { parseWorkspace } from '../lib/workspace.mjs';

function makeSampleBars(count = 180) {
  const bars = [];
  let price = 2650;
  const t0 = 1764000000;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i / 6) * 14 + Math.cos(i / 17) * 9;
    const open = price;
    const close = Number((2650 + wave + (i % 5 - 2) * 1.4).toFixed(2));
    const high = Number((Math.max(open, close) + 3.2 + (i % 4)).toFixed(2));
    const low = Number((Math.min(open, close) - 3.1 - ((i + 1) % 4)).toFixed(2));
    bars.push({
      time: t0 + i * 300,
      open,
      high,
      low,
      close,
      tick_volume: 60 + (i % 15) * 25
    });
    price = close;
  }
  return bars;
}

test('all 21 TradingView chart styles exist across 6 sections and every style has an SVG icon', () => {
  const expectedOrder = [
    'Bars', 'Candles', 'Hollow candles', 'Volume candles',
    'Line', 'Line with markers', 'Step line',
    'Area', 'HLC area', 'Baseline',
    'Columns', 'High-low',
    'Volume footprint', 'Time price opportunity', 'Session volume profile',
    'Heikin Ashi', 'Renko', 'Line break', 'Kagi', 'Point & figure', 'Range'
  ];

  assert.equal(CHART_STYLE_SECTIONS.length, 6);
  assert.deepEqual(KINDS, expectedOrder);
  assert.equal(CHART_STYLES.length, 21);

  const iconsSrc = readFileSync(new URL('../app/tv-icons.jsx', import.meta.url), 'utf8');
  for (const style of CHART_STYLES) {
    assert.ok(CHART_STYLE_ICON_MAP[style.id], `Missing icon mapping for ${style.id}`);
    assert.ok(
      iconsSrc.includes(`case '${style.icon}':`),
      `Missing SVG icon case '${style.icon}' in app/tv-icons.jsx for style '${style.id}'`
    );
  }
});

test('transformBarsForKind produces valid ascending data for all 21 TradingView chart styles', () => {
  const bars = makeSampleBars(220);

  for (const kind of KINDS) {
    const out = transformBarsForKind(kind, bars);
    assert.ok(Array.isArray(out) && out.length > 0, `${kind} should produce non-empty series data`);
    for (let i = 1; i < out.length; i++) {
      assert.ok(out[i].time > out[i - 1].time, `${kind} timestamps must be strictly ascending at index ${i}`);
    }
  }

  // Spot-check specialized structures
  const hollow = transformBarsForKind('Hollow candles', bars);
  assert.ok(hollow.some((b) => b.color === 'transparent'));
  assert.ok(hollow.some((b) => b.color !== 'transparent'));

  const volCandles = transformBarsForKind('Volume candles', bars);
  assert.ok(volCandles.every((b) => b.volRatio >= 0.28 && b.volRatio <= 1.85));

  const fp = transformBarsForKind('Volume footprint', bars);
  assert.ok(fp.every((b) => Array.isArray(b.levels) && b.levels.length === 5));

  const tpo = transformBarsForKind('Time price opportunity', bars);
  assert.ok(tpo.some((b) => b.profile && b.profile.bins.length > 0 && Number.isFinite(b.profile.poc)));

  const svp = transformBarsForKind('Session volume profile', bars);
  assert.ok(svp.some((b) => b.profile && Number.isFinite(b.profile.vah) && Number.isFinite(b.profile.val)));

  const pnf = transformBarsForKind('Point & figure', bars);
  assert.ok(pnf.every((c) => (c.type === 'X' || c.type === 'O') && c.high >= c.low && c.box > 0));

  const kagi = transformBarsForKind('Kagi', bars);
  assert.ok(kagi.every((c) => typeof c.yang === 'boolean' && Number.isFinite(c.open) && Number.isFinite(c.close)));
});

test('parseWorkspace persists all 21 chart styles and favorite chart styles', () => {
  const parsed = parseWorkspace({
    kind: 'Volume footprint',
    favKinds: ['Candles', 'Heikin Ashi', 'Renko', 'InvalidKind']
  });
  assert.equal(parsed.data.kind, 'Volume footprint');
  assert.deepEqual(parsed.data.favKinds, ['Candles', 'Heikin Ashi', 'Renko']);
});
