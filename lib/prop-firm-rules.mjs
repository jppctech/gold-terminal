// Prop Firm Rule Presets, Real-Time Drawdown/Safety Guard, Withdrawal Balance Reset,
// and Zero-Lookahead 2026 Challenge Pass Simulator for Gold Terminal (XAUUSD).

import {
  GOLD_APEX6R_CONFIG,
  GOLD_CHAMPION_CONFIG,
  GOLD_FUSION_CONFIG,
  GOLD_SHIFTSCALP_CONFIG,
  GOLD_SPRINT30_CONFIG,
  generateGoldChampionSignals,
  prepareGoldChampionContext
} from './gold-champion-quad.mjs';

const MINUTE = 60;
const FIVE_MIN = 300;
const DAY = 86400;

export const XAU_OUNCES_PER_LOT = 100; // 1.00 lot XAUUSD = 100 oz ($100 per $1 move); 0.10 lot = 10 oz ($10 per $1 move)

export const PROP_STRATEGIES = Object.freeze([
  {
    id: 'champion-shift-scalp',
    name: 'Dynamic Shift-Scalper (#6) · 60.9% WR / 8.1R DD (Best Balance)',
    shortName: 'Shift-Scalper #6',
    description: 'Colab GPU Round 2 #3 Best Balance (3-Yr PF 1.49 · 60.8% WR · 8.1R Max DD · 10/12 Green Blind 2026) · VWAP Flip Shift + Climax Wick Reversal + RSI3 Extreme Snapback · 120m Hold'
  },
  {
    id: 'champion-apex6r',
    name: 'Apex 6R R-Ladder · 3-Yr High-RR #1 (PF 1.43 · 6R Ladder)',
    shortName: 'Apex 6R Ladder',
    description: 'Colab GPU 3-Year #1 (2024–2026) · 5 Engines (PB+Vol+LonPD+PDHL+M15_FVG) · H1=H4=D1 · Conf>=2 · Body>=45% · 2.3x ATR SL · 1:6.0 RR 4-Stage R-Ladder · Auto-Fit Risk (0% Breach)'
  },
  {
    id: 'champion-sprint30',
    name: 'Sprint-30 Prop Turbo · 10d Pass / 26d Payout (GPU #1)',
    shortName: 'Sprint-30 Turbo',
    description: 'Colab GPU #1 · Multi-TF + M5 · H4 Strict · Skip 08–11 UTC · Eval 1:2.5 + $4 BE -> Funded 1:2.2 + Ladder Lock · Auto-Fit Risk (0% Breach, 10d Med Pass, 26d 1st Payout)'
  },
  {
    id: 'champion-fusion',
    name: 'Champion Fusion #3 · 3T $4BE (Conservative 3T/d)',
    shortName: 'Fusion #3 · 3T $4BE',
    description: 'Combined Multi-TF + M5 · Max 3T/day · +$4 BE -> Entry+$0.20 · Strict H4 · Skip 08–11 UTC & Fri PM · 1:2.5 RR (PF 1.74 · 71% WR · 7.7% DD)'
  },
  {
    id: 'champion-multi',
    name: 'Champion #1 · Multi-TF',
    shortName: 'Champion Multi-TF',
    description: 'CHAMP_C4_Quad_Online20D_RR22_BE13 (M1/M5 + H1/H4/D1 · PF 1.36 · 1:2.2 RR · BE @ +1.3R)'
  },
  {
    id: 'quad-m5',
    name: 'Quad Fusion · M5',
    shortName: 'Quad M5',
    description: 'All 4 orthogonal engines natively on M5 + H1/H4/D1 Online-20D (PF 1.39 · 1:2.2 RR · BE @ +1.3R)'
  },
  {
    id: 'both',
    name: 'Both Raw (Multi-TF + M5 Unlimited)',
    shortName: 'Both Raw',
    description: 'Runs Champion #1 Multi-TF and Quad Fusion M5 together without Fusion #3 filters'
  },
  {
    id: 'manual',
    name: 'Manual Paper Only',
    shortName: 'Manual',
    description: 'Place manual paper Buy/Sell orders while enforcing all prop firm daily & max drawdown rules'
  }
]);

export const PROP_STRATEGY_MAP = Object.freeze(
  Object.fromEntries(PROP_STRATEGIES.map((s) => [s.id, s]))
);

export const PROP_FIRMS = Object.freeze([
  {
    id: 'ftm',
    name: 'Funded Trader Markets',
    shortName: 'FTM',
    defaultMt5WebUrl: 'https://trade.fundedtradermarkets.com/terminal',
    defaultServer: 'FundedTraderMarkets-Server',
    defaultRolloverOffsetHours: 2,
    defaultCommissionPerLot: 6.0,
    notes: 'Covers 2-Step Plus, 1-Step Nitro (trailing lock at initial balance), and 1-Step Infinity.'
  },
  {
    id: 'fundingpips',
    name: 'FundingPips',
    shortName: 'FundingPips',
    defaultMt5WebUrl: 'https://mt5.fundingpips.com/terminal',
    defaultServer: 'FundingPips-Server',
    defaultRolloverOffsetHours: 3,
    defaultCommissionPerLot: 5.0,
    notes: 'Daily loss resets at 00:00 UTC+3 on higher of opening balance or equity.'
  },
  {
    id: 'custom',
    name: 'Custom Prop Firm',
    shortName: 'Custom',
    defaultMt5WebUrl: 'https://trade.mql5.com/trade',
    defaultServer: 'Broker-MT5-Server',
    defaultRolloverOffsetHours: 0,
    defaultCommissionPerLot: 7.0,
    notes: 'Define custom 1-Step, 2-Step, or Funded evaluation parameters and broker Web MT5 URL.'
  }
]);

// Complete official rule catalog for Funded Trader Markets & FundingPips (all steps & sizes) + Custom
export const PROP_FIRM_PRESETS = Object.freeze([
  {
    id: 'ftm_2step_plus',
    firmId: 'ftm',
    firmName: 'Funded Trader Markets',
    name: 'FTM 2-Step Plus',
    steps: 2,
    sizes: [5000, 10000, 25000, 50000, 100000, 200000, 300000],
    defaultSize: 10000,
    ddType: 'static',
    dailyBasis: 'higher',
    rolloverOffsetHours: 2,
    commissionPerLot: 6.0,
    defaultMt5WebUrl: 'https://trade.fundedtradermarkets.com/terminal',
    phases: {
      phase1: { label: 'Step 1 (Evaluation)', targetPct: 8, dailyDdPct: 4, defaultSafetyPct: 3.0, maxDdPct: 10, minTradingDays: 3, consistencyPct: 0 },
      phase2: { label: 'Step 2 (Verification)', targetPct: 5, dailyDdPct: 4, defaultSafetyPct: 3.0, maxDdPct: 10, minTradingDays: 3, consistencyPct: 0 },
      funded: { label: 'Funded Account', targetPct: 0, dailyDdPct: 4, defaultSafetyPct: 3.0, maxDdPct: 10, minTradingDays: 5, minProfitDayPct: 0.5, consistencyPct: 0, profitSplitPct: 80 }
    }
  },
  {
    id: 'ftm_1step_nitro',
    firmId: 'ftm',
    firmName: 'Funded Trader Markets',
    name: 'FTM 1-Step Nitro',
    steps: 1,
    sizes: [5000, 10000, 25000, 50000, 100000, 200000, 300000],
    defaultSize: 10000,
    ddType: 'trailing_lock',
    dailyBasis: 'higher',
    rolloverOffsetHours: 2,
    commissionPerLot: 6.0,
    defaultMt5WebUrl: 'https://trade.fundedtradermarkets.com/terminal',
    sizeOverrides: {
      300000: { dailyDdPct: 3, defaultSafetyPct: 2.2 }
    },
    phases: {
      phase1: { label: 'Step 1 (Nitro Eval)', targetPct: 10, dailyDdPct: 4, defaultSafetyPct: 3.0, maxDdPct: 6, minTradingDays: 0, consistencyPct: 0 },
      funded: { label: 'Funded (Nitro)', targetPct: 0, dailyDdPct: 4, defaultSafetyPct: 3.0, maxDdPct: 6, minTradingDays: 5, minProfitDayPct: 0.5, consistencyPct: 45, profitSplitPct: 80 }
    }
  },
  {
    id: 'ftm_1step_infinity',
    firmId: 'ftm',
    firmName: 'Funded Trader Markets',
    name: 'FTM 1-Step Infinity',
    steps: 1,
    sizes: [5000, 10000, 25000, 50000, 100000, 200000],
    defaultSize: 10000,
    ddType: 'static',
    dailyBasis: 'higher',
    rolloverOffsetHours: 2,
    commissionPerLot: 6.0,
    defaultMt5WebUrl: 'https://trade.fundedtradermarkets.com/terminal',
    phases: {
      phase1: { label: 'Step 1 (Infinity)', targetPct: 9, dailyDdPct: 3, defaultSafetyPct: 2.2, maxDdPct: 3, minTradingDays: 0, consistencyPct: 0 },
      funded: { label: 'Funded (Infinity)', targetPct: 0, dailyDdPct: 3, defaultSafetyPct: 2.2, maxDdPct: 3, minTradingDays: 5, minProfitDayPct: 0.5, consistencyPct: 0, profitSplitPct: 80 }
    }
  },
  {
    id: 'fp_2step_standard',
    firmId: 'fundingpips',
    firmName: 'FundingPips',
    name: 'FundingPips 2-Step Standard',
    steps: 2,
    sizes: [5000, 10000, 25000, 50000, 100000],
    defaultSize: 10000,
    ddType: 'static',
    dailyBasis: 'higher',
    rolloverOffsetHours: 3,
    commissionPerLot: 5.0,
    defaultMt5WebUrl: 'https://mt5.fundingpips.com/terminal',
    phases: {
      phase1: { label: 'Step 1 (Student)', targetPct: 8, dailyDdPct: 5, defaultSafetyPct: 3.5, maxDdPct: 10, minTradingDays: 3, consistencyPct: 0 },
      phase2: { label: 'Step 2 (Practitioner)', targetPct: 5, dailyDdPct: 5, defaultSafetyPct: 3.5, maxDdPct: 10, minTradingDays: 3, consistencyPct: 0 },
      funded: { label: 'Master Account', targetPct: 0, dailyDdPct: 5, defaultSafetyPct: 3.5, maxDdPct: 10, minTradingDays: 0, minProfitDayPct: 0, consistencyPct: 0, profitSplitPct: 80 }
    }
  },
  {
    id: 'fp_2step_pro',
    firmId: 'fundingpips',
    firmName: 'FundingPips',
    name: 'FundingPips 2-Step Pro',
    steps: 2,
    sizes: [5000, 10000, 25000, 50000, 100000, 200000],
    defaultSize: 10000,
    ddType: 'static',
    dailyBasis: 'higher',
    rolloverOffsetHours: 3,
    commissionPerLot: 5.0,
    defaultMt5WebUrl: 'https://mt5.fundingpips.com/terminal',
    phases: {
      phase1: { label: 'Step 1 (Student Pro)', targetPct: 6, dailyDdPct: 3, defaultSafetyPct: 2.2, maxDdPct: 6, minTradingDays: 0, consistencyPct: 0 },
      phase2: { label: 'Step 2 (Practitioner Pro)', targetPct: 6, dailyDdPct: 3, defaultSafetyPct: 2.2, maxDdPct: 6, minTradingDays: 0, consistencyPct: 0 },
      funded: { label: 'Master Pro', targetPct: 0, dailyDdPct: 3, defaultSafetyPct: 2.2, maxDdPct: 6, minTradingDays: 0, minProfitDayPct: 0, consistencyPct: 0, profitSplitPct: 80 }
    }
  },
  {
    id: 'fp_2step_flex',
    firmId: 'fundingpips',
    firmName: 'FundingPips',
    name: 'FundingPips 2-Step Flex',
    steps: 2,
    sizes: [5000, 10000, 25000, 50000, 100000],
    defaultSize: 10000,
    ddType: 'static',
    dailyBasis: 'higher',
    rolloverOffsetHours: 3,
    commissionPerLot: 5.0,
    defaultMt5WebUrl: 'https://mt5.fundingpips.com/terminal',
    phases: {
      phase1: { label: 'Step 1 (Student Flex)', targetPct: 10, dailyDdPct: 4, defaultSafetyPct: 3.0, maxDdPct: 12, minTradingDays: 0, consistencyPct: 0 },
      phase2: { label: 'Step 2 (Practitioner Flex)', targetPct: 8, dailyDdPct: 4, defaultSafetyPct: 3.0, maxDdPct: 12, minTradingDays: 0, consistencyPct: 0 },
      funded: { label: 'Master Flex', targetPct: 0, dailyDdPct: 4, defaultSafetyPct: 3.0, maxDdPct: 12, minTradingDays: 0, minProfitDayPct: 0, consistencyPct: 0, profitSplitPct: 80 }
    }
  },
  {
    id: 'fp_1step_flex',
    firmId: 'fundingpips',
    firmName: 'FundingPips',
    name: 'FundingPips 1-Step Flex',
    steps: 1,
    sizes: [5000, 10000, 25000, 50000, 100000],
    defaultSize: 10000,
    ddType: 'static',
    dailyBasis: 'higher',
    rolloverOffsetHours: 3,
    commissionPerLot: 5.0,
    defaultMt5WebUrl: 'https://mt5.fundingpips.com/terminal',
    phases: {
      phase1: { label: 'Step 1 (1-Step Flex)', targetPct: 12, dailyDdPct: 3, defaultSafetyPct: 2.2, maxDdPct: 12, minTradingDays: 0, consistencyPct: 0 },
      funded: { label: 'Master (1-Step)', targetPct: 0, dailyDdPct: 3, defaultSafetyPct: 2.2, maxDdPct: 12, minTradingDays: 0, minProfitDayPct: 0, consistencyPct: 0, profitSplitPct: 80 }
    }
  },
  {
    id: 'custom_prop',
    firmId: 'custom',
    firmName: 'Custom Prop Firm',
    name: 'Custom Prop Rules',
    steps: 2,
    sizes: [5000, 10000, 25000, 50000, 100000, 200000, 300000],
    defaultSize: 10000,
    ddType: 'static',
    dailyBasis: 'higher',
    rolloverOffsetHours: 0,
    commissionPerLot: 7.0,
    defaultMt5WebUrl: 'https://trade.mql5.com/trade',
    phases: {
      phase1: { label: 'Step 1 (Eval)', targetPct: 8, dailyDdPct: 4, defaultSafetyPct: 3.0, maxDdPct: 10, minTradingDays: 3, consistencyPct: 0 },
      phase2: { label: 'Step 2 (Verify)', targetPct: 5, dailyDdPct: 4, defaultSafetyPct: 3.0, maxDdPct: 10, minTradingDays: 3, consistencyPct: 0 },
      funded: { label: 'Funded', targetPct: 0, dailyDdPct: 4, defaultSafetyPct: 3.0, maxDdPct: 10, minTradingDays: 0, minProfitDayPct: 0, consistencyPct: 0, profitSplitPct: 80 }
    }
  }
]);

export const PROP_PRESET_MAP = Object.freeze(
  Object.fromEntries(PROP_FIRM_PRESETS.map((p) => [p.id, p]))
);

export function round2(v) {
  return Number((Number.isFinite(v) ? v : 0).toFixed(2));
}

export function roundTick(price, tickSize = 0.01) {
  const step = tickSize > 0 ? tickSize : 0.01;
  return Number((Math.round(price / step) * step).toFixed(6));
}

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Compute prop-firm server trading day key ('YYYY-MM-DD') given UTC epoch seconds and
 * broker rollover UTC offset (e.g., +3 for FundingPips 00:00 UTC+3, +2 for FTM).
 */
const _propDayKeyCache = new Map();

export function propTradingDayKey(utcSec, rolloverOffsetHours = 0) {
  const sec = Number.isFinite(utcSec) ? utcSec : Math.floor(Date.now() / 1000);
  const shiftedDay = Math.floor((sec + Number(rolloverOffsetHours || 0) * 3600) / DAY);
  let key = _propDayKeyCache.get(shiftedDay);
  if (key === undefined) {
    key = new Date(shiftedDay * DAY * 1000).toISOString().slice(0, 10);
    if (_propDayKeyCache.size > 4096) _propDayKeyCache.clear();
    _propDayKeyCache.set(shiftedDay, key);
  }
  return key;
}

/**
 * Seconds until the next prop-firm daily drawdown reset.
 */
export function secondsUntilPropDayReset(utcSec, rolloverOffsetHours = 0) {
  const sec = Number.isFinite(utcSec) ? utcSec : Math.floor(Date.now() / 1000);
  const offset = Number(rolloverOffsetHours || 0) * 3600;
  const shifted = sec + offset;
  const nextMidnightShifted = (Math.floor(shifted / DAY) + 1) * DAY;
  return Math.max(0, Math.round(nextMidnightShifted - shifted));
}

/**
 * Resolve effective phase rules for a preset + size + phase.
 */
export function resolvePresetPhaseRules(presetId, accountSize, phase = 'phase1') {
  const preset = PROP_PRESET_MAP[presetId] || PROP_PRESET_MAP.ftm_2step_plus;
  const safePhase = phase === 'phase2' && preset.steps === 1 ? 'funded' : (preset.phases[phase] ? phase : 'phase1');
  const base = preset.phases[safePhase];
  const sizeOverride = preset.sizeOverrides?.[Number(accountSize)] || {};
  const dailyDdPct = sizeOverride.dailyDdPct ?? base.dailyDdPct;
  const defaultSafetyPct = sizeOverride.defaultSafetyPct ?? base.defaultSafetyPct;
  return {
    presetId: preset.id,
    firmId: preset.firmId,
    firmName: preset.firmName,
    presetName: preset.name,
    steps: preset.steps,
    phase: safePhase,
    phaseLabel: base.label,
    targetPct: base.targetPct,
    dailyDdPct,
    dailySafetyPct: defaultSafetyPct,
    maxDdPct: sizeOverride.maxDdPct ?? base.maxDdPct,
    maxDdSafetyPct: round2(Math.max(0.5, (sizeOverride.maxDdPct ?? base.maxDdPct) - 1.0)),
    ddType: preset.ddType,
    dailyBasis: preset.dailyBasis,
    minTradingDays: base.minTradingDays ?? 0,
    minProfitDayPct: base.minProfitDayPct ?? 0,
    consistencyPct: base.consistencyPct ?? 0,
    profitSplitPct: base.profitSplitPct ?? 80,
    rolloverOffsetHours: preset.rolloverOffsetHours,
    commissionPerLot: preset.commissionPerLot,
    mt5WebUrl: preset.defaultMt5WebUrl
  };
}

/**
 * Suggest a balanced default lot size for XAUUSD given account size & daily safety cap,
 * keeping worst-case Champion SL ($10.50 max cap) well below ~1.2% of account per trade.
 */
export function suggestSafeLotSize(accountSize, dailySafetyPct = 3.0) {
  const size = Math.max(1000, Number(accountSize) || 10000);
  // Target ~1.0% risk at max Champion SL cap ($10.50/oz -> $1050 per 1.0 lot)
  // and guarantee at least 2 full SL trades fit comfortably inside dailySafetyPct
  const perTradeBudget = Math.min(size * 0.011, size * (dailySafetyPct / 100) * 0.42);
  const rawLots = perTradeBudget / (GOLD_CHAMPION_CONFIG.slCapUsd * XAU_OUNCES_PER_LOT);
  const stepped = Math.floor(rawLots * 100) / 100;
  return clamp(Number(stepped.toFixed(2)), 0.01, 20);
}

/**
 * Build a clean initial Prop Firm account object from preset + user overrides.
 */
export function createPropAccountRecord(input = {}, nowUtc = Math.floor(Date.now() / 1000)) {
  const preset = PROP_PRESET_MAP[input.presetId] || PROP_PRESET_MAP.ftm_2step_plus;
  const accountSize = clamp(Number(input.accountSize) || preset.defaultSize, 1000, 2_000_000);
  const steps = input.presetId === 'custom_prop'
    ? clamp(Math.round(Number(input.steps) || 2), 1, 2)
    : preset.steps;
  const requestedPhase = ['phase1', 'phase2', 'funded'].includes(input.phase) ? input.phase : 'phase1';
  const phase = requestedPhase === 'phase2' && steps === 1 ? 'funded' : requestedPhase;

  const p1 = resolvePresetPhaseRules(preset.id, accountSize, 'phase1');
  const p2 = steps === 2 ? resolvePresetPhaseRules(preset.id, accountSize, 'phase2') : null;
  const pf = resolvePresetPhaseRules(preset.id, accountSize, 'funded');
  const activeDefaults = phase === 'phase2' && p2 ? p2 : phase === 'funded' ? pf : p1;

  const r = input.rules && typeof input.rules === 'object' ? input.rules : {};
  const dailyDdPct = clamp(Number(input.dailyDdPct ?? r.dailyDdPct ?? activeDefaults.dailyDdPct), 0.5, 50);
  const defaultSafe = round2(Math.min(activeDefaults.dailySafetyPct, Math.max(0.25, dailyDdPct - 0.5)));
  const dailySafetyPct = clamp(
    Number(input.dailySafetyPct ?? r.dailySafetyPct ?? defaultSafe),
    0.25,
    Math.max(0.25, round2(dailyDdPct - 0.1))
  );
  const maxDdPct = clamp(Number(input.maxDdPct ?? r.maxDdPct ?? activeDefaults.maxDdPct), 1, 80);
  const maxDdSafetyPct = clamp(
    Number(input.maxDdSafetyPct ?? r.maxDdSafetyPct ?? round2(Math.max(0.5, maxDdPct - 1.0))),
    0.5,
    Math.max(0.5, round2(maxDdPct - 0.1))
  );

  const strategy = PROP_STRATEGY_MAP[input.strategy] ? input.strategy : 'champion-sprint30';
  const sizingMode = input.sizingMode === 'dynamic_prop' || (input.sizingMode === undefined && (strategy === 'champion-sprint30' || strategy === 'champion-shift-scalp'))
    ? 'dynamic_prop'
    : 'fixed';
  const evalRiskPct = round2(clamp(Number(input.evalRiskPct ?? GOLD_SPRINT30_CONFIG.evalRiskPct), 0.25, 3.0));
  const fundedRiskPct = round2(clamp(Number(input.fundedRiskPct ?? GOLD_SPRINT30_CONFIG.fundedRiskPct), 0.25, 2.5));
  const lotSize = clamp(
    Number(input.lotSize ?? suggestSafeLotSize(accountSize, dailySafetyPct)),
    0.01,
    100
  );
  const rolloverOffsetHours = clamp(Number(input.rolloverOffsetHours ?? preset.rolloverOffsetHours), -12, 14);
  const commissionPerLot = clamp(Number(input.commissionPerLot ?? preset.commissionPerLot), 0, 100);
  const dayKey = propTradingDayKey(nowUtc, rolloverOffsetHours);

  const name = String(input.name || '').trim().slice(0, 64)
    || `${preset.name} $${(accountSize / 1000).toFixed(accountSize % 1000 === 0 ? 0 : 1)}k`;

  const mt5WebUrl = String(input.mt5WebUrl ?? preset.defaultMt5WebUrl).trim().slice(0, 300);

  return {
    id: input.id || `prop_${nowUtc}_${Math.random().toString(36).slice(2, 8)}`,
    name,
    firmId: preset.firmId,
    firmName: String(input.firmName || preset.firmName).slice(0, 64),
    presetId: preset.id,
    presetName: preset.name,
    steps,
    phase,
    status: 'active', // 'active' | 'passed' | 'breached' | 'paused'
    breachReason: null,
    breachedAt: null,
    passedAt: null,
    accountSize,
    initialBalance: accountSize,
    ddAnchorBalance: accountSize,
    balance: accountSize,
    highWaterEquity: accountSize,
    dayStartBalance: accountSize,
    dayStartEquity: accountSize,
    currentDayKey: dayKey,
    dailyRealizedPnl: 0,
    dailyCommission: 0,
    dailyTradesCount: 0,
    dailySafetyHalted: false,
    dailySafetyReason: null,
    tradingDaysKeys: [],
    profitableDaysKeys: [],
    bestDayPnlUsd: 0,
    totalRealizedPnl: 0,
    totalCommission: 0,
    totalWithdrawn: 0,
    totalTrades: 0,
    winningTrades: 0,
    peakDailyDdPct: 0,
    peakMaxDdPct: 0,
    lastWithdrawalAt: null,
    lastBalanceSyncAt: null,
    strategy,
    sizingMode,
    evalRiskPct,
    fundedRiskPct,
    lotSize: Number(lotSize.toFixed(2)),
    autoEnabled: input.autoEnabled !== false && strategy !== 'manual',
    autoFlattenOnSafety: input.autoFlattenOnSafety !== false,
    maxConcurrentTrades: clamp(Number(input.maxConcurrentTrades ?? (strategy === 'both' ? 2 : 1)), 1, 6),
    rules: {
      phase1TargetPct: clamp(Number(input.phase1TargetPct ?? r.phase1TargetPct ?? p1.targetPct), 0, 100),
      phase2TargetPct: clamp(Number(input.phase2TargetPct ?? r.phase2TargetPct ?? (p2 ? p2.targetPct : 0)), 0, 100),
      dailyDdPct: round2(dailyDdPct),
      dailySafetyPct: round2(dailySafetyPct),
      maxDdPct: round2(maxDdPct),
      maxDdSafetyPct: round2(maxDdSafetyPct),
      ddType: ['static', 'trailing_lock'].includes(input.ddType ?? r.ddType) ? (input.ddType ?? r.ddType) : preset.ddType,
      dailyBasis: ['higher', 'balance'].includes(input.dailyBasis ?? r.dailyBasis) ? (input.dailyBasis ?? r.dailyBasis) : preset.dailyBasis,
      minTradingDays: clamp(Math.round(Number(input.minTradingDays ?? r.minTradingDays ?? activeDefaults.minTradingDays)), 0, 60),
      minProfitDayPct: clamp(Number(input.minProfitDayPct ?? r.minProfitDayPct ?? pf.minProfitDayPct ?? 0), 0, 10),
      consistencyPct: clamp(Number(input.consistencyPct ?? r.consistencyPct ?? activeDefaults.consistencyPct ?? 0), 0, 100),
      profitSplitPct: clamp(Number(input.profitSplitPct ?? r.profitSplitPct ?? pf.profitSplitPct ?? 80), 0, 100)
    },
    rolloverOffsetHours,
    commissionPerLot: round2(commissionPerLot),
    executionMode: input.executionMode === 'web_mt5_ready' ? 'web_mt5_ready' : 'paper',
    mt5WebUrl,
    mt5Server: String(input.mt5Server || PROP_FIRMS.find((f) => f.id === preset.firmId)?.defaultServer || '').slice(0, 80),
    mt5Login: String(input.mt5Login || '').slice(0, 40),
    lastSignalKeys: [],
    lastBlockedSignalKeys: [],
    createdAt: nowUtc,
    updatedAt: nowUtc
  };
}

/**
 * Active profit target percentage for the current phase.
 */
export function currentPhaseTargetPct(account) {
  if (!account) return 0;
  if (account.phase === 'phase1') return account.rules.phase1TargetPct;
  if (account.phase === 'phase2') return account.rules.phase2TargetPct;
  return 0;
}

/**
 * Compute live metrics, drawdown floors, safety stop equity, pass readiness, and breach state.
 */
export function computePropMetrics(account, floatingPnl = 0, nowUtc = Math.floor(Date.now() / 1000)) {
  const balance = round2(account.balance);
  const floatPnl = round2(floatingPnl);
  const equity = round2(balance + floatPnl);
  const rules = account.rules;
  const initialBalance = account.initialBalance || account.accountSize;
  const ddAnchor = account.ddAnchorBalance || initialBalance;

  const dayBasis = rules.dailyBasis === 'balance'
    ? round2(account.dayStartBalance)
    : round2(Math.max(account.dayStartBalance, account.dayStartEquity));

  const dailyLimitUsd = round2(dayBasis * (rules.dailyDdPct / 100));
  const dailyLimitEquity = round2(dayBasis - dailyLimitUsd);

  const safePct = clamp(rules.dailySafetyPct, 0.1, Math.max(0.1, rules.dailyDdPct - 0.05));
  const dailySafetyUsd = round2(dayBasis * (safePct / 100));
  const dailySafetyEquity = round2(dayBasis - dailySafetyUsd);

  const highWater = round2(Math.max(account.highWaterEquity || initialBalance, equity, balance));
  let maxDdFloor;
  let trailingLocked = false;
  if (rules.ddType === 'trailing_lock') {
    const rawFloor = round2(highWater * (1 - rules.maxDdPct / 100));
    const lockCap = round2(Math.min(initialBalance, ddAnchor));
    if (rawFloor >= lockCap) {
      maxDdFloor = lockCap;
      trailingLocked = true;
    } else {
      maxDdFloor = rawFloor;
    }
  } else {
    maxDdFloor = round2(ddAnchor * (1 - rules.maxDdPct / 100));
  }

  const maxDdAllowedUsd = round2(
    rules.ddType === 'trailing_lock'
      ? Math.max(1, highWater - maxDdFloor)
      : ddAnchor * (rules.maxDdPct / 100)
  );
  const maxDdSafetyFloor = round2(
    rules.ddType === 'trailing_lock'
      ? Math.min(maxDdFloor + (ddAnchor * Math.max(0.25, rules.maxDdPct - rules.maxDdSafetyPct) / 100), highWater - 1)
      : ddAnchor * (1 - rules.maxDdSafetyPct / 100)
  );

  const dailyLossUsd = round2(Math.max(0, dayBasis - equity));
  const dailyLossPct = dayBasis > 0 ? round2((dailyLossUsd / dayBasis) * 100) : 0;
  const dailyPnlUsd = round2(equity - dayBasis);
  const dailyPnlPct = dayBasis > 0 ? round2((dailyPnlUsd / dayBasis) * 100) : 0;
  const dailySafetyRemainingUsd = round2(Math.max(0, equity - dailySafetyEquity));
  const dailyHardRemainingUsd = round2(Math.max(0, equity - dailyLimitEquity));

  const maxDdUsedUsd = round2(
    rules.ddType === 'trailing_lock'
      ? Math.max(0, highWater - equity)
      : Math.max(0, ddAnchor - equity)
  );
  const maxDdUsedPct = ddAnchor > 0 ? round2((maxDdUsedUsd / ddAnchor) * 100) : 0;
  const maxDdRemainingUsd = round2(Math.max(0, equity - maxDdFloor));
  const maxDdSafetyRemainingUsd = round2(Math.max(0, equity - maxDdSafetyFloor));

  const targetPct = currentPhaseTargetPct(account);
  const targetUsd = round2(initialBalance * (targetPct / 100));
  const targetEquity = round2(initialBalance + targetUsd);
  const totalProfitUsd = round2(balance - initialBalance + (account.phase === 'funded' ? account.totalWithdrawn || 0 : 0));
  const totalProfitPct = initialBalance > 0 ? round2((totalProfitUsd / initialBalance) * 100) : 0;
  const equityProfitUsd = round2(equity - initialBalance);
  const targetProgressPct = targetUsd > 0 ? round2(clamp((equityProfitUsd / targetUsd) * 100, 0, 100)) : 100;
  const targetRemainingUsd = targetUsd > 0 ? round2(Math.max(0, targetEquity - equity)) : 0;

  const tradingDaysCount = Array.isArray(account.tradingDaysKeys) ? account.tradingDaysKeys.length : 0;
  const profitableDaysCount = Array.isArray(account.profitableDaysKeys) ? account.profitableDaysKeys.length : 0;
  const minDaysRequired = account.phase === 'funded' ? (rules.minTradingDays || 0) : (rules.minTradingDays || 0);
  const minDaysMet = tradingDaysCount >= minDaysRequired;

  const consistencyPct = totalProfitUsd > 0 && account.bestDayPnlUsd > 0
    ? round2((account.bestDayPnlUsd / totalProfitUsd) * 100)
    : 0;
  const consistencyOk = !rules.consistencyPct || consistencyPct <= rules.consistencyPct;

  let hardBreachReason = null;
  if (equity <= dailyLimitEquity + 1e-6) {
    hardBreachReason = `Daily Drawdown limit breached (${dailyLossPct.toFixed(2)}% >= ${rules.dailyDdPct}%)`;
  } else if (equity <= maxDdFloor + 1e-6) {
    hardBreachReason = `Max Overall Drawdown breached (Equity $${equity.toFixed(2)} <= Floor $${maxDdFloor.toFixed(2)})`;
  }

  const dailySafetyTriggered = Boolean(account.dailySafetyHalted || equity <= dailySafetyEquity + 1e-6);
  const maxDdSafetyTriggered = equity <= maxDdSafetyFloor + 1e-6;

  const phasePassReady = account.phase !== 'funded'
    && account.status === 'active'
    && targetUsd > 0
    && balance >= targetEquity - 1e-6
    && minDaysMet
    && consistencyOk;

  const fundedPayoutEligible = account.phase === 'funded'
    && account.status === 'active'
    && balance > initialBalance
    && (!rules.minProfitDayPct || profitableDaysCount >= minDaysRequired)
    && consistencyOk;

  const estMaxSlRiskUsd = round2(
    (GOLD_CHAMPION_CONFIG.slCapUsd + GOLD_CHAMPION_CONFIG.slippageSideUsd) * account.lotSize * XAU_OUNCES_PER_LOT
    + account.commissionPerLot * account.lotSize
  );
  const estTypicalSlRiskUsd = round2(
    (6.0 + GOLD_CHAMPION_CONFIG.slippageSideUsd) * account.lotSize * XAU_OUNCES_PER_LOT
    + account.commissionPerLot * account.lotSize
  );

  return {
    balance,
    floatingPnl: floatPnl,
    equity,
    highWaterEquity: highWater,
    dayBasis,
    dailyLimitUsd,
    dailyLimitEquity,
    dailySafetyUsd,
    dailySafetyEquity,
    dailyLossUsd,
    dailyLossPct,
    dailyPnlUsd,
    dailyPnlPct,
    dailySafetyRemainingUsd,
    dailyHardRemainingUsd,
    maxDdFloor,
    maxDdSafetyFloor,
    maxDdAllowedUsd,
    maxDdUsedUsd,
    maxDdUsedPct,
    maxDdRemainingUsd,
    maxDdSafetyRemainingUsd,
    trailingLocked,
    targetPct,
    targetUsd,
    targetEquity,
    totalProfitUsd,
    totalProfitPct,
    equityProfitUsd,
    targetProgressPct,
    targetRemainingUsd,
    tradingDaysCount,
    profitableDaysCount,
    minDaysRequired,
    minDaysMet,
    consistencyPct,
    consistencyOk,
    hardBreachReason,
    dailySafetyTriggered,
    maxDdSafetyTriggered,
    phasePassReady,
    fundedPayoutEligible,
    estMaxSlRiskUsd,
    estTypicalSlRiskUsd,
    secondsToDayReset: secondsUntilPropDayReset(nowUtc, account.rolloverOffsetHours),
    winRatePct: account.totalTrades > 0 ? round2((account.winningTrades / account.totalTrades) * 100) : 0
  };
}

/**
 * Roll over a prop account when entering a new prop-firm server trading day.
 */
export function rolloverPropAccountDay(account, floatingPnl = 0, nowUtc = Math.floor(Date.now() / 1000)) {
  const newDayKey = propTradingDayKey(nowUtc, account.rolloverOffsetHours);
  if (newDayKey === account.currentDayKey) return { rolled: false, account };

  const prevDayKey = account.currentDayKey;
  const prevDailyPnl = round2(account.dailyRealizedPnl || 0);
  const prevDailyCommission = round2(account.dailyCommission || 0);
  const prevDailyTrades = account.dailyTradesCount || 0;

  const nextBalance = round2(account.balance);
  const nextEquity = round2(nextBalance + floatingPnl);
  const profitableDaysKeys = Array.isArray(account.profitableDaysKeys) ? [...account.profitableDaysKeys] : [];
  const minProfitUsd = (account.initialBalance || account.accountSize) * ((account.rules.minProfitDayPct || 0.5) / 100);
  if (prevDailyTrades > 0 && prevDailyPnl >= minProfitUsd && !profitableDaysKeys.includes(prevDayKey)) {
    profitableDaysKeys.push(prevDayKey);
  }

  const next = {
    ...account,
    currentDayKey: newDayKey,
    dayStartBalance: nextBalance,
    dayStartEquity: nextEquity,
    dailyRealizedPnl: 0,
    dailyCommission: 0,
    dailyTradesCount: 0,
    dailySafetyHalted: false,
    dailySafetyReason: null,
    bestDayPnlUsd: round2(Math.max(account.bestDayPnlUsd || 0, prevDailyPnl)),
    profitableDaysKeys,
    updatedAt: nowUtc
  };

  return {
    rolled: true,
    prevDayKey,
    newDayKey,
    account: next,
    ledgerEntry: {
      type: 'daily_rollover',
      prevDayKey,
      newDayKey,
      prevDailyPnl,
      prevDailyCommission,
      prevDailyTrades,
      newDayStartBalance: nextBalance,
      newDayStartEquity: nextEquity,
      newDayBasis: next.rules.dailyBasis === 'balance' ? nextBalance : round2(Math.max(nextBalance, nextEquity))
    }
  };
}

/**
 * Pre-trade risk gate: enforces account status, daily safety cutoff (e.g. 3% inside 4% DD),
 * planned-trade worst-case risk pre-check, max DD safety buffer, and concurrency cap.
 */
export function canOpenPropTrade(account, plannedRiskUsd, openTradesCount = 0, floatingPnl = 0, nowUtc = Math.floor(Date.now() / 1000)) {
  const metrics = computePropMetrics(account, floatingPnl, nowUtc);
  const riskUsd = round2(Math.max(0, Number(plannedRiskUsd) || 0));

  if (account.status !== 'active') {
    return { allowed: false, code: 'INACTIVE', reason: `Account status is ${account.status}`, metrics, plannedRiskUsd: riskUsd };
  }
  if (metrics.hardBreachReason) {
    return { allowed: false, code: 'BREACHED', reason: metrics.hardBreachReason, metrics, plannedRiskUsd: riskUsd };
  }
  if (metrics.dailySafetyTriggered) {
    return {
      allowed: false,
      code: 'DAILY_SAFETY_HALT',
      reason: `Daily safety cutoff (${account.rules.dailySafetyPct}%) active — firm daily DD limit is ${account.rules.dailyDdPct}%. Resumes next day rollover.`,
      metrics,
      plannedRiskUsd: riskUsd
    };
  }
  if (metrics.maxDdSafetyTriggered) {
    return {
      allowed: false,
      code: 'MAX_DD_SAFETY_HALT',
      reason: `Max DD safety buffer (${account.rules.maxDdSafetyPct}%) reached — firm max DD is ${account.rules.maxDdPct}%.`,
      metrics,
      plannedRiskUsd: riskUsd
    };
  }
  if (openTradesCount >= (account.maxConcurrentTrades || 1)) {
    return {
      allowed: false,
      code: 'MAX_CONCURRENT',
      reason: `Max concurrent trades (${account.maxConcurrentTrades || 1}) already open.`,
      metrics,
      plannedRiskUsd: riskUsd
    };
  }

  const worstCaseEquity = round2(metrics.equity - riskUsd);
  if (worstCaseEquity < metrics.dailySafetyEquity - 1e-6) {
    return {
      allowed: false,
      code: 'WOULD_BREACH_DAILY_SAFETY',
      reason: `Planned trade risk ($${riskUsd.toFixed(2)}) exceeds remaining daily safety budget ($${metrics.dailySafetyRemainingUsd.toFixed(2)} before ${account.rules.dailySafetyPct}% cutoff).`,
      metrics,
      plannedRiskUsd: riskUsd
    };
  }
  if (worstCaseEquity < metrics.maxDdSafetyFloor - 1e-6) {
    return {
      allowed: false,
      code: 'WOULD_BREACH_MAX_SAFETY',
      reason: `Planned trade risk ($${riskUsd.toFixed(2)}) exceeds remaining max DD safety buffer ($${metrics.maxDdSafetyRemainingUsd.toFixed(2)}).`,
      metrics,
      plannedRiskUsd: riskUsd
    };
  }

  return { allowed: true, code: 'OK', reason: 'Risk checks passed', metrics, plannedRiskUsd: riskUsd };
}

/**
 * Record a withdrawal / payout on a prop account (typically Funded phase) and reset the
 * daily & trailing balance baselines cleanly WITHOUT counting the withdrawal as a trading loss!
 */
export function applyPropWithdrawal(account, amountUsd, note = '', nowUtc = Math.floor(Date.now() / 1000)) {
  const amt = round2(Number(amountUsd));
  if (!Number.isFinite(amt) || amt <= 0) {
    throw Object.assign(Error('Withdrawal amount must be greater than $0.'), { status: 400 });
  }
  const balanceBefore = round2(account.balance);
  const minRemaining = round2(Math.max(100, (account.initialBalance || account.accountSize) * (1 - account.rules.maxDdPct / 100) + 100));
  if (balanceBefore - amt < minRemaining) {
    throw Object.assign(Error(`Withdrawal too large: leave at least $${minRemaining.toFixed(2)} in the account.`), { status: 400 });
  }

  const balanceAfter = round2(balanceBefore - amt);
  const newDdAnchor = account.phase === 'funded'
    ? round2(Math.min(account.initialBalance, balanceAfter))
    : account.ddAnchorBalance;
  const newHighWater = account.rules.ddType === 'trailing_lock'
    ? round2(Math.max(newDdAnchor, balanceAfter))
    : round2(Math.max(account.initialBalance, balanceAfter));

  const next = {
    ...account,
    balance: balanceAfter,
    ddAnchorBalance: newDdAnchor,
    dayStartBalance: balanceAfter,
    dayStartEquity: balanceAfter,
    highWaterEquity: newHighWater,
    dailySafetyHalted: false,
    dailySafetyReason: null,
    totalWithdrawn: round2((account.totalWithdrawn || 0) + amt),
    lastWithdrawalAt: nowUtc,
    updatedAt: nowUtc
  };

  return {
    account: next,
    ledgerEntry: {
      type: 'withdrawal',
      amount: -amt,
      balanceBefore,
      balanceAfter,
      newDayBasis: balanceAfter,
      newDdAnchor,
      note: String(note || 'Profit payout — balance & daily DD baseline reset').slice(0, 180)
    }
  };
}

/**
 * Real-account balance sync helper (for future Web-MT5 real trading bot):
 * Compares live broker balance against tracked balance. If the balance dropped without
 * an open/closed trade explaining it (e.g., user withdrew profits on a Funded account),
 * automatically classifies it as a Withdrawal Balance Reset so the bot never mistakes
 * a payout for a drawdown breach!
 */
export function applyPropBalanceSync(account, reportedBalanceUsd, note = '', nowUtc = Math.floor(Date.now() / 1000)) {
  const reported = round2(Number(reportedBalanceUsd));
  if (!Number.isFinite(reported) || reported <= 0) {
    throw Object.assign(Error('Reported balance must be a positive number.'), { status: 400 });
  }
  const balanceBefore = round2(account.balance);
  const delta = round2(reported - balanceBefore);

  if (Math.abs(delta) < 0.01) {
    return {
      account: { ...account, lastBalanceSyncAt: nowUtc, updatedAt: nowUtc },
      classification: 'unchanged',
      delta: 0,
      ledgerEntry: {
        type: 'balance_sync',
        classification: 'unchanged',
        delta: 0,
        balanceBefore,
        balanceAfter: reported,
        note: note || 'Broker balance matches tracked balance'
      }
    };
  }

  const isWithdrawal = delta < 0;
  const classification = isWithdrawal ? 'withdrawal_detected' : 'deposit_or_adjustment';
  const newDdAnchor = account.phase === 'funded'
    ? round2(Math.min(account.initialBalance, reported))
    : account.ddAnchorBalance;

  const next = {
    ...account,
    balance: reported,
    ddAnchorBalance: newDdAnchor,
    dayStartBalance: reported,
    dayStartEquity: reported,
    highWaterEquity: round2(Math.max(newDdAnchor, reported)),
    dailySafetyHalted: false,
    dailySafetyReason: null,
    totalWithdrawn: isWithdrawal ? round2((account.totalWithdrawn || 0) + Math.abs(delta)) : (account.totalWithdrawn || 0),
    lastWithdrawalAt: isWithdrawal ? nowUtc : account.lastWithdrawalAt,
    lastBalanceSyncAt: nowUtc,
    updatedAt: nowUtc
  };

  return {
    account: next,
    classification,
    delta,
    ledgerEntry: {
      type: 'balance_sync',
      classification,
      delta,
      balanceBefore,
      balanceAfter: reported,
      newDayBasis: reported,
      note: note || (isWithdrawal
        ? `Auto-detected $${Math.abs(delta).toFixed(2)} withdrawal — balance & daily DD baseline reset`
        : `Auto-detected +$${delta.toFixed(2)} balance adjustment — baseline updated`)
    }
  };
}

/**
 * Promote a prop account to the next phase (Step 1 -> Step 2 -> Funded) with clean reset balance.
 */
export function advancePropPhase(account, nowUtc = Math.floor(Date.now() / 1000)) {
  const nextPhase = account.phase === 'phase1'
    ? (account.steps === 2 ? 'phase2' : 'funded')
    : account.phase === 'phase2'
      ? 'funded'
      : null;
  if (!nextPhase) {
    throw Object.assign(Error('Account is already in the Funded phase.'), { status: 400 });
  }
  const presetRules = resolvePresetPhaseRules(account.presetId, account.accountSize, nextPhase);
  const resetBal = account.accountSize;
  const dayKey = propTradingDayKey(nowUtc, account.rolloverOffsetHours);

  const next = {
    ...account,
    phase: nextPhase,
    status: 'active',
    breachReason: null,
    breachedAt: null,
    passedAt: null,
    initialBalance: resetBal,
    ddAnchorBalance: resetBal,
    balance: resetBal,
    highWaterEquity: resetBal,
    dayStartBalance: resetBal,
    dayStartEquity: resetBal,
    currentDayKey: dayKey,
    dailyRealizedPnl: 0,
    dailyCommission: 0,
    dailyTradesCount: 0,
    dailySafetyHalted: false,
    dailySafetyReason: null,
    tradingDaysKeys: [],
    profitableDaysKeys: [],
    bestDayPnlUsd: 0,
    peakDailyDdPct: 0,
    peakMaxDdPct: 0,
    rules: {
      ...account.rules,
      minTradingDays: presetRules.minTradingDays,
      minProfitDayPct: presetRules.minProfitDayPct,
      consistencyPct: presetRules.consistencyPct
    },
    updatedAt: nowUtc
  };

  return {
    account: next,
    ledgerEntry: {
      type: 'phase_advance',
      fromPhase: account.phase,
      toPhase: nextPhase,
      resetBalance: resetBal,
      note: `Promoted from ${account.phase} to ${nextPhase} ($${resetBal.toLocaleString()} fresh balance)`
    }
  };
}

/**
 * Colab-certified Auto-Fit Phase-Aware Dynamic Lot Sizing:
 * - Uses evalRiskPct (default 2.0%) in Step 1/2 and fundedRiskPct (default 1.35%) in Funded
 * - Automatically caps risk to 68% of the firm's daily safety cutoff (e.g. 1.50% on FP Pro)
 * - Target-Clamps risk when close to crossing Step 1 or Step 2 target
 * - Auto-Fits lot size into 88% of remaining daily/max safety budget so accounts never stall or breach!
 */
export function computeAutoFitPropLotSize(account, slDistUsd, floatingPnl = 0, nowUtc = Math.floor(Date.now() / 1000)) {
  const metrics = computePropMetrics(account, floatingPnl, nowUtc);
  const rules = account.rules;
  const acctSize = account.initialBalance || account.accountSize;
  const isFunded = account.phase === 'funded';
  const baseRiskPct = isFunded
    ? clamp(Number(account.fundedRiskPct ?? GOLD_SPRINT30_CONFIG.fundedRiskPct), 0.25, 2.5)
    : clamp(Number(account.evalRiskPct ?? GOLD_SPRINT30_CONFIG.evalRiskPct), 0.25, 3.0);

  let effRiskPct = Math.min(baseRiskPct, rules.dailySafetyPct * 0.68);
  if (!isFunded && metrics.targetUsd > 0) {
    const remPct = Math.max(0.4, (metrics.targetRemainingUsd / acctSize) * 100);
    if (remPct < effRiskPct * 1.35) {
      effRiskPct = Math.max(0.5, Math.min(effRiskPct, remPct / 1.45));
    }
  }

  const availSafeUsd = Math.min(metrics.dailySafetyRemainingUsd, metrics.maxDdSafetyRemainingUsd);
  if (availSafeUsd < acctSize * 0.0035) {
    return { lotSize: 0, riskBudgetUsd: 0, effRiskPct: 0, blocked: true };
  }

  const nominalBudget = acctSize * (effRiskPct / 100);
  const riskBudgetUsd = Math.min(nominalBudget, availSafeUsd * 0.88);
  const sl = Math.max(1.0, Number(slDistUsd) || GOLD_CHAMPION_CONFIG.slCapUsd);
  const perLotRisk = (sl + GOLD_CHAMPION_CONFIG.slippageSideUsd) * XAU_OUNCES_PER_LOT + (account.commissionPerLot || 0);
  const rawLot = Math.floor((riskBudgetUsd / perLotRisk) * 100) / 100;
  const lotSize = clamp(Number(rawLot.toFixed(2)), 0.01, 50);

  return {
    lotSize,
    riskBudgetUsd: round2(riskBudgetUsd),
    effRiskPct: round2((riskBudgetUsd / acctSize) * 100),
    blocked: false
  };
}

/**
 * Build the standardized JSON contract that a future real Web-MT5 trading bot
 * reads before opening or managing real orders on a prop firm account.
 */
export function buildRealBotContract(account, openTrades = [], floatingPnl = 0, nowUtc = Math.floor(Date.now() / 1000)) {
  const metrics = computePropMetrics(account, floatingPnl, nowUtc);
  const typicalGate = canOpenPropTrade(account, metrics.estTypicalSlRiskUsd, openTrades.length, floatingPnl, nowUtc);
  const maxSlGate = canOpenPropTrade(account, metrics.estMaxSlRiskUsd, openTrades.length, floatingPnl, nowUtc);

  return {
    schemaVersion: '1.0',
    accountId: account.id,
    accountName: account.name,
    firmId: account.firmId,
    firmName: account.firmName,
    phase: account.phase,
    status: account.status,
    executionMode: account.executionMode,
    webMt5: {
      terminalUrl: account.mt5WebUrl,
      server: account.mt5Server,
      login: account.mt5Login || null,
      passwordConfigured: Boolean(account.hasMt5Password),
      symbol: 'XAUUSD',
      protocol: 'mt5-webterminal-dom-v1'
    },
    strategy: {
      id: account.strategy,
      autoEnabled: account.autoEnabled,
      lotSize: account.lotSize,
      maxConcurrentTrades: account.maxConcurrentTrades,
      commissionPerLotUsd: account.commissionPerLot
    },
    dailyRiskCheck: {
      tradingDayKey: account.currentDayKey,
      rolloverOffsetHours: account.rolloverOffsetHours,
      secondsToReset: metrics.secondsToDayReset,
      dayBasisUsd: metrics.dayBasis,
      balanceUsd: metrics.balance,
      equityUsd: metrics.equity,
      dailyDdLimitPct: account.rules.dailyDdPct,
      dailySafetyCutoffPct: account.rules.dailySafetyPct,
      dailyLossPct: metrics.dailyLossPct,
      dailySafetyRemainingUsd: metrics.dailySafetyRemainingUsd,
      maxDdFloorUsd: metrics.maxDdFloor,
      maxDdRemainingUsd: metrics.maxDdRemainingUsd,
      canTradeTypicalSl: typicalGate.allowed,
      canTradeMaxSl: maxSlGate.allowed,
      blockReason: typicalGate.allowed ? null : typicalGate.reason
    },
    withdrawalTracking: {
      totalWithdrawnUsd: account.totalWithdrawn || 0,
      lastWithdrawalAt: account.lastWithdrawalAt,
      lastBalanceSyncAt: account.lastBalanceSyncAt,
      ddAnchorBalanceUsd: account.ddAnchorBalance
    },
    openPositionsCount: openTrades.length,
    generatedAtUtc: nowUtc
  };
}

// ---------------------------------------------------------------------------
// 2026 Zero-Lookahead Challenge Pass Simulator
// ---------------------------------------------------------------------------

function rawSpreadUsd(bar, point = 0.01) {
  const sp = Number(bar?.spread) > 0 ? Number(bar.spread) * point : 0;
  return Math.max(GOLD_CHAMPION_CONFIG.spreadFloorUsd, sp);
}

export function runSingleChallengeAttempt({
  minutes,
  signals,
  startIdx,
  endIdx = null,
  config,
  point,
  tickSize
}) {
  const isShiftScalp = config.strategy === 'champion-shift-scalp';
  const isApex = config.strategy === 'champion-apex6r';
  const isFusion = config.strategy === 'champion-fusion';
  const isSprint = config.strategy === 'champion-sprint30';
  const isCombined = isFusion || isSprint || isApex || isShiftScalp;
  const cfg = isShiftScalp ? GOLD_SHIFTSCALP_CONFIG : isApex ? GOLD_APEX6R_CONFIG : isSprint ? GOLD_SPRINT30_CONFIG : isFusion ? GOLD_FUSION_CONFIG : GOLD_CHAMPION_CONFIG;
  const useDynamicSizing = config.sizingMode === 'dynamic_prop';
  const maxConcurrent = config.strategy === 'both' ? Math.max(1, config.maxConcurrentTrades || 2) : 1;

  const account = createPropAccountRecord(config, minutes[startIdx].time);
  account.phase = config.startPhase || 'phase1';

  let sigPtr = 0;
  while (sigPtr < signals.length && signals[sigPtr].confirmedAt < minutes[startIdx].time) sigPtr++;

  const openPositions = [];
  let lastExitTime = -1e15;
  let lastWasLoss = false;
  let dailyLossesCount = 0;
  const phaseSummaries = {};
  const equityCurve = [];
  const allTrades = [];

  // Funded bi-weekly payout tracking (14-day cycle with automatic balance reset)
  let fundedCycleStart = account.phase === 'funded' ? minutes[startIdx].time : null;
  let fundedCycleProfitDays = new Set();
  const payouts = [];

  function initPhaseStats(phaseName, startTime) {
    return {
      phase: phaseName,
      status: 'active',
      startTime,
      endTime: null,
      trades: 0,
      wins: 0,
      netPnlUsd: 0,
      commissionsUsd: 0,
      peakDailyDdPct: 0,
      peakMaxDdPct: 0,
      safetyHalts: 0,
      blockedSignals: 0,
      tradingDays: 0
    };
  }

  let curPhase = initPhaseStats(account.phase, minutes[startIdx].time);
  let lastCurveTime = 0;

  function checkBiWeeklyPayout(nowTime) {
    if (account.phase !== 'funded' || !fundedCycleStart || openPositions.length > 0) return;
    if (nowTime - fundedCycleStart < 14 * DAY) return;
    const profitNow = round2(account.balance - account.initialBalance);
    const minPayoutUsd = account.initialBalance * 0.02;
    const minProfitDays = account.rules.minProfitDayPct > 0 ? (account.rules.minTradingDays || 0) : 0;
    if (profitNow >= minPayoutUsd && fundedCycleProfitDays.size >= minProfitDays) {
      const split = (account.rules.profitSplitPct || 80) / 100;
      const netPayout = round2(profitNow * split);
      payouts.push({
        time: nowTime,
        daysFromStart: Math.max(1, Math.round((nowTime - minutes[startIdx].time) / DAY)),
        grossProfitUsd: profitNow,
        netPayoutUsd: netPayout
      });
      account.balance = account.initialBalance;
      account.highWaterEquity = account.initialBalance;
      account.dayStartBalance = account.initialBalance;
      account.dayStartEquity = account.initialBalance;
      account.dailyRealizedPnl = 0;
      account.totalWithdrawn = round2((account.totalWithdrawn || 0) + profitNow);
      fundedCycleStart = nowTime;
      fundedCycleProfitDays = new Set();
    } else if (profitNow <= 0) {
      fundedCycleStart = nowTime;
      fundedCycleProfitDays = new Set();
    }
  }

  function closePosition(pos, exitPrice, exitTime, exitReason) {
    const posOunces = pos.lotSize * XAU_OUNCES_PER_LOT;
    const posComm = pos.commissionUsd;
    const netPnl = round2(pos.side * (exitPrice - pos.entry) * posOunces - posComm);
    const rMult = Number(((pos.side * (exitPrice - pos.entry)) / Math.max(pos.slDist, 1e-6)).toFixed(2));

    account.balance = round2(account.balance + netPnl);
    account.dailyRealizedPnl = round2(account.dailyRealizedPnl + netPnl);
    account.dailyCommission = round2(account.dailyCommission + posComm);
    account.dailyTradesCount += 1;
    account.totalRealizedPnl = round2(account.totalRealizedPnl + netPnl);
    account.totalCommission = round2(account.totalCommission + posComm);
    account.totalTrades += 1;
    if (netPnl > 0) account.winningTrades += 1;
    if (netPnl < 0) {
      dailyLossesCount += 1;
      lastWasLoss = true;
    } else {
      lastWasLoss = false;
    }
    if (!account.tradingDaysKeys.includes(account.currentDayKey)) {
      account.tradingDaysKeys.push(account.currentDayKey);
    }
    if (account.phase === 'funded') {
      const minDayUsd = account.initialBalance * ((account.rules.minProfitDayPct || 0.5) / 100);
      if (account.dailyRealizedPnl >= minDayUsd) fundedCycleProfitDays.add(account.currentDayKey);
    }

    curPhase.trades += 1;
    if (netPnl > 0) curPhase.wins += 1;
    curPhase.netPnlUsd = round2(curPhase.netPnlUsd + netPnl);
    curPhase.commissionsUsd = round2(curPhase.commissionsUsd + posComm);
    curPhase.tradingDays = account.tradingDaysKeys.length;

    lastExitTime = exitTime;
    allTrades.push({
      phase: account.phase,
      strategy: pos.strategy,
      engine: pos.engine,
      side: pos.side === 1 ? 'LONG' : 'SHORT',
      lotSize: pos.lotSize,
      entryTime: pos.entryTime,
      exitTime,
      entry: pos.entry,
      exit: exitPrice,
      sl: pos.initialStop,
      tp: pos.target,
      exitReason,
      commissionUsd: posComm,
      pnlUsd: netPnl,
      rMultiple: rMult,
      balanceAfter: account.balance
    });
  }

  function floatingAt(bar, sp) {
    let f = 0;
    for (const pos of openPositions) {
      const mark = bar.close + (pos.side === -1 ? sp : 0);
      f += pos.side * (mark - pos.entry) * (pos.lotSize * XAU_OUNCES_PER_LOT) - pos.commissionUsd;
    }
    return round2(f);
  }

  function worstFloatingAt(bar, sp) {
    let f = 0;
    for (const pos of openPositions) {
      const askAdj = pos.side === -1 ? sp : 0;
      const openPx = bar.open + askAdj;
      const rawAdverse = (pos.side === 1 ? bar.low : bar.high) + askAdj;
      // Cap floating adverse excursion at actual stop execution (preserving real gap-through slippage!)
      const stopBound = pos.side * (openPx - pos.stop) < 0 ? openPx : pos.stop;
      const effAdverse = pos.side === 1 ? Math.max(rawAdverse, stopBound) : Math.min(rawAdverse, stopBound);
      f += pos.side * (effAdverse - pos.entry) * (pos.lotSize * XAU_OUNCES_PER_LOT) - pos.commissionUsd;
    }
    return round2(f);
  }

  const stopIdx = Number.isInteger(endIdx) && endIdx > startIdx ? Math.min(minutes.length, endIdx) : minutes.length;
  for (let i = startIdx; i < stopIdx; i++) {
    const bar = minutes[i];
    const sp = rawSpreadUsd(bar, point);
    const modUtc = Math.floor((bar.time % DAY) / MINUTE);

    // 1. Check daily rollover & bi-weekly funded payout eligibility
    const roll = rolloverPropAccountDay(account, floatingAt(bar, sp), bar.time);
    if (roll.rolled) {
      Object.assign(account, roll.account);
      dailyLossesCount = 0;
      lastWasLoss = false;
      checkBiWeeklyPayout(bar.time);
    }

    // 2. Consume eligible confirmed signals on this bar
    while (sigPtr < signals.length && signals[sigPtr].confirmedAt <= bar.time) {
      const sig = signals[sigPtr++];
      if (bar.time - sig.confirmedAt > FIVE_MIN) continue;
      if (account.status !== 'active') continue;
      if (modUtc >= cfg.entryCutoffMinuteUtc) continue;
      if (isCombined && (account.dailyTradesCount + openPositions.length >= cfg.maxTradesPerDay || dailyLossesCount >= cfg.maxLossesPerDay)) continue;
      if (openPositions.length >= maxConcurrent) continue;
      if (openPositions.some((p) => p.strategy === sig.strategy)) continue;
      const reqCoolMin = isCombined && lastWasLoss ? cfg.cooldownLossMinutes : cfg.cooldownMinutes;
      if (openPositions.length === 0 && bar.time - lastExitTime <= reqCoolMin * MINUTE) continue;

      const floatNow = floatingAt(bar, sp);
      let tradeLot = account.lotSize;
      if (useDynamicSizing) {
        const sized = computeAutoFitPropLotSize(account, sig.slDist, floatNow, bar.time);
        if (sized.blocked || sized.lotSize <= 0) {
          curPhase.blockedSignals += 1;
          continue;
        }
        tradeLot = sized.lotSize;
      }
      const posOunces = tradeLot * XAU_OUNCES_PER_LOT;
      const posComm = round2(account.commissionPerLot * tradeLot);
      const plannedRiskUsd = round2((sig.slDist + cfg.slippageSideUsd) * posOunces + posComm);
      const gate = canOpenPropTrade(account, plannedRiskUsd, openPositions.length, floatNow, bar.time);
      if (!gate.allowed) {
        if (gate.code === 'WOULD_BREACH_DAILY_SAFETY' || gate.code === 'DAILY_SAFETY_HALT' || gate.code === 'WOULD_BREACH_MAX_SAFETY') {
          curPhase.blockedSignals += 1;
        }
        continue;
      }

      const execEntry = roundTick(bar.open + (sig.side === 1 ? sp : 0) + sig.side * cfg.slippageSideUsd, tickSize);
      const stop = roundTick(execEntry - sig.side * sig.slDist, tickSize);
      const effRr = isSprint && account.phase === 'funded' ? GOLD_SPRINT30_CONFIG.fundedRr : (sig.rr || cfg.rr);
      const target = roundTick(execEntry + sig.side * effRr * sig.slDist, tickSize);
      const useUsdBe = Number.isFinite(sig.beTriggerUsd) && sig.beTriggerUsd > 0;
      const effBeTriggerR = sig.beTriggerR === null
        ? null
        : (Number.isFinite(sig.beTriggerR) && sig.beTriggerR > 0 ? sig.beTriggerR : cfg.beTriggerR);
      const hasBe = useUsdBe || (Number.isFinite(effBeTriggerR) && effBeTriggerR > 0);
      const beLockStop = !hasBe
        ? null
        : useUsdBe
          ? roundTick(execEntry + sig.side * (sig.beLockUsd ?? cfg.beLockUsd ?? 0.20), tickSize)
          : roundTick(execEntry + sig.side * (sig.beLockR ?? cfg.beLockR) * sig.slDist, tickSize);
      const useLadder = isSprint && account.phase === 'funded';
      const ladderStages = Array.isArray(sig.ladderStages) && sig.ladderStages.length
        ? sig.ladderStages.map(([trigR, lockR]) => ({
            trigR,
            lockR,
            lockStop: roundTick(execEntry + sig.side * lockR * sig.slDist, tickSize)
          }))
        : null;

      openPositions.push({
        strategy: sig.strategy,
        engine: sig.engine,
        side: sig.side,
        lotSize: tradeLot,
        commissionUsd: posComm,
        entryTime: bar.time,
        entry: execEntry,
        slDist: sig.slDist,
        initialStop: stop,
        stop,
        target,
        beTriggerR: effBeTriggerR,
        beTriggerUsd: useUsdBe ? sig.beTriggerUsd : null,
        beLockStop,
        beLocked: false,
        ladderTrigR: useLadder ? GOLD_SPRINT30_CONFIG.fundedLadderTrigR : null,
        ladderLockStop: useLadder ? roundTick(execEntry + sig.side * GOLD_SPRINT30_CONFIG.fundedLadderLockR * sig.slDist, tickSize) : null,
        ladderStages,
        ladderLocked: false,
        maxHoldMinutes: sig.maxHoldMinutes || cfg.maxHoldMinutes
      });
    }

    // 3. Evaluate open position exits on this bar
    for (let k = openPositions.length - 1; k >= 0; k--) {
      const pos = openPositions[k];
      const askAdj = pos.side === -1 ? sp : 0;
      const openPx = bar.open + askAdj;
      const adverse = (pos.side === 1 ? bar.low : bar.high) + askAdj;
      const favorable = (pos.side === 1 ? bar.high : bar.low) + askAdj;
      const heldMin = Math.floor((bar.time - pos.entryTime) / MINUTE);

      let exitReason = null;
      let rawExit = null;
      if (pos.side * (adverse - pos.stop) <= 0) {
        exitReason = pos.ladderLocked ? 'LADDER' : pos.beLocked ? 'BE' : 'SL';
        rawExit = pos.side * (openPx - pos.stop) < 0 ? openPx : pos.stop;
      } else if (pos.side * (favorable - pos.target) >= 0) {
        exitReason = 'TP';
        rawExit = pos.target;
      } else if (modUtc >= cfg.eodFlatMinuteUtc) {
        exitReason = 'EOD';
        rawExit = bar.close + askAdj;
      } else if (heldMin >= (pos.maxHoldMinutes || cfg.maxHoldMinutes)) {
        exitReason = 'TIME';
        rawExit = bar.close + askAdj;
      }

      if (exitReason) {
        const exitPrice = roundTick(rawExit - pos.side * cfg.slippageSideUsd, tickSize);
        openPositions.splice(k, 1);
        closePosition(pos, exitPrice, bar.time + MINUTE, exitReason);
        checkBiWeeklyPayout(bar.time + MINUTE);
        continue;
      }

      // Bar-close Breakeven & Multi-Stage R-Ladder Profit Lock
      const favClose = pos.side === 1 ? (bar.close - pos.entry) : (pos.entry - (bar.close + askAdj));
      if (pos.ladderStages?.length) {
        for (let stIdx = 0; stIdx < pos.ladderStages.length; stIdx++) {
          const stg = pos.ladderStages[stIdx];
          if (favClose >= stg.trigR * pos.slDist) {
            const isBetter = pos.side === 1 ? stg.lockStop > pos.stop : stg.lockStop < pos.stop;
            if (isBetter) pos.stop = stg.lockStop;
            pos.beLocked = true;
            if (stIdx >= 1) pos.ladderLocked = true;
          }
        }
      } else {
        if (!pos.beLocked && pos.beLockStop !== null) {
          const beHit = pos.beTriggerUsd
            ? favClose >= pos.beTriggerUsd
            : (Number.isFinite(pos.beTriggerR) && pos.beTriggerR > 0 ? favClose >= pos.beTriggerR * pos.slDist : false);
          if (beHit) {
            pos.stop = pos.beLockStop;
            pos.beLocked = true;
          }
        }
        if (pos.ladderTrigR && !pos.ladderLocked && favClose >= pos.ladderTrigR * pos.slDist) {
          const isBetter = pos.side === 1 ? pos.ladderLockStop > pos.stop : pos.ladderLockStop < pos.stop;
          if (isBetter) pos.stop = pos.ladderLockStop;
          pos.ladderLocked = true;
        }
      }
    }

    // 4. Intraday drawdown / safety / breach / phase-pass check
    const hasOpen = openPositions.length > 0;
    const worstFloat = hasOpen ? worstFloatingAt(bar, sp) : 0;
    const closeFloat = hasOpen ? floatingAt(bar, sp) : 0;
    const needFullMetrics = hasOpen || roll.rolled || i === startIdx || i === stopIdx - 1 || (bar.time - lastCurveTime >= 4 * 3600) || (lastExitTime === bar.time + MINUTE);
    if (!needFullMetrics) continue;

    const worstMetrics = computePropMetrics(account, worstFloat, bar.time);
    const closeMetrics = worstFloat === closeFloat ? worstMetrics : computePropMetrics(account, closeFloat, bar.time);

    account.highWaterEquity = Math.max(account.highWaterEquity, closeMetrics.highWaterEquity);
    curPhase.peakDailyDdPct = Math.max(curPhase.peakDailyDdPct, worstMetrics.dailyLossPct);
    curPhase.peakMaxDdPct = Math.max(curPhase.peakMaxDdPct, worstMetrics.maxDdUsedPct);

    // Check daily safety auto-flatten before hard breach
    if (account.autoFlattenOnSafety && !account.dailySafetyHalted && worstMetrics.dailySafetyTriggered && !worstMetrics.hardBreachReason) {
      for (let k = openPositions.length - 1; k >= 0; k--) {
        const pos = openPositions[k];
        const askAdj = pos.side === -1 ? sp : 0;
        const exitPrice = roundTick(bar.close + askAdj - pos.side * cfg.slippageSideUsd, tickSize);
        openPositions.splice(k, 1);
        closePosition(pos, exitPrice, bar.time + MINUTE, 'SAFETY_FLAT');
      }
      account.dailySafetyHalted = true;
      curPhase.safetyHalts += 1;
    }

    // Check hard breach
    const afterMetrics = computePropMetrics(account, floatingAt(bar, sp), bar.time);
    if (afterMetrics.hardBreachReason) {
      for (let k = openPositions.length - 1; k >= 0; k--) {
        const pos = openPositions[k];
        const askAdj = pos.side === -1 ? sp : 0;
        const exitPrice = roundTick(bar.close + askAdj - pos.side * cfg.slippageSideUsd, tickSize);
        openPositions.splice(k, 1);
        closePosition(pos, exitPrice, bar.time + MINUTE, 'BREACH_FLAT');
      }
      account.status = 'breached';
      account.breachReason = afterMetrics.hardBreachReason;
      curPhase.status = afterMetrics.dailyLossPct >= account.rules.dailyDdPct ? 'breached_daily' : 'breached_max';
      curPhase.endTime = bar.time;
      phaseSummaries[curPhase.phase] = curPhase;
      equityCurve.push({ time: bar.time, equity: account.balance, balance: account.balance, phase: account.phase });
      break;
    }

    // Check phase target pass!
    if (openPositions.length === 0 && afterMetrics.phasePassReady) {
      curPhase.status = 'passed';
      curPhase.endTime = bar.time;
      curPhase.tradingDays = account.tradingDaysKeys.length;
      phaseSummaries[curPhase.phase] = curPhase;
      equityCurve.push({ time: bar.time, equity: account.balance, balance: account.balance, phase: account.phase });

      const adv = advancePropPhase(account, bar.time);
      Object.assign(account, adv.account);
      dailyLossesCount = 0;
      lastWasLoss = false;
      curPhase = initPhaseStats(account.phase, bar.time);
      if (account.phase === 'funded') {
        fundedCycleStart = bar.time;
        fundedCycleProfitDays = new Set();
        // Record funded entry point and keep tracking funded performance through the end of data
        equityCurve.push({ time: bar.time, equity: account.balance, balance: account.balance, phase: account.phase });
      }
    } else if (bar.time - lastCurveTime >= 4 * 3600 || i === startIdx || i === minutes.length - 1) {
      lastCurveTime = bar.time;
      equityCurve.push({ time: bar.time, equity: afterMetrics.equity, balance: account.balance, phase: account.phase });
    }
  }

  // Finalize ongoing phase
  const endBar = minutes[minutes.length - 1];
  if (!phaseSummaries[curPhase.phase]) {
    curPhase.endTime = endBar.time;
    curPhase.tradingDays = account.tradingDaysKeys.length;
    if (curPhase.phase === 'funded' && account.status === 'active') curPhase.status = 'funded_active';
    phaseSummaries[curPhase.phase] = curPhase;
  }

  const passedPhase1 = phaseSummaries.phase1?.status === 'passed';
  const passedPhase2 = account.steps === 1 ? passedPhase1 : phaseSummaries.phase2?.status === 'passed';
  const breachedDuringFunded = passedPhase2 && account.status === 'breached';
  let verdict = 'IN_PROGRESS';
  if (breachedDuringFunded) {
    verdict = 'PASSED_FUNDED_THEN_BREACHED';
  } else if (account.status === 'breached') {
    verdict = curPhase.status === 'breached_daily' ? 'BREACHED_DAILY' : 'BREACHED_MAX';
  } else if (passedPhase2 || (config.startPhase === 'funded' && account.status === 'active')) {
    verdict = 'PASSED_FUNDED';
  } else if (passedPhase1) {
    verdict = 'PASSED_PHASE1';
  }

  const evalStart = minutes[startIdx].time;
  const evalEnd = account.steps === 1
    ? phaseSummaries.phase1?.endTime
    : phaseSummaries.phase2?.endTime;
  const calendarDaysToPass = passedPhase2 && evalEnd
    ? Math.max(1, Math.round((evalEnd - evalStart) / DAY))
    : null;

  const firstPayoutDays = payouts.length ? payouts[0].daysFromStart : null;
  const totalPayoutsUsd = round2(payouts.reduce((s, p) => s + p.netPayoutUsd, 0));

  return {
    verdict,
    breachReason: account.breachReason,
    passedPhase1,
    passedFull: passedPhase2,
    calendarDaysToPass,
    firstPayoutDays,
    payoutsCount: payouts.length,
    totalPayoutsUsd,
    payouts,
    finalPhase: account.phase,
    finalBalance: account.balance,
    totalTrades: allTrades.length,
    winRatePct: allTrades.length > 0 ? round2((allTrades.filter((t) => t.pnlUsd > 0).length / allTrades.length) * 100) : 0,
    totalCommissionsUsd: round2(allTrades.reduce((s, t) => s + t.commissionUsd, 0)),
    phases: phaseSummaries,
    equityCurve: downsampleCurve(equityCurve, 260),
    trades: allTrades.slice(-60).reverse()
  };
}

function downsampleCurve(points, maxPoints = 240) {
  if (points.length <= maxPoints) return points;
  const out = [];
  const step = (points.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i++) {
    out.push(points[Math.round(i * step)]);
  }
  return out;
}

/**
 * Run a complete 2026 Challenge Pass Simulation (full run + rolling start-date pass rate)
 * on local MT5 XAUUSD bars using zero-lookahead Champion #1 / Quad M5 signals.
 */
export function simulatePropChallenge(accountConfig, marketInput, options = {}) {
  const minutes = (marketInput?.minutes || []).filter((b) => Number.isFinite(b?.time) && Number.isFinite(b?.close));
  if (minutes.length < 1500) {
    throw Object.assign(Error('Not enough local MT5 XAUUSD M1 history to run challenge simulation.'), { status: 400 });
  }
  const point = options.point || 0.01;
  const tickSize = options.tickSize || point;

  const strategy = PROP_STRATEGY_MAP[accountConfig.strategy] ? accountConfig.strategy : 'champion-multi';
  if (strategy === 'manual') {
    throw Object.assign(Error('Select Champion #1 Multi-TF, Quad Fusion M5, or Both to simulate automated passing.'), { status: 400 });
  }

  const frames = marketInput.frames || {};
  const days = marketInput.days || frames['1D'] || [];
  const asOf = minutes[minutes.length - 1].time + MINUTE;
  const context = prepareGoldChampionContext(frames, days, asOf);
  const sigInput = { minutes, frames, days };

  const signals = [];
  if (strategy === 'champion-shift-scalp') {
    const res = generateGoldChampionSignals(sigInput, { mode: 'shift-scalp', context, point, tickSize, asOf });
    for (const s of res.signals || []) signals.push({ ...s, strategy: 'champion-shift-scalp' });
  } else if (strategy === 'champion-apex6r') {
    const res = generateGoldChampionSignals(sigInput, { mode: 'apex6r', context, point, tickSize, asOf });
    for (const s of res.signals || []) signals.push({ ...s, strategy: 'champion-apex6r' });
  } else if (strategy === 'champion-sprint30') {
    const res = generateGoldChampionSignals(sigInput, { mode: 'sprint30', context, point, tickSize, asOf });
    for (const s of res.signals || []) signals.push({ ...s, strategy: 'champion-sprint30' });
  } else if (strategy === 'champion-fusion') {
    const res = generateGoldChampionSignals(sigInput, { mode: 'fusion', context, point, tickSize, asOf });
    for (const s of res.signals || []) signals.push({ ...s, strategy: 'champion-fusion' });
  } else {
    if (strategy === 'champion-multi' || strategy === 'both') {
      const res = generateGoldChampionSignals(sigInput, { mode: 'multi', context, point, tickSize, asOf });
      for (const s of res.signals || []) signals.push({ ...s, strategy: 'champion-multi' });
    }
    if (strategy === 'quad-m5' || strategy === 'both') {
      const res = generateGoldChampionSignals(sigInput, { mode: 'm5', context, point, tickSize, asOf });
      for (const s of res.signals || []) signals.push({ ...s, strategy: 'quad-m5' });
    }
  }
  signals.sort((a, b) => a.confirmedAt - b.confirmedAt);

  // Filter start to Jan 1, 2026 if 2026 data exists (otherwise start after 5-day warmup)
  const jan2026 = Date.UTC(2026, 0, 1) / 1000;
  let startIdx = minutes.findIndex((b) => b.time >= jan2026);
  if (startIdx < 0 || minutes.length - startIdx < 1500) {
    startIdx = Math.min(Math.floor(minutes.length * 0.1), 2000);
  }

  const mainRun = runSingleChallengeAttempt({
    minutes,
    signals,
    startIdx,
    config: accountConfig,
    point,
    tickSize
  });

  // Rolling start-date robustness test (up to 12 evenly spaced start dates across the test window)
  const testSpanBars = minutes.length - startIdx;
  const minWindowBars = Math.min(20000, Math.floor(testSpanBars * 0.45));
  const rollStarts = [];
  if (testSpanBars > minWindowBars + 2000) {
    const maxStart = minutes.length - minWindowBars;
    const count = Math.min(12, Math.max(4, Math.floor((maxStart - startIdx) / 10000) + 1));
    for (let k = 0; k < count; k++) {
      const idx = Math.round(startIdx + ((maxStart - startIdx) * k) / Math.max(1, count - 1));
      rollStarts.push(idx);
    }
  } else {
    rollStarts.push(startIdx);
  }

  let passedP1 = 0;
  let passedFull = 0;
  let passedUnder30d = 0;
  let firstPayoutUnder30d = 0;
  let breachedDaily = 0;
  let breachedMax = 0;
  let inProgress = 0;
  const passDays = [];
  const firstPayoutDaysList = [];
  const rollingRuns = [];

  for (const idx of rollStarts) {
    const run = idx === startIdx
      ? mainRun
      : runSingleChallengeAttempt({ minutes, signals, startIdx: idx, config: accountConfig, point, tickSize });
    if (run.passedPhase1) passedP1++;
    if (run.passedFull) {
      passedFull++;
      if (run.calendarDaysToPass) {
        passDays.push(run.calendarDaysToPass);
        if (run.calendarDaysToPass <= 30) passedUnder30d++;
      }
    }
    if (run.firstPayoutDays) {
      firstPayoutDaysList.push(run.firstPayoutDays);
      if (run.firstPayoutDays <= 30) firstPayoutUnder30d++;
    }
    if (run.verdict === 'BREACHED_DAILY') breachedDaily++;
    else if (run.verdict === 'BREACHED_MAX') breachedMax++;
    else if (!run.passedFull) inProgress++;

    rollingRuns.push({
      startDate: new Date(minutes[idx].time * 1000).toISOString().slice(0, 10),
      verdict: run.verdict,
      daysToPass: run.calendarDaysToPass,
      firstPayoutDays: run.firstPayoutDays,
      payoutsCount: run.payoutsCount,
      totalPayoutsUsd: run.totalPayoutsUsd,
      finalBalance: run.finalBalance,
      peakDailyDdPct: round2(Math.max(run.phases.phase1?.peakDailyDdPct || 0, run.phases.phase2?.peakDailyDdPct || 0)),
      peakMaxDdPct: round2(Math.max(run.phases.phase1?.peakMaxDdPct || 0, run.phases.phase2?.peakMaxDdPct || 0))
    });
  }

  const attempts = rollStarts.length;
  const recommendedLotSize = suggestSafeLotSize(accountConfig.accountSize, accountConfig.rules?.dailySafetyPct ?? accountConfig.dailySafetyPct ?? 3.0);

  return {
    testedFrom: new Date(minutes[startIdx].time * 1000).toISOString().slice(0, 10),
    testedTo: new Date(minutes[minutes.length - 1].time * 1000).toISOString().slice(0, 10),
    barsAnalyzed: minutes.length - startIdx,
    signalsFound: signals.filter((s) => s.confirmedAt >= minutes[startIdx].time).length,
    strategy,
    sizingMode: accountConfig.sizingMode || 'fixed',
    lotSize: accountConfig.lotSize,
    recommendedLotSize,
    mainRun,
    rolling: {
      attempts,
      passedPhase1: passedP1,
      passedFull,
      passedUnder30d,
      firstPayoutUnder30d,
      breachedDaily,
      breachedMax,
      inProgress,
      phase1PassRatePct: round2((passedP1 / attempts) * 100),
      fullPassRatePct: round2((passedFull / attempts) * 100),
      passUnder30dPct: round2((passedUnder30d / attempts) * 100),
      firstPayoutUnder30dPct: round2((firstPayoutUnder30d / attempts) * 100),
      avgDaysToPass: passDays.length ? Math.round(passDays.reduce((a, b) => a + b, 0) / passDays.length) : null,
      avgFirstPayoutDays: firstPayoutDaysList.length ? Math.round(firstPayoutDaysList.reduce((a, b) => a + b, 0) / firstPayoutDaysList.length) : null,
      runs: rollingRuns
    }
  };
}
