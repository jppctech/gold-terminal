'use client';

import { useEffect, useMemo, useState } from 'react';
import { Bell, BellOff, ChevronDown, ScanLine, ShieldCheck, Trophy, Volume2, VolumeX } from 'lucide-react';
import {
  desktopNotificationStatus,
  requestDesktopPermission,
  triggerTestChampionAlert,
  useChampionAlertPrefs
} from './champion-alerts.mjs';
import { GOLD_SESSION, isGoldUsd } from '../lib/gold-session-breakout.mjs';
import { goldHistoryClock } from '../lib/gold-history-clock.mjs';
import {
  GOLD_APEX6R_NAME,
  GOLD_CHAMPION_NAME,
  GOLD_FUSION_NAME,
  GOLD_LIQUIDITY_NAME,
  GOLD_QUAD_M5_NAME,
  GOLD_SESSION_NAME,
  GOLD_SHIFTSCALP_NAME,
  GOLD_SPRINT30_NAME
} from '../lib/indicators.mjs';
import { nextBucket } from '../lib/market.mjs';
import { WorkspaceDialog } from './market-workspace';

const timeFrames = ['1m', '2m', '3m', '5m', '10m', '15m', '30m', '45m', '1h'];
const contextFrames = [...timeFrames, '2h', '3h', '4h'];
const syntheticStyles = ['Heikin Ashi', 'Renko', 'Line break', 'Kagi', 'Point & figure', 'Range'];

export function useGoldStudy({ study = 'session', enabled, market, frame, kind, replayMode, replayCutoff }) {
  const isChampion = study === 'champion-multi' || study === 'quad-m5' || study === 'champion-fusion' || study === 'champion-sprint30' || study === 'champion-apex6r' || study === 'champion-shift-scalp';
  const frames = (study === 'liquidity' || isChampion) ? contextFrames : timeFrames;
  const error = !market || !isGoldUsd(market.symbol) ? 'MT5 XAUUSD only'
    : !frames.includes(frame) || syntheticStyles.includes(kind) ? 'Use a time-based chart from M1 to ' + ((study === 'liquidity' || isChampion) ? 'H4' : 'H1')
    : '';
  const params = new URLSearchParams();
  if (study !== 'session') params.set('study', study);
  if (market?.instrument) params.set('instrument', market.instrument);
  if (replayMode && replayCutoff) params.set('at', String(nextBucket(replayCutoff, frame)));
  const url = enabled && !error && (!replayMode || replayCutoff) ? '/api/gold-session-study?' + params : '';
  const [state, setState] = useState(null);
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    let timer;
    const pollMs = isChampion ? 4500 : 12000;
    async function read() {
      try {
        const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(23000)]) });
        const result = await response.json();
        if (!response.ok) throw Error(result.error || 'MT5 history is unavailable');
        if (!controller.signal.aborted) setState({ url, data: result });
      } catch (error) {
        if (!controller.signal.aborted) setState({ url, error: error.message });
      }
      if (!replayMode && !controller.signal.aborted) timer = setTimeout(read, pollMs);
    }
    timer = setTimeout(read, replayMode ? 170 : 0);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [url, replayMode, isChampion]);
  return { data: url && state?.url === url ? state.data : null, error: error || (state?.url === url ? state.error : '') };
}

const messages = {
  outside: 'Outside Tokyo window',
  history: 'Waiting for verified MT5 history',
  breakout: 'Waiting for M5 breakout',
  retest: 'Waiting for M1 retest',
  confirmed: 'Setup confirmed'
};

function directionText(side) {
  if (side === 1) return 'Bullish';
  if (side === -1) return 'Bearish';
  return side === 0 ? 'Flat' : 'Warming up';
}

function GoldStudyDialog({ name, top, status, children }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="gold-session-chip" style={{ top }} onClick={() => setOpen(true)}
      aria-label={name + ' readings'} title={status} data-chart-control>
      <ScanLine size={14} aria-hidden="true" />
      <strong>{name}</strong>
      <span>{status}</span>
      <ChevronDown size={13} aria-hidden="true" />
    </button>
    {open && <WorkspaceDialog title={name} onClose={() => setOpen(false)} wide>
      <section className="flow-readings gold-session-readings" data-chart-control>
        {children(() => setOpen(false))}
      </section>
    </WorkspaceDialog>}
  </>;
}

function useStudyTime(zone) {
  return useMemo(() => {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone, month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    });
    return time => formatter.format(time * 1000);
  }, [zone]);
}

function StudyMetrics({ rows }) {
  return <dl className="gold-session-metrics">
    {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>;
}

export function GoldSessionReadings({ study, top, zone, digits, canJump, onJump }) {
  const { data, error } = study;
  const session = data?.sessions.at(-1);
  const signal = session?.signal;
  const area = session?.area;
  const recent = data?.sessions.filter(item => item.signal).slice(-5).reverse() || [];
  const price = value => value.toFixed(digits);
  const stamp = useStudyTime(zone);
  const status = error || (!data ? 'Reading MT5 history…' : data.status === 'confirmed' && signal
    ? (signal.side > 0 ? 'Buy setup confirmed' : 'Sell setup confirmed') : messages[data.status]);

  return <GoldStudyDialog name={GOLD_SESSION_NAME} top={top} status={status}>
    {(close) => <>
        <div className="flow-intro"><b>Tokyo · 09:00–12:00 JST</b><span>{status}</span></div>
        {data?.through && <p>Readings through {stamp(data.through)} ({zone}).</p>}
        {area && <dl className="gold-session-metrics">
          <div><dt>Prior VAH</dt><dd>{price(area.high)}</dd></div>
          <div><dt>Prior VAL</dt><dd>{price(area.low)}</dd></div>
          <div><dt>Prior POC</dt><dd>{price(area.poc)}</dd></div>
        </dl>}
        {data && <dl className="gold-session-metrics">
          {Object.entries(data.trend).map(([frame, direction]) => <div key={frame}>
            <dt>{frame} · EMA 14/50</dt><dd>{directionText(direction)}</dd>
          </div>)}
        </dl>}
        {data?.status === 'retest' && session?.pending && <p>
          {session.pending.side > 0 ? 'Upside' : 'Downside'} breakout at {stamp(session.pending.breakoutAt)}
          {' · '}{session.pending.volumeRatio.toFixed(2)}× tick activity · Retest by {stamp(session.pending.expires)}
        </p>}
        {recent.length > 0 && <div className="gold-session-setups">
          <h3>Recent confirmed setups</h3>
          {recent.map(({ signal: setup }) => <div className="gold-session-setup" key={setup.confirmedAt}>
            <div className="gold-session-setup-head">
              <b className={setup.side > 0 ? 'studio-gain' : 'studio-loss'}>
                {setup.side > 0 ? 'Buy · Demand retest' : 'Sell · Supply retest'}
              </b>
              <span>{stamp(setup.confirmedAt)}</span>
              {canJump(setup.time) && <button type="button" className="text-link" onClick={() => { close(); onJump(setup.time); }}>View on chart</button>}
            </div>
            <dl className="gold-session-metrics">
              <div><dt>Entry reference</dt><dd>{price(setup.entry)}</dd></div>
              <div><dt>Stop</dt><dd>{price(setup.stop)}</dd></div>
              <div><dt>Target</dt><dd>{price(setup.target)}</dd></div>
            </dl>
            <p>{setup.rewardRisk.toFixed(2)}R price target · {setup.volumeRatio.toFixed(2)}× breakout activity</p>
          </div>)}
        </div>}
        <p>A closed M5 candle must break the prior 70% value area with at least {GOLD_SESSION.volumeMultiple}× the last 20 M5 candles’ average tick activity. EMA 14 and 50 must align on closed M15, H1 and H4 bars. The first qualifying M1 retest within 30 minutes confirms the setup.</p>
        <p>Value area uses MT5 quote tick counts spread across each minute’s price range. Entry, stop and target are chart references. Stops use the retest wick plus one tick. Targets are at least 3R and $10 from the entry reference.</p>
    </>}
  </GoldStudyDialog>;
}

const sweepStatuses = {
  history: 'Waiting for MT5 history', stale: 'Showing saved history', trend: 'Waiting for H4 direction',
  sweep: 'Waiting for H1 sweep', shift: 'Waiting for M5 shift', entry: 'Waiting for M1 confirmation',
  impulse: 'Waiting for confirmed M5 impulse', pullback: 'Watching the 61.8–80% zone', confirmed: 'Recent confirmed setup'
};

export function GoldLiquidityReadings({ study, top, zone, digits, canJump, onJump }) {
  const { data, error } = study;
  const stamp = useStudyTime(zone);
  const price = value => value.toFixed(digits);
  const range = data?.pending?.range || data?.range;
  const reload = data?.pending?.reload;
  const status = error || (data ? sweepStatuses[data.status] : 'Reading MT5 history…');
  const recent = data?.signals?.slice(-4).reverse() || [];

  return <GoldStudyDialog name={GOLD_LIQUIDITY_NAME} top={top} status={status}>
    {(close) => <>
      <div className="flow-intro"><b>H4 trend · H1 sweep · M5/M1 entry</b><span>{status}</span></div>
      {data?.through && <p>Readings through {stamp(data.through)} ({zone}). H4 structure is {directionText(data.bias).toLowerCase()}.</p>}
      {range && <StudyMetrics rows={[
        ['Current H1 high', price(range.high)], ['50% midpoint', price(range.midpoint)], ['Current H1 low', price(range.low)]
      ]} />}
      {data?.zone && <p>{data.zone.side > 0 ? 'H1 demand' : 'H1 supply'} · {price(data.zone.blockLow)}–{price(data.zone.blockHigh)}
        {' · '}{data.zone.kind} {price(data.zone.gapLow)}–{price(data.zone.gapHigh)}</p>}
      {reload && <p>Model 2 zone · {price(reload.low)}–{price(reload.high)} · Until {stamp(data.pending.expires)}</p>}
      {!!recent.length && <div className="gold-session-setups">
        <h3>Recent confirmed setups</h3>
        {recent.map(setup => <div className="gold-session-setup" key={setup.sweepAt + ':' + setup.model}>
          <div className="gold-session-setup-head">
            <b>Model {setup.model} · {setup.side > 0 ? 'Long' : 'Short'}</b>
            <span>{setup.model === 1 ? 'Confirmation' : 'Pullback'} · {stamp(setup.confirmedAt)}</span>
            {canJump(setup.time) && <button type="button" className="text-link" onClick={() => { close(); onJump(setup.time); }}>View on chart</button>}
          </div>
          <StudyMetrics rows={[
            ['Entry reference', price(setup.entry)], ['Stop', price(setup.stop)], ['Target', price(setup.target)]
          ]} />
          <p>{setup.rewardRisk.toFixed(2)}R price target · Setup range {price(setup.range.low)}–{price(setup.range.high)} · {setup.zone.kind}</p>
        </div>)}
      </div>}
      <p>Test on an M1 replay. A closed H1 candle must sweep a range edge in an eligible supply or demand zone and return inside, aligned with confirmed H4 swings.</p>
      <p>Model 1 targets the H1 midpoint after an M5 shift and M1 confirmation. Model 2 waits for an M1 close inside the confirmed 61.8–80% pullback band and targets the opposite H1 edge. The stop reference sits one tick past the sweep.</p>
    </>}
  </GoldStudyDialog>;
}

function fmtSignedUsd(v) {
  if (!Number.isFinite(v)) return '—';
  return (v >= 0 ? '+$' : '-$') + Math.abs(v).toFixed(2);
}

export function GoldChampionReadings({ mode = 'multi', study, top, zone, digits, canJump, onJump }) {
  const [open, setOpen] = useState(false);
  const [alertPrefs, updateAlertPrefs] = useChampionAlertPrefs();
  const [deskPerm, setDeskPerm] = useState('default');
  useEffect(() => {
    setDeskPerm(desktopNotificationStatus());
  }, [open]);
  const { data, error } = study;
  const stamp = useStudyTime(zone);
  const clock = useMemo(() => goldHistoryClock(data?.clock), [data?.clock]);
  const toChartTime = utc => clock.toStored(utc);
  const price = value => (Number.isFinite(value) ? value.toFixed(digits) : '—');
  const isShiftScalp = mode === 'shift-scalp';
  const isApex = mode === 'apex6r';
  const isSprint30 = mode === 'sprint30';
  const isFusion = mode === 'fusion';
  const isMulti = mode === 'multi' || (!isFusion && !isSprint30 && !isApex && !isShiftScalp && mode !== 'm5');
  const name = isShiftScalp ? GOLD_SHIFTSCALP_NAME : isApex ? GOLD_APEX6R_NAME : isSprint30 ? GOLD_SPRINT30_NAME : isFusion ? GOLD_FUSION_NAME : isMulti ? GOLD_CHAMPION_NAME : GOLD_QUAD_M5_NAME;
  const shortName = isShiftScalp ? 'Shift-Scalper (#6)' : isApex ? 'Apex 6R · R-Ladder (#5)' : isSprint30 ? 'Sprint-30 · Prop Turbo' : isFusion ? 'Fusion #3 · 3T $4BE' : isMulti ? 'Champion #1 · Multi-TF' : 'Quad Fusion · M5';
  const active = data?.active;
  const reg = data?.regime;
  const risk = data?.risk;
  const recent = data?.trades?.slice(-10).reverse() || [];

  let chipTone = '';
  let statusText = error || 'Reading MT5 MTF history…';
  if (!error && data) {
    if (active) {
      chipTone = active.side > 0 ? ' is-long' : ' is-short';
      const dir = active.side > 0 ? '▲ LONG' : '▼ SHORT';
      const beTag = active.beLocked ? ' · BE LOCK' : '';
      const rTxt = active.pendingFill ? 'NEXT BAR' : `${active.unrealizedR >= 0 ? '+' : ''}${active.unrealizedR.toFixed(2)}R`;
      statusText = `${dir} ${active.engine} @ ${price(active.entry)} · SL ${price(active.stop)} · TP ${price(active.target)} (${rTxt}${beTag})`;
    } else if (data.status === 'daily-cap') {
      chipTone = ' is-cap';
      statusText = isFusion && risk?.tradesToday >= (risk?.maxTradesPerDay || 3)
        ? `Daily 3-trade limit complete (${risk.tradesToday}/3 · ${fmtSignedUsd(risk?.dailyPnlUsd)})`
        : isFusion && risk?.lossesToday >= 2
          ? `Daily 2-loss guard active (${fmtSignedUsd(risk?.dailyPnlUsd)})`
          : `Daily $200 risk cap reached (${fmtSignedUsd(risk?.dailyPnlUsd)})`;
    } else if (data.status === 'eod-flat') {
      statusText = 'EOD flat window (20:35–23:59 UTC)';
    } else if (reg) {
      const h1 = reg.h1Dir > 0 ? 'H1↑' : reg.h1Dir < 0 ? 'H1↓' : 'H1–';
      const h4 = reg.h4Dir > 0 ? 'H4↑' : reg.h4Dir < 0 ? 'H4↓' : 'H4–';
      const tCount = isFusion ? ` · ${risk?.tradesToday ?? 0}/3T` : '';
      statusText = `Scanning · ${h1} ${h4} · ${reg.label}${tCount} · Day ${fmtSignedUsd(risk?.dailyPnlUsd)}`;
    } else {
      statusText = 'Warming up M1/M5/H1/H4/D1 bars…';
    }
  }

  return <>
    <button
      type="button"
      className={'gold-session-chip gold-champ-chip' + (isFusion ? ' is-fusion' : isMulti ? ' is-multi' : ' is-m5') + chipTone}
      style={{ top }}
      onClick={() => setOpen(true)}
      aria-label={name + ' live trade plan'}
      title={statusText}
      data-chart-control
    >
      <Trophy size={14} aria-hidden="true" />
      <strong>{shortName}</strong>
      <span>{statusText}</span>
      <ChevronDown size={13} aria-hidden="true" />
    </button>
    {open && <WorkspaceDialog title={name} onClose={() => setOpen(false)} wide>
      <section className="flow-readings gold-session-readings" data-chart-control>
        <div className="flow-intro">
          <b>{isShiftScalp ? 'CHAMP_D6_DynamicShiftScalper · VWAP Flip + Climax Wick + RSI3 Snap · 60.9% WR · 8.1R DD' : isApex ? 'CHAMP_A5_Apex6R_RLadder · 5 Engines · H1=H4=D1 · Conf>=2 · Body>=45% · 2.3x ATR · 6R Ladder' : isSprint30 ? 'CHAMP_S4_Sprint30_PropTurbo · MTF+M5 · 5m/15m Cool · +$4 BE · Funded Ladder' : isFusion ? 'CHAMP_F3_Fusion_3T_RR25_BE4 · Multi-TF + M5 · Max 3T/day · +$4 BE' : isMulti ? 'CHAMP_C4_Quad_Online20D_RR22_BE13 · M1/M5 + H1/H4/D1' : 'Quad_Fusion M5 · Best Single-TF + H1/H4/D1'}</b>
          <span>{data?.executionFrames || (isShiftScalp ? '3 Shift Engines · M5/M15 + H1/H4/D1 · 120m Hold' : isApex ? '5 Engines · H1=H4=D1 · 6R R-Ladder' : isSprint30 ? 'MTF + M5 · Eval 2.5R / Funded Ladder 2.2R' : isFusion ? 'MTF + M5 · Max 3T/d · $4 BE' : isMulti ? 'M1 + M5 · H1/H4/D1' : 'M5 · H1/H4/D1')}</span>
        </div>

        <div className="gold-champ-dialog-alerts" aria-label="Setup alert settings">
          <button
            type="button"
            className={alertPrefs.sound ? 'is-on' : ''}
            aria-pressed={alertPrefs.sound}
            onClick={() => updateAlertPrefs({ sound: !alertPrefs.sound })}
          >
            {alertPrefs.sound ? <Volume2 size={14} /> : <VolumeX size={14} />}
            Sound {alertPrefs.sound ? 'ON' : 'Muted'}
          </button>
          <button
            type="button"
            className={alertPrefs.desktop && deskPerm === 'granted' ? 'is-on' : ''}
            aria-pressed={alertPrefs.desktop && deskPerm === 'granted'}
            title={deskPerm === 'denied' ? 'Desktop notifications are blocked in browser settings' : 'Send OS desktop alerts when setups fire'}
            onClick={async () => {
              if (alertPrefs.desktop) {
                updateAlertPrefs({ desktop: false });
              } else {
                const p = await requestDesktopPermission();
                setDeskPerm(p);
                if (p === 'granted') updateAlertPrefs({ desktop: true });
              }
            }}
          >
            {alertPrefs.desktop && deskPerm === 'granted' ? <Bell size={14} /> : <BellOff size={14} />}
            Desktop {deskPerm === 'denied' ? 'Blocked' : alertPrefs.desktop && deskPerm === 'granted' ? 'ON' : 'Off'}
          </button>
          <button
            type="button"
            className={alertPrefs.beLock ? 'is-on' : ''}
            aria-pressed={alertPrefs.beLock}
            onClick={() => updateAlertPrefs({ beLock: !alertPrefs.beLock })}
          >
            <ShieldCheck size={14} />
            BE Alert {alertPrefs.beLock ? 'ON' : 'Off'}
          </button>
          <button
            type="button"
            className="is-test"
            onClick={() => triggerTestChampionAlert({
              mode,
              side: 1,
              refPrice: active?.entry || data?.levels?.vwap || 3610,
              digits
            })}
          >
            Test Alert
          </button>
        </div>
        {data?.through && (
          <p>
            Evaluated strictly on closed native MT5 bars through <b>{stamp(data.through)}</b> ({zone}) — automatically runs on optimal research timeframes regardless of which chart timeframe you view.
          </p>
        )}

        {active && (
          <div className={'gold-champ-active-card ' + (active.side > 0 ? 'is-long' : 'is-short')}>
            <div className="gold-session-setup-head">
              <b className={active.side > 0 ? 'studio-gain' : 'studio-loss'}>
                {active.side > 0 ? '▲ ACTIVE LONG' : '▼ ACTIVE SHORT'} · {active.engineLabel} ({active.engine})
              </b>
              <span>
                {active.pendingFill ? 'Triggering at next open' : `Opened ${stamp(active.entryTime)}`}
                {active.beLocked ? ' · BE LOCKED (+0.05R)' : ''}
              </span>
              {canJump(toChartTime(active.entryTime)) && (
                <button type="button" className="text-link" onClick={() => { setOpen(false); onJump(toChartTime(active.entryTime)); }}>
                  View on chart
                </button>
              )}
            </div>
            <StudyMetrics rows={[
              ['Accurate Entry', `${price(active.entry)} (±${price(active.entryBandHalf)})`],
              ['Valid Entry Zone', `${price(active.entryZoneLow)} – ${price(active.entryZoneHigh)}`],
              ['Live Unrealized', `${fmtSignedUsd(active.unrealizedUsd)} (${active.unrealizedR >= 0 ? '+' : ''}${active.unrealizedR.toFixed(2)}R)`],
              [active.beLocked ? 'BE Lock Stop' : 'Stop Loss', `${price(active.stop)} (-$${active.riskUsd.toFixed(0)} max)`],
              ['Take Profit (1:' + (active.rr || (isFusion ? 2.5 : 2.2)) + ')', `${price(active.target)} (+$${active.rewardUsd.toFixed(0)})`],
              [active.beTriggerUsd ? `BE Trigger (+$${active.beTriggerUsd.toFixed(0)})` : active.beTriggerPrice ? `BE Trigger (+${active.beTriggerR || 1.3}R)` : 'Confidence / Hold', active.beTriggerPrice ? `${price(active.beTriggerPrice)} → ${price(active.beLockStop)}` : `${active.confidencePct ? `${active.confidencePct}% · ` : ''}${active.maxHoldMinutes || 120}m max`]
            ]} />
          </div>
        )}

        {reg && risk && (
          <>
            <h3>Live Regime, Filters &amp; Risk Guard ($5k · 0.10 Lot · 4% Cap)</h3>
            <StudyMetrics rows={[
              ['Online-20D Drift', `${reg.label} (${reg.driftZ20 === null ? '—' : reg.driftZ20.toFixed(3)})`],
              ['H1 / H4 Trend', `${directionText(reg.h1Dir)} / ${directionText(reg.h4Dir)}`],
              ['Allowed Sides', `${reg.gateLong ? 'Long ✓' : 'Long ×'} · ${reg.gateShort ? 'Short ✓' : 'Short ×'}`],
              ['M5 ATR(14) & Ratio', `${price(reg.m5Atr14)} (${reg.m5AtrRatio ?? '—'}×)`],
              ['Next Planned SL', `${price(reg.plannedSlUsd)} (Sp ${price(reg.spreadUsd)})`],
              ['Daily P&L / Cap', `${fmtSignedUsd(risk.dailyPnlUsd)} (Left $${risk.remainingDailyBudgetUsd?.toFixed(0) ?? '—'})`]
            ]} />
          </>
        )}

        {data?.levels && (
          <StudyMetrics rows={[
            ['Daily VWAP / Open', `${price(data.levels.vwap)} / ${price(data.levels.dayOpen)}`],
            ['Prior Day H / L', `${price(data.levels.pdh)} / ${price(data.levels.pdl)}`],
            ['London 07-12 H / L', `${price(data.levels.lonHigh)} / ${price(data.levels.lonLow)}`]
          ]} />
        )}

        {recent.length > 0 && (
          <div className="gold-session-setups">
            <h3>Recent Signals &amp; Closed Trades ({recent.length})</h3>
            {recent.map(t => (
              <div className="gold-session-setup" key={t.id}>
                <div className="gold-session-setup-head">
                  <b className={t.side > 0 ? 'studio-gain' : 'studio-loss'}>
                    {t.side > 0 ? '▲ LONG' : '▼ SHORT'} · {t.engine}
                  </b>
                  <span>
                    {stamp(t.entryTime)} → {t.exitReason} ({t.rMultiple >= 0 ? '+' : ''}{t.rMultiple.toFixed(2)}R · {fmtSignedUsd(t.pnlUsd)})
                  </span>
                  {canJump(toChartTime(t.entryTime)) && (
                    <button type="button" className="text-link" onClick={() => { setOpen(false); onJump(toChartTime(t.entryTime)); }}>
                      View on chart
                    </button>
                  )}
                </div>
                <StudyMetrics rows={[
                  ['Entry (±Zone)', `${price(t.entry)} (${price(t.entryZoneLow)}–${price(t.entryZoneHigh)})`],
                  ['SL / BE Stop', `${price(t.initialStop)}${t.beLocked ? ` → BE ${price(t.stop)}` : ''}`],
                  ['Take Profit', `${price(t.target)} (Exit ${price(t.exitPrice)})`]
                ]} />
              </div>
            ))}
          </div>
        )}

        <p>
          {isShiftScalp
            ? 'Strategy #6 (Dynamic Shift-Scalper · Best Balance) is our Colab GPU Round 2 #3 Champion (60.8% WR · PF 1.49 · 8.1R Max DD across 3 years · 10/12 green months on 100% blind unseen 2026): combines 3 orthogonal regime-shift & snapback engines — SHIFT_VWAP_FLIP (Asia/NY · H1=H4=D1 · H1 ADX>=18 · 2.5R Ladder), SHIFT_CLIMAX_WICK (M15 · H1 ADX>=18 · 3.0R Ladder), and MR_RSI3_EXTREME (NY Core · H4=D1 · Conf>=2 · 0.8R Quick Scalp) — with 3m/10m cooldown, 120m max hold, and max 3 losses/day.'
            : isApex
            ? 'Strategy #5 (Apex 6R · R-Ladder) is our Colab GPU 3-Year (2024–2026) #1 High-RR Champion (PF 1.43 across all 3 years, 99.99% 50k Monte Carlo positive): trades 5 clean engines (PB_EMA20, VolExp_TV, LonPD_BO, PDHL Failed Auction, M15 FVG Retest) only under Triple-TF alignment (H1=H4=D1), Multi-Engine Confluence (>= 2 within 15m), strong candle body (>= 45%), wider 2.3x ATR stop, and a 4-stage bar-close R-Ladder (+1R->+0.05R, +1.8R->+0.9R, +3R->+2R, +4.5R->+3.3R -> 6.0R target).'
            : isSprint30
            ? 'Strategy #4 (Sprint-30 Prop Turbo) is Colab GPU optimized for passing 2-Step challenges in <= 14 days and reaching 1st funded payout inside 30 days (bi-weekly payouts thereafter): combines Multi-TF + Quad M5, skips 08–11 UTC chop, requires strict H4 trend, and uses Auto-Fit Prop Risk (2.0% Eval -> 1.35% Funded) with Funded Ladder Profit Lock (+1.3R -> +0.65R).'
            : isFusion
              ? 'Strategy #3 (Champion Fusion · 3T $4BE) combines signals from BOTH Champion #1 (Multi-TF) and Quad Fusion (M5) under strict Colab GPU & 3-Year (2024–2026) validated filters: skips London mid-session chop (08:00–11:59 UTC), Friday afternoon (>= 12:00 UTC), volatility blow-off spikes (ATR ratio > 1.60), and requires strict H4 EMA(10/30) trend alignment.'
              : isMulti
                ? 'Champion #1 (Multi-TF) combines M5 EMA20 Pullback, M5 Volume Impulse, M5 London/PDHL Breakout, and M1 20-bar Sweep under H1/H4 trend alignment and Online-20D causal drift filtering.'
                : 'Option #2 (M5 Quad Fusion) runs all 4 orthogonal engines (EMA20 Pullback, Volume Impulse, London/PDHL Breakout, and M5 20-bar Sweep) natively on closed M5 candles under identical H1/H4 and Online-20D risk rules.'}
        </p>
        <p>
          {isFusion
            ? 'Takes strictly the first 3 trades per day (and halts after 2 losses/day) with 15m/30m anti-whiplash cooldown, fixed 1:2.5 RR, and bar-close +$4.00 breakeven protection (SL moves to Entry + $0.20 once a closed M1 candle reaches +$4.00 in favour).'
            : 'Fixed 1:2.2 RR with strictly bar-close-only breakeven lock (+0.05R once closed M1 reaches +1.3R), hard 4% ($200) per-trade & daily loss cap at 0.10 lot, 5-minute post-exit cooldown, and automatic EOD flat before 20:45 UTC.'}
        </p>
      </section>
    </WorkspaceDialog>}
  </>;
}
