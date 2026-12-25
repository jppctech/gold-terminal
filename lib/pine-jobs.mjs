import { runPineScript } from './pine-engine.mjs';
import { pineChartContext } from './pine-chart.mjs';
import { loadCachedBars, mergeBarBuffers } from './bar-cache.mjs';
import { unpackBars } from './bar-transfer.mjs';

function testWindow(bars, { range, customFrom, customTo }) {
  if (range === 'custom') {
    const start = Date.parse(customFrom + 'T00:00:00Z');
    const end = Date.parse(customTo + 'T23:59:59Z');
    return { startTime: start / 1000, endTime: end / 1000 };
  }
  const days = { '1d': 1, '7d': 7, '30d': 30, '90d': 90 }[range];
  return days && bars.length ? { startTime: bars.at(-1).time - days * 86400 } : {};
}

// Keep exactly the outputs consumed by each view. In particular, never clone
// hundreds of thousands of plot points just to show the editor's diagnostics.
function forView(result, mode) {
  const { plots, tables, hlines, markers, backtest, ...info } = result;
  if (mode === 'editor' || mode === 'inspect') return info;
  if (mode === 'tester') return { ...info, backtest };
  const latestTables = new Map();
  for (const table of tables) latestTables.set(table.position, table);
  return {
    ...info, plots, hlines, markers, tables: [...latestTables.values()],
    backtest: backtest && { summary: backtest.summary, trades: backtest.trades.slice(-120) }
  };
}

export async function runPineJob({ mode, scripts, chart, settings, packed, history, replay }) {
  let bars;
  if (history) {
    const cached = await loadCachedBars(history.source, chart.frame, history.fallback);
    const stored = history.bytes ? JSON.parse(new TextDecoder().decode(history.bytes)).bars : [];
    bars = mergeBarBuffers(cached, stored);
    if (!bars.length) throw Error('Stored history is unavailable. Try again or select Chart bars.');
  } else {
    bars = unpackBars(packed);
  }
  const options = { ...pineChartContext(chart), ...settings, ...testWindow(bars, settings) };
  if (mode === 'chart' && !replay) options.confirmedThrough = Date.now() / 1000;
  const results = new Map();
  for (const script of scripts) {
    const result = runPineScript(script.code, bars, { ...options, inputOverrides: script.inputs || {} });
    results.set(script.id, forView(result, mode));
  }
  return results;
}
