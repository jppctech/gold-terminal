'use client';

import { useState } from 'react';
import { markets, sessionSettings, sessionWindow } from '../lib/trading-sessions.mjs';
import { WorkspaceDialog } from './market-workspace';
import './session-settings.css';

export default function SessionSettings({ settings, onApply, onClose, zone, time, dark, supported }) {
  const [draft, setDraft] = useState(settings);
  const date = Math.floor(time / 86400) * 86400;
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(date * 1000);
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const selected = Object.values(draft.hours).filter(item => item.visible);
  const invalid = selected.some(item => !item.open || !item.close || item.open === item.close);
  function change(id, field, value) {
    setDraft(prev => ({
      ...prev, hours: { ...prev.hours, [id]: { ...prev.hours[id], [field]: value } }
    }));
  }
  return <WorkspaceDialog title="Session ranges" onClose={onClose}>
    <form className="session-form" onSubmit={event => {
      event.preventDefault();
      if (invalid) return;
      onApply(sessionSettings({ ...draft, enabled: selected.length > 0 }));
      onClose();
    }}>
      <p>Set hours in each city’s local time. Daylight saving adjusts automatically.</p>
      <div className="session-ref">{day} · {zone.replaceAll('_', ' ')}</div>
      {markets.map(market => {
        const row = draft.hours[market.id];
        const showTime = row.open && row.close && row.open !== row.close;
        const window = showTime && sessionWindow(date, market.zone, row);
        return <div className="session-row" key={market.id}>
          <label>
            <input type="checkbox" checked={row.visible} onChange={event => change(market.id, 'visible', event.target.checked)}
              style={{ accentColor: dark ? market.dark : market.light }} />
            <span><b style={{ color: dark ? market.dark : market.light }}>{market.name}</b>
              <small>{window ? clock.format(window.start * 1000) + ' – ' + clock.format(window.end * 1000) : 'Check hours'}</small>
            </span>
          </label>
          <input type="time" aria-label={market.name + ' open'} required disabled={!row.visible}
            value={row.open} onChange={event => change(market.id, 'open', event.target.value)} />
          <span>–</span>
          <input type="time" aria-label={market.name + ' close'} required disabled={!row.visible}
            value={row.close} onChange={event => change(market.id, 'close', event.target.value)} />
        </div>;
      })}
      <label className="session-prices">
        <input type="checkbox" checked={draft.prices} onChange={event => setDraft({ ...draft, prices: event.target.checked })}/>
        Show high and low prices when space allows
      </label>
      {invalid && <p role="alert">Choose different opening and closing times.</p>}
      {!supported && <p>Ranges appear on time-based charts from 30 seconds through 1 hour.</p>}
      <footer>
        <button className="action" type="button" onClick={() => setDraft(sessionSettings())}>Reset defaults</button>
        <button className="action solid" type="submit" disabled={invalid}>{selected.length ? 'Apply' : 'Hide sessions'}</button>
      </footer>
    </form>
  </WorkspaceDialog>;
}
