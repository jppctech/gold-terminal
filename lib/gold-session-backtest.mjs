import { firstAtOrAfter } from './chart-viewport.mjs';
import { generateGoldChampionSignals, GOLD_APEX6R_CONFIG, GOLD_CHAMPION_CONFIG, GOLD_FUSION_CONFIG, GOLD_SHIFTSCALP_CONFIG, GOLD_SPRINT30_CONFIG } from './gold-champion-quad.mjs';
import { analyzeGoldLiquiditySweep } from './gold-liquidity-sweep.mjs';
import { analyzeGoldSession } from './gold-session-breakout.mjs';
import { goldStrategy } from './gold-strategies.mjs';
import { computeBacktestReport } from './pine-engine.mjs';

const MINUTE = 60;
const DAY = 86400;

function positionAt(bar, setup, prior, costs) {
  const { side } = setup;
  const { point, orderQty, commissionPct, slippage } = costs;
  const hasSpread = bar => Number.isFinite(bar.spread) && bar.spread > 0;
  const spread = bar => hasSpread(bar) ? bar.spread * point : 0.23;
  const entryPrice = bar.open + (side > 0 ? spread(bar) : 0) + side * slippage;
  const stop = Number.isFinite(setup.stop) ? setup.stop : entryPrice - side * setup.slDist;
  const target = Number.isFinite(setup.target) ? setup.target : entryPrice + side * setup.tpDist;
  if (side * (entryPrice - stop) <= 0 || side * (target - entryPrice) <= 0) return null;
  const commission = exitPrice => (entryPrice + exitPrice) * orderQty * commissionPct / 100;
  return {
    ...setup, stop, initialStop: stop, target, beLocked: false,
    entryTime: bar.time, entryPrice, prior, nextTime: bar.time, marks: [],
    spreadFallback: side > 0 && !hasSpread(bar), hasSpread, spread, commission,
    pnlAt: price => side * (price - entryPrice) * orderQty - commission(price)
  };
}

function advance(position, bar, { orderQty, slippage }) {
  const { side, stop, target, end, entryTime, entryPrice, commission, pnlAt } = position;
  // XAUUSD rates in this feed are bid. A short is bought back at the ask.
  const adjustment = side < 0 ? position.spread(bar) : 0;
  if (side < 0 && !position.hasSpread(bar)) position.spreadFallback = true;
  const open = bar.open + adjustment;
  const adverse = (side > 0 ? bar.low : bar.high) + adjustment;
  const favorable = (side > 0 ? bar.high : bar.low) + adjustment;
  const modUtc = Math.floor((bar.time % DAY) / MINUTE);
  const heldMin = Math.floor((bar.time - entryTime) / MINUTE);
  let exitId, price;
  if (side * (adverse - stop) <= 0) {
    // A gap through the stop fills at the worse open. When both levels are
    // inside one M1 range the stop takes priority.
    exitId = position.beLocked ? 'BE Lock' : 'Stop loss';
    price = side * (open - stop) < 0 ? open : stop;
  } else if (side * (favorable - target) >= 0) {
    exitId = 'Target';
    price = target;
  } else if (position.championEod && modUtc >= GOLD_CHAMPION_CONFIG.eodFlatMinuteUtc) {
    exitId = 'EOD Flat';
    price = bar.close + adjustment;
  } else if (position.maxHoldMinutes && heldMin >= position.maxHoldMinutes) {
    exitId = 'Time exit';
    price = bar.close + adjustment;
  } else if (end && bar.time + MINUTE >= end) {
    exitId = 'Tokyo close';
    price = bar.close + adjustment;
  }
  if (!exitId) {
    // Bar-close-only Breakeven & Multi-Stage R-Ladder Profit Lock
    const favClose = side > 0 ? (bar.close - entryPrice) : (entryPrice - (bar.close + adjustment));
    if (Array.isArray(position.ladderStages) && position.ladderStages.length && position.slDist > 0) {
      for (const [trigR, lockR] of position.ladderStages) {
        if (favClose >= trigR * position.slDist) {
          const candStop = entryPrice + side * (lockR * position.slDist);
          if (side * (candStop - position.stop) > 0) position.stop = candStop;
          position.beLocked = true;
        }
      }
    } else if (!position.beLocked) {
      if (position.beTriggerUsd > 0) {
        if (favClose >= position.beTriggerUsd) {
          position.stop = entryPrice + side * (position.beLockUsd ?? GOLD_FUSION_CONFIG.beLockUsd);
          position.beLocked = true;
        }
      } else if (position.beTriggerR && position.slDist > 0) {
        if (favClose >= position.beTriggerR * position.slDist) {
          position.stop = entryPrice + side * (GOLD_CHAMPION_CONFIG.beLockR * position.slDist);
          position.beLocked = true;
        }
      }
    }
    position.marks.push([bar, pnlAt(bar.close + adjustment - side * slippage)]);
    position.nextTime = bar.time + MINUTE;
    return null;
  }
  const exitPrice = price - side * slippage;
  const pnl = pnlAt(exitPrice);
  return {
    entryId: position.engine || (position.model ? 'Model ' + position.model : 'M1 retest'), exitId,
    side: side > 0 ? 'long' : 'short', entryTime, exitTime: bar.time, entryPrice, exitPrice,
    qty: orderQty, pnl, pnlPct: 100 * pnl / (entryPrice * orderQty),
    bars: (bar.time - entryTime) / MINUTE + 1, commission: commission(exitPrice)
  };
}

export function createGoldBacktest(strategyId, options) {
  const strategy = goldStrategy(strategyId);
  if (!strategy) throw Error('Unknown gold strategy.');
  const started = performance.now();
  const { initialCapital, tickSize } = options;
  const { model, champion } = strategy;
  const trades = [], equity = [], equityBars = [];
  const skipped = { minutes: 0, price: 0, occupied: 0, riskCap: 0 };
  let realized = 0, commissions = 0, barsCount = 0, firstBar, lastBar, position;
  let windows = 0, verified = 0, spreadFallback = 0;
  let lastExitTime = -Infinity, curDayId = -1, dailyPnl = 0;
  let tradesToday = 0, lossesToday = 0, lastWasLoss = false;
  const isFusion = champion === 'fusion';
  const isSprint30 = champion === 'sprint30';
  const isApex6r = champion === 'apex6r';
  const isShiftScalp = champion === 'shift-scalp';
  const maxDailyLossUsd = initialCapital * 0.04;

  function record(bar, pnl) {
    const point = { time: bar.time, equity: initialCapital + pnl };
    if (equity.at(-1)?.time === bar.time) {
      equity[equity.length - 1] = point;
    } else {
      equity.push(point);
      equityBars.push(bar);
    }
  }

  function consume(input, { from, to, trendAt, sweepContext, championContext }) {
    const { minutes } = input;
    const start = firstAtOrAfter(minutes, from);
    const end = firstAtOrAfter(minutes, to - MINUTE + 1);
    if (end <= start) return;
    barsCount += end - start;
    firstBar ??= minutes[start];
    lastBar = minutes[end - 1];

    let setups;
    if (champion) {
      const { signals } = generateGoldChampionSignals(input, {
        mode: champion, asOf: to, tickSize, point: options.point || tickSize, context: championContext, from
      });
      setups = signals.map(sig => ({
        ...sig,
        championEod: true,
        maxHoldMinutes: sig.maxHoldMinutes || GOLD_CHAMPION_CONFIG.maxHoldMinutes
      }));
    } else if (model) {
      const { signals } = analyzeGoldLiquiditySweep(input, { asOf: to, tickSize, context: sweepContext, from });
      setups = signals.filter(signal => signal.model === model);
    } else {
      const analysis = analyzeGoldSession(input, { asOf: to, tickSize, trendAt });
      setups = [];
      for (const session of analysis.sessions) {
        if (session.end <= from || session.start >= to) continue;
        windows++;
        if (session.area) verified++;
        if (session.signal) setups.push({ ...session.signal, end: session.end });
      }
    }
    setups = setups.filter(signal => signal.confirmedAt >= from && signal.confirmedAt < to);

    let next = 0;
    for (let i = start; i < end && (position || next < setups.length); i++) {
      const bar = minutes[i];
      if (champion) {
        const dayId = Math.floor(bar.time / DAY);
        if (dayId !== curDayId) {
          curDayId = dayId;
          dailyPnl = 0;
          tradesToday = 0;
          lossesToday = 0;
          lastWasLoss = false;
        }
      }
      if (position && bar.time !== position.nextTime) {
        skipped.minutes++;
        position = null;
      }
      while (setups[next]?.confirmedAt <= bar.time) {
        const setup = setups[next++];
        if (setup.confirmedAt !== bar.time) skipped.minutes++;
        else if (position) skipped.occupied++;
        else if (champion) {
          const modUtc = Math.floor((bar.time % DAY) / MINUTE);
          const plannedRisk = (setup.slDist + (options.slippage || 0)) * options.orderQty;
          const reqCoolMin = isFusion
            ? (lastWasLoss ? GOLD_FUSION_CONFIG.cooldownLossMinutes : GOLD_FUSION_CONFIG.cooldownMinutes)
            : isShiftScalp
              ? (lastWasLoss ? GOLD_SHIFTSCALP_CONFIG.cooldownLossMinutes : GOLD_SHIFTSCALP_CONFIG.cooldownMinutes)
              : (isSprint30 || isApex6r)
                ? (lastWasLoss ? GOLD_APEX6R_CONFIG.cooldownLossMinutes : GOLD_APEX6R_CONFIG.cooldownMinutes)
                : GOLD_CHAMPION_CONFIG.cooldownMinutes;
          const hitDailyTrades = isFusion
            ? (tradesToday >= GOLD_FUSION_CONFIG.maxTradesPerDay || lossesToday >= GOLD_FUSION_CONFIG.maxLossesPerDay)
            : (isSprint30 || isApex6r || isShiftScalp)
              ? (lossesToday >= GOLD_APEX6R_CONFIG.maxLossesPerDay)
              : false;
          if (
            modUtc >= GOLD_CHAMPION_CONFIG.entryCutoffMinuteUtc ||
            hitDailyTrades ||
            bar.time - lastExitTime <= reqCoolMin * MINUTE ||
            plannedRisk > maxDailyLossUsd ||
            dailyPnl - plannedRisk < -maxDailyLossUsd
          ) {
            skipped.riskCap++;
          } else {
            position = positionAt(bar, setup, minutes[i - 1], options);
            if (!position) skipped.price++;
            else tradesToday++;
          }
        } else {
          position = positionAt(bar, setup, minutes[i - 1], options);
          if (!position) skipped.price++;
        }
      }
      if (!position) continue;
      const trade = advance(position, bar, options);
      if (!trade) continue;
      if (!equity.length) record(firstBar, 0);
      if (position.prior?.time >= firstBar.time) record(position.prior, realized);
      for (const [markedBar, pnl] of position.marks) record(markedBar, realized + pnl);
      commissions += trade.commission;
      realized += trade.pnl;
      if (champion) {
        dailyPnl += trade.pnl;
        if (trade.pnl < 0) {
          lossesToday++;
          lastWasLoss = true;
        } else {
          lastWasLoss = false;
        }
        lastExitTime = bar.time;
      }
      if (position.spreadFallback) spreadFallback++;
      trades.push({ ...trade, index: trades.length + 1, cumPnl: realized });
      record(bar, realized);
      position = null;
    }
    skipped.minutes += setups.length - next;
  }

  function finish() {
    const warnings = [];
    const incomplete = skipped.minutes + (position ? 1 : 0);
    if (incomplete) warnings.push(`${incomplete} setup(s) omitted because the next minute or complete exit history was unavailable.`);
    if (skipped.price) warnings.push(`${skipped.price} setup(s) omitted because the next opening price was outside the planned stop and target.`);
    if (skipped.occupied) warnings.push(`${skipped.occupied} setup(s) skipped while another position was open.`);
    if (skipped.riskCap) warnings.push(`${skipped.riskCap} setup(s) filtered by cooldown, EOD cutoff, or the 4% daily loss cap.`);
    if (windows > verified) warnings.push(`${windows - verified} Tokyo window(s) had insufficient prior-day profile data.`);
    if (firstBar && !equity.length) record(firstBar, 0);
    if (lastBar) record(lastBar, realized);
    const backtest = computeBacktestReport(trades, equity, equityBars, initialCapital, 0, commissions);
    backtest.barsCount = barsCount;
    return {
      ok: true, meta: { title: strategy.name, kind: 'strategy' }, inputs: [],
      elapsedMs: Math.round(performance.now() - started), barsProcessed: barsCount, warnings,
      clock: options.clock,
      settings: [
        ...(champion ? [
          ['Architecture', champion === 'shift-scalp'
            ? 'Strategy #6 Dynamic Shift-Scalper: SHIFT_VWAP_FLIP (Asia/NY · H1=H4=D1 · ADX>=18) + SHIFT_CLIMAX_WICK (M15 · ADX>=18) + MR_RSI3_EXTREME (NY Core · H4=D1 · Conf>=2)'
            : champion === 'apex6r'
              ? 'Strategy #5 Apex 6R R-Ladder: 5 Engines (PB_EMA20, VolExp_TV, LonPD_BO, PDHL_Failed_Auction, M15_FVG_Retest) · H1=H4=D1 · Conf>=2 · Body>=45% · Skip 08–11 & Fri PM'
              : champion === 'sprint30'
                ? 'Strategy #4 Sprint-30 Prop Turbo: Multi-TF + Quad M5 Union · Skip 08–11 UTC · Strict H4 · Funded Ladder Lock'
                : champion === 'fusion'
                  ? 'Strategy #3 Fusion Elite: Champion #1 (Multi-TF) + Quad Fusion (M5) · Strict H4 · Skip 08–11 UTC & Fri PM · ATR Ratio <= 1.60'
                  : champion === 'multi'
                    ? 'Champion #1 Multi-TF: M5 (PB_EMA20, VolExp_TV, LonPD_BO) + M1_Sweep + H1/H4/D1 Online-20D'
                    : 'Best Single-TF (#2): M5 4-Engine Quad Fusion (PB_EMA20, VolExp_TV, LonPD_BO, Liq_Sweep) + H1/H4/D1 Online-20D'],
          ['Risk & Protection', champion === 'shift-scalp'
            ? `Dynamic Per-Engine Exits: VWAP Flip (1.8x SL · 2.5R Ladder) · Climax Wick (2.0x SL · 3.0R Ladder) · RSI3 Snap (2.8x SL · 0.8R TP) · 3m/10m cooldown · 120m max hold · Max 3L/day`
            : champion === 'apex6r'
              ? `2.3x ATR SL · 1:6.0 RR Target · 4-Stage Bar-Close R-Ladder (+1R->+0.05R, +1.8R->+0.9R, +3R->+2R, +4.5R->+3.3R) · 5m/15m cooldown · Max 3L/day`
              : champion === 'sprint30'
                ? `Unlimited trades/day (max 3 losses/day) · 1:2.5 RR Eval / 1:2.2 RR Funded · +$4.00 BE Lock (+1.3R→+0.65R Ladder on Funded) · 5m/15m cooldown`
                : champion === 'fusion'
                  ? `Max 3 trades/day (max 2 losses/day) · 1:2.5 RR · Bar-close BE @ +$4.00 (Entry+$0.20) · 15m/30m cooldown · 4% ($${maxDailyLossUsd.toFixed(0)}) daily cap`
                  : `1:2.2 RR · Bar-close BE @ +1.3R (+0.05R) · 4% ($${maxDailyLossUsd.toFixed(0)}) daily cap · EOD flat 20:45 UTC`],
          ['Data', 'Native MT5 M1, M5, H1, H4 and D1 candles']
        ] : model ? [
          ['Model', model === 1 ? 'Confirmation to the H1 range midpoint' : 'M5 pullback to the opposite H1 range edge'],
          ['Data', 'Native MT5 M1, M5, H1 and H4 candles']
        ] : [
          ['Window', '09:00–12:00 Tokyo'],
          ['Verified Tokyo windows', `${verified} of ${windows}`]
        ]),
        ['Entry', champion === 'shift-scalp'
          ? 'Next M1 open after confirmed shift/snapback signal (3m win / 10m loss cooldown)'
          : (champion === 'sprint30' || champion === 'apex6r')
            ? 'Next M1 open after confirmed signal (5m win / 15m loss cooldown)'
            : champion === 'fusion'
              ? 'Next M1 open after confirmed signal (15m win / 30m loss cooldown)'
              : champion ? 'Next M1 open after confirmed signal (5m cooldown)'
              : model ? 'Next M1 open after the confirmed setup' : 'Next M1 open after the confirmed retest'],
        ['Exits', champion === 'shift-scalp'
          ? 'Per-engine SL (1.8x–2.8x ATR), 3-Stage R-Ladders (2.5R / 3.0R) or 0.8R Quick Scalp TP, 120m max hold, or 20:45 UTC EOD'
          : champion === 'apex6r'
            ? 'Stop (2.3x ATR), 4-Stage R-Ladder (+0.05R/+0.9R/+2R/+3.3R), 6.0R Target, 20:45 UTC EOD, or 7h max hold'
            : champion === 'sprint30'
              ? 'Stop, +$4.00 BE Lock (Entry+$0.20), Funded +1.3R→+0.65R Ladder, 2.5R/2.2R Target, 20:45 UTC EOD, or 7h max hold'
              : champion === 'fusion'
                ? 'Stop, +$4.00 BE Lock (Entry+$0.20), 2.5R Target, 20:45 UTC EOD, or 7h max hold'
                : champion ? 'Stop, BE Lock (+0.05R), 2.2R Target, 20:45 UTC EOD, or 7h max hold'
                : model ? 'Stop or target' : 'Stop, target, or Tokyo window close'],
        ['Missing minutes', 'Trades without an observable entry or complete exit are omitted'],
        ['Spread', `Recorded MT5 points · $0.23 fallback used by ${spreadFallback} closed trade(s)`],
        ...(options.clock ? [['Time', 'UTC using the MetaQuotes-Demo seasonal broker offset']] : []),
        ['Drawdown', 'Sampled at M1 closes and realized exits']
      ],
      backtest
    };
  }

  return { consume, finish };
}

export function backtestGoldSession(input, options) {
  const test = createGoldBacktest('session', options);
  test.consume(input, options);
  return test.finish();
}
