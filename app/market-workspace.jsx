'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Columns2, Grid2X2, LayoutTemplate, Plus, Rows2, Search, Star, Trash2, X } from 'lucide-react';
import { useWorkspaceSave } from './use-workspace-save';
import MarketChart from './chart';
import { quoteIsFresh } from '../lib/navigation.mjs';
import { applyLiveQuote } from '../lib/workspace.mjs';
import { changeLayout, dailyChange, layouts, panelCount, readMarketWorkspace, updatePane } from '../lib/market-workspace.mjs';

const deskKey = 'mt5-desk';
const storageKey = 'aurum.market-workspace.v1';
const groups = ['Stocks', 'Indices', 'Crypto', 'ETFs', 'Forex', 'Commodities', 'Other'];
const layoutIcons = { single: LayoutTemplate, columns: Columns2, rows: Rows2, grid: Grid2X2 };
const requestJson = (url, options) => fetch(url, { cache: 'no-store', ...options }).then(async (response) => {
  const body = await response.json();
  if (!response.ok) throw Error(body.error || 'Tickspire request failed');
  return body;
});

export function useMarketWorkspace() {
  const [desk, setDesk] = useState(() => readMarketWorkspace());
  const [readState, setReadState] = useState('Loading');
  useEffect(() => {
    const request = new AbortController();
    let retry;
    const hydrate = async () => {
      let data;
      try { data = JSON.parse(localStorage.getItem(storageKey)); } catch {}
      if (!data) {
        try {
          data = (await requestJson(`/api/workspace?key=${deskKey}`, { signal: request.signal })).data;
        } catch {
          if (!request.signal.aborted) {
            setReadState('Retrying watchlists');
            retry = setTimeout(hydrate, 3000);
          }
          return;
        }
      }
      if (request.signal.aborted) return;
      setDesk(readMarketWorkspace(data));
      setReadState('');
    };
    hydrate();
    return () => { clearTimeout(retry); request.abort(); };
  }, []);
  const save = useWorkspaceSave(readState ? null : deskKey, storageKey, desk);
  return [desk, setDesk, readState || save, !readState];
}

export function useQuoteBatch(ids, background = []) {
  const [quotes, setQuotes] = useState({});
  const requested = [...new Set(ids.filter(Boolean))];
  const main = requested.slice(0, requested.length > 32 || background.length ? 28 : 32).sort();
  const key = main.join(',');
  const extras = [...new Set([...requested, ...background])].filter((id) => id && !main.includes(id)).sort().join(',');
  const offset = useRef(0);
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const priority = key.split(',');
    const other = extras ? extras.split(',') : [];
    let timer;
    const poll = async () => {
      try {
        const cursor = other.length ? offset.current % other.length : 0;
        const backgroundBatch = other.slice(cursor, cursor + (32 - priority.length));
        offset.current += backgroundBatch.length;
        const response = await requestJson(`/api/quotes?ids=${[...priority, ...backgroundBatch].join(',')}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setQuotes((old) => {
          const changes = response.quotes.filter(({ id, quote, cached, error }) => quote ? (old[id]?.time_msc !== quote.time_msc ||
            old[id]?.cached !== cached || old[id]?.error !== error ||
            old[id]?.previousClose !== quote.previousClose || old[id]?.price !== quote.price ||
            old[id]?.bid !== quote.bid || old[id]?.ask !== quote.ask) : old[id] && !old[id].cached);
          if (!changes.length) return old;
          const merged = { ...old };
          for (const { id, quote, symbol, cached, error } of changes) merged[id] = { ...(quote || old[id]), symbol, cached: cached || !quote, error };
          const keys = Object.keys(merged);
          for (const id of keys.slice(0, Math.max(0, keys.length - 500))) delete merged[id];
          return merged;
        });
      } catch {
        if (controller.signal.aborted) return;
        setQuotes((old) => {
          const affected = priority.filter((id) => old[id] && !old[id].cached);
          if (!affected.length) return old;
          const next = { ...old };
          for (const id of affected) next[id] = { ...old[id], cached: true, error: 'Waiting for MT5 to reconnect.' };
          return next;
        });
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, 900);
    };
    poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [key, extras]);
  return quotes;
}

export function WorkspaceDialog({ title, onClose, children, wide = false }) {
  const element = useRef(null);
  useEffect(() => {
    const dialog = element.current;
    const trigger = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);
  return (
    <dialog ref={element} className={`aurum-dialog${wide ? ' wide' : ''}`} aria-label={title}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="aurum-dialog-inner">
        <header className="aurum-dialog-head"><h2>{title}</h2><button type="button" aria-label={`Close ${title}`} onClick={onClose}><X size={22} /></button></header>
        {children}
      </div>
    </dialog>
  );
}

export function SymbolSearch({ initial = '', onClose, onChoose, onPin, pinned, pinOnly, inline = false }) {
  const [attempt, retry] = useState(0);
  const [query, setQuery] = useState(initial);
  const [group, setGroup] = useState('');
  const [rows, setRows] = useState([]);
  const [active, setActive] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const input = useRef(null);
  useEffect(() => {
    const control = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await requestJson(`/api/symbols?${new URLSearchParams({ q: query, group })}`, { signal: control.signal });
        if (!control.signal.aborted) { setRows(result.symbols); setActive(0); setError(''); }
      } catch (failure) {
        if (!control.signal.aborted) { setRows([]); setError(failure.message); }
      } finally {
        if (!control.signal.aborted) setLoading(false);
      }
    }, 100);
    return () => { control.abort(); clearTimeout(timer); };
  }, [query, group, attempt]);
  useEffect(() => {
    input.current?.focus();
    input.current?.setSelectionRange(initial.length, initial.length);
  }, [initial]);
  const select = (item) => { if (!item) return; if (pinOnly) onPin(item, true); else onChoose(item); onClose?.(); };
  const content = (<>
      <label className="aurum-search"><Search size={21} /><input ref={input} aria-label="Search broker instruments" autoFocus
        placeholder="Search symbol or name" autoComplete="off" value={query}
        onChange={(event) => { setLoading(true); setQuery(event.target.value); }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') { event.preventDefault(); if (!loading) select(rows[active]); }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const next = Math.max(0, Math.min(rows.length - 1, active + (event.key === 'ArrowDown' ? 1 : -1)));
            setActive(next);
            document.getElementById(`aurum-search-row-${next}`)?.scrollIntoView({ block: 'nearest' });
          }
        }} /></label>
      <div className="aurum-filters" aria-label="Asset class">
        {['', ...groups].map((item) => <button type="button" key={item} aria-pressed={group === item}
          onClick={() => { if (item !== group) setLoading(true); setGroup(item); }}>{item || 'All'}</button>)}
      </div>
      <div className="aurum-results" aria-busy={loading}>
        {error && <p className="aurum-message" role="status">{error} <button className="action" onClick={() => { setLoading(true); setError(''); retry((n) => n + 1); }}>Retry</button></p>}
        {!error && loading && <p className="aurum-message" role="status">Searching MT5…</p>}
        {!error && !loading && !rows.length && <p className="aurum-message" role="status">{group === 'Crypto' && !query ? 'This MT5 broker lists no crypto pairs.' : 'No matches in this broker catalog. Try a different name or category.'}</p>}
        {!loading && rows.map((item, index) => (
          <div className={'aurum-result' + (index === active ? ' selected' : '')} id={`aurum-search-row-${index}`} key={item.id}>
            <button type="button" className="aurum-symbol-result" onClick={() => select(item)}>
              <b>{item.symbol}</b><span>{item.description || item.path}</span><small>{item.group}</small>
            </button>
            {!pinOnly && <button type="button" className="aurum-icon" aria-label={`Favorite ${item.symbol}`} aria-pressed={pinned.has(item.id)}
              onClick={() => onPin(item)}><Star size={19} fill={pinned.has(item.id) ? 'currentColor' : 'none'} /></button>}
          </div>
        ))}
      </div>
    </>
  );
  return inline ? <section className="market-browser" aria-label="Broker symbols">{content}</section> :
    <WorkspaceDialog title={pinOnly ? 'Add to watchlist' : 'Symbol search'} onClose={onClose} wide>{content}</WorkspaceDialog>;
}

export function LayoutDialog({ desk, setDesk, onClose }) {
  return (
    <WorkspaceDialog title="Chart layout" onClose={onClose}>
      <div className="aurum-layout-options">
        {Object.entries(layouts).map(([layout, title]) => {
          const Icon = layoutIcons[layout];
          return <button type="button" key={layout} aria-pressed={layout === desk.layout}
            onClick={() => { setDesk((current) => changeLayout(current, layout)); onClose(); }}><Icon size={25} />{title}</button>;
        })}
      </div>
      <div className="aurum-switches">
        {Object.entries({ symbol: 'Link symbols', frame: 'Link timeframes', crosshair: 'Link crosshairs' }).map(([key, title]) => (
          <label key={key}><input type="checkbox" checked={desk.sync[key]} onChange={(event) => {
            const checked = event.target.checked;
            setDesk((current) => {
              const next = { ...current, sync: { ...current.sync, [key]: checked } };
              if (!checked || key === 'crosshair') return next;
              const field = key === 'symbol' ? 'instrument' : 'frame';
              return updatePane(next, field, current.panes[current.active][field]);
            });
          }} />{title}</label>
        ))}
      </div>
    </WorkspaceDialog>
  );
}

export function pinInstrument(desk, item, force = false) {
  const lists = desk.lists.map((list) => {
    if (list.id !== desk.activeList) return list;
    const present = list.groups.some((group) => group.items.some((symbol) => symbol.id === item.id));
    if (force && present) return list;
    if (present) return { ...list, groups: list.groups.map((group) => ({ ...group, items: group.items.filter((symbol) => symbol.id !== item.id) })) };
    if (!list.groups.length) return { ...list, groups: [{ id: crypto.randomUUID(), name: 'Symbols', items: [item] }] };
    const destination = list.groups.find((group) => group.items.length < 250);
    return { ...list, groups: list.groups.map((group) => group === destination ? { ...group, items: [...group.items, item] } : group) };
  });
  return { ...desk, lists };
}

export function Watchlist({ desk, setDesk, quotes, onVisible, onChoose, onSearch, selectedId, now, compact = false, onManage }) {
  const [page, setPage] = useState(0);
  const [editor, setEditor] = useState('');
  const [name, setName] = useState('');
  const drag = useRef(null);
  const list = desk.lists.find((item) => item.id === desk.activeList) || desk.lists[0];
  const sorted = useMemo(() => list.groups.flatMap((group) => {
    const rows = [...group.items];
    if (desk.sort === 'symbol') rows.sort((a, b) => a.symbol.localeCompare(b.symbol));
    if (desk.sort === 'price' || desk.sort === 'change') {
      const value = (item) => (desk.sort === 'price' ? quotes[item.id]?.price : dailyChange(quotes[item.id])) ?? -Infinity;
      rows.sort((a, b) => value(b) - value(a) || a.symbol.localeCompare(b.symbol));
    }
    return [{ group, header: true }, ...rows.map((item) => ({ group, item }))];
  }), [list, desk.sort, quotes]);
  const lastPage = Math.max(0, Math.ceil(sorted.length / 24) - 1);
  const visible = sorted.slice(Math.min(page, lastPage) * 24, Math.min(page, lastPage) * 24 + 24);
  const key = visible.flatMap(({ item }) => item ? [item.id] : []).join(',');
  useEffect(() => { onVisible(key ? key.split(',') : []); }, [key, onVisible]);
  useEffect(() => () => onVisible([]), [onVisible]);
  const editList = (change) => setDesk((current) => ({ ...current, lists: current.lists.map((item) => item.id === list.id ? change(item) : item) }));
  const editGroup = (id, change) => editList((current) => ({ ...current, groups: current.groups.map((group) => group.id === id ? change(group) : group) }));
  const startEdit = (action, value = '') => { setEditor(action); setName(value); };

  function nameAction(event) {
    event.preventDefault();
    const label = name.trim().slice(0, 60);
    if (!label) return;
    if (editor === 'new-list') {
      const id = crypto.randomUUID();
      setDesk((current) => ({ ...current, activeList: id, lists: [...current.lists, { id, name: label, groups: [{ id: crypto.randomUUID(), name: 'Symbols', items: [] }] }] }));
      setPage(0);
    } else if (editor === 'rename-list') editList((current) => ({ ...current, name: label }));
    else if (editor === 'new-group') editList((current) => ({ ...current, groups: [...current.groups, { id: crypto.randomUUID(), name: label, items: [] }] }));
    else editGroup(editor, (group) => ({ ...group, name: label }));
    setEditor('');
  }

  function move(item, source, target, before) {
    if (!item || item.id === before) return;
    if (source !== target && list.groups.find((group) => group.id === target)?.items.length >= 250) return;
    editList((current) => ({ ...current, groups: current.groups.map((group) => {
      const items = group.id === source || group.id === target ? group.items.filter((symbol) => symbol.id !== item.id) : group.items;
      if (group.id !== target) return { ...group, items };
      const index = before ? items.findIndex((symbol) => symbol.id === before) : -1;
      return { ...group, items: index < 0 ? [...items, item] : [...items.slice(0, index), item, ...items.slice(index)] };
    }) }));
  }

  function drop(event, group, before) {
    if (!drag.current || desk.sort !== 'manual') return;
    event.preventDefault();
    move(drag.current.item, drag.current.group, group, before);
    drag.current = null;
  }

  return (
    <section className="aurum-watchlist" aria-label="Watchlists">
      <div className="aurum-watch-actions">
        <select aria-label="Watchlist" value={list.id} onChange={(e) => {
          const activeList = e.target.value; setDesk((current) => ({ ...current, activeList })); setPage(0); setEditor('');
        }}>{desk.lists.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
        <button type="button" className="aurum-icon" aria-label="Add symbol to watchlist" title="Add symbol" onClick={onSearch}><Plus size={21} /></button>
      </div>
      {!compact && <div className="aurum-watch-tools">
        <button type="button" disabled={desk.lists.length >= 30} onClick={() => startEdit('new-list')}>New list</button>
        <button type="button" onClick={() => startEdit('rename-list', list.name)}>Rename</button>
        <button type="button" disabled={list.groups.length >= 25} onClick={() => startEdit('new-group')}>Add group</button>
        {desk.lists.length > 1 && <button type="button" className="aurum-icon" aria-label="Delete watchlist" onClick={() => setEditor('delete-list')}><Trash2 size={15} /></button>}
      </div>}
      {editor === 'delete-list' ? <div className="aurum-watch-tools"><span>Delete {list.name}?</span><button type="button" onClick={() => {
        setDesk((current) => { const lists = current.lists.filter((item) => item.id !== list.id); return { ...current, lists, activeList: lists[0].id }; });
        setEditor(''); setPage(0);
      }}>Delete</button><button type="button" onClick={() => setEditor('')}>Cancel</button></div> : editor &&
        <form className="aurum-watch-actions" onSubmit={nameAction}><input aria-label="Name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit">Save</button><button type="button" aria-label="Cancel editing" onClick={() => setEditor('')}><X size={16} /></button></form>}
      {!list.groups.some((group) => group.items.length) && <div className="watch-empty">
        <Star size={25} /><strong>Start your watchlist</strong>
        <span>{compact ? 'Save symbols here for quick access.' : 'Select a star in Markets to add a symbol.'}</span>
        {compact && <button type="button" className="action" onClick={onSearch}>Add a symbol</button>}
      </div>}
      {list.groups.some((group) => group.items.length) && <div className="aurum-watch-columns"><span>Symbol</span><span>Last</span><span>Change</span></div>}
      <div className="aurum-watch-body">
        {visible.map(({ item, group, header }) => {
          if (header && list.groups.length === 1 && (compact || !group.items.length)) return null;
          if (header) return <div className="aurum-watch-group" key={group.id} onDragOver={(e) => e.preventDefault()} onDrop={(e) => drop(e, group.id)}>
            <button type="button" disabled={compact} title="Rename group" onClick={() => startEdit(group.id, group.name)}>{group.name}</button>
            {!group.items.length && !compact && list.groups.length > 1 &&
              <button type="button" aria-label={'Delete empty group ' + group.name} onClick={() => {
                editList((current) => ({ ...current, groups: current.groups.filter((g) => g.id !== group.id) }));
                setEditor('');
              }}><Trash2 size={15} /></button>}
          </div>;
          const quote = quotes[item.id];
          const change = dailyChange(quote);
          const stale = !quoteIsFresh(quote, now);
          const index = group.items.findIndex((symbol) => symbol.id === item.id);
          return <div className={'aurum-watch-row' + (item.id === selectedId ? ' selected' : '')} key={`${group.id}:${item.id}`}
            draggable={desk.sort === 'manual'} onDragStart={(event) => { drag.current = { item, group: group.id }; event.dataTransfer.setData('text/plain', item.id); }}
            onDragEnd={() => { drag.current = null; }} onDragOver={(event) => event.preventDefault()} onDrop={(event) => drop(event, group.id, item.id)}>
            <button type="button" className="aurum-watch-quote" onClick={() => onChoose(item)} title={stale ? 'Quote unavailable or stale' : item.description}>
              <b>{item.symbol}</b><span className={stale ? 'stale' : ''}>{quote ? quote.price.toFixed(item.digits ?? 2) : '—'}</span>
              <span className={change == null ? '' : change < 0 ? 'down' : 'up'}>{change == null ? '—' : `${change > 0 ? '+' : ''}${change.toFixed(2)}%`}</span>
            </button>
            {!compact && <div className="aurum-watch-row-actions">
              {list.groups.length > 1 && <select aria-label={'Group for ' + item.symbol} value={group.id}
                onChange={(e) => move(item, group.id, e.target.value)}>
                {list.groups.map((g) => <option disabled={g.items.length >= 250} key={g.id} value={g.id}>{g.name}</option>)}
              </select>}
              {desk.sort === 'manual' && <>
                <button type="button" title="Move up" aria-label={`Move ${item.symbol} up`} disabled={index <= 0} onClick={() => move(item, group.id, group.id, group.items[index - 1]?.id)}><ArrowUp size={13} /></button>
                <button type="button" title="Move down" aria-label={`Move ${item.symbol} down`} disabled={index >= group.items.length - 1} onClick={() => move(item, group.id, group.id, group.items[index + 2]?.id)}><ArrowDown size={13} /></button>
              </>}
              <button type="button" aria-label={`Remove ${item.symbol} from watchlist`} onClick={() => editGroup(group.id, (current) => ({ ...current, items: current.items.filter((symbol) => symbol.id !== item.id) }))}><X size={14} /></button>
            </div>}
          </div>;
        })}
      </div>
      <div className="aurum-watch-actions">{compact ? <button type="button" className="text-link" onClick={onManage}>Manage watchlists</button> : <select aria-label="Sort watchlist" value={desk.sort} onChange={(event) => {
        const sort = event.target.value; setDesk((current) => ({ ...current, sort })); setPage(0);
      }}><option value="manual">Manual order</option><option value="symbol">Symbol</option><option value="price">Last price</option><option value="change">Daily change</option></select>}
      {lastPage > 0 && <><button type="button" disabled={page === 0} onClick={() => setPage(Math.max(0, page - 1))}>Previous</button>
        <button type="button" disabled={page >= lastPage} onClick={() => setPage(page + 1)}>More</button></>}</div>
    </section>
  );
}

export function PreviewPane({ pane, index, fallbackFrame, fallbackKind, symbol, quote, zone, theme, grid, sessionRanges, clockId, onActivate, zoneBot,
  linkedTime, onCrosshair, drawings, showDrawings, indicators, showIndicators, logScale, invertScale }) {
  const frame = pane.frame || fallbackFrame;
  const kind = pane.kind || fallbackKind;
  const id = pane.instrument?.id;
  const resource = `${id || 'primary'}:${frame}`;
  const [buffer, setBuffer] = useState({ key: '', bars: [], error: '' });
  useEffect(() => {
    const controller = new AbortController();
    let timer;
    const poll = async () => {
      try {
        const response = await requestJson(`/api/candles?${new URLSearchParams({ frame, limit: '400', seek: '1', ...(id ? { instrument: id } : {}) })}`, { signal: controller.signal });
        if (!controller.signal.aborted) setBuffer({ key: resource, bars: response.bars || [], error: response.error || '' });
      } catch (error) {
        if (!controller.signal.aborted) setBuffer((current) => ({ key: resource, bars: current.key === resource ? current.bars : [], error: error.message }));
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, 5000);
    };
    poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [frame, id, resource]);
  const bars = useMemo(() => buffer.key === resource ? applyLiveQuote(buffer.bars, quote, frame) : [], [buffer, resource, quote, frame]);
  return <div className="chartwrap aurum-preview-pane" style={{ order: index }} onPointerDown={onActivate} onFocus={onActivate}>
    <button type="button" className="aurum-pane-title" onClick={onActivate} aria-label={`Activate pane ${index + 1}, ${symbol}, ${frame}`}><b>{symbol}</b><span>{frame}</span></button>
    <MarketChart bars={bars} frame={frame} kind={kind} grid={grid} theme={theme} zone={zone} lockAllDrawings stale={!quoteIsFresh(quote, Date.now())}
      sessionRanges={sessionRanges} clockId={clockId} zoneBot={zoneBot}
      orderFlow={{config:pane.flow,instrument:id,symbol}}
      drawings={drawings} showDrawings={showDrawings} indicators={indicators} showIndicators={showIndicators}
      logScale={logScale} invertScale={invertScale} quoteCurrency={pane.instrument?.currency || 'USD'} priceDigits={pane.instrument?.digits ?? 2} viewportKey={`${pane.slot ?? index}:${resource}`} linkedTime={linkedTime} onCrosshair={onCrosshair} />
    {!bars.length && <span className="aurum-pane-message">{buffer.key === resource ? buffer.error || 'No candles currently available' : 'Loading candles…'}</span>}
  </div>;
}
