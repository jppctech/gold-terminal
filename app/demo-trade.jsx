'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChartCandlestick, Check, ChevronDown, CircleAlert, LockKeyhole, LockKeyholeOpen, RefreshCw } from 'lucide-react';
import { quoteIsFresh } from '../lib/navigation.mjs';
import { PageTitle } from './workspace-pages';
import './trading-page.css';

const emptyPreset = { mode: 'lots', amount: '', stopTicks: '', targetTicks: '' };
const positive = (amount) => ['string', 'number'].includes(typeof amount) && Number.isFinite(Number(amount)) && Number(amount) > 0;
const valid = (preset) => preset && ['lots', 'risk'].includes(preset.mode) && positive(preset.amount) &&
  [preset.stopTicks, preset.targetTicks].every((ticks) => positive(ticks) && Number.isSafeInteger(Number(ticks)));
const requestBody = ({ mode, amount, stopTicks, targetTicks }) => ({
  mode, amount: Number(amount), stopTicks: Number(stopTicks), targetTicks: Number(targetTicks)
});
const waiting = (result) => ['unknown', 'pending'].includes(result?.state);

async function callTrade(body, signal) {
  const options = body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {};
  const response = await fetch('/api/demo-trading', { ...options, cache: 'no-store', signal });
  const result = await response.json();
  if (!response.ok) throw Object.assign(Error(result.error || 'Demo trading request failed'), { status: response.status });
  return result;
}

function disarm(session) {
  if (session) callTrade({ action: 'disarm', token: session.token }).catch(() => {});
}

export function useDemoTrade(instrument, visible, enabled) {
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  const [session, setSession] = useState(null);
  const [result, setResult] = useState(null);
  const [preset, setPreset] = useState(null);
  const [busy, setBusy] = useState(false);
  const activeRequest = useRef(false);
  const reads = useRef(0);
  const generation = useRef(0);
  const profile = useRef('');
  const scope = state?.profile && instrument ? `aurum.demo-preset:${state.profile}:${instrument}` : '';

  useEffect(() => {
    let saved = null;
    if (scope) { try { saved = JSON.parse(localStorage.getItem(scope)); } catch {} }
    setPreset(scope && valid(saved) ? { scope, value: requestBody(saved) } : null);
  }, [scope]);

  const refresh = useCallback(async (signal) => {
    const id = ++reads.current;
    try {
      const next = await callTrade(null, signal);
      if (signal?.aborted || reads.current !== id) return;
      if (profile.current !== next.profile) {
        generation.current++;
        setResult(null);
      }
      profile.current = next.profile || '';
      setState(next);
      setError('');
    } catch (failure) {
      if (signal?.aborted || reads.current !== id) return;
      generation.current++;
      setError(failure.message);
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      generation.current++;
      reads.current++;
      setState(null);
      setResult(null);
      setError('');
      return;
    }
    if (!visible && !session) return;
    const controller = new AbortController();
    let timer;
    const poll = async () => {
      await refresh(controller.signal);
      if (!controller.signal.aborted) timer = setTimeout(poll, 3500);
    };
    poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [enabled, visible, session, refresh]);

  // The UI must drop the session even if the disarm request cannot reach MT5.
  const armed = Boolean(enabled && state?.allowed && !error && session && session.profile === state.profile && session.until > Date.now());
  useEffect(() => {
    if (!session) return;
    if (!armed) {
      setSession(null);
      disarm(session);
      return;
    }
    const timer = setTimeout(() => setSession(null), Math.max(0, session.until - Date.now()));
    return () => clearTimeout(timer);
  }, [armed, session]);

  const saved = preset?.scope === scope ? preset.value : null;
  const blocked = (resource) => state?.unresolved?.some((item) => item.resource === resource) ||
    (waiting(result) && result.resource === resource);
  const canOpen = Boolean(armed && saved && !busy && !blocked(`open:${instrument}`));

  function save(draft) {
    if (!scope || !valid(draft) || !state?.demo || error) return false;
    const value = requestBody(draft);
    try { localStorage.setItem(scope, JSON.stringify(value)); }
    catch { return false; }
    setPreset({ scope, value });
    return true;
  }

  async function changeArm() {
    if (activeRequest.current || !enabled || error || !state?.allowed) return;
    if (session) {
      setSession(null);
      disarm(session);
      return;
    }
    activeRequest.current = true;
    setBusy(true);
    const current = generation.current;
    try {
      const arm = await callTrade({ action: 'arm' });
      if (current === generation.current && arm.profile === state.profile && arm.until > Date.now()) {
        setSession(arm);
      } else {
        disarm(arm);
        refresh();
      }
    } catch (failure) {
      setResult({ state: 'rejected', message: failure.message });
    } finally {
      activeRequest.current = false;
      setBusy(false);
    }
  }

  async function submit(action, args) {
    const resource = action === 'open' ? `open:${instrument}` : `position:${args.ticket}`;
    if (activeRequest.current || !armed || session.until <= Date.now() || blocked(resource)) return;
    if (action === 'open' && !canOpen) return;
    const requestId = crypto.randomUUID();
    const current = generation.current;
    activeRequest.current = true;
    setBusy(true);
    setResult(null);
    try {
      const payload = action === 'open' ? { instrument, preset: saved, side: args.side } : args;
      const response = await callTrade({ action, token: session.token, requestId, ...payload });
      if (current === generation.current) setResult({ ...response, resource });
    } catch (failure) {
      if (failure.status === 403) setSession(null);
      if (current === generation.current) setResult({
        message: failure.message, state: failure.status < 500 ? 'rejected' : 'unknown', requestId, resource
      });
    } finally {
      activeRequest.current = false;
      setBusy(false);
      if (current === generation.current) refresh();
    }
  }

  async function reconcile(requestId, resource) {
    if (activeRequest.current || !enabled) return;
    const current = generation.current;
    activeRequest.current = true;
    setBusy(true);
    try {
      const checked = await callTrade({ action: 'reconcile', requestId });
      if (current === generation.current) setResult({ ...checked, resource });
    } catch (failure) {
      if (current === generation.current) setResult({ state: 'unknown', requestId, resource, message: failure.message });
    } finally {
      activeRequest.current = false;
      setBusy(false);
      if (current === generation.current) refresh();
    }
  }

  return { state, error, result, saved, busy, armed, canOpen, blocked, save, changeArm, submit, reconcile, refresh };
}

function money(amount, currency) {
  if (!Number.isFinite(amount)) return '—';
  try { return new Intl.NumberFormat('en', { style: 'currency', currency }).format(amount); }
  catch { return amount.toLocaleString('en') + (currency ? ` ${currency}` : ''); }
}

function price(number, digits) {
  return Number.isFinite(number)
    ? number.toLocaleString('en', { minimumFractionDigits: digits, maximumFractionDigits: digits ?? 9 }) : '—';
}

function useEstimate(instrument, side, draft, ready) {
  const [preview, setPreview] = useState(null);
  const key = ready && valid(draft)
    ? JSON.stringify({ action: 'preview', instrument, side, preset: requestBody(draft) }) : '';
  useEffect(() => {
    setPreview(null);
    if (!key) return;
    const request = new AbortController();
    const poll = async () => {
      try {
        const value = await callTrade(JSON.parse(key), request.signal);
        if (!request.signal.aborted) setPreview({ key, value, checked: Date.now() });
      } catch (failure) {
        if (!request.signal.aborted) setPreview({ key, error: failure.message });
      }
      if (!request.signal.aborted) timer = setTimeout(poll, 3500);
    };
    let timer = setTimeout(poll, 270);
    return () => { clearTimeout(timer); request.abort(); };
  }, [key]);
  if (preview?.key !== key || Date.now() - preview.checked > 8000) return null;
  return preview;
}

function useTickSize(instrument, symbol) {
  const [size, setSize] = useState(null);
  useEffect(() => {
    if (!instrument) return;
    const controller = new AbortController();
    fetch('/api/symbols?' + new URLSearchParams({ q: symbol }), { signal: controller.signal, cache: 'no-store' })
      .then((response) => response.json())
      .then((data) => {
        const info = data.symbols?.find((item) => item.id === instrument);
        if (info?.tickSize > 0 && !controller.signal.aborted) setSize(info.tickSize);
      }).catch(() => {});
    return () => controller.abort();
  }, [instrument, symbol]);
  return size;
}

function OrderTicket({ trade, instrument, symbol, side: initialSide, onSearch, quote, digits }) {
  const [draft, setDraft] = useState(trade.saved || emptyPreset);
  const [side, setSide] = useState(initialSide === 'sell' ? 'sell' : 'buy');
  const [saveError, setSaveError] = useState(false);
  const { state, saved } = trade;
  const { mode, amount, stopTicks, targetTicks } = draft;
  const tickSize = useTickSize(instrument, symbol);
  const hasQuote = quote?.bid > 0 && quote.ask >= quote.bid && Number.isFinite(quote.ask);
  const live = hasQuote && quoteIsFresh(quote, Date.now());
  const ready = Boolean(instrument && state?.demo && !trade.error);
  const preview = useEstimate(instrument, side, draft, ready && live);
  const estimate = preview?.value;
  const canSave = ready && valid(draft) && !trade.busy && (!live || !!estimate);
  const matches = saved && JSON.stringify(saved) === JSON.stringify(requestBody(draft));
  const currency = state?.currency;
  const sideLabel = side === 'buy' ? 'Buy' : 'Sell';
  const levels = [
    ['Take profit', estimate?.tp, money(estimate?.reward, currency), 'target'],
    ['Market entry', estimate?.entry, estimate ? `${estimate.volume} lots` : '—', 'entry'],
    ['Stop loss', estimate?.sl, money(-estimate?.loss, currency), 'stop']
  ];
  if (side === 'sell') levels.reverse();

  useEffect(() => { setDraft(saved || emptyPreset); }, [saved]);
  function change(field, value) {
    setSaveError(false);
    setDraft((previous) => ({
      ...previous, [field]: value, ...(field === 'mode' ? { amount: value === saved?.mode ? saved.amount : '' } : {})
    }));
  }

  let guidance = '';
  if (trade.error) guidance = 'Trading is paused until MT5 reconnects.';
  else if (!instrument) guidance = 'Choose an instrument from the MT5 catalog.';
  else if (trade.blocked(`open:${instrument}`)) guidance = 'Check the previous request before placing another order.';
  else if (preview?.error) guidance = preview.error;
  else if (!live) guidance = 'A fresh bid and ask are needed to calculate and place an order.';
  else if (!valid(draft)) guidance = 'Enter a size and both exit distances for an MT5 estimate.';
  else if (!estimate) guidance = 'Requesting an estimate from MT5…';
  else if (!matches) guidance = 'Save these settings before placing a demo order.';
  else if (!trade.armed) guidance = 'Enable one-click trading to place a demo order.';
  else guidance = 'One click sends a market order. Final prices can differ from this estimate.';

  return (
    <div className="trade-ticket">
      <form className="trade-form" onSubmit={(event) => {
        event.preventDefault();
        if (canSave && !matches) setSaveError(!trade.save(draft));
      }}>
        <div className="trade-row">
          <button className="trade-symbol" type="button" onClick={onSearch} aria-label={`Change instrument, ${symbol}`}>
            {symbol} <ChevronDown size={16} />
          </button>
          <span className="trade-note">{live ? 'Live quotes' : hasQuote ? 'Last quotes' : 'Awaiting quotes'}</span>
        </div>
        <div className="trade-pair" role="group" aria-label="Order direction">
          {['sell', 'buy'].map((direction) => (
            <button key={direction} type="button" className={`trade-direction ${direction}`} aria-pressed={side === direction}
              onClick={() => setSide(direction)}>
              <span>{direction === 'buy' ? 'Buy' : 'Sell'}</span>
              <strong>{price(hasQuote ? quote[direction === 'buy' ? 'ask' : 'bid'] : null, digits)}</strong>
            </button>
          ))}
        </div>
        <div className="trade-pair">
          <label>Size by
            <select value={mode} onChange={(event) => change('mode', event.target.value)}>
              <option value="lots">Fixed lots</option>
              <option value="risk">Cash risk</option>
            </select>
          </label>
          <label>{mode === 'lots' ? 'Lots' : `Risk budget (${currency || 'account currency'})`}
            <input type="number" inputMode="decimal" step="any" min="0" required value={amount}
              onChange={(event) => change('amount', event.target.value)} />
          </label>
        </div>
        <div className="trade-pair">
          <label>Stop loss (ticks)
            <input type="number" inputMode="numeric" step="1" min="1" required value={stopTicks}
              onChange={(event) => change('stopTicks', event.target.value)} />
          </label>
          <label>Take profit (ticks)
            <input type="number" inputMode="numeric" step="1" min="1" required value={targetTicks}
              onChange={(event) => change('targetTicks', event.target.value)} />
          </label>
        </div>
        <p className="trade-note">{tickSize ? `One tick moves ${symbol} by ${price(tickSize, digits)}.` : 'One tick is the smallest price change for this symbol.'} Both distances start at entry.</p>
        {saved && !matches && <p className="trade-note" role="status">The chart still uses your saved preset.</p>}
        <div className="trade-row trade-save">
          <button type="submit" className="trade-primary" disabled={!canSave || matches}>
            {matches ? <><Check size={16} /> Preset saved</> : 'Save preset'}
          </button>
          {saved && !matches
            ? <button type="button" className="trade-link" onClick={() => { setDraft(saved); setSaveError(false); }}>Restore saved</button>
            : <span className="trade-note">{!live && valid(draft) ? 'MT5 will check these values with a fresh quote.' : `For ${symbol} on this device`}</span>}
        </div>
        {saveError && <p className="trade-error" role="alert">Preset could not be saved. Check your browser’s local storage settings.</p>}
      </form>

      <section className="trade-preview" aria-label="Estimated order">
        <div className="trade-row">
          <h2>{sideLabel} estimate</h2>
          <span className="trade-note">{currency || 'Account currency'}</span>
        </div>
        <div key={side} className="trade-levels">
          {levels.map(([label, value, detail, name]) => (
            <div key={name} className={`trade-level ${name}`}>
              <span>{label}</span><b>{price(value, digits)}</b><strong>{detail}</strong>
            </div>
          ))}
        </div>
        <dl className="trade-summary">
          <div><dt>Required margin</dt><dd>{money(estimate?.margin, currency)}</dd></div>
          <div><dt>Reward / risk</dt><dd>{estimate ? estimate.ratio.toFixed(2) : '—'}</dd></div>
        </dl>
        <p role="status" className={preview?.error ? 'trade-error' : 'trade-note'}>{guidance}</p>
        <button type="button" className={`trade-execute ${side}`}
          disabled={!matches || !live || !estimate || !trade.canOpen}
          onClick={() => { if (quoteIsFresh(quote, Date.now()) && Date.now() - preview.checked <= 8000) trade.submit('open', { side }); }}>
          {!trade.armed && <LockKeyhole size={16} />}
          {sideLabel} {symbol} on demo
        </button>
      </section>
    </div>
  );
}

function RequestStatus({ trade }) {
  const { result, state } = trade;
  const pending = [...(state?.unresolved || [])];
  if (waiting(result) && !pending.some(({ id }) => id === result.requestId)) {
    pending.push({ id: result.requestId, resource: result.resource });
  }
  if (!result && !pending.length) return null;
  return (
    <div className="trade-response" role="status">
      {result && <p className={result.state === 'rejected' ? 'trade-error' : ''}>
        <b>{result.state}</b> · {result.message}
        {result.deal && result.deal !== '0' ? ` · Deal ${result.deal}` : ''}
      </p>}
      {!!pending.length && <p>Awaiting broker confirmation. Check the result before placing another order.</p>}
      {pending.map(({ id, resource }) => (
        <button key={id} type="button" disabled={trade.busy} onClick={() => trade.reconcile(id, resource)}>
          <RefreshCw size={14} /> Check request {id.slice(0, 8)}
        </button>
      ))}
    </div>
  );
}

function Positions({ trade }) {
  const [editing, setEditing] = useState(null);
  const positions = trade.state?.positions || [];
  useEffect(() => {
    if (editing && (!trade.armed || !positions.some(({ ticket }) => ticket === editing.ticket))) setEditing(null);
  }, [positions, editing, trade.armed]);
  return (
    <section className="trade-positions">
      <div className="trade-row"><h2>Open positions ({positions.length})</h2>
        <span className="trade-note">All positions on this demo account</span>
      </div>
      {!positions.length && <p className="trade-empty">No open positions. Trades opened here or in MT5 will appear here.</p>}
      {positions.map((item) => {
        const { ticket, symbol, side, volume, entry, price: last, sl, tp, profit } = item;
        const disabled = !trade.armed || trade.busy || trade.blocked(`position:${ticket}`);
        const editingThis = editing?.ticket === ticket;
        const protect = editing?.operation === 'protect';
        return (
          <div key={ticket} className="trade-position">
            <div className="trade-row">
              <div><b>{symbol}</b> <span className="trade-note">#{ticket}</span>
                <p>{side === 'buy' ? 'Buy' : 'Sell'} {volume} lots</p></div>
              <div><span className="trade-note">Entry / current</span><p>{price(entry)} / {price(last)}</p></div>
              <div><span className="trade-note">Stop / target</span><p>{price(sl || null)} / {price(tp || null)}</p></div>
              <strong className={profit < 0 ? 'trade-error' : profit > 0 ? 'trade-gain' : ''}>{money(profit, trade.state.currency)}</strong>
              <div className="trade-actions">
                <button type="button" disabled={disabled} onClick={() => setEditing({ ticket, operation: 'protect', sl: sl || '', tp: tp || '' })}>Edit SL/TP</button>
                <button type="button" disabled={disabled} onClick={() => setEditing({ ticket, operation: 'close' })}>Close</button>
              </div>
            </div>
            {editingThis && (
              <form className="trade-editor" onSubmit={(event) => {
                event.preventDefault();
                if (disabled) return;
                trade.submit(editing.operation, { ticket, ...(protect ? { sl: Number(editing.sl), tp: Number(editing.tp) } : {}) });
                setEditing(null);
              }}>
                {protect ? <>
                  <label>Stop price<input type="number" min="0" step="any" inputMode="decimal" required value={editing.sl}
                    onChange={(event) => setEditing({ ...editing, sl: event.target.value })} /></label>
                  <label>Target price<input type="number" min="0" step="any" inputMode="decimal" required value={editing.tp}
                    onChange={(event) => setEditing({ ...editing, tp: event.target.value })} /></label>
                </> : <span>Close all {volume} lots of {symbol} (#{ticket})?</span>}
                <button type="submit" className="trade-primary" disabled={disabled || (protect && (!positive(editing.sl) || !positive(editing.tp)))}>
                  {protect ? 'Apply SL/TP' : 'Confirm close'}
                </button>
                <button type="button" onClick={() => setEditing(null)}>Cancel</button>
              </form>
            )}
          </div>
        );
      })}
    </section>
  );
}

export function DemoTradePage({ trade, onChart, replay, onStopReplay, ...ticket }) {
  const { state, armed, error } = trade;
  const current = state?.demo && !replay;
  const warning = replay ? 'Trading is paused during chart replay.' : error || state?.disabledReason ||
    (state && !state.demo ? 'Connect a demo account in MetaTrader 5 to use this page.' : '');
  return (
    <div className="trade-page">
      <PageTitle title="Demo trading" description="Save a preset for each symbol. One-click orders use it here and on the chart.">
        <button className="action" type="button" onClick={onChart}><ChartCandlestick size={17} /> View chart</button>
      </PageTitle>
      {warning && (
        <div className="trade-warning" role="status">
          <CircleAlert size={18} />
          <span>{warning}{error && !replay && ' Reconnecting…'}</span>
          {replay ? <button type="button" onClick={onStopReplay}>Exit replay</button>
            : error && <button type="button" onClick={() => trade.refresh()}>Retry</button>}
        </div>
      )}
      {!state && !warning && <p role="status" className="trade-note">Checking the connected MT5 account…</p>}
      {current && (
        <>
          <div className="trade-row trade-account">
            <div><span>Demo account</span><b>{state.broker}</b></div>
            {!error && [['Balance', state.balance], ['Equity', state.equity], ['Free margin', state.marginFree]].map(([label, amount]) => (
              <div key={label}><span>{label}</span><b>{money(amount, state.currency)}</b></div>
            ))}
            <button type="button" aria-pressed={armed} disabled={!state.allowed || trade.busy || !!error}
              onClick={trade.changeArm}>
              {armed ? <><LockKeyholeOpen size={16} /> Disable one-click</> : <><LockKeyhole size={16} /> Enable one-click</>}
            </button>
          </div>
          <OrderTicket key={`${state.profile}:${ticket.instrument}`} trade={trade} {...ticket} />
          <RequestStatus trade={trade} />
          {!error && <Positions key={state.profile} trade={trade} />}
        </>
      )}
    </div>
  );
}
