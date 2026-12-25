'use client';

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, ArrowUpRight, ChartCandlestick, Check, ChevronLeft, ChevronRight, Code2, FilePlus2,
  Play, Save, SlidersHorizontal, Trash2
} from 'lucide-react';
import { PINE_TEMPLATES } from '../lib/pine-engine.mjs';
import { MAX_BARS } from '../lib/workspace.mjs';
import { GOLD_STRATEGIES, goldStrategy } from '../lib/gold-strategies.mjs';
import './studio.css';

const amount = (value, signed = false) => Number.isFinite(value)
  ? value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: signed ? 'exceptZero' : 'auto' })
  : value === Infinity ? '∞' : '—';
const percent = (value) => Number.isFinite(value) ? amount(value) + '%' : '—';
const tone = (value) => value > 0 ? 'studio-gain' : value < 0 ? 'studio-loss' : '';
const isoDate = (time) => Number.isFinite(time) ? new Date(time * 1000).toISOString().slice(0, 10) : '';
const inputValue = (script, spec) => script.inputs?.[spec.key] ?? spec.defval;
function inputTime(value) {
  const date = new Date(Number(value));
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, -1) : '';
}
const dateFormat = (zone) => new Intl.DateTimeFormat('en-GB', {
  timeZone: zone, year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});

function Diagnostics({ result }) {
  if (result?.error) return <p className="studio-loss studio-message" role="alert">{result.error}</p>;
  if (!result?.warnings?.length) return null;
  return <details className="studio-message">
    <summary>{result.warnings.length} {result.settings
      ? (result.warnings.length === 1 ? 'backtest note' : 'backtest notes')
      : (result.warnings.length === 1 ? 'compatibility warning' : 'compatibility warnings')}</summary>
    {result.warnings.map((text) => <p key={text}>{text}</p>)}
  </details>;
}

function ScriptInputs({ script, specs, onChange }) {
  const [revision, setRevision] = useState(0);
  return <aside className="studio-inputs" aria-label="Script inputs">
    <h3>Script inputs</h3>
    <p>Changes apply to the saved script.</p>
    {specs.map((spec) => {
      const value = inputValue(script, spec);
      const update = (next) => onChange(script.id, { ...script.inputs, [spec.key]: next });
      if (spec.type === 'time') {
        return <label key={spec.key + revision}>{spec.title} (UTC)
          <input type="datetime-local" step="0.001" required defaultValue={inputTime(value)}
            onChange={(e) => { if (e.target.validity.valid) update(e.target.valueAsNumber); }}
            onBlur={(e) => { if (!e.target.validity.valid) e.target.value = inputTime(value); }} />
        </label>;
      }
      const numeric = ['int', 'float'].includes(spec.type);
      return <label key={spec.key + revision} className={spec.type === 'bool' ? 'studio-switch' : ''}>
        {spec.title}
        {spec.type === 'bool'
          ? <input type="checkbox" checked={Boolean(value)} onChange={(e) => update(e.target.checked)} />
          : numeric
            ? <input type="number" min={spec.minval} max={spec.maxval} defaultValue={value}
                step={spec.step || (spec.type === 'int' ? 1 : 'any')} required
                onChange={(e) => { if (e.target.validity.valid) update(e.target.valueAsNumber); }}
                onBlur={(e) => { if (!e.target.validity.valid) e.target.value = value; }} />
            : <input value={String(value ?? '')} onChange={(e) => update(e.target.value)} />}
      </label>;
    })}
    <button type="button" disabled={!Object.keys(script.inputs || {}).length}
      onClick={() => { onChange(script.id, {}); setRevision((value) => value + 1); }}>Reset inputs</button>
  </aside>;
}

function Editor({ script, draft, change, save, result, toggle, updateInputs, remove }) {
  const [showInputs, setShowInputs] = useState(false);
  const gutter = useRef(null);
  const releaseTab = useRef(false);
  const { name, code } = draft || script;
  const lines = useMemo(() => code.split('\n').map((_, i) => i + 1).join('\n'), [code]);
  const hasInputs = result?.inputs?.length > 0;

  function shortcut(event) {
    const el = event.target;
    if (event.ctrlKey || event.metaKey) {
      if (event.key.toLowerCase() === 's' || event.key === 'Enter') {
        event.preventDefault();
        save(event.key === 'Enter');
      }
      return;
    }
    if (el.tagName !== 'TEXTAREA') return;
    if (event.key === 'Tab' && !event.shiftKey && !releaseTab.current) {
      event.preventDefault();
      if (code.length - (el.selectionEnd - el.selectionStart) + 4 > el.maxLength) return;
      el.setRangeText('    ', el.selectionStart, el.selectionEnd, 'end');
      change({ code: el.value });
    }
    releaseTab.current = event.key === 'Escape';
  }

  return <div className="studio-editor" onKeyDown={shortcut}>
    <div className="studio-actions">
      <input aria-label="Script name" placeholder="Script name" value={name} maxLength={160}
        onChange={(event) => change({ name: event.target.value })} />
      {hasInputs && <button type="button" aria-expanded={showInputs} onClick={() => setShowInputs(!showInputs)}>
        <SlidersHorizontal size={16} />Inputs
      </button>}
      <button type="button" disabled={!draft} title="Save script (Ctrl+S)" onClick={() => save(false)}>
        <Save size={16} />Save
      </button>
      <button type="button" className="studio-primary" title={script.enabled ? 'Hide the saved script on the chart' : 'Save and add to chart (Ctrl+Enter)'}
        onClick={() => script.enabled ? toggle(script.id) : save(true)}>
        <ChartCandlestick size={17} />{script.enabled ? 'Remove from chart' : draft ? 'Save & add to chart' : 'Add to chart'}
      </button>
      {remove && <button type="button" aria-label="Delete script" title="Delete script" onClick={() => remove(script.id)}>
        <Trash2 size={16} />
      </button>}
    </div>
    <div className="studio-workspace">
      <div className="studio-code">
        <pre ref={gutter} aria-hidden="true">{lines}</pre>
        <textarea spellCheck={false} wrap="off" autoCapitalize="none" autoCorrect="off" value={code}
          aria-label="Pine Script code editor" maxLength={60000} onChange={(event) => change({ code: event.target.value })}
          onScroll={(event) => { gutter.current.scrollTop = event.currentTarget.scrollTop; }} />
      </div>
      {hasInputs && showInputs && <ScriptInputs script={script} specs={result.inputs} onChange={updateInputs} />}
    </div>
    {!draft && <Diagnostics result={result} />}
    <footer className="studio-status">
      <span role="status">
        {draft ? 'Unsaved changes' : <><Check size={15} />Saved</>}
        {!draft && result?.ok && result.barsProcessed > 0 && ' · ' + result.barsProcessed.toLocaleString() + ' chart bars'}
      </span>
      <span>Ctrl+S to save · Ctrl+Enter to apply · Esc then Tab to leave the editor</span>
    </footer>
  </div>;
}

const EquityChart = memo(function EquityChart({ curve, start, date }) {
  if (!curve || curve.length < 2) return null;
  const first = curve[0];
  const last = curve.at(-1);
  let low = start;
  let high = start;
  for (const { equity } of curve) {
    low = Math.min(equity, low);
    high = Math.max(equity, high);
  }
  const y = (n) => high === low ? 100 : 190 - 180 * (n - low) / (high - low);
  const path = curve.map(({ time, equity }, i) => {
    const x = 800 * (time - first.time) / Math.max(1, last.time - first.time);
    return (i ? 'L' : 'M') + x.toFixed(2) + ' ' + y(equity).toFixed(2);
  }).join(' ');
  return <figure className="studio-equity">
    <figcaption>Equity curve <strong className={tone(last.equity - start)}>{amount(last.equity)}</strong></figcaption>
    <div>
      <svg viewBox="0 0 800 200" preserveAspectRatio="none" className={tone(last.equity - start)}
        role="img" aria-label={'Equity from ' + amount(start) + ' to ' + amount(last.equity)}>
        <line x1="0" x2="800" y1={y(start)} y2={y(start)} stroke="var(--aurum-muted)" strokeDasharray="5 5" />
        <path d={path + ' L800 ' + y(start) + ' L0 ' + y(start) + 'Z'} fill="currentColor" fillOpacity=".1" />
        <path d={path} stroke="currentColor" strokeWidth="2" fill="none" vectorEffect="non-scaling-stroke" />
      </svg>
      <div><span>{amount(high)}</span><span>{amount(low)}</span></div>
    </div>
    <footer><span>{date(first.time)}</span><span>{date(last.time)}</span></footer>
  </figure>;
});

function Overview({ bt, jump, date }) {
  const s = bt.summary;
  return <>
    <div className="studio-metrics">
      <div>Net profit<strong className={tone(s.netProfit)}>{amount(s.netProfit, true)}</strong>{percent(s.netProfitPct)}</div>
      <div>Closed trades<strong>{s.totalTrades.toLocaleString()}</strong>{s.winningTrades} wins · {s.losingTrades} losses</div>
      <div>Win rate<strong>{percent(s.winRate)}</strong>Payoff {amount(s.payoffRatio)}</div>
      <div>Profit factor<strong>{amount(s.profitFactor)}</strong>Sharpe {amount(s.sharpeRatio)}</div>
      <div>Max drawdown<strong className="studio-loss">{amount(s.maxDrawdown)}</strong>
        {s.maxDrawdownTroughTime && jump
          ? <button type="button" className="studio-link" onClick={() => jump(s.maxDrawdownTroughTime)}>
              {percent(s.maxDrawdownPct)} on chart <ArrowUpRight size={14} />
            </button> : percent(s.maxDrawdownPct)}
      </div>
      <div>Average trade<strong className={tone(s.avgTrade)}>{amount(s.avgTrade, true)}</strong>{s.avgBarsInTrade.toFixed(1)} bars</div>
    </div>
    <EquityChart curve={bt.equityCurve} start={s.initialCapital} date={date} />
  </>;
}

function Summary({ summary }) {
  const metrics = [
    ['Net profit', 'netProfit'], ['Gross profit', 'grossProfit'], ['Gross loss', 'grossLoss'],
    ['Profit factor', 'profitFactor'], ['Closed trades', 'totalTrades', String], ['Win rate', 'winRate', percent],
    ['Average trade', 'avgTrade'], ['Average win', 'avgWin'], ['Average loss', 'avgLoss'],
    ['Largest win', 'largestWin'], ['Largest loss', 'largestLoss'],
    ['Max consecutive wins', 'maxConsecWins', String], ['Max consecutive losses', 'maxConsecLosses', String],
    ['Max drawdown', 'maxDrawdown'], ['Buy and hold return', 'buyAndHoldReturn'], ['Commission paid', 'totalCommission']
  ];
  return <div className="studio-table"><table>
    <thead><tr><th>Metric</th><th>All</th><th>Long</th><th>Short</th></tr></thead>
    <tbody>{metrics.map(([label, key, format = amount]) =>
      <tr key={key}><th scope="row">{label}</th>
        {[summary, summary.longStats, summary.shortStats].map((row, index) =>
          <td key={index}>{row[key] == null ? '—' : format(row[key])}</td>)}
      </tr>)}</tbody>
  </table></div>;
}

function TradeList({ trades, jump, date, digits }) {
  const [page, setPage] = useState(0);
  if (!trades.length) return <p>No simulated trades in this period.</p>;
  const limit = 50;
  const total = Math.ceil(trades.length / limit);
  const end = trades.length - Math.min(total - 1, page) * limit;
  return <>
    {total > 1 && <div className="studio-paging">
      <button disabled={page <= 0} onClick={() => setPage(page - 1)} aria-label="Previous trades"><ChevronLeft size={16} /></button>
      {Math.min(page + 1, total)} / {total}
      <button disabled={page >= total - 1} onClick={() => setPage(page + 1)} aria-label="Next trades"><ChevronRight size={16} /></button>
    </div>}
    <div className="studio-table"><table>
      <thead><tr>{['#', 'Side', 'Signal', 'Entry time', 'Exit time', 'Entry', 'Exit', 'Units', 'P&L', 'P&L %', 'Total P&L', 'Bars']
        .map((label) => <th key={label}>{label}</th>)}</tr></thead>
      <tbody>{trades.slice(Math.max(0, end - limit), end).reverse().map((trade) =>
        <tr key={trade.index}>
          <td>{trade.index}</td><td>{trade.side}</td><td>{trade.entryId} → {trade.exitId}</td>
          <td><button type="button" className="studio-link" title="View entry on chart"
            onClick={() => jump(trade.entryTime)}>{date(trade.entryTime)}<ArrowUpRight size={14} /></button></td>
          <td>{date(trade.exitTime)}</td><td>{trade.entryPrice.toFixed(digits)}</td><td>{trade.exitPrice.toFixed(digits)}</td>
          <td>{trade.qty}</td><td className={tone(trade.pnl)}>{amount(trade.pnl, true)}</td>
          <td className={tone(trade.pnlPct)}>{percent(trade.pnlPct)}</td><td>{amount(trade.cumPnl, true)}</td><td>{trade.bars}</td>
        </tr>)}</tbody>
    </table></div>
  </>;
}

function StrategyReport({ script, state, frame, jump, zone, digits, currency }) {
  const [section, setSection] = useState('Overview');
  const date = useMemo(() => {
    const formatter = dateFormat(zone);
    return (sec) => formatter.format(new Date(sec * 1000));
  }, [zone]);
  const result = state.result;
  const bt = result.backtest;
  const settings = [
    ['Strategy', result.meta.title || script.name], ['Timeframe', frame], ['Tested bars', bt.barsCount.toLocaleString()],
    ['Warm-up bars', (result.barsProcessed - bt.barsCount).toLocaleString()],
    ['Execution time', result.elapsedMs + ' ms'], ['Starting capital', amount(bt.summary.initialCapital) + ' ' + currency],
    ['Order size', state.orderQty + ' units'], ['Commission', state.commissionPct + '%'],
    ['Slippage per unit', result.meta.slippage ?? state.slippage],
    ...(result.settings || []),
    ...result.inputs.map((spec) => [spec.title, String(inputValue(script, spec))])
  ];
  return <div className="studio-report">
    <nav aria-label="Strategy results">
      {['Overview', 'Summary', 'Trades', 'Settings'].map((label) =>
        <button type="button" key={label} aria-pressed={section === label} onClick={() => setSection(label)}>{label}</button>)}
    </nav>
    <p className="studio-stamp">
      {bt.barsCount.toLocaleString()} tested bars · {frame} · {currency}
      {bt.firstTime && bt.lastTime ? ' · ' + date(bt.firstTime) + ' – ' + date(bt.lastTime) + ' (' + zone + ')' : ''}
    </p>
    <Diagnostics result={result} />
    {section === 'Overview' && <Overview bt={bt} jump={jump} date={date} />}
    {section === 'Summary' && <Summary summary={bt.summary} />}
    {section === 'Trades' && <TradeList trades={bt.trades} jump={jump} date={date} digits={digits} />}
    {section === 'Settings' && <dl>{settings.map(([name, value], i) =>
      <div key={i}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>}
  </div>;
}

function Tester({ script, dirty, save, edit, result, state, update, run, cancel, chartFirst, chartLast, chartCount,
  builtIn = false, supported = true, ...reportProps }) {
  const report = state.result;
  const custom = state.range === 'custom';
  const chartOnly = !builtIn && state.scope === 'chart';
  const invalidDates = custom && (!state.customFrom || !state.customTo || state.customFrom > state.customTo);
  const numericInputs = [
    ['initialCapital', 'Starting capital (' + reportProps.currency + ')', 0.01],
    ['orderQty', 'Order size (units)', 0.01],
    ['commissionPct', 'Commission (%)', 0, 100],
    ['slippage', 'Slippage per unit', 0]
  ];
  const indicator = result?.ok && result.meta.kind !== 'strategy';
  const blocked = state.running || !supported || dirty || indicator || invalidDates || (chartOnly && !chartCount);
  const error = report?.error || result?.error;
  const hasReport = builtIn ? report?.backtest?.barsCount > 0 : report?.backtest?.summary?.totalTrades > 0;
  function emptyMessage() {
    if (state.running) return ['Running simulation…', 'Loading bars and evaluating your strategy.'];
    if (dirty) return ['You have unsaved changes', 'Save your current draft before testing it.'];
    if (!supported) return ['Select XAUUSD', 'This strategy uses broker history for MT5 XAUUSD.'];
    if (error) return [builtIn ? 'Backtest unavailable' : 'Check your script', error];
    if (indicator) return ['Choose a strategy', 'Indicators plot values. Select a strategy script to simulate trades.'];
    if (invalidDates) return ['Check the dates', 'Choose a start date on or before the end date.'];
    if (chartOnly && !chartCount) return ['Waiting for bars', 'Open a chart with history or try stored bars.'];
    if (!report) return ['Ready to test', 'Choose a period and run a backtest to see performance, equity and individual trades.'];
    if (!report.backtest?.barsCount) return ['No bars available', 'Try a different period, timeframe or symbol.'];
    if (report.backtest.summary.openProfit) {
      return ['No closed trades', 'The open position has an unrealized result of ' + amount(report.backtest.summary.openProfit, true) + ' ' + reportProps.currency + '.'];
    }
    return ['No closed trades', 'Try a longer period or adjust the strategy inputs in the editor.'];
  }
  const [title, detail] = emptyMessage();
  return <div className="studio-tester">
    <form onSubmit={(event) => { event.preventDefault(); if (!blocked) run(script.id, builtIn); }}>
      <fieldset disabled={state.running}>
        <legend>Backtest setup</legend>
        {builtIn ? <div className="studio-history-source">
          <strong>MT5 broker history</strong>
          <span>{script.history}</span>
        </div> : <label>Price history
          <select value={state.scope} onChange={(e) => update({ scope: e.target.value })}>
            <option value="all">Latest {MAX_BARS.toLocaleString('en-US')} stored bars</option>
            <option value="chart">Chart bars ({chartCount.toLocaleString()})</option>
          </select>
        </label>}
        <label>Trading period
          <select value={state.range} onChange={(event) => {
            const range = event.target.value;
            const patch = { range };
            if (range === 'custom') {
              if (!state.customFrom) patch.customFrom = isoDate(state.firstTime ?? chartFirst);
              if (!state.customTo) patch.customTo = isoDate(state.lastTime ?? chartLast);
            }
            update(patch);
          }}>
            <option value="all">Full period</option><option value="1d">Last 24 hours</option>
            <option value="7d">Last 7 days</option><option value="30d">Last 30 days</option>
            <option value="90d">Last 90 days</option><option value="365d">Last 1 year</option>
            <option value="custom">Custom dates</option>
          </select>
        </label>
        {custom && <>
          <label>From (UTC)<input type="date" value={state.customFrom || ''} required
            onChange={(e) => update({ customFrom: e.target.value })} /></label>
          <label>To (UTC)<input type="date" value={state.customTo || ''} required min={state.customFrom || undefined}
            onChange={(e) => update({ customTo: e.target.value })} /></label>
        </>}
        <div className="studio-numbers">
          {numericInputs.map(([key, label, min, max]) => {
            const scriptDefault = !builtIn && key === 'slippage';
            return <label key={key}>{label}
              <input type="number" min={min} max={max} step="any" required={!scriptDefault}
                placeholder={scriptDefault ? 'Script default' : undefined} defaultValue={state[key] ?? ''}
                onChange={(e) => {
                  if (e.target.validity.valid) update({ [key]: e.target.value === '' ? null : e.target.valueAsNumber });
                }}
                onBlur={(e) => { if (!e.target.validity.valid) e.target.value = state[key] ?? ''; }} />
            </label>;
          })}
        </div>
      </fieldset>
      <div className="studio-run">
        {state.running
          ? <button key="cancel" type="button" onClick={cancel}>Cancel backtest</button>
          : <button key="run" type="submit" className="studio-primary" disabled={blocked}>
              <Play size={16} />Run backtest
            </button>}
        <p>Simulated trades only. Results use {reportProps.currency} and exclude broker currency conversion.</p>
      </div>
    </form>
    {!state.running && !dirty && !invalidDates && hasReport
      ? <StrategyReport script={script} state={state} {...reportProps} />
      : <div className="studio-empty" role="status">
          <Activity size={28} /><h3>{title}</h3><p>{detail}</p>
          {dirty && <button type="button" className="studio-primary" onClick={() => save(false)}>Save changes</button>}
          {!builtIn && !state.running && (dirty || error || indicator || report) && <button type="button" onClick={edit}>Open editor</button>}
          {!dirty && !error && <Diagnostics result={report} />}
        </div>}
  </div>;
}

export default function BottomDock({
  open, tab, onTabChange, pineScripts, activeScriptId, onSelectScript, onSaveScript, onCreateScript, onApplyTemplate,
  onToggleScriptEnabled, onDeleteScript, onUpdateScriptInputs, activeResult, backtestState, chartFirstTime, chartLastTime,
  chartBarsCount = 0, onUpdateBacktestConfig, onRunBacktestAll, onCancelBacktest, onJumpToTime, frame, zone = 'UTC', priceDigits = 2,
  quoteCurrency = 'USD', nativeStrategyId, onSelectGoldStrategy, goldAvailable
}) {
  // Drafts belong to scripts, not their timestamps. Input edits, chart
  // visibility changes and switching pages leave unsaved work in place.
  const [drafts, setDrafts] = useState(() => new Map());
  useEffect(() => {
    setDrafts((old) => {
      if (!old.size) return old;
      const remaining = new Map(old);
      for (const id of old.keys()) if (!pineScripts.some((s) => s.id === id)) remaining.delete(id);
      return remaining.size === old.size ? old : remaining;
    });
  }, [pineScripts]);
  if (!open) return null;

  const script = pineScripts.find((s) => s.id === activeScriptId) || pineScripts[0];
  const draft = drafts.get(script?.id);
  const native = goldStrategy(nativeStrategyId);
  const selectedStrategy = native || script;
  function change(patch) {
    setDrafts((old) => {
      const next = new Map(old);
      const saved = { name: script.name, code: script.code };
      const edited = { ...(old.get(script.id) || saved), ...patch };
      if (edited.name === saved.name && edited.code === saved.code) next.delete(script.id);
      else next.set(script.id, edited);
      return next;
    });
  }
  function save(apply) {
    if (!draft && (!apply || script.enabled)) return;
    const { code, name } = draft || script;
    onSaveScript(script.id, { name: name.trim() || 'Untitled script', code, ...(apply ? { enabled: true } : {}) });
    setDrafts((old) => {
      const next = new Map(old);
      next.delete(script.id);
      return next;
    });
  }

  return <section className="studio-shell" aria-label="Pine editor and strategy tester">
    <div className="studio-bar">
      <nav aria-label="Studio tools">
        <button type="button" aria-pressed={tab === 'pine'} onClick={() => onTabChange('pine')}>
          <Code2 size={17} />Pine editor
        </button>
        <button type="button" aria-pressed={tab === 'tester'} onClick={() => onTabChange('tester')}>
          <Activity size={17} />Strategy tester
        </button>
      </nav>
      {tab === 'tester' ? <select aria-label="Backtest strategy"
        value={native?.id ?? 'pine:' + script?.id} disabled={backtestState.running}
        onChange={(event) => event.target.value.startsWith('pine:')
          ? onSelectScript(event.target.value.slice(5)) : onSelectGoldStrategy(event.target.value)}>
        <optgroup label="Built-in strategies">
          {GOLD_STRATEGIES.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </optgroup>
        {!!pineScripts.length && <optgroup label="My Pine scripts">
          {pineScripts.map(item => <option key={item.id} value={'pine:' + item.id}>{item.name}{drafts.has(item.id) ? ' •' : ''}</option>)}
        </optgroup>}
      </select> : script && <select aria-label="Active Pine script" value={script.id} disabled={backtestState.running}
        onChange={(e) => onSelectScript(e.target.value)}>
        {pineScripts.map((item) => <option key={item.id} value={item.id}>{item.name}{drafts.has(item.id) ? ' •' : ''}</option>)}
      </select>}
      <select aria-label="Open template" value="" disabled={backtestState.running} onChange={(e) => {
        const template = PINE_TEMPLATES.find((item) => item.id === e.target.value);
        if (template) onApplyTemplate(template);
      }}>
        <option value="" disabled>Templates</option>
        {PINE_TEMPLATES.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}
      </select>
      <button type="button" disabled={backtestState.running} onClick={onCreateScript}>
        <FilePlus2 size={16} />New script
      </button>
    </div>
    {!selectedStrategy
      ? <div className="studio-empty"><Code2 size={28} /><h3>Start a script</h3><p>Create a new script or choose a template above.</p></div>
      : tab === 'pine'
        ? <Editor key={script.id} script={script} draft={draft} change={change} save={save} result={activeResult}
            toggle={onToggleScriptEnabled} remove={onDeleteScript} updateInputs={onUpdateScriptInputs} />
        : <Tester key={selectedStrategy.id} script={selectedStrategy} dirty={!native && !!draft}
            save={save} edit={() => onTabChange('pine')} result={native ? null : activeResult}
            builtIn={Boolean(native)} supported={!native || goldAvailable}
            state={backtestState} update={onUpdateBacktestConfig} run={onRunBacktestAll} cancel={onCancelBacktest} chartFirst={chartFirstTime}
            chartLast={chartLastTime} chartCount={chartBarsCount} frame={native ? (native.champion === 'multi' ? 'M1/M5 + H1/H4/D1' : native.champion === 'm5' ? 'M5 + H1/H4/D1' : '1m') : frame} jump={onJumpToTime} zone={zone}
            digits={priceDigits} currency={native ? 'USD' : quoteCurrency} />}
  </section>;
}
