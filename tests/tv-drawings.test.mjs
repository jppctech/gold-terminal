import test from 'node:test';
import assert from 'node:assert/strict';
import { FRAMES } from '../lib/market.mjs';
import { parseWorkspace } from '../lib/workspace.mjs';
import {
  TOOL_GROUPS, frameOnlyToVisibility, frameToInterval, normalizeToTvDrawings,
  nudgeTvDrawing, resolveQuickFrame, tvDrawingVisible, tvPositionMetrics,
  visibilityToFrameOnly
} from '../lib/tv-drawings.mjs';

const base = 1704067200;

test('all 22 timeframes map to DrawingManager intervals and frameOnly visibility round-trips', () => {
  assert.equal(frameToInterval('30s'), '30S');
  assert.equal(frameToInterval('5m'), '5');
  assert.equal(frameToInterval('4h'), '240');
  assert.equal(frameToInterval('1Y'), '12M');
  for (const f of FRAMES) {
    const vis = frameOnlyToVisibility(f);
    assert.ok(vis, f);
    assert.equal(visibilityToFrameOnly(vis, f), f);
  }
});

test('legacy V4/V5 drawings migrate cleanly to lightweight-charts-drawing schemas', () => {
  const legacy = [
    { id: 't1', type: 'trend', points: [{ time: base, price: 2000 }, { time: base + 300, price: 2010 }], color: '#2563eb' },
    { id: 'b1', type: 'box', points: [{ time: base, price: 2010 }, { time: base + 300, price: 2000 }], fillColor: '#facc15', fillOpacity: 0.25, text: 'Demand' },
    { id: 'e1', type: 'ellipse', points: [{ time: base, price: 2000 }, { time: base + 600, price: 2020 }] },
    { id: 'c1', type: 'channel', points: [{ time: base, price: 2000 }, { time: base + 300, price: 2010 }, { time: base + 300, price: 2020 }] },
    { id: 'l1', type: 'long', points: [{ time: base, price: 2000 }, { time: base + 300, price: 1995 }, { time: base + 300, price: 2020 }], riskBudget: 40, frameOnly: '15m', locked: true },
    { id: 's1', type: 'short', points: [{ time: base, price: 2000 }, { time: base + 300, price: 2005 }, { time: base + 300, price: 1985 }], riskBudget: 25 },
    { id: 'bad', type: 'box', points: [] }
  ];
  const { drawings, dropped } = normalizeToTvDrawings(legacy, 1000);
  assert.equal(dropped, 1);
  assert.equal(drawings.length, 6);
  assert.equal(drawings[0].kind, 'trend-line');
  assert.equal(drawings[1].kind, 'rectangle');
  assert.equal(drawings[1].text, 'Demand');
  assert.equal(drawings[2].points.length, 3);
  assert.equal(drawings[3].points[2].time, base);
  assert.equal(drawings[4].kind, 'long-position');
  assert.equal(drawings[4].locked, true);
  assert.equal(visibilityToFrameOnly(drawings[4].visibility), '15m');

  const longMetrics = tvPositionMetrics(drawings[4], 10, 100);
  assert.equal(longMetrics.rr, 4);
  assert.equal(longMetrics.qty, 8);
  assert.equal(longMetrics.loss, 40);
  assert.equal(longMetrics.profit, 160);
  assert.equal(longMetrics.lots, 0.08);

  const shortMetrics = tvPositionMetrics(drawings[5], 10, 100);
  assert.equal(shortMetrics.rr, 3);
  assert.equal(shortMetrics.qty, 5);
  assert.equal(shortMetrics.profit, 75);
});

test('replay visibility hides future unanchored drawings while preserving anchored notes', () => {
  const futureLine = { id: 'f', kind: 'trend-line', points: [{ time: base, price: 2000 }, { time: base + 600, price: 2010 }] };
  const anchoredNote = { id: 'a', kind: 'text', points: [{ time: base + 600, price: 2010 }], anchored: { x: 0.5, y: 0.5 } };
  assert.equal(tvDrawingVisible(futureLine, base + 300), false);
  assert.equal(tvDrawingVisible(futureLine, base + 600), true);
  assert.equal(tvDrawingVisible(anchoredNote, base + 300), true);
});

test('arrow nudging updates unlocked drawings across bars and ticks while protecting locked items', () => {
  const coords = {
    timeToBarIndex: (t) => Math.round((t - base) / 300),
    barIndexToTime: (i) => base + i * 300
  };
  const d = { id: 'h1', kind: 'horizontal-line', points: [{ time: base, price: 2000 }] };
  const nudged = nudgeTvDrawing(d, 2, 0.25, coords, 2);
  assert.deepEqual(nudged.points, [{ time: base + 600, price: 2000.25 }]);
  const locked = { ...d, locked: true };
  assert.equal(nudgeTvDrawing(locked, 2, 1, coords, 2), locked);
});

test('resolveQuickFrame maps TradingView interval shorthands and TOOL_GROUPS covers core TV tools', () => {
  assert.equal(resolveQuickFrame('5'), '5m');
  assert.equal(resolveQuickFrame('60'), '1h');
  assert.equal(resolveQuickFrame('240'), '4h');
  assert.equal(resolveQuickFrame('1d'), '1D');
  assert.equal(resolveQuickFrame('1w'), '1W');
  assert.equal(resolveQuickFrame('30s'), '30s');
  assert.equal(resolveQuickFrame('1M'), '1M');
  assert.equal(resolveQuickFrame('invalid'), null);
  const all = new Set(TOOL_GROUPS.flatMap((g) => g.items.map((i) => i.id)));
  for (const id of ['long-position', 'short-position', 'trend-line', 'horizontal-line', 'horizontal-ray', 'cross-line', 'fib-retracement', 'brush', 'rectangle']) {
    assert.ok(all.has(id), id);
  }
});

import { readFileSync } from 'node:fs';
import { OVERLAY_SPECS } from 'lightweight-charts-drawing';
import { EMOJI_CATEGORIES, VECTOR_GLYPH_ICONS, toolHint } from '../lib/tv-drawings.mjs';

test('parseWorkspace preserves TradingView drawings, Pine scripts, and toolbar preferences', () => {
  const raw = JSON.stringify({
    magnet: 'weak',
    stayInDrawingMode: true,
    lockAllDrawings: false,
    showFavBar: true,
    showIndicators: false,
    tvShortcutsOnly: true,
    favTools: ['long-position', 'short-position', 'trend-line'],
    pineScripts: [{ id: 'p1', name: 'Test Script', code: '//@version=5\nindicator("T")\nplot(close)', enabled: true, inputs: { len: 14 } }],
    drawings: [{ id: 'tv1', kind: 'horizontal-ray', points: [{ time: base, price: 2050 }], style: { color: '#2962ff', width: 2, lineStyle: 'solid' } }]
  });
  const parsed = parseWorkspace(raw);
  assert.equal(parsed.droppedDrawings, 0);
  assert.equal(parsed.data.magnet, 'weak');
  assert.equal(parsed.data.stayInDrawingMode, true);
  assert.equal(parsed.data.showIndicators, false);
  assert.equal(parsed.data.tvShortcutsOnly, true);
  assert.deepEqual(parsed.data.favTools, ['long-position', 'short-position', 'trend-line']);
  assert.equal(parsed.data.drawings[0].kind, 'horizontal-ray');
  assert.equal(parsed.data.pineScripts.length, 1);
  assert.equal(parsed.data.pineScripts[0].name, 'Test Script');
});

test('TOOL_GROUPS covers all 86 lightweight-charts-drawing OVERLAY_SPECS tools and every tool has a dedicated SVG icon', () => {
  const specIds = Object.keys(OVERLAY_SPECS);
  assert.ok(specIds.length >= 86, `expected >= 86 OVERLAY_SPECS, got ${specIds.length}`);
  const groupedIds = new Set(TOOL_GROUPS.flatMap((g) => g.items.map((i) => i.id)));
  const missingFromGroups = specIds.filter((id) => !groupedIds.has(id));
  assert.deepEqual(missingFromGroups, [], `Missing tools in TOOL_GROUPS: ${missingFromGroups.join(', ')}`);

  // Every group must preserve both .sections and flattened .items
  for (const g of TOOL_GROUPS) {
    assert.ok(Array.isArray(g.items) && g.items.length > 0, g.id);
    assert.ok(Array.isArray(g.sections) && g.sections.length > 0, g.id);
  }

  // Every tool must have an explicit icon definition in app/tv-icons.jsx
  const iconSrc = readFileSync(new URL('../app/tv-icons.jsx', import.meta.url), 'utf8');
  const missingIcons = specIds.filter((id) => !iconSrc.includes(`'${id}':`) && !iconSrc.includes(`"${id}":`) && !iconSrc.includes(` ${id}:`));
  assert.deepEqual(missingIcons, [], `Missing SVG icons in tv-icons.jsx: ${missingIcons.join(', ')}`);

  assert.ok(EMOJI_CATEGORIES.length >= 4);
  assert.ok(VECTOR_GLYPH_ICONS.length >= 20);
  assert.ok(toolHint('zoom-in').toLowerCase().includes('zoom'));
  assert.ok(toolHint('font-icon').length > 0);
});

