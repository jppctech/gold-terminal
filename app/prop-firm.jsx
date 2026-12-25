'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, AlertTriangle, ArrowRight, CheckCircle2, Copy, ExternalLink, Eye, EyeOff,
  FlaskConical, Globe, KeyRound, Pause, Play, Plus, RefreshCw, RotateCcw,
  ShieldAlert, ShieldCheck, Trash2, Trophy, Wallet, X
} from 'lucide-react';
import MarketChart from './chart';
import { applyLiveQuote, candleCountdown } from '../lib/workspace.mjs';
import { GOLD_APEX6R_INDICATOR, GOLD_CHAMPION_INDICATOR, GOLD_FUSION_INDICATOR, GOLD_QUAD_M5_INDICATOR, GOLD_SHIFTSCALP_INDICATOR, GOLD_SPRINT30_INDICATOR } from '../lib/indicators.mjs';
import { flowSettings } from '../lib/order-flow.mjs';
import {
  PROP_FIRMS,
  PROP_FIRM_PRESETS,
  PROP_PRESET_MAP,
  PROP_STRATEGIES,
  PROP_STRATEGY_MAP,
  XAU_OUNCES_PER_LOT,
  resolvePresetPhaseRules,
  suggestSafeLotSize
} from '../lib/prop-firm-rules.mjs';
import './prop-firm.css';

const PHASE_LABELS = {
  phase1: 'Step 1',
  phase2: 'Step 2',
  funded: 'Funded'
};

const PROP_FRAMES = ['1m', '5m', '15m', '1h'];

function fmtMoney(v, sign = false) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n < 0) return `-$${abs}`;
  return sign && n > 0 ? `+$${abs}` : `$${abs}`;
}

function fmtPrice(v, digits = 2) {
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(digits) : '—';
}

function fmtDuration(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

function fmtDateTime(sec, zone) {
  if (!Number.isFinite(sec)) return '—';
  try {
    return new Date(sec * 1000).toLocaleString('en-GB', {
      timeZone: zone || 'UTC',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return new Date(sec * 1000).toISOString().slice(5, 16).replace('T', ' ');
  }
}

async function apiProp(body) {
  const opts = body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    : {};
  const res = await fetch('/api/prop-firm', { ...opts, cache: 'no-store' });
  const data = await res.json();
  if (!res.ok) throw Error(data.error || 'Prop firm request failed');
  return data;
}

function EquityCurveSvg({ points, initialBalance, targetEquity, ddFloor }) {
  if (!points?.length) return null;
  const vals = points.flatMap((p) => [p.equity, p.balance]);
  if (Number.isFinite(targetEquity) && targetEquity > initialBalance) vals.push(targetEquity);
  if (Number.isFinite(ddFloor)) vals.push(ddFloor);
  vals.push(initialBalance);
  const minV = Math.min(...vals) * 0.996;
  const maxV = Math.max(...vals) * 1.004;
  const span = Math.max(1, maxV - minV);
  const W = 560;
  const H = 148;
  const pad = 12;
  const xFor = (i) => pad + (i / Math.max(1, points.length - 1)) * (W - pad * 2);
  const yFor = (v) => H - pad - ((v - minV) / span) * (H - pad * 2);

  const lineD = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xFor(i).toFixed(1)},${yFor(p.equity).toFixed(1)}`)
    .join(' ');
  const yInit = yFor(initialBalance);
  const yTarget = targetEquity > initialBalance ? yFor(targetEquity) : null;
  const yFloor = Number.isFinite(ddFloor) ? yFor(ddFloor) : null;

  return (
    <div className="prop-curve-box">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Simulated challenge equity curve">
        <line x1={pad} x2={W - pad} y1={yInit} y2={yInit} stroke="var(--aurum-muted)" strokeDasharray="4 4" strokeWidth="1" opacity="0.55" />
        {yTarget !== null && (
          <line x1={pad} x2={W - pad} y1={yTarget} y2={yTarget} stroke="var(--gain)" strokeDasharray="5 4" strokeWidth="1.2" opacity="0.8" />
        )}
        {yFloor !== null && (
          <line x1={pad} x2={W - pad} y1={yFloor} y2={yFloor} stroke="var(--loss)" strokeDasharray="5 4" strokeWidth="1.2" opacity="0.8" />
        )}
        <path d={lineD} fill="none" stroke="var(--aurum-accent)" strokeWidth="2.2" strokeLinejoin="round" />
      </svg>
      <div className="prop-meter-foot" style={{ marginTop: 4 }}>
        <span>Start: {fmtMoney(initialBalance)}</span>
        {targetEquity > initialBalance && <span className="prop-up">Target: {fmtMoney(targetEquity)}</span>}
        <span className="prop-down">Max DD Floor: {fmtMoney(ddFloor)}</span>
      </div>
    </div>
  );
}

function CreateAccountModal({ onClose, onCreate, busy }) {
  const [firmId, setFirmId] = useState('ftm');
  const firmPresets = useMemo(() => PROP_FIRM_PRESETS.filter((p) => p.firmId === firmId), [firmId]);
  const [presetId, setPresetId] = useState('ftm_2step_plus');
  const preset = PROP_PRESET_MAP[presetId] || firmPresets[0] || PROP_FIRM_PRESETS[0];

  const [accountSize, setAccountSize] = useState(5000);
  const [phase, setPhase] = useState('phase1');
  const [strategy, setStrategy] = useState('champion-sprint30');
  const [sizingMode, setSizingMode] = useState('dynamic_prop');
  const [evalRiskPct, setEvalRiskPct] = useState('2.0');
  const [fundedRiskPct, setFundedRiskPct] = useState('1.35');
  const [name, setName] = useState('');
  const [lotSize, setLotSize] = useState('0.07');
  const [dailyDdPct, setDailyDdPct] = useState('4');
  const [dailySafetyPct, setDailySafetyPct] = useState('3');
  const [maxDdPct, setMaxDdPct] = useState('10');
  const [phase1TargetPct, setPhase1TargetPct] = useState('8');
  const [phase2TargetPct, setPhase2TargetPct] = useState('5');
  const [minTradingDays, setMinTradingDays] = useState('3');
  const [ddType, setDdType] = useState('static');
  const [commissionPerLot, setCommissionPerLot] = useState('6');
  const [rolloverOffsetHours, setRolloverOffsetHours] = useState('2');
  const [mt5WebUrl, setMt5WebUrl] = useState(preset.defaultMt5WebUrl);
  const [autoEnabled, setAutoEnabled] = useState(true);
  const [steps, setSteps] = useState(2);

  const syncFromPreset = useCallback((nextPresetId, nextSize, nextPhase) => {
    const p = PROP_PRESET_MAP[nextPresetId] || PROP_FIRM_PRESETS[0];
    const p1 = resolvePresetPhaseRules(p.id, nextSize, 'phase1');
    const p2 = p.steps === 2 ? resolvePresetPhaseRules(p.id, nextSize, 'phase2') : null;
    const active = resolvePresetPhaseRules(p.id, nextSize, nextPhase);
    setSteps(p.steps);
    setDailyDdPct(String(active.dailyDdPct));
    setDailySafetyPct(String(active.dailySafetyPct));
    setMaxDdPct(String(active.maxDdPct));
    setPhase1TargetPct(String(p1.targetPct));
    setPhase2TargetPct(String(p2 ? p2.targetPct : 0));
    setMinTradingDays(String(active.minTradingDays));
    setDdType(p.ddType);
    setCommissionPerLot(String(p.commissionPerLot));
    setRolloverOffsetHours(String(p.rolloverOffsetHours));
    setMt5WebUrl(p.defaultMt5WebUrl);
    setLotSize(String(suggestSafeLotSize(nextSize, active.dailySafetyPct)));
  }, []);

  function pickFirm(nextFirm) {
    setFirmId(nextFirm);
    const first = PROP_FIRM_PRESETS.find((p) => p.firmId === nextFirm) || PROP_FIRM_PRESETS[0];
    setPresetId(first.id);
    const nextSize = first.sizes.includes(accountSize) ? accountSize : first.defaultSize;
    const nextPhase = first.steps === 1 && phase === 'phase2' ? 'phase1' : phase;
    setAccountSize(nextSize);
    setPhase(nextPhase);
    syncFromPreset(first.id, nextSize, nextPhase);
  }

  function pickPreset(nextId) {
    const p = PROP_PRESET_MAP[nextId];
    if (!p) return;
    setPresetId(nextId);
    const nextSize = p.sizes.includes(accountSize) ? accountSize : p.defaultSize;
    const nextPhase = p.steps === 1 && phase === 'phase2' ? 'phase1' : phase;
    setAccountSize(nextSize);
    setPhase(nextPhase);
    syncFromPreset(nextId, nextSize, nextPhase);
  }

  function pickSize(size) {
    setAccountSize(size);
    syncFromPreset(presetId, size, phase);
  }

  function pickPhase(nextPhase) {
    setPhase(nextPhase);
    const active = resolvePresetPhaseRules(presetId, accountSize, nextPhase);
    setMinTradingDays(String(active.minTradingDays));
  }

  const parsedLot = Math.max(0.01, Number(lotSize) || 0.1);
  const perDollarMove = parsedLot * XAU_OUNCES_PER_LOT;
  const effectiveEvalRisk = Math.min(Number(evalRiskPct) || 2.0, (Number(dailySafetyPct) || 3) * 0.68);
  const estMaxSlUsd = sizingMode === 'dynamic_prop'
    ? accountSize * (effectiveEvalRisk / 100)
    : 10.5 * perDollarMove + (Number(commissionPerLot) || 0) * parsedLot;
  const estMaxSlPct = accountSize > 0 ? (estMaxSlUsd / accountSize) * 100 : 0;

  function submit(e) {
    e.preventDefault();
    onCreate({
      action: 'create',
      name: name.trim() || undefined,
      presetId,
      accountSize: Number(accountSize),
      steps: presetId === 'custom_prop' ? Number(steps) : preset.steps,
      phase,
      strategy,
      sizingMode,
      evalRiskPct: Number(evalRiskPct) || 2.0,
      fundedRiskPct: Number(fundedRiskPct) || 1.35,
      lotSize: Number(lotSize),
      dailyDdPct: Number(dailyDdPct),
      dailySafetyPct: Number(dailySafetyPct),
      maxDdPct: Number(maxDdPct),
      phase1TargetPct: Number(phase1TargetPct),
      phase2TargetPct: Number(phase2TargetPct),
      minTradingDays: Number(minTradingDays),
      ddType,
      commissionPerLot: Number(commissionPerLot),
      rolloverOffsetHours: Number(rolloverOffsetHours),
      mt5WebUrl,
      autoEnabled: strategy !== 'manual' && autoEnabled
    });
  }

  return (
    <div className="prop-modal-backdrop" role="dialog" aria-modal="true" aria-label="Create Prop Firm Account" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="prop-modal" onSubmit={submit}>
        <div className="prop-modal-head">
          <h2>New Demo Prop Firm Account</h2>
          <button type="button" className="prop-btn sm" aria-label="Close" onClick={onClose}><X size={16} /></button>
        </div>

        <div className="prop-modal-body">
          <div className="prop-field">
            <label>1. Prop Firm</label>
            <div className="prop-pill-row">
              {PROP_FIRMS.map((f) => (
                <button type="button" key={f.id} className="prop-pill" aria-pressed={firmId === f.id} onClick={() => pickFirm(f.id)}>
                  {f.name}
                </button>
              ))}
            </div>
          </div>

          <div className="prop-field">
            <label>2. Program / Challenge Model</label>
            <div className="prop-pill-row">
              {firmPresets.map((p) => (
                <button type="button" key={p.id} className="prop-pill" aria-pressed={presetId === p.id} onClick={() => pickPreset(p.id)}>
                  {p.name} ({p.steps}-Step)
                </button>
              ))}
            </div>
          </div>

          <div className="prop-field">
            <label>3. Account Size</label>
            <div className="prop-pill-row">
              {preset.sizes.map((sz) => (
                <button type="button" key={sz} className="prop-pill" aria-pressed={accountSize === sz} onClick={() => pickSize(sz)}>
                  ${(sz / 1000).toLocaleString()}k
                </button>
              ))}
              {presetId === 'custom_prop' && (
                <input
                  type="number"
                  min={1000}
                  max={2000000}
                  step={1000}
                  style={{ width: 120 }}
                  value={accountSize}
                  onChange={(e) => setAccountSize(Number(e.target.value) || 10000)}
                />
              )}
            </div>
          </div>

          <div className="prop-field">
            <label>4. Starting Phase</label>
            <div className="prop-pill-row">
              <button type="button" className="prop-pill" aria-pressed={phase === 'phase1'} onClick={() => pickPhase('phase1')}>Step 1 (Evaluation)</button>
              {(preset.steps === 2 || (presetId === 'custom_prop' && steps === 2)) && (
                <button type="button" className="prop-pill" aria-pressed={phase === 'phase2'} onClick={() => pickPhase('phase2')}>Step 2 (Verification)</button>
              )}
              <button type="button" className="prop-pill" aria-pressed={phase === 'funded'} onClick={() => pickPhase('funded')}>Funded / Master</button>
            </div>
          </div>

          <div className="prop-form-grid">
            <div className="prop-field full">
              <label>Account Label (optional)</label>
              <input
                type="text"
                placeholder={`${preset.name} $${(accountSize / 1000).toFixed(0)}k`}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="prop-field">
              <label>Strategy Assigned</label>
              <select
                value={strategy}
                onChange={(e) => {
                  const next = e.target.value;
                  setStrategy(next);
                  if (next === 'champion-sprint30' || next === 'champion-apex6r' || next === 'champion-shift-scalp') setSizingMode('dynamic_prop');
                }}
              >
                {PROP_STRATEGIES.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>

            <div className="prop-field">
              <label>Position Sizing Engine</label>
              <select value={sizingMode} onChange={(e) => setSizingMode(e.target.value)}>
                <option value="dynamic_prop">Auto-Fit Prop Risk (Eval {evalRiskPct}% → Funded {fundedRiskPct}%)</option>
                <option value="fixed">Fixed Lot Size ({parsedLot.toFixed(2)}L)</option>
              </select>
            </div>

            {sizingMode === 'dynamic_prop' ? (
              <>
                <div className="prop-field">
                  <label>Eval Risk / Trade (% · Auto-capped at 68% Safe DD)</label>
                  <input type="number" step="0.05" min="0.25" max="3.0" required value={evalRiskPct} onChange={(e) => setEvalRiskPct(e.target.value)} />
                </div>
                <div className="prop-field">
                  <label>Funded Risk / Trade (% · Bi-Weekly Protection)</label>
                  <input type="number" step="0.05" min="0.25" max="2.5" required value={fundedRiskPct} onChange={(e) => setFundedRiskPct(e.target.value)} />
                </div>
              </>
            ) : (
              <div className="prop-field">
                <label>Lot Size (XAUUSD · ${perDollarMove.toFixed(0)}/$1 move)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="100"
                  required
                  value={lotSize}
                  onChange={(e) => setLotSize(e.target.value)}
                />
              </div>
            )}

            <div className="prop-field">
              <label>Firm Daily DD Limit (%)</label>
              <input type="number" step="0.05" min="0.5" max="50" required value={dailyDdPct} onChange={(e) => setDailyDdPct(e.target.value)} />
            </div>

            <div className="prop-field">
              <label>Bot Daily Safety Cutoff (%) — Halt Before Limit</label>
              <input type="number" step="0.05" min="0.25" max="49" required value={dailySafetyPct} onChange={(e) => setDailySafetyPct(e.target.value)} />
            </div>

            <div className="prop-field">
              <label>Max Overall DD (%)</label>
              <input type="number" step="0.05" min="1" max="80" required value={maxDdPct} onChange={(e) => setMaxDdPct(e.target.value)} />
            </div>

            <div className="prop-field">
              <label>Max DD Type</label>
              <select value={ddType} onChange={(e) => setDdType(e.target.value)}>
                <option value="static">Static (Initial Balance)</option>
                <option value="trailing_lock">Trailing (Locks at Initial Balance)</option>
              </select>
            </div>

            <div className="prop-field">
              <label>Step 1 Target (%)</label>
              <input type="number" step="0.5" min="0" max="100" value={phase1TargetPct} onChange={(e) => setPhase1TargetPct(e.target.value)} />
            </div>

            <div className="prop-field">
              <label>Step 2 Target (%)</label>
              <input type="number" step="0.5" min="0" max="100" disabled={preset.steps === 1 && presetId !== 'custom_prop'} value={phase2TargetPct} onChange={(e) => setPhase2TargetPct(e.target.value)} />
            </div>

            <div className="prop-field">
              <label>Commission ($/lot round-turn)</label>
              <input type="number" step="0.05" min="0" max="100" value={commissionPerLot} onChange={(e) => setCommissionPerLot(e.target.value)} />
            </div>

            <div className="prop-field">
              <label>Daily Reset Timezone (UTC Offset)</label>
              <select value={rolloverOffsetHours} onChange={(e) => setRolloverOffsetHours(e.target.value)}>
                <option value="0">UTC+0 (00:00 UTC)</option>
                <option value="2">UTC+2 (FTM / EET)</option>
                <option value="3">UTC+3 (FundingPips / EEST)</option>
                <option value="-5">UTC-5 (New York EST)</option>
              </select>
            </div>

            <div className="prop-field full">
              <label>Prop Firm Web MT5 Terminal URL</label>
              <input type="url" placeholder="https://..." value={mt5WebUrl} onChange={(e) => setMt5WebUrl(e.target.value)} />
            </div>
          </div>

          <div className="prop-rule-summary">
            <div><span>{sizingMode === 'dynamic_prop' ? 'Auto-Fit Risk/Trade (Eval)' : `Max SL Risk @ ${parsedLot.toFixed(2)} lot`}</span><strong>{fmtMoney(estMaxSlUsd)} ({estMaxSlPct.toFixed(2)}%)</strong></div>
            <div><span>Daily Safety Stop</span><strong>-{dailySafetyPct}% ({fmtMoney(-accountSize * Number(dailySafetyPct) / 100)})</strong></div>
            <div><span>Firm Daily DD</span><strong>-{dailyDdPct}% ({fmtMoney(-accountSize * Number(dailyDdPct) / 100)})</strong></div>
            <div><span>Firm Max DD</span><strong>-{maxDdPct}% ({ddType === 'trailing_lock' ? 'Trailing Lock' : 'Static'})</strong></div>
          </div>

          {strategy !== 'manual' && (
            <label className="prop-check">
              <input type="checkbox" checked={autoEnabled} onChange={(e) => setAutoEnabled(e.target.checked)} />
              Start live paper auto-trading immediately with {PROP_STRATEGY_MAP[strategy]?.shortName}
            </label>
          )}
        </div>

        <div className="prop-modal-foot">
          <button type="button" className="prop-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="prop-btn primary" disabled={busy}>
            <Plus size={15} /> {busy ? 'Creating…' : 'Create Prop Account'}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function PropFirmPage({
  theme,
  zone,
  grid,
  clockId,
  digits = 2,
  currency = 'USD',
  primaryQuote,
  isMT5,
  fresh,
  now,
  onOpenChart,
  onNotice,
  onArmedChange
}) {
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [rightTab, setRightTab] = useState('rules'); // 'rules' | 'simulator' | 'ledger' | 'webmt5'
  const [createOpen, setCreateOpen] = useState(false);

  // Live XAUUSD chart state dedicated to Prop Firm workspace
  const [propFrame, setPropFrame] = useState('5m');
  const [chartBars, setChartBars] = useState([]);
  const [overlayMode, setOverlayMode] = useState('auto'); // 'auto' | 'champion-multi' | 'quad-m5' | 'both' | 'off'

  // Quick manual paper ticket state
  const [orderLot, setOrderLot] = useState('');
  const [orderSlUsd, setOrderSlUsd] = useState('6.00');
  const [orderTpUsd, setOrderTpUsd] = useState('13.20');

  // Rules editor state (synced when selected account changes)
  const [editForm, setEditForm] = useState(null);

  // Simulator state
  const [simResult, setSimResult] = useState(null);
  const [simBusy, setSimBusy] = useState(false);
  const [simStrategy, setSimStrategy] = useState('champion-sprint30');
  const [simSizingMode, setSimSizingMode] = useState('dynamic_prop');
  const [simEvalRisk, setSimEvalRisk] = useState('2.0');
  const [simFundedRisk, setSimFundedRisk] = useState('1.35');
  const [simLot, setSimLot] = useState('0.07');
  const [simSafety, setSimSafety] = useState('3.0');
  const [simComm, setSimComm] = useState('6.0');

  // Payout / Balance Sync state
  const [withdrawAmt, setWithdrawAmt] = useState('');
  const [withdrawNote, setWithdrawNote] = useState('');
  const [syncBal, setSyncBal] = useState('');
  const [syncNote, setSyncNote] = useState('');

  // Web MT5 inline iframe toggle & password UI state
  const [showMt5Iframe, setShowMt5Iframe] = useState(false);
  const [showMt5Password, setShowMt5Password] = useState(false);
  const lastLoadedAccountId = useRef('');

  const refresh = useCallback(async () => {
    try {
      const data = await apiProp(null);
      setState(data);
      setErr('');
      setSelectedId((cur) => {
        if (cur && data.accounts.some((a) => a.id === cur)) return cur;
        try {
          const saved = localStorage.getItem('aurum.prop.selectedId');
          if (saved && data.accounts.some((a) => a.id === saved)) return saved;
        } catch {}
        return data.accounts[0]?.id || '';
      });
    } catch (e) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 2500);
    return () => clearInterval(id);
  }, [refresh]);

  useEffect(() => {
    if (selectedId) {
      try { localStorage.setItem('aurum.prop.selectedId', selectedId); } catch {}
    }
  }, [selectedId]);

  // Fetch XAUUSD candles for the Prop Firm live chart
  const loadPropCandles = useCallback(async (f) => {
    try {
      const r = await fetch(`/api/candles?frame=${encodeURIComponent(f)}&limit=900`, { cache: 'no-store' });
      if (!r.ok) return;
      const d = await r.json();
      const raw = d.bars || [];
      setChartBars(d.quote ? applyLiveQuote(raw, d.quote, f) : raw);
    } catch {}
  }, []);

  useEffect(() => {
    loadPropCandles(propFrame);
    const id = setInterval(() => loadPropCandles(propFrame), 10000);
    return () => clearInterval(id);
  }, [propFrame, loadPropCandles]);

  // Apply live MT5 quote ticks immediately to Prop Firm chart
  useEffect(() => {
    if (!primaryQuote) return;
    setChartBars((old) => (old.length ? applyLiveQuote(old, primaryQuote, propFrame) : old));
  }, [primaryQuote, propFrame]);

  const accounts = state?.accounts || [];
  useEffect(() => {
    if (!state) return;
    onArmedChange?.(accounts.some((a) => a.status === 'active' && a.autoEnabled && a.strategy !== 'manual'));
  }, [state, accounts, onArmedChange]);
  const selected = useMemo(
    () => accounts.find((a) => a.id === selectedId) || accounts[0] || null,
    [accounts, selectedId]
  );

  // Sync editor & simulator defaults when switching selected account
  useEffect(() => {
    if (!selected) {
      setEditForm(null);
      lastLoadedAccountId.current = '';
      return;
    }
    if (lastLoadedAccountId.current !== selected.id) {
      lastLoadedAccountId.current = selected.id;
      setOrderLot(String(selected.lotSize));
      setSimStrategy(selected.strategy === 'manual' ? 'champion-sprint30' : selected.strategy);
      setSimSizingMode(selected.sizingMode || ((selected.strategy === 'champion-sprint30' || selected.strategy === 'champion-apex6r' || selected.strategy === 'champion-shift-scalp') ? 'dynamic_prop' : 'fixed'));
      setSimEvalRisk(String(selected.evalRiskPct ?? 2.0));
      setSimFundedRisk(String(selected.fundedRiskPct ?? 1.35));
      setSimLot(String(selected.lotSize));
      setSimSafety(String(selected.rules.dailySafetyPct));
      setSimComm(String(selected.commissionPerLot));
      setSimResult(null);
      setShowMt5Iframe(false);
      setShowMt5Password(false);
      setEditForm({
        name: selected.name,
        strategy: selected.strategy,
        sizingMode: selected.sizingMode || 'fixed',
        evalRiskPct: String(selected.evalRiskPct ?? 2.0),
        fundedRiskPct: String(selected.fundedRiskPct ?? 1.35),
        lotSize: String(selected.lotSize),
        dailyDdPct: String(selected.rules.dailyDdPct),
        dailySafetyPct: String(selected.rules.dailySafetyPct),
        maxDdPct: String(selected.rules.maxDdPct),
        maxDdSafetyPct: String(selected.rules.maxDdSafetyPct),
        commissionPerLot: String(selected.commissionPerLot),
        rolloverOffsetHours: String(selected.rolloverOffsetHours),
        autoFlattenOnSafety: selected.autoFlattenOnSafety,
        executionMode: selected.executionMode,
        mt5WebUrl: selected.mt5WebUrl || '',
        mt5Server: selected.mt5Server || '',
        mt5Login: selected.mt5Login || '',
        mt5Password: ''
      });
    }
  }, [selected]);

  const liveQuote = primaryQuote || state?.quote || null;

  const propOrderFlow = useMemo(() => (
    isMT5 ? { config: flowSettings(), instrument: '', symbol: 'XAUUSD', notice: onNotice } : null
  ), [isMT5, onNotice]);

  // Chart strategy overlays synced to selected account
  const activeChartIndicators = useMemo(() => {
    const mode = overlayMode === 'auto' ? (selected?.strategy || 'champion-apex6r') : overlayMode;
    if (mode === 'off' || mode === 'manual') return [];
    const list = [];
    if (mode === 'champion-shift-scalp') list.push({ id: GOLD_SHIFTSCALP_INDICATOR });
    if (mode === 'champion-apex6r') list.push({ id: GOLD_APEX6R_INDICATOR });
    if (mode === 'champion-sprint30') list.push({ id: GOLD_SPRINT30_INDICATOR });
    if (mode === 'champion-fusion') list.push({ id: GOLD_FUSION_INDICATOR });
    if (mode === 'champion-multi' || mode === 'both') list.push({ id: GOLD_CHAMPION_INDICATOR });
    if (mode === 'quad-m5' || mode === 'both') list.push({ id: GOLD_QUAD_M5_INDICATOR });
    return list;
  }, [overlayMode, selected?.strategy]);

  // Draw live open prop positions directly on the chart as crisp locked horizontal levels
  const positionDrawings = useMemo(() => {
    if (!selected?.openTrades?.length || !chartBars.length) return [];
    const anchorTime = chartBars.at(-1).time;
    const out = [];
    for (const tr of selected.openTrades) {
      const sideLabel = tr.side === 1 ? 'LONG' : 'SHORT';
      out.push({
        id: `prop-entry-${tr.id}`,
        kind: 'horizontal-line',
        points: [{ time: anchorTime, price: tr.entryPrice }],
        locked: true,
        text: `PROP ${sideLabel} ${tr.lotSize}L @ ${tr.entryPrice.toFixed(2)} (${fmtMoney(tr.floatingPnlUsd, true)})`,
        style: { color: '#4b50ca', lineWidth: 2, lineStyle: 'solid', showLabel: true }
      });
      if (tr.stopPrice) {
        out.push({
          id: `prop-sl-${tr.id}`,
          kind: 'horizontal-line',
          points: [{ time: anchorTime, price: tr.stopPrice }],
          locked: true,
          text: `${tr.beLocked ? 'BE STOP' : 'PROP SL'} ${tr.stopPrice.toFixed(2)}`,
          style: { color: tr.beLocked ? '#d99a30' : '#c33e52', lineWidth: 1.5, lineStyle: 'dashed', showLabel: true }
        });
      }
      if (tr.targetPrice) {
        out.push({
          id: `prop-tp-${tr.id}`,
          kind: 'horizontal-line',
          points: [{ time: anchorTime, price: tr.targetPrice }],
          locked: true,
          text: `PROP TP ${tr.targetPrice.toFixed(2)}`,
          style: { color: '#087d6e', lineWidth: 1.5, lineStyle: 'dashed', showLabel: true }
        });
      }
    }
    return out;
  }, [selected?.openTrades, chartBars]);

  async function runAction(body, successMsg) {
    setBusy(true);
    setErr('');
    try {
      const res = await apiProp(body);
      if (res.state) setState(res.state);
      if (body.action === 'create' && res.account?.id) {
        setSelectedId(res.account.id);
        setCreateOpen(false);
      }
      if (body.action === 'delete') {
        setSelectedId(res.state?.accounts?.[0]?.id || '');
      }
      if (successMsg) onNotice?.(successMsg);
      return res;
    } catch (e) {
      setErr(e.message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function runSimulation() {
    if (!selected) return;
    setSimBusy(true);
    setErr('');
    try {
      const res = await apiProp({
        action: 'simulate',
        accountId: selected.id,
        strategy: simStrategy,
        sizingMode: simSizingMode,
        evalRiskPct: Number(simEvalRisk) || 2.0,
        fundedRiskPct: Number(simFundedRisk) || 1.35,
        lotSize: Number(simLot),
        dailySafetyPct: Number(simSafety),
        commissionPerLot: Number(simComm)
      });
      setSimResult(res.simulation);
    } catch (e) {
      setErr(e.message);
    } finally {
      setSimBusy(false);
    }
  }

  function statusBadge(acct) {
    if (acct.status === 'breached') return <span className="prop-badge loss"><ShieldAlert size={12} /> Breached</span>;
    if (acct.metrics?.phasePassReady) return <span className="prop-badge gain"><Trophy size={12} /> Pass Ready</span>;
    if (acct.dailySafetyHalted || acct.metrics?.dailySafetyTriggered) return <span className="prop-badge warn"><AlertTriangle size={12} /> Safe Halt</span>;
    if (acct.strategy === 'manual') return <span className="prop-badge">Manual</span>;
    if (acct.autoEnabled) return <span className="prop-badge gain"><Activity size={12} /> Auto Armed</span>;
    return <span className="prop-badge">Paused</span>;
  }

  async function quickStart(presetId, accountSize, strategy, opts = {}) {
    const p = PROP_PRESET_MAP[presetId];
    const r = resolvePresetPhaseRules(presetId, accountSize, 'phase1');
    const lot = suggestSafeLotSize(accountSize, r.dailySafetyPct);
    const sizingMode = opts.sizingMode || (strategy === 'champion-sprint30' ? 'dynamic_prop' : 'fixed');
    await runAction({
      action: 'create',
      presetId,
      accountSize,
      phase: 'phase1',
      strategy,
      sizingMode,
      evalRiskPct: opts.evalRiskPct ?? 2.0,
      fundedRiskPct: opts.fundedRiskPct ?? 1.35,
      lotSize: lot,
      autoEnabled: true
    }, `Created ${p.name} $${(accountSize / 1000).toFixed(0)}k (${sizingMode === 'dynamic_prop' ? 'Auto-Fit 2.0%/1.35%' : `${lot} lot`})`);
  }

  const m = selected?.metrics;
  const dailyFillPct = m && selected.rules.dailyDdPct > 0
    ? Math.min(100, (m.dailyLossPct / selected.rules.dailyDdPct) * 100)
    : 0;
  const safetyMarkerPct = selected && selected.rules.dailyDdPct > 0
    ? Math.min(98, (selected.rules.dailySafetyPct / selected.rules.dailyDdPct) * 100)
    : 75;
  const maxDdFillPct = m && selected.rules.maxDdPct > 0
    ? Math.min(100, (m.maxDdUsedPct / selected.rules.maxDdPct) * 100)
    : 0;

  return (
    <main className="prop-page">
      <div className="prop-inner">
        <header className="prop-head">
          <div className="prop-head-title">
            <h1><Trophy size={22} /> Prop Firm Simulator &amp; Risk Desk</h1>
            <p>Test Champion #1 Multi-TF &amp; Quad M5 across multiple Funded Trader Markets and FundingPips paper accounts on the live XAUUSD feed.</p>
          </div>
          <div className="prop-head-actions">
            {liveQuote && (
              <div className="prop-quote-pill" title="Live XAUUSD MT5 Bid / Ask">
                <strong>XAUUSD</strong>
                <span className="bid">Bid {fmtPrice(liveQuote.bid ?? liveQuote.price, digits)}</span>
                <span className="ask">Ask {fmtPrice(liveQuote.ask ?? liveQuote.price, digits)}</span>
                {Number.isFinite(liveQuote.spread) && <span className="sp">Sp {liveQuote.spread.toFixed(2)}</span>}
              </div>
            )}
            <button type="button" className="prop-btn" onClick={refresh} title="Refresh accounts">
              <RefreshCw size={15} /> Refresh
            </button>
            <button type="button" className="prop-btn primary" onClick={() => setCreateOpen(true)}>
              <Plus size={16} /> New Prop Account
            </button>
          </div>
        </header>

        {err && <div className="prop-err" role="alert">{err}</div>}

        {/* Empty Onboarding State */}
        {!loading && accounts.length === 0 && (
          <section className="prop-card prop-empty-hero">
            <div>
              <h2>Launch Your First Demo Prop Firm Challenge</h2>
              <p>
                Run one or multiple paper prop firm accounts simultaneously — each with its own lot size, strategy
                (Champion #1 Multi-TF, Quad Fusion M5, Both, or Manual), daily safety stop (e.g. halt at 3% inside 4% daily DD),
                commission tracking, 2026 challenge pass simulator, withdrawal baseline reset, and Web MT5 profile.
              </p>
            </div>
            <div className="prop-quick-grid">
              <button type="button" className="prop-quick-card" disabled={busy} onClick={() => quickStart('ftm_2step_plus', 5000, 'champion-sprint30', { sizingMode: 'dynamic_prop' })}>
                <span className="prop-badge accent">Sprint-30 Prop Turbo · Sub-30d Payout</span>
                <strong>FTM 2-Step Plus · $5,000</strong>
                <span style={{ fontSize: 12, color: 'var(--aurum-muted)' }}>
                  Colab GPU #1 · Med Pass 10.6d · 1st Payout 26d · Auto-Fit 2.0%/1.35% Risk · +$4 BE + Funded Ladder · 0% Breach
                </span>
              </button>
              <button type="button" className="prop-quick-card" disabled={busy} onClick={() => quickStart('fp_2step_standard', 5000, 'champion-sprint30', { sizingMode: 'dynamic_prop' })}>
                <span className="prop-badge accent">Sprint-30 Prop Turbo · Sub-30d Payout</span>
                <strong>FundingPips 2-Step Standard · $5,000</strong>
                <span style={{ fontSize: 12, color: 'var(--aurum-muted)' }}>
                  Colab GPU #1 · Med Pass 10.3d · 1st Payout 26d · Bi-Weekly Payouts · Daily DD 5% (Safe 3.5%) · 0% Breach
                </span>
              </button>
              <button type="button" className="prop-quick-card" disabled={busy} onClick={() => quickStart('ftm_2step_plus', 5000, 'champion-fusion')}>
                <span className="prop-badge accent">Funded Trader Markets · #3 Prop Elite</span>
                <strong>FTM 2-Step Plus · $5,000 (Fusion #3)</strong>
                <span style={{ fontSize: 12, color: 'var(--aurum-muted)' }}>
                  Strategy #3 Fusion (Max 3T/day · +$4 BE · 71% WR · 7.7% DD) · Ultra-Low Drawdown Conservative Pace
                </span>
              </button>
              <button type="button" className="prop-quick-card" disabled={busy} onClick={() => quickStart('fp_2step_pro', 25000, 'champion-sprint30', { sizingMode: 'dynamic_prop' })}>
                <span className="prop-badge accent">FundingPips Pro · Auto-Fit Risk</span>
                <strong>FundingPips 2-Step Pro · $25,000</strong>
                <span style={{ fontSize: 12, color: 'var(--aurum-muted)' }}>
                  Step 1: 6% · Step 2: 6% · Daily DD 3% (Safe 2.2%) · Auto-capped 1.5%/trade · 0% Breach
                </span>
              </button>
            </div>
            <div>
              <button type="button" className="prop-btn primary" onClick={() => setCreateOpen(true)}>
                <Plus size={15} /> Customize Firm, Account Size &amp; Lot Size
              </button>
            </div>
          </section>
        )}

        {/* Multi-Account Switcher Strip */}
        {accounts.length > 0 && (
          <section className="prop-accounts-strip" aria-label="Active Prop Firm Accounts">
            {accounts.map((acct) => {
              const am = acct.metrics;
              const dPct = acct.rules.dailyDdPct > 0 ? Math.min(100, (am.dailyLossPct / acct.rules.dailyDdPct) * 100) : 0;
              const sMark = acct.rules.dailyDdPct > 0 ? Math.min(98, (acct.rules.dailySafetyPct / acct.rules.dailyDdPct) * 100) : 75;
              const dColor = am.dailyLossPct >= acct.rules.dailySafetyPct ? 'var(--loss)' : am.dailyLossPct > acct.rules.dailySafetyPct * 0.65 ? '#d99a30' : 'var(--gain)';
              return (
                <button
                  type="button"
                  key={acct.id}
                  className={'prop-acct-card' + (selected?.id === acct.id ? ' selected' : '')}
                  onClick={() => setSelectedId(acct.id)}
                >
                  <div className="prop-acct-top">
                    <div style={{ minWidth: 0 }}>
                      <div className="prop-acct-name">{acct.name}</div>
                      <div className="prop-acct-sub">
                        {acct.firmName} · {PHASE_LABELS[acct.phase]} · {PROP_STRATEGY_MAP[acct.strategy]?.shortName} · {acct.sizingMode === 'dynamic_prop' ? `Auto ${acct.evalRiskPct ?? 2}%/${acct.fundedRiskPct ?? 1.35}%` : `${acct.lotSize}L`}
                      </div>
                    </div>
                    {statusBadge(acct)}
                  </div>
                  <div className="prop-acct-mid">
                    <span className="prop-acct-eq">{fmtMoney(am.equity)}</span>
                    <span className={'prop-acct-pnl ' + (am.equityProfitUsd >= 0 ? 'prop-up' : 'prop-down')}>
                      {fmtMoney(am.equityProfitUsd, true)} ({am.totalProfitPct >= 0 ? '+' : ''}{am.totalProfitPct.toFixed(2)}%)
                    </span>
                  </div>
                  <div className="prop-mini-bar" title={`Daily DD ${am.dailyLossPct.toFixed(2)}% / ${acct.rules.dailyDdPct}% (Safety ${acct.rules.dailySafetyPct}%)`}>
                    <div className="prop-mini-bar-fill" style={{ width: `${dPct}%`, background: dColor }} />
                    <div className="prop-mini-bar-mark" style={{ left: `${sMark}%` }} />
                  </div>
                </button>
              );
            })}
          </section>
        )}

        {/* Main Workspace Split */}
        {selected && m && (
          <div className="prop-split">
            {/* LEFT: Live XAUUSD Chart + Quick Paper Execution & Open Positions */}
            <div className="prop-chart-col">
              <section className="prop-card">
                <div className="prop-chart-bar">
                  <div className="prop-chart-left">
                    <strong style={{ fontSize: 14 }}>XAUUSD</strong>
                    <div className="prop-seg" role="group" aria-label="Chart timeframe">
                      {PROP_FRAMES.map((f) => (
                        <button key={f} type="button" aria-pressed={propFrame === f} onClick={() => setPropFrame(f)}>{f}</button>
                      ))}
                    </div>
                  </div>
                  <div className="prop-chart-right">
                    <div className="prop-seg" role="group" aria-label="Strategy overlay">
                      {[
                        ['auto', 'Sync'],
                        ['champion-shift-scalp', 'Shift-Scalp'],
                        ['champion-apex6r', 'Apex 6R'],
                        ['champion-sprint30', 'Sprint-30'],
                        ['champion-fusion', 'Fusion #3'],
                        ['champion-multi', 'Champ #1'],
                        ['quad-m5', 'Quad M5'],
                        ['off', 'Off']
                      ].map(([id, label]) => (
                        <button key={id} type="button" aria-pressed={overlayMode === id} onClick={() => setOverlayMode(id)}>{label}</button>
                      ))}
                    </div>
                    <button type="button" className="prop-btn sm" onClick={onOpenChart}>Full Chart</button>
                  </div>
                </div>

                <div className="prop-chart-canvas">
                  <MarketChart
                    key={`prop-chart:${propFrame}`}
                    orderFlow={propOrderFlow}
                    bars={chartBars}
                    frame={propFrame}
                    kind="Candles"
                    indicators={activeChartIndicators}
                    showIndicators={activeChartIndicators.length > 0}
                    drawings={positionDrawings}
                    showDrawings={positionDrawings.length > 0}
                    lockAllDrawings={true}
                    tool="cursor"
                    grid={grid}
                    clockId={clockId}
                    theme={theme}
                    zone={zone}
                    livePrice={liveQuote?.price ?? null}
                    countdown={fresh ? candleCountdown(chartBars.at(-1), propFrame, now) : null}
                    quoteCurrency={currency}
                    priceDigits={digits}
                    stale={!fresh}
                    viewportKey={`prop:xauusd:${propFrame}`}
                  />
                </div>
              </section>

              {/* Risk Guard + Manual Paper Execution + Open Positions */}
              <section className="prop-card prop-exec-card">
                <div className={
                  'prop-guard-banner ' +
                  (selected.status === 'breached' ? 'danger' : m.dailySafetyTriggered ? 'warn' : 'ok')
                }>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {selected.status === 'breached'
                      ? <ShieldAlert size={17} className="prop-down" />
                      : m.dailySafetyTriggered
                        ? <AlertTriangle size={17} style={{ color: '#d99a30' }} />
                        : <ShieldCheck size={17} className="prop-up" />}
                    <div>
                      <strong>
                        {selected.status === 'breached'
                          ? `Account Breached: ${selected.breachReason}`
                          : m.dailySafetyTriggered
                            ? `Bot Safety Cutoff Active (${selected.rules.dailySafetyPct}% inside ${selected.rules.dailyDdPct}% Daily DD)`
                            : `Risk Guard Armed · Safe Daily Budget: ${fmtMoney(m.dailySafetyRemainingUsd)}`}
                      </strong>
                      <div style={{ fontSize: 11.5, color: 'var(--aurum-muted)' }}>
                        Next day rollover in {fmtDuration(m.secondsToDayReset)} (UTC{selected.rolloverOffsetHours >= 0 ? '+' : ''}{selected.rolloverOffsetHours}) ·{' '}
                        {selected.sizingMode === 'dynamic_prop'
                          ? `Auto-Fit Risk: ${selected.evalRiskPct ?? 2}% Eval / ${selected.fundedRiskPct ?? 1.35}% Funded`
                          : `Est. max SL risk at ${selected.lotSize}L: ${fmtMoney(m.estMaxSlRiskUsd)}`}
                      </div>
                    </div>
                  </div>
                  {selected.openTrades.length > 0 && (
                    <button
                      type="button"
                      className="prop-btn loss sm"
                      disabled={busy}
                      onClick={() => runAction({ action: 'closeAll', accountId: selected.id }, 'Flattened all open paper positions')}
                    >
                      Close All ({selected.openTrades.length})
                    </button>
                  )}
                </div>

                <div className="prop-order-row">
                  <div className="prop-field">
                    <label>Lot Size</label>
                    <input type="number" step="0.01" min="0.01" max="100" value={orderLot} onChange={(e) => setOrderLot(e.target.value)} />
                  </div>
                  <div className="prop-field">
                    <label>SL Dist ($)</label>
                    <input type="number" step="0.5" min="0.5" value={orderSlUsd} onChange={(e) => setOrderSlUsd(e.target.value)} />
                  </div>
                  <div className="prop-field">
                    <label>TP Dist ($)</label>
                    <input type="number" step="0.5" min="0.5" value={orderTpUsd} onChange={(e) => setOrderTpUsd(e.target.value)} />
                  </div>
                  <div className="prop-order-btns">
                    <button
                      type="button"
                      className="prop-btn loss"
                      disabled={busy || selected.status !== 'active' || !liveQuote}
                      onClick={() => runAction({
                        action: 'manualOrder',
                        accountId: selected.id,
                        side: 'sell',
                        lotSize: Number(orderLot) || selected.lotSize,
                        slDist: Number(orderSlUsd) || 6,
                        tpDist: Number(orderTpUsd) || 13.2
                      }, `Opened Paper SHORT ${orderLot || selected.lotSize}L XAUUSD`)}
                    >
                      Sell {fmtPrice(liveQuote?.bid ?? liveQuote?.price, digits)}
                    </button>
                    <button
                      type="button"
                      className="prop-btn gain"
                      disabled={busy || selected.status !== 'active' || !liveQuote}
                      onClick={() => runAction({
                        action: 'manualOrder',
                        accountId: selected.id,
                        side: 'buy',
                        lotSize: Number(orderLot) || selected.lotSize,
                        slDist: Number(orderSlUsd) || 6,
                        tpDist: Number(orderTpUsd) || 13.2
                      }, `Opened Paper LONG ${orderLot || selected.lotSize}L XAUUSD`)}
                    >
                      Buy {fmtPrice(liveQuote?.ask ?? liveQuote?.price, digits)}
                    </button>
                  </div>
                </div>

                {selected.openTrades.length > 0 ? (
                  <div className="prop-table-wrap">
                    <table className="prop-table">
                      <thead>
                        <tr>
                          <th>Side</th>
                          <th>Source</th>
                          <th>Lot</th>
                          <th>Entry</th>
                          <th>Mark</th>
                          <th>SL / TP</th>
                          <th>Comm</th>
                          <th>Net P&amp;L</th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {selected.openTrades.map((tr) => (
                          <tr key={tr.id}>
                            <td className={tr.side === 1 ? 'prop-up' : 'prop-down'}><strong>{tr.side === 1 ? 'LONG' : 'SHORT'}</strong></td>
                            <td>{tr.engine}</td>
                            <td>{tr.lotSize.toFixed(2)}</td>
                            <td>{fmtPrice(tr.entryPrice, digits)}</td>
                            <td>{fmtPrice(tr.currentPrice, digits)}</td>
                            <td>
                              {fmtPrice(tr.stopPrice, digits)}{tr.beLocked ? ' (BE)' : ''} / {fmtPrice(tr.targetPrice, digits)}
                            </td>
                            <td>{fmtMoney(-tr.commissionUsd)}</td>
                            <td className={tr.floatingPnlUsd >= 0 ? 'prop-up' : 'prop-down'}><strong>{fmtMoney(tr.floatingPnlUsd, true)}</strong></td>
                            <td>
                              <button
                                type="button"
                                className="prop-btn sm"
                                disabled={busy}
                                onClick={() => runAction({ action: 'closeTrade', accountId: selected.id, tradeId: tr.id }, 'Closed paper position')}
                              >
                                Close
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div style={{ fontSize: 12.5, color: 'var(--aurum-muted)' }}>
                    No open paper positions on <strong>{selected.name}</strong>.
                    {selected.autoEnabled && selected.strategy !== 'manual'
                      ? ` Scanning live XAUUSD setups with ${PROP_STRATEGY_MAP[selected.strategy]?.name} (${selected.sizingMode === 'dynamic_prop' ? `Auto-Fit ${selected.evalRiskPct ?? 2}%/${selected.fundedRiskPct ?? 1.35}%` : `${selected.lotSize} lot`}).`
                      : ' Use Buy / Sell above or enable Auto-Trading on the right.'}
                  </div>
                )}
              </section>
            </div>

            {/* RIGHT: Rules, Risk Meters, 2026 Pass Simulator, Ledger & Payouts, Web MT5 */}
            <aside className="prop-desk-col">
              <section className="prop-card">
                <div className="prop-desk-head">
                  <div style={{ minWidth: 0 }}>
                    <h2>{selected.name}</h2>
                    <div className="prop-desk-meta">
                      <span className="prop-badge accent">{selected.firmName}</span>
                      <span className="prop-badge">{selected.presetName} · {PHASE_LABELS[selected.phase]}</span>
                      {statusBadge(selected)}
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {selected.strategy !== 'manual' && selected.status === 'active' && (
                      <button
                        type="button"
                        className={'prop-btn sm ' + (selected.autoEnabled ? 'gain' : '')}
                        disabled={busy}
                        onClick={() => runAction({ action: 'toggleAuto', accountId: selected.id }, selected.autoEnabled ? 'Auto-trading paused' : 'Auto-trading armed')}
                      >
                        {selected.autoEnabled ? <><Pause size={13} /> Auto ON</> : <><Play size={13} /> Auto OFF</>}
                      </button>
                    )}
                    {selected.phase !== 'funded' && (
                      <button
                        type="button"
                        className={'prop-btn sm ' + (m.phasePassReady ? 'primary' : '')}
                        disabled={busy}
                        title="Promote account to next evaluation phase or Funded"
                        onClick={() => runAction({ action: 'advancePhase', accountId: selected.id }, 'Advanced prop account to next phase')}
                      >
                        <ArrowRight size={13} /> {selected.phase === 'phase1' && selected.steps === 2 ? 'To Step 2' : 'To Funded'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="prop-btn sm"
                      disabled={busy}
                      title="Reset balance for a fresh attempt"
                      onClick={() => runAction({ action: 'reset', accountId: selected.id }, 'Account reset to starting balance')}
                    >
                      <RotateCcw size={13} />
                    </button>
                    <button
                      type="button"
                      className="prop-btn sm loss"
                      disabled={busy}
                      title="Delete this prop account"
                      onClick={() => runAction({ action: 'delete', accountId: selected.id }, 'Deleted prop firm account')}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                {/* 4 Workspace Sub-Tabs */}
                <div className="prop-tabs" role="tablist">
                  {[
                    ['rules', 'Rules & Risk', ShieldCheck],
                    ['simulator', '2026 Pass Test', FlaskConical],
                    ['ledger', 'Ledger & Payouts', Wallet],
                    ['webmt5', 'Web MT5 & Bot', Globe]
                  ].map(([id, label, Icon]) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={rightTab === id}
                      onClick={() => setRightTab(id)}
                    >
                      <Icon size={14} /> {label}
                    </button>
                  ))}
                </div>

                {/* TAB 1: RULES & RISK */}
                {rightTab === 'rules' && (
                  <div className="prop-tab-body">
                    <div className="prop-kpi-grid">
                      <div className="prop-kpi">
                        <span>Balance / Initial</span>
                        <strong>{fmtMoney(m.balance)}</strong>
                        <small>Start {fmtMoney(selected.initialBalance)} · Withdrawn {fmtMoney(selected.totalWithdrawn)}</small>
                      </div>
                      <div className="prop-kpi">
                        <span>Live Equity</span>
                        <strong className={m.equity >= selected.initialBalance ? 'prop-up' : 'prop-down'}>{fmtMoney(m.equity)}</strong>
                        <small>Floating {fmtMoney(m.floatingPnl, true)} · {selected.lotSize} lot</small>
                      </div>
                      <div className="prop-kpi">
                        <span>Today P&amp;L ({selected.currentDayKey})</span>
                        <strong className={m.dailyPnlUsd >= 0 ? 'prop-up' : 'prop-down'}>{fmtMoney(m.dailyPnlUsd, true)} ({m.dailyPnlPct >= 0 ? '+' : ''}{m.dailyPnlPct.toFixed(2)}%)</strong>
                        <small>Day Basis {fmtMoney(m.dayBasis)} ({selected.rules.dailyBasis === 'higher' ? 'Max Bal/Eq' : 'Balance'})</small>
                      </div>
                      <div className="prop-kpi">
                        <span>Trades &amp; Commissions</span>
                        <strong>{selected.totalTrades} trades ({m.winRatePct.toFixed(0)}% WR)</strong>
                        <small>Commissions: {fmtMoney(selected.totalCommission)} (${selected.commissionPerLot}/lot)</small>
                      </div>
                    </div>

                    <div className="prop-meters">
                      {/* Profit Target Meter */}
                      <div className="prop-meter">
                        <div className="prop-meter-head">
                          <strong>{selected.phase === 'funded' ? 'Funded Profit & Payout Eligibility' : `Profit Target (${m.targetPct}%)`}</strong>
                          <span>
                            {selected.phase === 'funded'
                              ? <span className={m.totalProfitUsd >= 0 ? 'prop-up' : 'prop-down'}>{fmtMoney(m.totalProfitUsd, true)} total profit</span>
                              : `${fmtMoney(m.equityProfitUsd, true)} / ${fmtMoney(m.targetUsd)} (${m.targetProgressPct.toFixed(1)}%)`}
                          </span>
                        </div>
                        <div className="prop-meter-track">
                          <div className="prop-meter-fill gain" style={{ width: `${selected.phase === 'funded' ? (m.balance > selected.initialBalance ? 100 : 0) : m.targetProgressPct}%` }} />
                        </div>
                        <div className="prop-meter-foot">
                          <span>Trading days: <strong>{m.tradingDaysCount}{m.minDaysRequired > 0 ? ` / ${m.minDaysRequired}` : ''}</strong></span>
                          {selected.phase !== 'funded'
                            ? <span>Remaining to pass: <strong>{fmtMoney(m.targetRemainingUsd)}</strong></span>
                            : <span>Profit Split: <strong>{selected.rules.profitSplitPct}%</strong></span>}
                        </div>
                      </div>

                      {/* Daily Drawdown + Safety Stop Meter */}
                      <div className="prop-meter">
                        <div className="prop-meter-head">
                          <strong>Daily Drawdown (Safety Cutoff {selected.rules.dailySafetyPct}% / Limit {selected.rules.dailyDdPct}%)</strong>
                          <span className={m.dailyLossPct >= selected.rules.dailySafetyPct ? 'prop-down' : ''}>
                            -{m.dailyLossPct.toFixed(2)}% ({fmtMoney(-m.dailyLossUsd)})
                          </span>
                        </div>
                        <div className="prop-meter-track">
                          <div
                            className={'prop-meter-fill ' + (m.dailyLossPct >= selected.rules.dailySafetyPct ? 'loss' : m.dailyLossPct >= selected.rules.dailySafetyPct * 0.6 ? 'warn' : 'accent')}
                            style={{ width: `${dailyFillPct}%` }}
                          />
                          <div
                            className="prop-meter-cutoff"
                            style={{ left: `${safetyMarkerPct}%` }}
                            title={`Bot Safety Cutoff: ${selected.rules.dailySafetyPct}% (${fmtMoney(m.dailySafetyEquity)})`}
                          />
                        </div>
                        <div className="prop-meter-foot">
                          <span>Safe Stop @ <strong>{fmtMoney(m.dailySafetyEquity)}</strong> ({fmtMoney(m.dailySafetyRemainingUsd)} left)</span>
                          <span>Hard Breach @ <strong>{fmtMoney(m.dailyLimitEquity)}</strong></span>
                        </div>
                      </div>

                      {/* Max Overall Drawdown Meter */}
                      <div className="prop-meter">
                        <div className="prop-meter-head">
                          <strong>
                            Max Overall DD ({selected.rules.maxDdPct}% · {selected.rules.ddType === 'trailing_lock' ? (m.trailingLocked ? 'Trailing Locked @ Initial' : 'Trailing High-Water') : 'Static'})
                          </strong>
                          <span className={m.maxDdUsedPct >= selected.rules.maxDdSafetyPct ? 'prop-down' : ''}>
                            -{m.maxDdUsedPct.toFixed(2)}% ({fmtMoney(-m.maxDdUsedUsd)})
                          </span>
                        </div>
                        <div className="prop-meter-track">
                          <div
                            className={'prop-meter-fill ' + (m.maxDdUsedPct >= selected.rules.maxDdSafetyPct ? 'loss' : m.maxDdUsedPct >= selected.rules.maxDdPct * 0.5 ? 'warn' : 'accent')}
                            style={{ width: `${maxDdFillPct}%` }}
                          />
                        </div>
                        <div className="prop-meter-foot">
                          <span>Floor: <strong>{fmtMoney(m.maxDdFloor)}</strong></span>
                          <span>Buffer left: <strong>{fmtMoney(m.maxDdRemainingUsd)}</strong></span>
                        </div>
                      </div>
                    </div>

                    {/* Inline Live Rules & Lot Editor */}
                    {editForm && (
                      <form
                        className="prop-subbox"
                        onSubmit={(e) => {
                          e.preventDefault();
                          runAction({
                            action: 'update',
                            accountId: selected.id,
                            strategy: editForm.strategy,
                            sizingMode: editForm.sizingMode,
                            evalRiskPct: Number(editForm.evalRiskPct) || 2.0,
                            fundedRiskPct: Number(editForm.fundedRiskPct) || 1.35,
                            lotSize: Number(editForm.lotSize),
                            dailyDdPct: Number(editForm.dailyDdPct),
                            dailySafetyPct: Number(editForm.dailySafetyPct),
                            maxDdPct: Number(editForm.maxDdPct),
                            commissionPerLot: Number(editForm.commissionPerLot),
                            rolloverOffsetHours: Number(editForm.rolloverOffsetHours),
                            autoFlattenOnSafety: editForm.autoFlattenOnSafety
                          }, 'Updated prop account rules & sizing');
                        }}
                      >
                        <h3>Strategy, Position Sizing &amp; Risk Guard Settings</h3>
                        <div className="prop-form-grid">
                          <div className="prop-field">
                            <label>Strategy</label>
                            <select value={editForm.strategy} onChange={(e) => setEditForm((f) => ({ ...f, strategy: e.target.value }))}>
                              {PROP_STRATEGIES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                            </select>
                          </div>
                          <div className="prop-field">
                            <label>Position Sizing Mode</label>
                            <select value={editForm.sizingMode} onChange={(e) => setEditForm((f) => ({ ...f, sizingMode: e.target.value }))}>
                              <option value="dynamic_prop">Auto-Fit Prop Risk (Eval → Funded)</option>
                              <option value="fixed">Fixed Lot Size</option>
                            </select>
                          </div>
                          {editForm.sizingMode === 'dynamic_prop' ? (
                            <>
                              <div className="prop-field">
                                <label>Eval Risk / Trade (%)</label>
                                <input type="number" step="0.05" min="0.25" max="3.0" value={editForm.evalRiskPct} onChange={(e) => setEditForm((f) => ({ ...f, evalRiskPct: e.target.value }))} />
                              </div>
                              <div className="prop-field">
                                <label>Funded Risk / Trade (%)</label>
                                <input type="number" step="0.05" min="0.25" max="2.5" value={editForm.fundedRiskPct} onChange={(e) => setEditForm((f) => ({ ...f, fundedRiskPct: e.target.value }))} />
                              </div>
                            </>
                          ) : (
                            <div className="prop-field">
                              <label>Lot Size (XAUUSD)</label>
                              <input type="number" step="0.01" min="0.01" max="100" value={editForm.lotSize} onChange={(e) => setEditForm((f) => ({ ...f, lotSize: e.target.value }))} />
                            </div>
                          )}
                          <div className="prop-field">
                            <label>Daily Safety Cutoff (%)</label>
                            <input type="number" step="0.05" min="0.25" max="49" value={editForm.dailySafetyPct} onChange={(e) => setEditForm((f) => ({ ...f, dailySafetyPct: e.target.value }))} />
                          </div>
                          <div className="prop-field">
                            <label>Firm Daily DD (%)</label>
                            <input type="number" step="0.05" min="0.5" max="50" value={editForm.dailyDdPct} onChange={(e) => setEditForm((f) => ({ ...f, dailyDdPct: e.target.value }))} />
                          </div>
                          <div className="prop-field">
                            <label>Firm Max DD (%)</label>
                            <input type="number" step="0.05" min="1" max="80" value={editForm.maxDdPct} onChange={(e) => setEditForm((f) => ({ ...f, maxDdPct: e.target.value }))} />
                          </div>
                          <div className="prop-field">
                            <label>Commission ($/lot RT)</label>
                            <input type="number" step="0.05" min="0" max="100" value={editForm.commissionPerLot} onChange={(e) => setEditForm((f) => ({ ...f, commissionPerLot: e.target.value }))} />
                          </div>
                        </div>
                        <label className="prop-check">
                          <input
                            type="checkbox"
                            checked={editForm.autoFlattenOnSafety}
                            onChange={(e) => setEditForm((f) => ({ ...f, autoFlattenOnSafety: e.target.checked }))}
                          />
                          Auto-flatten open positions if Daily Safety Cutoff is hit
                        </label>
                        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                          <button type="submit" className="prop-btn primary sm" disabled={busy}>Save Settings</button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {/* TAB 2: 2026 CHALLENGE PASS SIMULATOR */}
                {rightTab === 'simulator' && (
                  <div className="prop-tab-body">
                    <div className="prop-subbox">
                      <h3><FlaskConical size={15} /> Test If Our Strategy Passes This Exact Account (2026 MT5 Data)</h3>
                      <p>
                        Runs zero-lookahead M1/M5 + H1/H4/D1 evaluation using this account&apos;s exact targets, daily rollover,
                        daily safety stop, max DD type ({selected.rules.ddType === 'trailing_lock' ? 'Trailing Lock' : 'Static'}), spread, and commission.
                      </p>
                      <div className="prop-form-grid">
                        <div className="prop-field">
                          <label>Strategy to Test</label>
                          <select
                            value={simStrategy}
                            onChange={(e) => {
                              const next = e.target.value;
                              setSimStrategy(next);
                              if (next === 'champion-sprint30' || next === 'champion-apex6r' || next === 'champion-shift-scalp') setSimSizingMode('dynamic_prop');
                            }}
                          >
                            {PROP_STRATEGIES.filter((s) => s.id !== 'manual').map((s) => (
                              <option key={s.id} value={s.id}>{s.name}</option>
                            ))}
                          </select>
                        </div>
                        <div className="prop-field">
                          <label>Sizing Engine</label>
                          <select value={simSizingMode} onChange={(e) => setSimSizingMode(e.target.value)}>
                            <option value="dynamic_prop">Auto-Fit Prop Risk (Eval → Funded)</option>
                            <option value="fixed">Fixed Lot Size</option>
                          </select>
                        </div>
                        {simSizingMode === 'dynamic_prop' ? (
                          <>
                            <div className="prop-field">
                              <label>Eval Risk % / Trade</label>
                              <input type="number" step="0.05" min="0.25" max="3.0" value={simEvalRisk} onChange={(e) => setSimEvalRisk(e.target.value)} />
                            </div>
                            <div className="prop-field">
                              <label>Funded Risk % / Trade</label>
                              <input type="number" step="0.05" min="0.25" max="2.5" value={simFundedRisk} onChange={(e) => setSimFundedRisk(e.target.value)} />
                            </div>
                          </>
                        ) : (
                          <div className="prop-field">
                            <label>Test Lot Size</label>
                            <input type="number" step="0.01" min="0.01" max="100" value={simLot} onChange={(e) => setSimLot(e.target.value)} />
                          </div>
                        )}
                        <div className="prop-field">
                          <label>Daily Safety Cutoff (%)</label>
                          <input type="number" step="0.05" min="0.25" max="49" value={simSafety} onChange={(e) => setSimSafety(e.target.value)} />
                        </div>
                        <div className="prop-field">
                          <label>Commission ($/lot)</label>
                          <input type="number" step="0.05" min="0" max="100" value={simComm} onChange={(e) => setSimComm(e.target.value)} />
                        </div>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
                        <span style={{ fontSize: 12, color: 'var(--aurum-muted)' }}>
                          {simSizingMode === 'dynamic_prop'
                            ? <>Auto-Fit Budget: <strong>{simEvalRisk}% Eval → {simFundedRisk}% Funded</strong> · Bi-Weekly 14d Payout Cycle</>
                            : <>Safe suggested lot: <strong>{suggestSafeLotSize(selected.accountSize, Number(simSafety) || 3)} lot</strong></>}
                        </span>
                        <button type="button" className="prop-btn primary" disabled={simBusy} onClick={runSimulation}>
                          <FlaskConical size={15} /> {simBusy ? 'Simulating 2026 History…' : 'Run 2026 Pass Test'}
                        </button>
                      </div>
                    </div>

                    {simResult && (
                      <>
                        <div className={
                          'prop-verdict ' +
                          (simResult.mainRun.passedFull ? 'pass' : simResult.mainRun.verdict.startsWith('BREACHED') ? 'fail' : 'neutral')
                        }>
                          <div className="prop-verdict-title">
                            <span>
                              {simResult.mainRun.verdict === 'PASSED_FUNDED' && 'PASSED FULL CHALLENGE → FUNDED'}
                              {simResult.mainRun.verdict === 'PASSED_FUNDED_THEN_BREACHED' && 'PASSED TO FUNDED (Later Breached in Funded)'}
                              {simResult.mainRun.verdict === 'PASSED_PHASE1' && 'PASSED STEP 1 (Step 2 In Progress)'}
                              {simResult.mainRun.verdict === 'IN_PROGRESS' && 'EVALUATION IN PROGRESS'}
                              {simResult.mainRun.verdict === 'BREACHED_DAILY' && 'BREACHED DAILY DRAWDOWN'}
                              {simResult.mainRun.verdict === 'BREACHED_MAX' && 'BREACHED MAX DRAWDOWN'}
                            </span>
                            <span className="prop-badge accent">
                              Pass Rate: {simResult.rolling.fullPassRatePct}% ({simResult.rolling.passedFull}/{simResult.rolling.attempts}) · Breach {simResult.rolling.breachedDaily + simResult.rolling.breachedMax}/{simResult.rolling.attempts}
                            </span>
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--aurum-muted)' }}>
                            Tested {simResult.testedFrom} → {simResult.testedTo} ({simResult.barsAnalyzed.toLocaleString()} M1 bars · {simResult.signalsFound} setups) ·
                            {simResult.sizingMode === 'dynamic_prop' ? ' Auto-Fit Dynamic Risk' : ` Lot ${simResult.lotSize}`} ·
                            {simResult.mainRun.calendarDaysToPass ? ` Passed in ${simResult.mainRun.calendarDaysToPass}d` : ' Did not complete full eval'}
                            {simResult.mainRun.firstPayoutDays ? ` · 1st Payout Day ${simResult.mainRun.firstPayoutDays}` : ''}
                            {simResult.mainRun.payoutsCount > 0 ? ` · ${simResult.mainRun.payoutsCount} Bi-Weekly Payout(s) = ${fmtMoney(simResult.mainRun.totalPayoutsUsd)}` : ''}
                          </div>
                          <div className="prop-kpi-grid" style={{ marginTop: 8 }}>
                            <div className="prop-kpi">
                              <span>Pass &lt;= 30 Days</span>
                              <strong className={simResult.rolling.passUnder30dPct >= 50 ? 'prop-up' : ''}>{simResult.rolling.passUnder30dPct ?? 0}%</strong>
                              <small>Avg Pass: {simResult.rolling.avgDaysToPass ? `${simResult.rolling.avgDaysToPass}d` : '—'}</small>
                            </div>
                            <div className="prop-kpi">
                              <span>1st Payout &lt;= 30d</span>
                              <strong className={simResult.rolling.firstPayoutUnder30dPct > 0 ? 'prop-up' : ''}>{simResult.rolling.firstPayoutUnder30dPct ?? 0}%</strong>
                              <small>Avg 1st Payout: {simResult.rolling.avgFirstPayoutDays ? `${simResult.rolling.avgFirstPayoutDays}d` : '—'}</small>
                            </div>
                            <div className="prop-kpi">
                              <span>Bi-Weekly Payouts (Main)</span>
                              <strong className={simResult.mainRun.totalPayoutsUsd > 0 ? 'prop-up' : ''}>{fmtMoney(simResult.mainRun.totalPayoutsUsd || 0)}</strong>
                              <small>{simResult.mainRun.payoutsCount || 0} payout(s) @ {selected.rules.profitSplitPct}% split</small>
                            </div>
                            <div className="prop-kpi">
                              <span>Eval Breaches</span>
                              <strong className={(simResult.rolling.breachedDaily + simResult.rolling.breachedMax) === 0 ? 'prop-up' : 'prop-down'}>
                                {simResult.rolling.breachedDaily + simResult.rolling.breachedMax} / {simResult.rolling.attempts}
                              </strong>
                              <small>Daily: {simResult.rolling.breachedDaily} · Max: {simResult.rolling.breachedMax}</small>
                            </div>
                          </div>
                          {simResult.mainRun.payouts?.length > 0 && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                              {simResult.mainRun.payouts.map((p, idx) => (
                                <span key={`${p.time}-${idx}`} className="prop-badge gain">
                                  Payout #{idx + 1} (Day {p.daysFromStart}): {fmtMoney(p.netPayoutUsd)}
                                </span>
                              ))}
                            </div>
                          )}
                          {simResult.sizingMode !== 'dynamic_prop' && simResult.lotSize !== simResult.recommendedLotSize && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
                              <span style={{ fontSize: 12 }}>Recommended safe lot for this account: <strong>{simResult.recommendedLotSize} lot</strong></span>
                              <button
                                type="button"
                                className="prop-btn sm"
                                onClick={() => setSimLot(String(simResult.recommendedLotSize))}
                              >
                                Use {simResult.recommendedLotSize}L
                              </button>
                            </div>
                          )}
                        </div>

                        <EquityCurveSvg
                          points={simResult.mainRun.equityCurve}
                          initialBalance={selected.accountSize}
                          targetEquity={selected.accountSize * (1 + selected.rules.phase1TargetPct / 100)}
                          ddFloor={selected.accountSize * (1 - selected.rules.maxDdPct / 100)}
                        />

                        <div className="prop-phase-cards">
                          {Object.values(simResult.mainRun.phases).map((ph) => (
                            <div className="prop-phase-card" key={ph.phase}>
                              <div className="prop-phase-card-row">
                                <strong>{PHASE_LABELS[ph.phase] || ph.phase}</strong>
                                <span className={'prop-badge ' + (ph.status === 'passed' || ph.status === 'funded_active' ? 'gain' : ph.status.startsWith('breached') ? 'loss' : '')}>
                                  {ph.status}
                                </span>
                              </div>
                              <div className="prop-phase-card-row"><span>Trades / WR</span><strong>{ph.trades} ({ph.trades ? Math.round((ph.wins / ph.trades) * 100) : 0}%)</strong></div>
                              <div className="prop-phase-card-row"><span>Net P&amp;L</span><strong className={ph.netPnlUsd >= 0 ? 'prop-up' : 'prop-down'}>{fmtMoney(ph.netPnlUsd, true)}</strong></div>
                              <div className="prop-phase-card-row"><span>Peak Daily DD</span><strong>{ph.peakDailyDdPct.toFixed(2)}% / {selected.rules.dailyDdPct}%</strong></div>
                              <div className="prop-phase-card-row"><span>Peak Max DD</span><strong>{ph.peakMaxDdPct.toFixed(2)}% / {selected.rules.maxDdPct}%</strong></div>
                              <div className="prop-phase-card-row"><span>Safety Saves</span><strong>{ph.blockedSignals} blocked · {ph.safetyHalts} halts</strong></div>
                            </div>
                          ))}
                        </div>

                        <div>
                          <div style={{ fontSize: 12, fontWeight: 650, marginBottom: 6 }}>Rolling Start-Date Robustness ({simResult.rolling.attempts} starts across 2026)</div>
                          <div className="prop-rolling-grid">
                            {simResult.rolling.runs.map((r) => (
                              <div className="prop-rolling-chip" key={r.startDate}>
                                <strong>{r.startDate}</strong>
                                <span className={r.verdict.startsWith('PASSED') ? 'prop-up' : r.verdict.startsWith('BREACHED') ? 'prop-down' : ''}>
                                  {r.verdict.startsWith('PASSED')
                                    ? `PASS${r.daysToPass ? ` (${r.daysToPass}d)` : ''}${r.firstPayoutDays ? ` · P1 d${r.firstPayoutDays}` : ''}`
                                    : r.verdict.replace('_', ' ')}
                                </span>
                                <span style={{ color: 'var(--aurum-muted)' }}>
                                  {r.totalPayoutsUsd > 0 ? `${r.payoutsCount}× (${fmtMoney(r.totalPayoutsUsd)}) · ` : ''}DD {r.peakDailyDdPct.toFixed(1)}% / {r.peakMaxDdPct.toFixed(1)}%
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>

                        {simResult.mainRun.trades?.length > 0 && (
                          <div className="prop-table-wrap" style={{ maxHeight: 240 }}>
                            <table className="prop-table">
                              <thead>
                                <tr>
                                  <th>Phase</th>
                                  <th>Engine</th>
                                  <th>Side</th>
                                  <th>Exit</th>
                                  <th>Net P&amp;L</th>
                                  <th>Balance</th>
                                </tr>
                              </thead>
                              <tbody>
                                {simResult.mainRun.trades.slice(0, 25).map((t, i) => (
                                  <tr key={`${t.entryTime}-${i}`}>
                                    <td>{PHASE_LABELS[t.phase] || t.phase}</td>
                                    <td>{t.engine}</td>
                                    <td className={t.side === 'LONG' ? 'prop-up' : 'prop-down'}>{t.side}</td>
                                    <td>{t.exitReason}</td>
                                    <td className={t.pnlUsd >= 0 ? 'prop-up' : 'prop-down'}>{fmtMoney(t.pnlUsd, true)}</td>
                                    <td>{fmtMoney(t.balanceAfter)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {/* TAB 3: LEDGER & PAYOUTS (WITHDRAWAL BALANCE RESET) */}
                {rightTab === 'ledger' && (
                  <div className="prop-tab-body">
                    <form
                      className="prop-subbox"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const res = await runAction({
                          action: 'withdraw',
                          accountId: selected.id,
                          amountUsd: Number(withdrawAmt),
                          note: withdrawNote
                        }, `Recorded $${Number(withdrawAmt).toFixed(2)} payout & reset daily balance baseline`);
                        if (res) {
                          setWithdrawAmt('');
                          setWithdrawNote('');
                        }
                      }}
                    >
                      <h3><Wallet size={15} /> Record Withdrawal / Payout (Balance Reset)</h3>
                      <p>
                        When you withdraw profits on a funded account, this logs the payout and resets both your Current Balance
                        and Daily DD Baseline cleanly without counting the withdrawal as a drawdown loss.
                      </p>
                      <div className="prop-form-grid">
                        <div className="prop-field">
                          <label>Withdrawal Amount ($)</label>
                          <input type="number" step="1" min="1" placeholder="e.g. 500" value={withdrawAmt} onChange={(e) => setWithdrawAmt(e.target.value)} required />
                        </div>
                        <div className="prop-field">
                          <label>Note (optional)</label>
                          <input type="text" placeholder="Bi-weekly payout #1" value={withdrawNote} onChange={(e) => setWithdrawNote(e.target.value)} />
                        </div>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontSize: 12, color: 'var(--aurum-muted)' }}>Total withdrawn: <strong>{fmtMoney(selected.totalWithdrawn)}</strong></span>
                        <button type="submit" className="prop-btn primary sm" disabled={busy || !Number(withdrawAmt)}>
                          Record Payout &amp; Reset Baseline
                        </button>
                      </div>
                    </form>

                    <form
                      className="prop-subbox"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const res = await runAction({
                          action: 'syncBalance',
                          accountId: selected.id,
                          reportedBalanceUsd: Number(syncBal),
                          note: syncNote
                        }, 'Synced broker balance & updated daily risk baseline');
                        if (res) {
                          setSyncBal('');
                          setSyncNote('');
                        }
                      }}
                    >
                      <h3><RefreshCw size={15} /> Real-Bot Balance Sync &amp; Auto-Withdrawal Detection</h3>
                      <p>
                        Models how the future real trading bot checks broker balance at day start / after payouts: if the broker balance
                        dropped without a trade loss, it automatically detects a withdrawal and resets your daily DD anchor.
                      </p>
                      <div className="prop-form-grid">
                        <div className="prop-field">
                          <label>Reported Broker Balance ($)</label>
                          <input type="number" step="0.01" min="1" placeholder={String(m.balance)} value={syncBal} onChange={(e) => setSyncBal(e.target.value)} required />
                        </div>
                        <div className="prop-field">
                          <label>Sync Note (optional)</label>
                          <input type="text" placeholder="Daily MT5 balance poll" value={syncNote} onChange={(e) => setSyncNote(e.target.value)} />
                        </div>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                        <button type="submit" className="prop-btn sm" disabled={busy || !Number(syncBal)}>
                          Sync Balance Baseline
                        </button>
                      </div>
                    </form>

                    <div>
                      <div style={{ fontSize: 12.5, fontWeight: 680, marginBottom: 8 }}>Daily Balance, Trades &amp; Risk Audit Log</div>
                      <div className="prop-ledger-list">
                        {selected.ledger.length === 0 && (
                          <div style={{ fontSize: 12, color: 'var(--aurum-muted)' }}>No ledger events yet.</div>
                        )}
                        {selected.ledger.map((ev) => (
                          <div className="prop-ledger-item" key={ev.id}>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <span className={
                                  'prop-badge ' +
                                  (ev.type === 'breach' ? 'loss' : ev.type === 'safety_halt' || ev.type === 'signal_blocked' ? 'warn' : ev.type === 'withdrawal' || ev.type === 'phase_advance' ? 'gain' : '')
                                }>
                                  {ev.type.replaceAll('_', ' ')}
                                </span>
                                <strong style={{ fontSize: 12 }}>
                                  {ev.type === 'trade_close' && `${ev.side} ${ev.engine} · ${ev.exitReason} · ${fmtMoney(ev.netPnlUsd, true)} (Comm ${fmtMoney(-ev.commissionUsd)})`}
                                  {ev.type === 'trade_open' && `${ev.side} ${ev.lotSize}L ${ev.engine} @ ${fmtPrice(ev.entryPrice, digits)}`}
                                  {ev.type === 'withdrawal' && `Payout ${fmtMoney(Math.abs(ev.amount))} · New Basis ${fmtMoney(ev.balanceAfter)}`}
                                  {ev.type === 'balance_sync' && `${ev.classification}: ${fmtMoney(ev.balanceBefore)} → ${fmtMoney(ev.balanceAfter)}`}
                                  {ev.type === 'daily_rollover' && `New Day ${ev.newDayKey} · Basis ${fmtMoney(ev.newDayBasis)}`}
                                  {ev.type === 'signal_blocked' && `Blocked ${ev.side} ${ev.engine}`}
                                  {ev.type === 'safety_halt' && `Daily Safety Halt @ -${ev.dailyLossPct}%`}
                                  {ev.type === 'breach' && `Account Breached`}
                                  {ev.type === 'phase_advance' && `${ev.fromPhase} → ${ev.toPhase}`}
                                  {ev.type === 'account_created' && `Created ${ev.firmName} $${(ev.accountSize / 1000).toFixed(0)}k`}
                                  {ev.type === 'settings_updated' && `Updated Lot ${ev.lotSize}L · Safety ${ev.dailySafetyPct}%`}
                                  {ev.type === 'auto_armed' && `Auto-Trading Armed (${ev.lotSize}L)`}
                                  {ev.type === 'auto_paused' && `Auto-Trading Paused`}
                                  {ev.type === 'account_reset' && `Reset to ${fmtMoney(ev.resetBalance)}`}
                                  {ev.type === 'be_lock' && `Breakeven Locked @ ${fmtPrice(ev.newStop, digits)}`}
                                </strong>
                              </div>
                              {(ev.note || ev.reason) && (
                                <div style={{ fontSize: 11.5, color: 'var(--aurum-muted)', marginTop: 3 }}>{ev.note || ev.reason}</div>
                              )}
                            </div>
                            <span style={{ fontSize: 11, color: 'var(--aurum-muted)', whiteSpace: 'nowrap' }}>{fmtDateTime(ev.createdAt, zone)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 4: WEB MT5 TERMINAL & FUTURE REAL-BOT BRIDGE */}
                {rightTab === 'webmt5' && editForm && (
                  <div className="prop-tab-body">
                    <form
                      className="prop-subbox"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const payload = {
                          action: 'update',
                          accountId: selected.id,
                          executionMode: editForm.executionMode,
                          mt5WebUrl: editForm.mt5WebUrl,
                          mt5Server: editForm.mt5Server,
                          mt5Login: editForm.mt5Login
                        };
                        if (editForm.mt5Password) payload.mt5Password = editForm.mt5Password;
                        const res = await runAction(payload, editForm.mt5Password ? 'Saved Web MT5 profile & encrypted password locally' : 'Saved Web MT5 terminal profile');
                        if (res && editForm.mt5Password) {
                          setEditForm((f) => ({ ...f, mt5Password: '' }));
                          setShowMt5Password(false);
                        }
                      }}
                    >
                      <h3><Globe size={15} /> Prop Firm Web MT5 Terminal Profile</h3>
                      <p>
                        Each prop firm hosts its own Web MT5 URL using the same MetaTrader 5 WebTerminal interface.
                        Configure your firm&apos;s URL, server, login, and password here. Passwords are encrypted locally
                        (AES-256-GCM) on your PC and never exposed in the JSON contract.
                      </p>
                      <div className="prop-form-grid">
                        <div className="prop-field">
                          <label>Execution Mode</label>
                          <select value={editForm.executionMode} onChange={(e) => setEditForm((f) => ({ ...f, executionMode: e.target.value }))}>
                            <option value="paper">Paper Simulation (Local Engine)</option>
                            <option value="web_mt5_ready">Web MT5 Bridge Ready (Real Bot Spec)</option>
                          </select>
                        </div>
                        <div className="prop-field">
                          <label>MT5 Login ID</label>
                          <input type="text" autoComplete="off" placeholder="e.g. 50482911" value={editForm.mt5Login} onChange={(e) => setEditForm((f) => ({ ...f, mt5Login: e.target.value }))} />
                        </div>
                        <div className="prop-field full">
                          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                            <span>MT5 Account Password (Encrypted Local Vault)</span>
                            {selected.hasMt5Password && (
                              <span className="prop-badge gain"><KeyRound size={11} /> Saved (AES-256)</span>
                            )}
                          </label>
                          <div className="prop-pw-wrap">
                            <input
                              type={showMt5Password ? 'text' : 'password'}
                              autoComplete="new-password"
                              placeholder={selected.hasMt5Password ? '•••••••• (saved — leave blank to keep)' : 'Enter MT5 master password'}
                              value={editForm.mt5Password || ''}
                              onChange={(e) => setEditForm((f) => ({ ...f, mt5Password: e.target.value }))}
                            />
                            <button
                              type="button"
                              className="prop-btn sm"
                              aria-label={showMt5Password ? 'Hide password' : 'Show password'}
                              title={showMt5Password ? 'Hide password' : 'Show password'}
                              onClick={() => setShowMt5Password((v) => !v)}
                            >
                              {showMt5Password ? <EyeOff size={14} /> : <Eye size={14} />}
                            </button>
                            {selected.hasMt5Password && (
                              <button
                                type="button"
                                className="prop-btn sm loss"
                                disabled={busy}
                                onClick={() => runAction({ action: 'update', accountId: selected.id, clearMt5Password: true }, 'Cleared saved MT5 password')}
                              >
                                Clear
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="prop-field full">
                          <label>Broker Server Name</label>
                          <input type="text" placeholder="FundedTraderMarkets-Server" value={editForm.mt5Server} onChange={(e) => setEditForm((f) => ({ ...f, mt5Server: e.target.value }))} />
                        </div>
                        <div className="prop-field full">
                          <label>Prop Firm Web MT5 Terminal URL</label>
                          <input type="url" placeholder="https://trade.fundedtradermarkets.com/terminal" value={editForm.mt5WebUrl} onChange={(e) => setEditForm((f) => ({ ...f, mt5WebUrl: e.target.value }))} />
                        </div>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', alignItems: 'center' }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                          {editForm.mt5WebUrl && (
                            <>
                              <a
                                href={editForm.mt5WebUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="prop-btn sm"
                                style={{ textDecoration: 'none' }}
                              >
                                <ExternalLink size={13} /> Open Web MT5
                              </a>
                              <button
                                type="button"
                                className="prop-btn sm"
                                onClick={() => setShowMt5Iframe((v) => !v)}
                              >
                                {showMt5Iframe ? 'Hide Inline Preview' : 'Inline Preview'}
                              </button>
                            </>
                          )}
                        </div>
                        <button type="submit" className="prop-btn primary sm" disabled={busy}>Save Profile</button>
                      </div>
                    </form>

                    {showMt5Iframe && editForm.mt5WebUrl && (
                      <div className="prop-subbox">
                        <p>
                          Some prop firm Web MT5 hosts set <code>X-Frame-Options</code> to prevent inline framing.
                          If the preview stays blank, use <strong>Open Web MT5</strong> above (or Playwright automation when running the real bot).
                        </p>
                        <iframe
                          className="prop-mt5-frame"
                          src={editForm.mt5WebUrl}
                          title={`${selected.name} Web MT5 Terminal`}
                          referrerPolicy="no-referrer"
                        />
                      </div>
                    )}

                    <div className="prop-subbox">
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <h3><CheckCircle2 size={15} /> Real-Bot Risk &amp; Execution Contract (GET /api/prop-firm)</h3>
                        <button
                          type="button"
                          className="prop-btn sm"
                          onClick={() => {
                            navigator.clipboard?.writeText(JSON.stringify(selected.botContract, null, 2));
                            onNotice?.('Copied real-bot JSON contract to clipboard');
                          }}
                        >
                          <Copy size={13} /> Copy JSON
                        </button>
                      </div>
                      <p>
                        Live risk-verified payload consumed by the future Web-MT5 real trading bot — includes daily safety remaining budget,
                        commission/lot, withdrawal baseline resets, and target Web MT5 URL.
                      </p>
                      <pre className="prop-json">{JSON.stringify(selected.botContract, null, 2)}</pre>
                    </div>
                  </div>
                )}
              </section>
            </aside>
          </div>
        )}

        {createOpen && (
          <CreateAccountModal
            busy={busy}
            onClose={() => setCreateOpen(false)}
            onCreate={(payload) => runAction(payload, 'Created new demo prop firm account')}
          />
        )}
      </div>
    </main>
  );
}
