import test from 'node:test';
import assert from 'node:assert/strict';
import { PINE_TEMPLATES, parsePine, runPineScript, tokenizePine } from '../lib/pine-engine.mjs';

test('hourly EMA history is evaluated on hourly closes and stays fixed during the active hour', () => {
  const start = Date.UTC(2026, 6, 6) / 1000;
  const closes = [10, 30, 80, 500];
  const bars = Array.from({ length: 48 }, (_, i) => {
    const close = i % 12 === 11 ? closes[Math.floor(i / 12)] : 1000;
    return { time: start + i * 300, open: close, high: close, low: close, close };
  });
  const script = `//@version=6
indicator("Confirmed hourly EMA")
plot(request.security(syminfo.tickerid, "60", ta.ema(close, 2)[1], lookahead=barmerge.lookahead_on))
plot(request.security(syminfo.tickerid, "60", ta.ema(close, 2)[2], lookahead=barmerge.lookahead_on))`;
  const options = { timeframeSeconds: 300 };
  const full = runPineScript(script, bars, options);
  assert.equal(full.ok, true, full.error);
  const [last, previous] = full.plots.map(p => p.data);
  assert.deepEqual(last[0], { time: start + 7200, value: 20 });
  assert.equal(last[11].value, 20);
  assert.ok(Math.abs(last[12].value - 60) < 1e-9);
  assert.deepEqual(previous[0], { time: start + 10800, value: 20 });
  const prefix = runPineScript(script, bars.slice(0, 39), options);
  assert.deepEqual(prefix.plots.map(p => p.data), [last.slice(0, 15), previous.slice(0, 3)]);
});

test('London and New York weekday windows follow independent daylight-saving rules on MT5', () => {
  const samples = [
    ['2026-03-09T08:00Z', 0], ['2026-03-09T08:30Z', 0],
    ['2026-03-09T13:30Z', 0], ['2026-03-09T14:00Z', 0],
    ['2026-07-06T07:00Z', 3600], ['2026-07-06T07:30Z', 3600],
    ['2026-07-06T13:30Z', 3600], ['2026-07-06T14:00Z', 3600],
    ['2026-07-11T13:30Z', 3600]
  ];
  const bars = samples.map(([iso, shift]) => ({
    time: Date.parse(iso) / 1000 + shift, open: 100, high: 100, low: 100, close: 100
  }));
  const script = `//@version=6
indicator("Opening range windows")
plot(not na(time(timeframe.period, "0800-0830:23456", "Europe/London")) ? high : na, style=plot.style_linebr)
plot(not na(time(timeframe.period, "0930-1000:23456", "America/New_York")) ? high : na, style=plot.style_linebr)`;
  const result = runPineScript(script, bars, { timeframeSeconds: 300, clockId: 'metaquotes-eet' });
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(result.plots.map(plot => plot.data.filter(point => point.value).map(point => point.time)),
    [[bars[0].time, bars[4].time], [bars[2].time, bars[6].time]]);
  assert.equal(result.plots[0].data[1].value, undefined);
  assert.equal(result.plots[1].data[1].value, undefined);
});

function makeWaveBars(count = 240, stepSec = 300, start = 1704067200) {
  const bars = [];
  let price = 2600;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i / 9) * 14 + Math.cos(i / 21) * 9 + (i * 0.08);
    const next = 2600 + wave;
    const open = price;
    const close = Number(next.toFixed(2));
    const high = Number((Math.max(open, close) + 3.2 + (i % 5) * 0.6).toFixed(2));
    const low = Number((Math.min(open, close) - 3.0 - (i % 4) * 0.5).toFixed(2));
    bars.push({
      time: start + i * stepSec,
      open: Number(open.toFixed(2)),
      high,
      low,
      close,
      tick_volume: 100 + (i % 17) * 25
    });
    price = close;
  }
  return bars;
}

test('tokenizer and parser handle Pine v5 indentation blocks, comments, and reports clear syntax errors', () => {
  const tokens = tokenizePine(`//@version=5\nindicator("Test", overlay=true)\nif close > open\n    x = close * 2\n`);
  assert.ok(tokens.some((t) => t.type === 'INDENT'));
  assert.ok(tokens.some((t) => t.type === 'DEDENT'));

  const ast = parsePine(`//@version=5\nindicator("Test")\nlen = input.int(14, "Length")\nplot(ta.sma(close, len))`);
  assert.equal(ast.type, 'Program');
  assert.ok(ast.body.length >= 3);

  const bad = runPineScript(`//@version=5\nplot(close + )`, makeWaveBars(10));
  assert.equal(bad.ok, false);
  assert.ok(typeof bad.error === 'string' && bad.error.length > 0);
});

test('runPineScript evaluates indicators, var/:=/[n] history indexing, inputs, and hlines', () => {
  const bars = makeWaveBars(120);
  const code = `//@version=5
indicator("Custom RSI & EMA", overlay=false)
len = input.int(14, "RSI Length")
r = ta.rsi(close, len)
var int countAbove = 0
if r > 55
    countAbove := countAbove + 1
delta = r - r[1]
plot(r, "RSI", color=#7e57c2, linewidth=2)
plot(delta, "Delta", color=#2962ff, style=plot.style_histogram)
hline(70, "OB", color=#f23645)
hline(30, "OS", color=#089981)
`;
  const res = runPineScript(code, bars, { inputOverrides: { 'RSI Length': 10 } });
  assert.equal(res.ok, true, res.error);
  assert.equal(res.meta.kind, 'indicator');
  assert.equal(res.meta.overlay, false);
  assert.equal(res.inputs.length, 1);
  assert.equal(res.inputs[0].defval, 14);
  assert.equal(res.plots.length, 2);
  assert.equal(res.plots[0].pane, true);
  assert.equal(res.plots[1].hist, true);
  assert.equal(res.hlines.length, 2);
  assert.ok(res.plots[0].data.length > 90);
});

test('runPineScript executes Pine strategies with intrabar SL/TP exits, commission, slippage, and full metrics', () => {
  const bars = makeWaveBars(260);
  const code = `//@version=5
strategy("Wave Crossover", overlay=true, initial_capital=10000)
fast = ta.ema(close, 8)
slow = ta.ema(close, 21)
longCond = ta.crossover(fast, slow)
shortCond = ta.crossunder(fast, slow)
if longCond
    strategy.entry("Long", strategy.long)
    strategy.exit("L-Exit", "Long", stop=close - 8, limit=close + 16)
if shortCond
    strategy.entry("Short", strategy.short)
    strategy.exit("S-Exit", "Short", stop=close + 8, limit=close - 16)
plot(fast, "Fast", color=#089981)
plot(slow, "Slow", color=#f23645)
`;
  const res = runPineScript(code, bars, {
    initialCapital: 10000,
    defaultQty: 2,
    commissionPct: 0.05,
    slippage: 0.1
  });
  assert.equal(res.ok, true, res.error);
  assert.equal(res.meta.kind, 'strategy');
  assert.ok(res.backtest, 'expected backtest payload');
  assert.ok(res.backtest.trades.length >= 2, `expected >= 2 trades, got ${res.backtest.trades.length}`);
  assert.ok(res.backtest.equityCurve.length >= 2);
  assert.ok(res.backtest.summary.totalCommission > 0);
  assert.equal(res.backtest.summary.totalTrades, res.backtest.trades.length);
  assert.equal(
    res.backtest.summary.winningTrades + res.backtest.summary.losingTrades,
    res.backtest.summary.totalTrades
  );
  assert.ok(res.markers.length >= 2);
});

test('all built-in PINE_TEMPLATES compile and run cleanly on XAUUSD bars', () => {
  const bars = makeWaveBars(300);
  assert.ok(PINE_TEMPLATES.length >= 5);
  for (const tpl of PINE_TEMPLATES) {
    const res = runPineScript(tpl.code, bars, { initialCapital: 10000, defaultQty: 1 });
    assert.equal(res.ok, true, `Template ${tpl.id} failed: ${res.error}`);
    assert.equal(res.barsProcessed, bars.length);
  }
});

test('startTime filter restricts strategy trades to the requested date window while warming up indicators', () => {
  const bars = makeWaveBars(260);
  const cutoff = bars[180].time;
  const tpl = PINE_TEMPLATES.find((t) => t.id === 'tpl-ema-cross');
  const full = runPineScript(tpl.code, bars);
  const windowed = runPineScript(tpl.code, bars, { startTime: cutoff });
  assert.equal(full.ok, true);
  assert.equal(windowed.ok, true);
  for (const t of windowed.backtest.trades) {
    assert.ok(t.entryTime >= cutoff, `trade entered before startTime cutoff`);
  }
});

test('custom indicator and buy/sell strategy backtest live MT5 stored + streaming bars with Profit, Loss, and Max Drawdown chart indications', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { openMT5Store } = await import('../server/mt5-store.mjs');

  const db = new DatabaseSync(':memory:');
  const mt5 = openMT5Store(db);
  mt5.bind('LiveMT5Broker:XAUUSD:bid:0');

  // Seed 260 historical 5m MT5 candles (trending waves + whipsaw pullback so both profits, losses, and drawdown occur)
  const historyBars = makeWaveBars(260, 300, 1764000000).map((b, i) => {
    if (i >= 90 && i <= 145) {
      const jitter = (i % 2 === 0 ? 1 : -1) * 5.5;
      const close = Number((b.close + jitter).toFixed(2));
      return {
        ...b,
        close,
        high: Number((Math.max(b.open, close) + 6.5).toFixed(2)),
        low: Number((Math.min(b.open, close) - 6.5).toFixed(2))
      };
    }
    return b;
  });
  mt5.saveBars('5m', historyBars.slice(0, 220));

  const stored = mt5.allCandles('5m', 10000);
  assert.equal(stored.length, 220);

  // 1. Custom Pine Indicator on fetched MT5 bars
  const indCode = `//@version=5
indicator("MT5 Live EMA + ATR Channel", overlay=true)
fast = ta.ema(close, 9)
slow = ta.ema(close, 21)
plot(fast, "Fast EMA", color=#089981, linewidth=2)
plot(slow, "Slow EMA", color=#2962ff, linewidth=2)
`;
  const indRes = runPineScript(indCode, stored);
  assert.equal(indRes.ok, true, indRes.error);
  assert.equal(indRes.meta.kind, 'indicator');
  assert.equal(indRes.plots.length, 2);
  assert.equal(indRes.barsProcessed, 220);

  // 2. Custom Buy/Sell Strategy on available MT5 date range
  const stratCode = `//@version=5
strategy("MT5 XAUUSD Live Buy/Sell", overlay=true, initial_capital=10000)
fast = ta.ema(close, 6)
slow = ta.ema(close, 16)
if ta.crossover(fast, slow)
    strategy.entry("Buy", strategy.long)
    strategy.exit("Buy Exit", "Buy", stop=close - 6, limit=close + 12)
if ta.crossunder(fast, slow)
    strategy.entry("Sell", strategy.short)
    strategy.exit("Sell Exit", "Sell", stop=close + 6, limit=close - 12)
plot(fast, "Fast", color=#089981)
plot(slow, "Slow", color=#f23645)
`;
  const bt1 = runPineScript(stratCode, stored, { initialCapital: 10000, orderQty: 1 });
  assert.equal(bt1.ok, true, bt1.error);
  assert.equal(bt1.meta.kind, 'strategy');
  assert.ok(bt1.backtest.trades.length >= 3, 'strategy should execute multiple buy/sell trades on MT5 history');
  assert.ok(bt1.backtest.summary.winningTrades > 0, 'strategy should record winning trades');
  assert.ok(bt1.backtest.summary.losingTrades > 0, 'strategy should record losing trades');
  assert.ok(bt1.backtest.summary.grossProfit > 0 && bt1.backtest.summary.grossLoss > 0);
  assert.ok(bt1.backtest.summary.maxDrawdown > 0, 'strategy should track non-zero max drawdown');
  assert.ok(Number.isFinite(bt1.backtest.summary.maxDrawdownPeakTime), 'max drawdown peak time should be recorded');
  assert.ok(Number.isFinite(bt1.backtest.summary.maxDrawdownTroughTime), 'max drawdown trough time should be recorded');
  assert.ok(Number.isFinite(bt1.backtest.summary.maxDrawdownTroughPrice), 'max drawdown trough price should be recorded');

  // Verify on-chart Profit/Loss exit markers & Max DD marker exist
  assert.ok(
    bt1.markers.some((m) => /\+\$|\-\$/.test(m.text)),
    'strategy exit markers should include signed dollar profit/loss labels on chart'
  );
  assert.ok(
    bt1.markers.some((m) => m.text.startsWith('Max DD -$')),
    'strategy should emit an on-chart Max DD marker at the drawdown trough'
  );

  // Verify orderQty scales P&L & drawdown accurately
  const bt2x = runPineScript(stratCode, stored, { initialCapital: 10000, orderQty: 2 });
  assert.ok(Math.abs(bt2x.backtest.summary.netProfit - bt1.backtest.summary.netProfit * 2) < 1e-6);

  // 3. Simulate live MT5 streaming bars arriving and re-evaluating over updated available date range
  mt5.saveBars('5m', historyBars.slice(220));
  const liveUpdated = mt5.allCandles('5m', 10000);
  assert.equal(liveUpdated.length, 260);
  const btLive = runPineScript(stratCode, liveUpdated, { initialCapital: 10000, orderQty: 1 });
  assert.equal(btLive.ok, true);
  assert.equal(btLive.barsProcessed, 260);
  assert.ok(btLive.backtest.trades.length >= bt1.backtest.trades.length);

  // 4. Custom startTime..endTime date window within available MT5 range
  const winStart = liveUpdated[100].time;
  const winEnd = liveUpdated[220].time;
  const btWindow = runPineScript(stratCode, liveUpdated, {
    initialCapital: 10000,
    orderQty: 1,
    startTime: winStart,
    endTime: winEnd
  });
  assert.equal(btWindow.ok, true);
  for (const t of btWindow.backtest.trades) {
    assert.ok(t.entryTime >= winStart && t.entryTime <= winEnd, 'custom range must bound all trade entries');
  }
  db.close();
});

