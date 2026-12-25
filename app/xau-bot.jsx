'use client';

import { useEffect, useState } from 'react';
import { Bot, ChevronDown, ChevronLeft, ChevronRight, Eye, EyeOff } from 'lucide-react';
import { WorkspaceDialog } from './market-workspace';
import { TrainingReplay } from './xau-training';
import './xau-bot.css';

const formatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
const time = t => t ? formatter.format(t * 1000) : '—';
const price = n => Number.isFinite(n) ? n.toFixed(2) : '—';
const sideName = side => side === 'long' ? 'Long' : 'Short';
const zoneName = zone => zone.side === 'long' ? 'Demand' : 'Supply';
const zoneText = zone => price(zone.low) + ' – ' + price(zone.high);
const pageSize = 12;
const preference = 'tickspire.xau-bot.overlay';

export function useXauBot(enabled, open) {
  const [data, setData] = useState(null);
  const [visible, setVisible] = useState(true);
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    try { setVisible(localStorage.getItem(preference) !== 'hide'); } catch {}
  }, []);
  useEffect(() => {
    if (!open) setOffset(0);
  }, [open]);
  useEffect(() => {
    if (!enabled) return;
    let timer, previous = '', interval = 3000;
    const request = new AbortController();
    async function poll() {
      const timeout = AbortSignal.timeout(8000);
      try {
        const response = await fetch('/api/xau-bot?' + new URLSearchParams({
          limit: open ? pageSize : 1, offset, study: open ? 1 : 0
        }), { cache: 'no-store', signal: AbortSignal.any([request.signal, timeout]) });
        if (!response.ok) throw Error('Bot unavailable');
        const raw = await response.text();
        if (!request.signal.aborted && raw !== previous) {
          const result = JSON.parse(raw);
          const s = result.snapshot;
          interval = s?.pending || s?.awaitingQuote || s?.position ? 750 : 3000;
          setData({ ...result, offset });
          previous = raw;
        }
      } catch {
        if (!request.signal.aborted) {
          previous = '';
          interval = 3000;
          setData({ status: 'error', message: 'Journal connection lost. Retrying…', snapshot: null, trades: [], total: 0 });
        }
      }
      if (!request.signal.aborted) timer = setTimeout(poll, interval);
    }
    poll();
    return () => { request.abort(); clearTimeout(timer); };
  }, [enabled, open, offset]);
  function toggle() {
    try { localStorage.setItem(preference, visible ? 'hide' : 'show'); } catch {}
    setVisible(!visible);
  }
  function forPane(id, symbol) {
    return enabled && visible && data?.snapshot && data.symbol === symbol && (!id || id === data.primaryId) ? data : null;
  }
  return { data, toggle, visible, forPane, offset, setOffset };
}

export function BotButton({ data, onClick, menu = false }) {
  const active = data?.snapshot?.position;
  const status = data?.status || 'warming';
  return <button type="button" className={menu ? 'bot-menu' : 'bot-open'} onClick={onClick}
    aria-label="Zone bot and paper journal" title={'Zone bot · ' + (data?.message || 'Connecting')}>
    <Bot size={19} /><i className={'bot-dot ' + status}/>
    <span>{menu ? 'Zone bot and paper journal' : active ? sideName(active.side) + ' ' + Math.round(active.score) + '/100' : 'Zone bot'}</span>
  </button>;
}

function CoachReview({ review, zone }) {
  if (!review && !zone.context) return null;
  const points = n => Math.round(100*n);
  return <div>
    {zone.context && <p>Wider base for review · {zoneText(zone.context)} · {zone.context.kind} at {time(zone.context.formed)} IST</p>}
    {review && <p><b>Colab review · advisory</b> · Zone {points(review.zoneScore)}/100
      {review.entryScore != null && <> · Entry {points(review.entryScore)}/100 · {review.below ? 'Below' : 'At or above'} review threshold</>}
      {review.alternate !== zone.id && ' · Ranked another zone first'}
    </p>}
    {review?.similar && <p>Compare with {review.similar.id} in the journal. {review.similar.note}</p>}
  </div>;
}

function Plan({ trade: p }) {
  return <div className="bot-plan">
    <div className="bot-levels">
      <div><small>Entry</small><b>{price(p.entry)}</b></div>
      <div><small>Stop</small><b className="bot-red">{price(p.sl)}</b></div>
      <div><small>Target</small><b className="bot-green">{price(p.tp)}</b></div>
      <div><small>Risk at {p.lot}</small><b>${price(p.risk)}</b></div>
      <div><small>Planned</small><b>{price(p.rr)}R</b></div>
      <div><small>Score</small><b>{Math.round(p.score)}/100</b></div>
    </div>
    <p><b>{zoneName(p.zone)} {zoneText(p.zone)}</b> · {time(p.anchorTime)} rejection</p>
    <p>{p.reason}</p>
    <CoachReview review={p.assessment} zone={p.zone}/>
    <p>Opened {time(p.entryTime)} IST at a spread of {price(p.spread)}. Model had {p.sample} outcomes.</p>
    {p.exitTime && <>
      <p><b>{time(p.exitTime)} IST</b> {p.review}</p>
      <p>{p.learning}</p>
    </>}
  </div>;
}

function Scan({ snapshot: s }) {
  const zones = [...s.zones].sort((a, b) => b.high - a.high);
  return <>
    {s.position && <>
      <h3>Open paper {s.position.side}</h3>
      <Plan trade={s.position}/>
    </>}
    {s.pending && <>
      <h3>Watching for a {s.pending.side} entry</h3>
      <p>{zoneText(s.pending.zone)} · {s.pending.minute} fresh minutes closed</p>
      <p>{s.pending.reason}</p>
      <CoachReview review={s.pending.review} zone={s.pending.zone}/>
    </>}
    <div className="bot-pair"><h3>Nearest 5m zones</h3><small>{s.dayCount} of 4 entries today</small></div>
    {zones.length ? <table className="bot-zones">
      <thead><tr><th>Area</th><th>Price band</th><th>Origin, IST</th><th>Tests</th></tr></thead>
      <tbody>{zones.map(z => <tr key={z.id}>
        <td><i className="bot-swatch"/>{zoneName(z)}</td><td>{zoneText(z)}
          {z.context && <><br/><small>Review only · {zoneText(z.context)}</small></>}
        </td><td>{time(z.time)}</td><td>{z.tests}</td>
      </tr>)}</tbody>
    </table> : <p>Waiting for a swing and a move away from its base.</p>}
    <h3>Recent decisions</h3>
    {s.decisions.length ? s.decisions.map((d, i) => <div className="bot-decision" key={d.time + '-' + i}>
      <small>{time(d.time)}</small><span>{d.message}</span>
    </div>) : <p>No live decision yet. Older candles establish zones only.</p>}
  </>;
}

function Journal({ bot }) {
  const { data, setOffset, offset } = bot;
  if (!data.total) return <p>Closed paper positions will appear here with the 5m setup, 1m confirmation, exit and learning update.</p>;
  return <>
    <p>Expand a trade to review the entry and exit. Times are in IST. Dollar amounts include the observed spread and exclude fees.</p>
    {data.trades.map(p => <details className="bot-trade" key={p.id}>
      <summary>
        <span>{time(p.entryTime)}</span><b className={p.side === 'long' ? 'bot-green' : 'bot-red'}>{sideName(p.side)}</b>
        <span>{Math.round(p.score)}/100</span>
        <b className={p.result === 'win' ? 'bot-green' : p.result === 'loss' ? 'bot-red' : ''}>
          {p.r === null ? 'Unverified' : price(p.r) + 'R'}
        </b>
        <span>{p.pnl === null ? '—' : (p.pnl < 0 ? '−$' : '+$') + price(Math.abs(p.pnl))}</span>
        <ChevronDown size={16}/>
      </summary>
      <Plan trade={p}/>
    </details>)}
    <div className="bot-pair bot-pagination">
      <button onClick={() => setOffset(Math.max(0, offset - pageSize))} disabled={!offset}><ChevronLeft size={16}/>Newer</button>
      <small>{data.offset + 1}–{data.offset + data.trades.length} of {data.total}</small>
      <button onClick={() => setOffset(offset + pageSize)} disabled={offset + pageSize >= data.total}>Older<ChevronRight size={16}/></button>
    </div>
  </>;
}

function TrainingReview({ study }) {
  if (!study) return null;
  const { training: t, validation, examples } = study;
  const skipped = examples.filter(e => !e.kept).length;
  const winCount = examples.filter(e => e.kept && e.outcome === 'win').length;
  const lost = examples.length - skipped - winCount;
  return <>
    <div className="bot-training">
      <span><b>{t.zones.toLocaleString('en-US')}</b>5m reactions</span>
      <span><b>{t.entries}</b>Verified paper entries</span>
      <span><b>{t.cases}</b>Journal cases reviewed</span>
    </div>
    <details className="bot-study">
      <summary>How the model was checked</summary>
      <p>The first fit used {t.days} archive days. The reviewed copy also used {t.reviewZones} chart labels and {t.reviewEntries} verified entry outcomes. Alternative interpretations can share a chart.</p>
      <p>Lower log loss is better. The constant comparison uses the historical average. These scores come from validation before adding journal examples.</p>
      <table className="bot-zones">
        <thead><tr><th>Model</th><th>Validation</th><th>Constant</th></tr></thead>
        <tbody>{validation.map(v => <tr key={v.name}>
          <td>{v.name === 'zone' ? '5m zone' : '1m entry'}</td>
          <td>{v.loss.toFixed(5)}</td><td>{v.constant.toFixed(5)}</td>
        </tr>)}</tbody>
      </table>
    </details>
    <details className="bot-study">
      <summary>October replay · {skipped} skipped · {lost} stopped · {winCount} hit target</summary>
      <p>Original simulated plans with two seconds of delay. Each row shows what the updated scanner would do. These examples stay separate from your paper journal.</p>
      {examples.map(e => <details key={e.id} className="bot-example">
        <summary>
          {e.confirmed.slice(5)} IST · {sideName(e.side)} · {zoneText(e)}
          <b className={!e.kept ? '' : e.outcome === 'win' ? 'bot-green' : 'bot-red'}>
            {!e.kept ? 'Skip' : e.outcome === 'win' ? 'Target hit' : 'Stopped'}
          </b>
        </summary>
        <p>{zoneName(e)} from {e.origin.slice(5)} IST · {e.postBreak ? 'Post-break reversal' : e.visitSweep ? 'Sweep' : 'Retest'}. The {e.anchor.slice(-5)} candle recovered {Math.round(e.recovery*100)}% of its range. Fresh minute {e.minute} closed at {price(e.close)} {e.side === 'long' ? 'above' : 'below'} {price(e.prior)}.</p>
        <p>Original entry {price(e.quote)} · SL {price(e.stop)} · TP {price(e.target)} · {e.outcome === 'win' ? 'Target hit' : 'Stopped'}</p>
        <p><b>{e.lesson}</b></p>
      </details>)}
    </details>
  </>;
}

function Learning({ snapshot: s, study }) {
  const m = s.model;
  const outcomes = s.scoring?.outcomes;
  return <>
    <h3>Colab review · advisory</h3>
    {s.scoring ? <p>Model {s.scoring.id} compares each setup with the journal. Its scores cannot change a paper position or its risk limits.</p> :
      <p>Offline review unavailable. Paper monitoring continues.</p>}
    {s.scoring && <TrainingReview study={study}/>}
    {outcomes && <p>Below the review threshold, {outcomes.flaggedWins} of {outcomes.flagged} reached target. At or above it, {outcomes.otherWins} of {outcomes.other} reached target. Only verified positions count.</p>}
    <h3>Local learning · {m.samples} verified paper exits</h3>
    <p>{m.wins} targets hit and {m.losses} stops hit. Interrupted positions are excluded. Confidence ranks competing setups on a 0–100 scale. It does not estimate a win percentage.</p>
    <div className="bot-weights">{Object.entries(m.weights).map(([name, w]) => <div key={name}>
      <span>{name}</span>
      <i><em style={{ width: Math.min(50, Math.abs(w) / 1.5 * 50) + '%', [w < 0 ? 'right' : 'left']: '50%', background: w < 0 ? 'var(--loss)' : 'var(--gain)' }}/></i>
      <b>{w.toFixed(3)}</b>
    </div>)}</div>
    <p>Each verified exit adjusts these weights by up to 0.06. Session hours, confirmation and risk limits stay fixed.</p>
    <h3>Market observations</h3>
    <p>{s.liveMinutes.toLocaleString()} live minutes processed. Recent average 1m range {price(s.market.range)} and tick count {s.market.ticks ? Math.round(s.market.ticks) : 'unavailable'}. These adapt as new candles close, even outside entry hours.</p>
  </>;
}

export function XauBotDialog({ bot, replay, onClose }) {
  const [tab, setTab] = useState('Scanner');
  const { data, visible, toggle } = bot;
  const s = data?.snapshot;
  return <WorkspaceDialog title={(data?.symbol || 'XAUUSD') + ' zone bot'} wide onClose={onClose}>
    <div className="bot-panel">
      <div className="bot-pair bot-status">
        <div><b><i className={'bot-dot ' + data?.status}/>Paper only</b><span>5m analysis · 1m entry</span></div>
        <button type="button" onClick={toggle} aria-pressed={visible}>{visible ? <Eye size={16}/> : <EyeOff size={16}/>}Chart marks</button>
      </div>
      <p role="status">{data?.message || 'Connecting to the scanner…'}</p>
      {replay && <p>Live marks are hidden during replay. The scanner continues on the live feed.</p>}
      <div className="bot-tabs">{['Scanner', 'Journal', 'Learning', 'Training replay'].map(name =>
        <button type="button" key={name} aria-pressed={tab === name} onClick={() => setTab(name)}>
          {name}{name === 'Journal' && !!data?.total && ' (' + data.total + ')'}
        </button>)}</div>
      {tab === 'Training replay' ? <TrainingReplay/> : tab === 'Journal' ? data && <Journal bot={bot}/> : s && (tab === 'Scanner' ? <Scan snapshot={s}/> : <Learning snapshot={s} study={data.study}/>)}
      <footer>Entries 06:00–23:30 IST · 2R minimum · $50 risk cap · No broker orders
        {data?.asOf && <span>Last 1m close {time(data.asOf)} IST</span>}
      </footer>
    </div>
  </WorkspaceDialog>;
}
