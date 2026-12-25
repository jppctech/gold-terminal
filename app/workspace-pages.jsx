'use client';

import { memo, useMemo } from 'react';
import { Bell, ChartCandlestick, Check, Code2, Database, Download, Keyboard, ListFilter, Moon, Palette, PencilRuler, Search, Settings2, Sun, Trash2, Trophy, Upload, Wallet } from 'lucide-react';
import { sections, sectionPath, quoteIsFresh } from '../lib/navigation.mjs';
import { timeZones } from '../lib/market-workspace.mjs';
import { SymbolSearch, Watchlist } from './market-workspace';

const icons = { chart: ChartCandlestick, markets: ListFilter, trade: Wallet, prop: Trophy, alerts: Bell, studio: Code2, settings: Settings2 };

export function Navigation({ page, go, theme, setTheme, isMT5, connected, fresh, replay, armed, propArmed, onStatus }) {
  const status = !connected ? 'Offline' : fresh ? 'Live' : 'Last quote';
  return <header className="site-head">
    <a className="wordmark" href="/" onClick={(event) => { event.preventDefault(); go('chart'); }}>
      <img src="/tickspire.svg" width="34" height="34" alt="" />Tickspire
    </a>
    <nav aria-label="Workspace">
      {Object.entries(sections).map(([id, title]) => {
        if (!isMT5 && ['trade', 'markets'].includes(id)) return null;
        const Icon = icons[id];
        return <a key={id} href={sectionPath(id)} aria-current={page === id ? 'page' : undefined}
          onClick={(e) => { if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) { e.preventDefault(); go(id); } }}>
          <Icon size={18} /><span>{id === 'trade' ? <><span className="wide-label">Demo </span><span className="trade-label">trading</span></> : id === 'prop' ? <>Prop<span className="wide-label"> Firm</span></> : title}</span>
          {id === 'trade' && armed && <i title="Demo trading armed" />}
          {id === 'prop' && propArmed && <i title="Prop Firm auto-trading armed" />}
        </a>;
      })}
    </nav>
    <div className="head-tail">
      {replay && <button className="text-link" onClick={() => go('chart')}>Replay</button>}
      <button className="feed-button" onClick={onStatus} title="Connection and storage">
        <i className={fresh && connected ? 'positive' : ''} />{isMT5 ? 'MT5' : 'Gold API'}<span>{status}</span>
      </button>
      <button className="icon-action" aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'} onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>
        {theme === 'light' ? <Moon size={19} /> : <Sun size={19} />}
      </button>
    </div>
  </header>;
}

export const ZonePicker = memo(function ZonePicker({ zone, setZone }) {
  const zones = useMemo(() => [...new Set([...timeZones, ...(Intl.supportedValuesOf?.('timeZone') || []), zone])], [zone]);
  return <select aria-label="Chart timezone" value={zone} onChange={(e) => setZone(e.target.value)}>
    {zones.map((value) => <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>)}
  </select>;
});

export function PageTitle({ title, description, children }) {
  return <div className="page-title"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{children}</div>;
}

export function MarketsPage({ watch, pin, pinned, onChoose }) {
  return <>
    <PageTitle title="Markets" description="Open a symbol on the chart or star it to save it to the selected watchlist." />
    <div className="market-columns">
      <SymbolSearch inline onChoose={onChoose} onPin={pin} pinned={pinned} />
      <section className="sheet lists-sheet"><h2>Watchlists</h2><Watchlist {...watch} onChoose={onChoose} /></section>
    </div>
  </>;
}

export function AlertsPage({ symbol, digits, currency, isMT5, onSearch, alertPrice, direction, setDirection, setAlertPrice, alertInputRef, onCreate, scopes, onChange, quotes, primary, now, replay, zone }) {
  const rows = Object.entries(scopes).flatMap(([scope, items]) => items.map((item) => ({ ...item, scope })));
  const active = rows.filter((row) => !row.fired).length;
  return <>
    <PageTitle title="Price alerts" description={replay ? 'Monitoring is paused during replay.' : 'Alerts trigger once on fresh quotes while Tickspire is open. You can switch charts.'} />
    <div className="alert-columns">
      <form className="sheet form-stack" onSubmit={(e) => { e.preventDefault(); if (Number(alertPrice) > 0) onCreate(); }}>
        <h2>New alert</h2>
        <button type="button" className="action symbol-pick" onClick={onSearch} disabled={!isMT5}><Search size={17} />{symbol}</button>
        <label>Condition<select value={direction} onChange={(e) => setDirection(e.target.value)}><option value="above">At or above</option><option value="below">At or below</option></select></label>
        <label>Price ({currency})<input ref={alertInputRef} required min={10 ** -digits} step={10 ** -digits} type="number" placeholder={(0).toFixed(digits)} value={alertPrice} onChange={(e) => setAlertPrice(e.target.value)} /></label>
        <button className="action solid" disabled={!(Number(alertPrice) > 0) || replay}><Bell size={17} />Create alert</button>
      </form>
      <section className="sheet alerts-sheet">
        <h2>Your alerts <small>{active} active</small></h2>
        {!rows.length && <div className="page-empty"><Bell size={28} /><strong>No alerts yet</strong><span>Choose a price level to start monitoring.</span></div>}
        {rows.map((item) => {
          const q = quotes[item.scope];
          const name = item.symbol || q?.symbol || (item.scope === 'primary' ? primary : 'Saved symbol');
          const state = item.fired ? 'Triggered' : replay ? 'Paused' : quoteIsFresh(q, now, isMT5 ? 15 : 90) ? 'Monitoring' : 'Waiting for a quote';
          return <div className="alert-entry" key={item.id}>
            <div><strong>{name}</strong><span>At or {item.direction} {item.price.toFixed(item.digits ?? 2)}</span></div>
            <div><b>{state}</b>{!!item.fired && <span>{new Date(item.fired * 1000).toLocaleString('en-GB', { timeZone: zone })}</span>}</div>
            {item.fired ? <button className="text-link" disabled={!!replay} onClick={() => onChange(item, true)}>Rearm</button> : null}
            <button className="icon-action" aria-label={'Delete alert for ' + name} onClick={() => onChange(item, false)}><Trash2 size={17} /></button>
          </div>;
        })}
      </section>
    </div>
  </>;
}

export function Setting({ title, detail, value, set, children }) {
  return <label className="pref-row">
    <span><b>{title}</b>{detail && <small>{detail}</small>}</span>
    {children ?? <input type="checkbox" role="switch" checked={value} onChange={(e) => set(e.target.checked)} />}
  </label>;
}

const categories = [
  ['appearance', 'Appearance', Palette], ['chart', 'Chart & scale', ChartCandlestick], ['drawing', 'Drawing tools', PencilRuler],
  ['connection', 'Connection & data', Database], ['backup', 'Import & export', Download], ['shortcuts', 'Keyboard shortcuts', Keyboard]
];
export function SettingsPage({ category, select, saveState, prefs, data, shortcuts, onExport, onImport, symbol }) {
  const { theme, setTheme, zone, setZone, magnet, setMagnet, isMT5 } = prefs;
  const toggle = (name, title, detail) => <Setting key={name} title={title} detail={detail} value={prefs[name]} set={prefs['set' + name[0].toUpperCase() + name.slice(1)]} />;
  return <>
    <PageTitle title="Settings" description="Changes apply immediately.">
      <span role="status" className={'sync-state' + (saveState === 'Saved' ? '' : ' pending')}>{saveState === 'Saved' && <Check size={16} />}{saveState}</span>
    </PageTitle>
    <div className="preferences">
      <nav aria-label="Settings categories">{categories.map(([id, title, Icon]) =>
        <button type="button" key={id} aria-pressed={category === id} onClick={() => select(id)}><Icon size={18} />{title}</button>)}</nav>
      <section key={category} className="sheet preferences-sheet">
        <h2>{categories.find(([id]) => id === category)?.[1]}</h2>
        {category === 'appearance' && <>
          <div className="pref-row"><b>Theme</b><div className="segmented">{['light', 'dark'].map((value) => <button key={value} aria-pressed={value === theme} onClick={() => setTheme(value)}>
            {value === 'light' ? <Sun size={17} /> : <Moon size={17} />}{value === 'light' ? 'Light' : 'Dark'}</button>)}</div></div>
          <Setting title="Time zone" detail="Used for chart labels, alerts and replay."><ZonePicker zone={zone} setZone={setZone} /></Setting>
          {toggle('grid', 'Chart grid')}
          {toggle('reduceMotion', 'Reduce motion', 'Skip page and dialog animations. System preferences always apply.')}
        </>}
        {category === 'chart' && <>
          {toggle('logScale', 'Logarithmic scale', 'Equal vertical distances represent equal percentage changes.')}
          {toggle('invertScale', 'Invert price scale', 'Show higher prices at the bottom.')}
          {toggle('showIndicators', 'Show indicators')}
          {isMT5 && toggle('panel', 'Show watchlist on the chart', 'The list opens on demand on small screens.')}
          <p className="page-note">Each chart remembers its horizontal and vertical zoom for each symbol and timeframe. Use Reset view on the chart to start over.</p>
        </>}
        {category === 'drawing' && <>
          <Setting title="Snap to candle prices" detail="Align points to the nearest open, high, low or close."><select value={magnet} onChange={(e) => setMagnet(e.target.value)}><option value="off">Off</option><option value="weak">Weak</option><option value="strong">Strong</option></select></Setting>
          {toggle('drawToolsOpen', 'Show drawing toolbar')}
          {toggle('showDrawings', 'Show drawings')}
          {toggle('showFavBar', 'Show favorite tools', 'Star a tool in the drawing menu to pin it.')}
          {toggle('stayInDrawingMode', 'Keep drawing after placing a shape')}
          {toggle('lockAllDrawings', 'Lock drawings')}
          {!isMT5 && toggle('tvShortcutsOnly', 'Require modifier keys for drawing shortcuts')}
        </>}
        {category === 'connection' && data}
        {category === 'backup' && <>
          <p className="page-note">Save your charts, watchlists, alerts, drawings, scripts and preferences in a JSON file. Trading permissions, presets, browser zoom history and broker data stay separate.</p>
          <div className="backup-actions"><button className="action solid" onClick={onExport}><Download size={17} />Export workspace</button>
          <button className="action" onClick={onImport}><Upload size={17} />Import workspace</button></div>
          <p className="page-note">Older chart files apply to the selected symbol, {symbol}. You can review the import before replacing saved settings.</p>
        </>}
        {category === 'shortcuts' && shortcuts}
      </section>
    </div>
  </>;
}
