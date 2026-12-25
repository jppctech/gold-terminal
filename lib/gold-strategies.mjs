import {
  GOLD_APEX6R_NAME,
  GOLD_CHAMPION_NAME,
  GOLD_FUSION_NAME,
  GOLD_LIQUIDITY_NAME,
  GOLD_QUAD_M5_NAME,
  GOLD_SESSION_NAME,
  GOLD_SHIFTSCALP_NAME,
  GOLD_SPRINT30_NAME
} from './indicators.mjs';

export const GOLD_STRATEGIES = [
  {
    id: 'champion-multi',
    name: GOLD_CHAMPION_NAME,
    history: 'Champion #1 · M1/M5 entries · H1/H4/D1 Online-20D · 1:2.2 RR · BE @ 1.3R',
    champion: 'multi'
  },
  {
    id: 'quad-m5',
    name: GOLD_QUAD_M5_NAME,
    history: 'Best Single-TF (#2) · M5 4-Engine Fusion · H1/H4/D1 Online-20D · 1:2.2 RR',
    champion: 'm5'
  },
  {
    id: 'champion-fusion',
    name: GOLD_FUSION_NAME,
    history: 'Strategy #3 · Multi-TF + M5 · Max 3T/day · +$4.00 BE -> Entry+$0.20 · H4 Strict · 1:2.5 RR',
    champion: 'fusion'
  },
  {
    id: 'champion-sprint30',
    name: GOLD_SPRINT30_NAME,
    history: 'Strategy #4 · Sub-30-Day Prop Turbo · Multi-TF + M5 · H4 Strict · +$4 BE · Funded Ladder Lock',
    champion: 'sprint30'
  },
  {
    id: 'champion-apex6r',
    name: GOLD_APEX6R_NAME,
    history: 'Strategy #5 · Apex 6R R-Ladder · 5 Engines · H1=H4=D1 · Conf>=2 · Body>=45% · 2.3x ATR SL · 1:6.0 RR Ladder',
    champion: 'apex6r'
  },
  {
    id: 'champion-shift-scalp',
    name: GOLD_SHIFTSCALP_NAME,
    history: 'Strategy #6 · Dynamic Shift-Scalper · VWAP Flip + Climax Wick + RSI3 Snapback · 60.9% WR · 8.1R DD · 3-Yr PF 1.49',
    champion: 'shift-scalp'
  },
  { id: 'session', name: GOLD_SESSION_NAME, history: 'M1 entries · 09:00–12:00 Tokyo' },
  { id: 'liquidity-1', name: GOLD_LIQUIDITY_NAME + ' · Model 1', history: 'M1 confirmation · M5 structure · H1/H4 context', model: 1 },
  { id: 'liquidity-2', name: GOLD_LIQUIDITY_NAME + ' · Model 2', history: 'M1 pullback · M5 structure · H1/H4 context', model: 2 }
];

export function goldStrategy(id) {
  return GOLD_STRATEGIES.find(strategy => strategy.id === id);
}
