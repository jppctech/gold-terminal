import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const DERIVED_BASE = { '45m': '15m', '3M': '1M', '6M': '1M', '1Y': '1M' };

/**
 * Start independent live-tick and historical-bar MT5 Python subprocesses.
 * Watchdogs and reconnects are isolated per lane so history never blocks live quotes.
 */
export function startMT5(
  store,
  broadcast,
  {
    spawnProcess = spawn,
    python = process.env.MT5_PYTHON || (existsSync('.venv/Scripts/python.exe') ? resolve('.venv/Scripts/python.exe') : 'python'),
    liveTimeout = 30000,
    historyTimeout = 180000,
    pruneIntervalMs = 600000
  } = {}
) {
  const state = {
    source: 'mt5',
    error: 'Waiting for MT5 live bridge',
    historyBridgeError: null,
    connected: false,
    historyConnected: false,
    loading: true,
    lastPoll: null,
    lastHeartbeat: null,
    pendingFrames: [],
    exhaustedFrames: []
  };

  let stopped = false;
  const pending = new Set();
  const pendingUpdates = new Map();
  let pendingBulk = false;
  const exhausted = new Set();
  const recentBackfills = new Map();
  const lanes = { live: {}, history: {} };

  const emit = () => {
    if (!stopped) broadcast({ type: 'status', status: { ...state }, quote: store.latest() });
  };

  function sendHistory(msg) {
    const child = lanes.history.child;
    if (child?.stdin?.writable) {
      try {
        child.stdin.write(JSON.stringify(msg) + '\n');
      } catch {}
    }
  }

  function fail(role, message) {
    if (role === 'live') {
      state.connected = false;
      state.error = message;
    } else {
      state.historyConnected = false;
      state.historyBridgeError = message;
      state.loading = true;
    }
    emit();
  }

  function launch(role) {
    if (stopped) return;
    const lane = lanes[role];
    lane.bound = false;
    lane.lastMessage = Date.now();
    lane.killing = false;
    const stdio = role === 'history' ? ['pipe', 'pipe', 'pipe'] : ['ignore', 'pipe', 'pipe'];
    const p = spawnProcess(python, ['-u', resolve('bridge/mt5_bridge.py'), role], {
      stdio,
      windowsHide: true,
      env: { ...process.env, PYTHONUNBUFFERED: '1' }
    });
    lane.child = p;
    let stderr = '';
    p.stderr.on('data', (d) => {
      stderr = (stderr + d).slice(-2000);
    });
    const lines = createInterface({ input: p.stdout });
    lines.on('line', (line) => {
      if (stopped || p !== lane.child || lane.killing) return;
      lane.lastMessage = Date.now();
      try {
        const m = JSON.parse(line);
        if (m.type === 'hello') {
          store.bind(m.feed);
          lane.bound = true;
          if (role === 'live') {
            Object.assign(state, {
              symbol: m.symbol,
              broker: m.broker,
              basis: m.basis,
              contractSize: m.contractSize,
              point: m.point,
              tickSize: m.tickSize,
              profitCurrency: m.profitCurrency,
              digits: m.digits,
              volumeMin: m.volumeMin,
              volumeStep: m.volumeStep,
              maxBars: m.maxBars,
              offsetMinutes: m.offsetMinutes,
              brokerTz: m.tz || null,
              connected: true,
              error: null,
              lastHeartbeat: Date.now()
            });
          } else {
            Object.assign(state, { historyConnected: true, historyBridgeError: null, loading: true });
            exhausted.clear();
            state.exhaustedFrames = [];
            sendHistory({ type: 'coverage', frames: store.coverage() });
          }
          emit();
        } else if (m.type === 'health') {
          if (!lane.bound && m.connected) return;
          if (role === 'live') {
            Object.assign(state, { connected: !!m.connected, error: m.error || null, lastHeartbeat: Date.now() });
          } else {
            Object.assign(state, {
              historyConnected: !!m.connected,
              historyBridgeError: m.error || null,
              loading: !m.connected || !!m.loading,
              pendingFrames: m.pendingFrames || []
            });
          }
          if (!m.connected) lane.bound = false;
          emit();
        } else if (lane.bound && role === 'live' && m.type === 'quote') {
          store.ingest(m.quote);
          state.lastPoll = m.quote.receivedAt;
          state.clockDeltaMs = (m.quote.time_msc ?? m.quote.time * 1000) - m.quote.receivedAt;
          broadcast({ type: 'quote', quote: store.latest(), status: { ...state } });
        } else if (lane.bound && role === 'history' && m.type === 'bars') {
          store.saveBars(m.frame, m.rows);
          pending.add(m.frame);
          if (m.rows.length > 10 || m.bulk) {
            pendingBulk = true;
            pendingUpdates.delete(m.frame);
          } else if (!pendingBulk) {
            const existing = pendingUpdates.get(m.frame) || [];
            const merged = new Map(existing.map((r) => [r.time, r]));
            for (const r of m.rows) {
              merged.set(r.time, {
                ...r,
                frame: m.frame,
                samples: r.tick_volume || 0,
                source: 'mt5',
                tick_volume: r.tick_volume || 0,
                real_volume: r.real_volume || 0
              });
            }
            pendingUpdates.set(m.frame, [...merged.values()].sort((a, b) => a.time - b.time));
          }
          state.historyBridgeError = null;
        } else if (role === 'history' && m.type === 'progress') {
          state.importingFrame = m.frame;
          state.importingCount = m.count;
        } else if (role === 'history' && m.type === 'exhausted' && m.frame) {
          exhausted.add(m.frame);
          state.exhaustedFrames = [...exhausted];
          emit();
        }
      } catch (e) {
        fail(role, e.message);
        if (!lane.bound) {
          lane.killing = true;
          p.kill();
        }
      }
    });
    p.on('error', (e) => fail(role, 'Cannot start MT5 Python: ' + e.message));
    p.on('close', () => {
      lines.close();
      if (p !== lane.child) return;
      lane.child = null;
      if (stopped) return;
      fail(
        role,
        stderr
          ? `MT5 ${role} bridge exited: ${stderr.trim().slice(-400)}`
          : `MT5 ${role} bridge exited; reconnecting`
      );
      lane.timer = setTimeout(() => launch(role), 5000);
    });
  }

  function requestOlder(frame, before, count = 3000, force = false) {
    const base = DERIVED_BASE[frame] || frame;
    if (stopped || !lanes.history.bound) return false;
    if (force && exhausted.has(base)) {
      exhausted.delete(base);
      state.exhaustedFrames = [...exhausted];
    }
    if (exhausted.has(base)) return false;
    const key = `${base}:${Math.floor(before / 60)}`;
    const now = Date.now();
    if (!force && now - (recentBackfills.get(key) || 0) < 3500) return false;
    recentBackfills.set(key, now);
    if (recentBackfills.size > 400) recentBackfills.clear();
    sendHistory({ type: 'backfill', frame: base, before, count, ...(force ? { force: true } : {}) });
    return true;
  }

  const isExhausted = (frame) => exhausted.has(DERIVED_BASE[frame] || frame);

  const flush = setInterval(() => {
    if (pending.size) {
      const frames = [...pending];
      const updates = pendingBulk ? undefined : Object.fromEntries(pendingUpdates);
      const bulk = pendingBulk;
      pending.clear();
      pendingUpdates.clear();
      pendingBulk = false;
      broadcast({ type: 'history', frames, bulk, updates, status: { ...state } });
    }
    for (const [role, lane] of Object.entries(lanes)) {
      if (lane.child && !lane.killing && Date.now() - lane.lastMessage > (role === 'live' ? liveTimeout : historyTimeout)) {
        lane.killing = true;
        fail(role, `MT5 ${role} worker timed out; reconnecting`);
        lane.child.kill();
      }
    }
  }, 250);

  const pruner = pruneIntervalMs
    ? setInterval(() => {
        try {
          store.pruneQuotes?.();
        } catch {}
      }, pruneIntervalMs)
    : null;
  pruner?.unref?.();

  launch('live');
  launch('history');

  return {
    state,
    requestOlder,
    isExhausted,
    stop() {
      stopped = true;
      clearInterval(flush);
      if (pruner) clearInterval(pruner);
      for (const lane of Object.values(lanes)) {
        clearTimeout(lane.timer);
        lane.child?.kill();
      }
    }
  };
}
