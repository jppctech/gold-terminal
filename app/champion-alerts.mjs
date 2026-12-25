'use client';

import { useEffect, useRef, useState } from 'react';
import { detectChampionAlertEvent } from '../lib/champion-alert-logic.mjs';

export { detectChampionAlertEvent };

const PREFS_KEY = 'aurum.champion.alerts.v1';
const SEEN_KEY = 'aurum.champion.alerted.v1';
const PREFS_EVENT = 'aurum-champion-alert-prefs';

export const DEFAULT_ALERT_PREFS = Object.freeze({
  sound: true,
  popup: true,
  desktop: false,
  beLock: true
});

let audioCtx = null;
let unlockBound = false;
const listeners = new Set();
const alertedKeys = new Set();
let seenHydrated = false;

function hydrateSeen() {
  if (seenHydrated || typeof window === 'undefined') return;
  seenHydrated = true;
  try {
    const raw = JSON.parse(window.sessionStorage.getItem(SEEN_KEY) || '[]');
    if (Array.isArray(raw)) {
      for (const k of raw.slice(-80)) {
        if (typeof k === 'string') alertedKeys.add(k);
      }
    }
  } catch {}
}

function persistSeen() {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(SEEN_KEY, JSON.stringify([...alertedKeys].slice(-80)));
  } catch {}
}

export function loadChampionAlertPrefs() {
  if (typeof window === 'undefined') return { ...DEFAULT_ALERT_PREFS };
  try {
    const raw = JSON.parse(window.localStorage.getItem(PREFS_KEY) || '{}');
    return {
      sound: typeof raw.sound === 'boolean' ? raw.sound : DEFAULT_ALERT_PREFS.sound,
      popup: typeof raw.popup === 'boolean' ? raw.popup : DEFAULT_ALERT_PREFS.popup,
      desktop: typeof raw.desktop === 'boolean' ? raw.desktop : DEFAULT_ALERT_PREFS.desktop,
      beLock: typeof raw.beLock === 'boolean' ? raw.beLock : DEFAULT_ALERT_PREFS.beLock
    };
  } catch {
    return { ...DEFAULT_ALERT_PREFS };
  }
}

export function saveChampionAlertPrefs(patch) {
  const next = { ...loadChampionAlertPrefs(), ...patch };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(next));
    } catch {}
    window.dispatchEvent(new CustomEvent(PREFS_EVENT, { detail: next }));
  }
  return next;
}

export function useChampionAlertPrefs() {
  const [prefs, setPrefs] = useState(DEFAULT_ALERT_PREFS);
  useEffect(() => {
    setPrefs(loadChampionAlertPrefs());
    bindAudioUnlock();
    const onChange = (e) => setPrefs(e.detail || loadChampionAlertPrefs());
    const onStorage = (e) => {
      if (e.key === PREFS_KEY) setPrefs(loadChampionAlertPrefs());
    };
    window.addEventListener(PREFS_EVENT, onChange);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(PREFS_EVENT, onChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const update = (patch) => {
    const next = saveChampionAlertPrefs(patch);
    setPrefs(next);
    return next;
  };
  return [prefs, update];
}

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  return audioCtx;
}

export function bindAudioUnlock() {
  if (unlockBound || typeof window === 'undefined') return;
  unlockBound = true;
  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

/**
 * Pure Web Audio API chime synthesizer (zero external audio files, works offline & in WebView2).
 * - 'long': crisp ascending major triad (C5 -> E5 -> G5 -> C6)
 * - 'short': crisp descending minor/alert pattern (G5 -> Eb5 -> C5)
 * - 'be': clean double-bell lock confirmation (E5 -> B5)
 */
export function playChampionSound(kind = 'long') {
  const ctx = getAudioContext();
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime + 0.01;
    const patterns = {
      long: [
        { f: 523.25, t: 0.0, d: 0.14, g: 0.22, w: 'triangle' },
        { f: 659.25, t: 0.11, d: 0.14, g: 0.24, w: 'triangle' },
        { f: 783.99, t: 0.22, d: 0.18, g: 0.26, w: 'triangle' },
        { f: 1046.5, t: 0.34, d: 0.28, g: 0.2, w: 'sine' }
      ],
      short: [
        { f: 783.99, t: 0.0, d: 0.15, g: 0.24, w: 'triangle' },
        { f: 622.25, t: 0.13, d: 0.15, g: 0.24, w: 'triangle' },
        { f: 523.25, t: 0.26, d: 0.30, g: 0.26, w: 'sine' }
      ],
      be: [
        { f: 659.25, t: 0.0, d: 0.14, g: 0.18, w: 'sine' },
        { f: 987.77, t: 0.14, d: 0.26, g: 0.20, w: 'sine' }
      ]
    };
    const notes = patterns[kind] || patterns.long;
    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = n.w;
      osc.frequency.setValueAtTime(n.f, now + n.t);
      gain.gain.setValueAtTime(0.0001, now + n.t);
      gain.gain.exponentialRampToValueAtTime(n.g, now + n.t + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.t + n.d);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.t);
      osc.stop(now + n.t + n.d + 0.03);
    }
    return true;
  } catch {
    return false;
  }
}

export function desktopNotificationStatus() {
  if (typeof window === 'undefined' || typeof window.Notification === 'undefined') return 'unsupported';
  return window.Notification.permission; // 'default' | 'granted' | 'denied'
}

export async function requestDesktopPermission() {
  if (typeof window === 'undefined' || typeof window.Notification === 'undefined') return 'unsupported';
  if (window.Notification.permission === 'granted') return 'granted';
  if (window.Notification.permission === 'denied') return 'denied';
  try {
    return await window.Notification.requestPermission();
  } catch {
    return window.Notification.permission || 'denied';
  }
}

export function sendDesktopNotification(alert) {
  if (typeof window === 'undefined' || typeof window.Notification === 'undefined') return false;
  if (window.Notification.permission !== 'granted') return false;
  try {
    const dir = alert.kind === 'be' ? 'BE LOCKED' : alert.side > 0 ? 'LONG SETUP' : 'SHORT SETUP';
    const title = `${alert.side > 0 ? '▲' : '▼'} XAUUSD ${dir} · ${alert.strategyShort}`;
    const digits = alert.digits ?? 2;
    const f = (v) => (Number.isFinite(v) ? v.toFixed(digits) : '—');
    const body = alert.kind === 'be'
      ? `${alert.engine} · Stop locked at ${f(alert.stop)} (+0.05R safe) · TP ${f(alert.target)}`
      : `${alert.engine} @ ${f(alert.entry)} (Zone ${f(alert.entryZoneLow)}–${f(alert.entryZoneHigh)}) · SL ${f(alert.stop)} · TP ${f(alert.target)}`;
    const n = new window.Notification(title, {
      body,
      tag: alert.dedupeKey,
      renotify: false,
      silent: false
    });
    n.onclick = () => {
      try { window.focus(); } catch {}
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

export function subscribeChampionAlerts(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emitChampionAlert(alert, { playSound = true, sendDesktop = true, force = false } = {}) {
  hydrateSeen();
  if (!force && alert.dedupeKey) {
    if (alertedKeys.has(alert.dedupeKey)) return false;
    alertedKeys.add(alert.dedupeKey);
    persistSeen();
  }
  const prefs = loadChampionAlertPrefs();
  if (playSound && prefs.sound) {
    playChampionSound(alert.kind);
  }
  if (sendDesktop && prefs.desktop) {
    sendDesktopNotification(alert);
  }
  if (force || prefs.popup) {
    for (const fn of listeners) {
      try { fn(alert); } catch {}
    }
  }
  return true;
}

export function useChampionAlertMonitor({ mode = 'multi', data, enabled = true, digits = 2 }) {
  const prevRef = useRef(null);

  useEffect(() => {
    if (!enabled) {
      prevRef.current = null;
      return;
    }
    if (!data) return;
    const prefs = loadChampionAlertPrefs();
    const { nextSnapshot, event } = detectChampionAlertEvent(mode, data, prevRef.current, {
      beLockEnabled: prefs.beLock,
      digits
    });
    prevRef.current = nextSnapshot;
    if (event) {
      emitChampionAlert(event);
    }
  }, [mode, data, enabled, digits]);
}

export function triggerTestChampionAlert({ mode = 'multi', side = 1, refPrice = 3610.0, digits = 2 } = {}) {
  const isFusion = mode === 'fusion';
  const isMulti = mode === 'multi' || (!isFusion && mode !== 'm5');
  const entry = Number.isFinite(refPrice) && refPrice > 0 ? refPrice : 3610.0;
  const slDist = 7.40;
  const rr = isFusion ? 2.5 : 2.2;
  const tpDist = Number((slDist * rr).toFixed(2));
  const band = 0.35;
  const stop = Number((entry - side * slDist).toFixed(digits));
  const target = Number((entry + side * tpDist).toFixed(digits));
  const beTriggerPrice = Number((entry + side * (isFusion ? 4.0 : slDist * 1.3)).toFixed(digits));
  const beLockStop = Number((entry + side * (isFusion ? 0.20 : slDist * 0.05)).toFixed(digits));
  const sample = {
    uid: `test-${Date.now()}`,
    dedupeKey: `test:${Date.now()}`,
    mode,
    kind: side > 0 ? 'long' : 'short',
    isTest: true,
    strategyShort: isFusion ? 'Champion Fusion #3 · 3T $4BE' : isMulti ? 'Champion #1 · Multi-TF' : 'Quad Fusion · M5',
    engine: isFusion ? 'PB_EMA20' : isMulti ? 'PB_EMA20' : 'Liq_Sweep',
    engineLabel: isFusion ? 'EMA20 Pullback (Fusion #3)' : isMulti ? 'EMA20 Pullback' : 'M5 20-Bar Sweep',
    side,
    entry: Number(entry.toFixed(digits)),
    entryZoneLow: Number((entry - band).toFixed(digits)),
    entryZoneHigh: Number((entry + band).toFixed(digits)),
    entryBandHalf: band,
    stop,
    initialStop: stop,
    target,
    beTriggerPrice,
    beTriggerUsd: isFusion ? 4.0 : null,
    beLockStop,
    riskUsd: 75,
    rewardUsd: Math.round(tpDist * 10 - 1),
    rr,
    pendingFill: true,
    entryTime: null,
    confirmedAt: Math.floor(Date.now() / 1000),
    clock: null,
    digits,
    at: Date.now()
  };
  return emitChampionAlert(sample, { playSound: true, sendDesktop: true, force: true });
}
