'use client';

import { useEffect, useRef, useState } from 'react';
import { Bell, Check, Copy, Crosshair, ShieldCheck, TrendingDown, TrendingUp, Volume2, X } from 'lucide-react';
import { subscribeChampionAlerts } from './champion-alerts.mjs';

const AUTO_DISMISS_MS = 28000;

function fmtPrice(v, digits = 2) {
  return Number.isFinite(v) ? v.toFixed(digits) : '—';
}

function formatCopyText(a) {
  const d = a.digits ?? 2;
  const dir = a.side > 0 ? 'LONG' : 'SHORT';
  const beLbl = a.beTriggerUsd ? `+$${a.beTriggerUsd.toFixed(0)}` : '+1.3R';
  return [
    `XAUUSD ${dir} · ${a.strategyShort} (${a.engine})`,
    `Entry: ${fmtPrice(a.entry, d)} (Zone ${fmtPrice(a.entryZoneLow, d)} – ${fmtPrice(a.entryZoneHigh, d)})`,
    `SL: ${fmtPrice(a.stop, d)} | TP: ${fmtPrice(a.target, d)} (1:${a.rr || 2.2})`,
    `BE Trigger (${beLbl}): ${fmtPrice(a.beTriggerPrice, d)} -> Lock ${fmtPrice(a.beLockStop, d)}`
  ].join('\n');
}

function AlertCard({ alert, zone, onDismiss, onJump }) {
  const [copied, setCopied] = useState(false);
  const pausedRef = useRef(false);

  useEffect(() => {
    let remaining = AUTO_DISMISS_MS;
    let last = Date.now();
    const id = setInterval(() => {
      const now = Date.now();
      if (!pausedRef.current) {
        remaining -= now - last;
        if (remaining <= 0) {
          clearInterval(id);
          onDismiss(alert.uid);
        }
      }
      last = now;
    }, 500);
    return () => clearInterval(id);
  }, [alert.uid, onDismiss]);

  const d = alert.digits ?? 2;
  const isBe = alert.kind === 'be';
  const isLong = alert.side > 0;
  const tone = isBe ? 'is-be' : isLong ? 'is-long' : 'is-short';
  const Icon = isBe ? ShieldCheck : isLong ? TrendingUp : TrendingDown;
  const heading = isBe
    ? `BE LOCKED (+0.05R) · ${alert.strategyShort}`
    : `${isLong ? 'LONG' : 'SHORT'} SETUP · ${alert.strategyShort}`;

  const timeStr = (() => {
    try {
      return new Intl.DateTimeFormat('en-GB', {
        timeZone: zone || 'UTC',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23'
      }).format(new Date(alert.at || Date.now()));
    } catch {
      return '';
    }
  })();

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(formatCopyText(alert));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  return (
    <article
      className={`gold-alert-card ${tone}`}
      role="alert"
      aria-live="assertive"
      onMouseEnter={() => { pausedRef.current = true; }}
      onMouseLeave={() => { pausedRef.current = false; }}
    >
      <header className="gold-alert-head">
        <span className="gold-alert-title">
          <Icon size={16} aria-hidden="true" />
          <strong>{heading}</strong>
          {alert.isTest && <em className="gold-alert-tag">TEST</em>}
          {!alert.isTest && alert.pendingFill && <em className="gold-alert-tag">LIVE</em>}
        </span>
        <span className="gold-alert-meta">
          <time>{timeStr}</time>
          <button type="button" className="gold-alert-close" aria-label="Dismiss trade alert" onClick={() => onDismiss(alert.uid)}>
            <X size={14} />
          </button>
        </span>
      </header>

      <div className="gold-alert-sub">
        <span>Engine: <b>{alert.engineLabel}</b> ({alert.engine})</span>
        <span>0.10 lot · 1:{alert.rr || 2.2} RR</span>
      </div>

      <dl className="gold-alert-grid">
        <div>
          <dt>Entry (±{fmtPrice(alert.entryBandHalf, d)})</dt>
          <dd className="is-entry">{fmtPrice(alert.entry, d)}</dd>
          <small>{fmtPrice(alert.entryZoneLow, d)}–{fmtPrice(alert.entryZoneHigh, d)}</small>
        </div>
        <div>
          <dt>{isBe ? 'BE Stop' : 'Stop Loss'}</dt>
          <dd className={isBe ? 'is-be-txt' : 'is-sl'}>{fmtPrice(alert.stop, d)}</dd>
          <small>{isBe ? '+0.05R Safe' : `-$${Math.round(alert.riskUsd || 0)} max`}</small>
        </div>
        <div>
          <dt>Take Profit</dt>
          <dd className="is-tp">{fmtPrice(alert.target, d)}</dd>
          <small>+${Math.round(alert.rewardUsd || 0)}</small>
        </div>
      </dl>

      <footer className="gold-alert-foot">
        <span className="gold-alert-be-hint">
          <Volume2 size={12} aria-hidden="true" />
          BE Trigger ({alert.beTriggerUsd ? `+$${alert.beTriggerUsd.toFixed(0)}` : '+1.3R'}): <b>{fmtPrice(alert.beTriggerPrice, d)}</b>
        </span>
        <div className="gold-alert-actions">
          <button type="button" onClick={handleCopy} title="Copy Entry, SL, TP levels">
            {copied ? <Check size={13} /> : <Copy size={13} />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          {Number.isFinite(alert.entryTime) && onJump && (
            <button
              type="button"
              className="is-primary"
              onClick={() => {
                onJump(alert);
                onDismiss(alert.uid);
              }}
            >
              <Crosshair size={13} />
              View
            </button>
          )}
        </div>
      </footer>
    </article>
  );
}

export function ChampionAlertStack({ zone, onJump }) {
  const [alerts, setAlerts] = useState([]);

  useEffect(() => {
    return subscribeChampionAlerts((incoming) => {
      setAlerts((prev) => [incoming, ...prev.filter((x) => x.dedupeKey !== incoming.dedupeKey)].slice(0, 3));
    });
  }, []);

  if (!alerts.length) return null;

  const dismiss = (uid) => setAlerts((prev) => prev.filter((x) => x.uid !== uid));

  return (
    <aside className="gold-alert-stack" aria-label="Champion Trade Signal Alerts">
      {alerts.map((alert) => (
        <AlertCard key={alert.uid} alert={alert} zone={zone} onDismiss={dismiss} onJump={onJump} />
      ))}
    </aside>
  );
}

export { Bell };
