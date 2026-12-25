'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { packBars } from '../lib/bar-transfer.mjs';
import { pineQueue } from '../lib/pine-queue.mjs';
import { cachedFallback } from '../lib/bar-cache.mjs';
import { MAX_BARS } from '../lib/workspace.mjs';

const empty = new Map();
const noBars = [];
const noSettings = {};

// Each client handles one task at a time. Terminating the worker interrupts
// long-running synchronous Pine code immediately when its context is discarded.
function pineClient() {
  let worker, rejectPending;
  function close() {
    worker?.terminate();
    worker = null;
    rejectPending?.(new DOMException('Cancelled', 'AbortError'));
    rejectPending = null;
  }
  function run(request, bars) {
    return new Promise((resolve, reject) => {
      worker ??= new Worker(new URL('./pine.worker.mjs', import.meta.url), { type: 'module' });
      rejectPending = reject;
      worker.onmessage = ({ data }) => {
        rejectPending = null;
        if (data.error) reject(new Error(data.error));
        else resolve(data.results);
      };
      worker.onerror = worker.onmessageerror = (event) => {
        reject(new Error(event.message || 'Pine worker could not load.'));
        close();
      };
      const packed = bars ? packBars(bars) : undefined;
      const buffer = packed?.values.buffer ?? request.history?.bytes;
      worker.postMessage({ ...request, packed }, buffer ? [buffer] : []);
    });
  }
  return { run, close };
}

export function usePinePreview({ mode, chart, settings, scripts, activeId, bars, replay, onError }) {
  const [output, setOutput] = useState(null);
  const queue = useRef(null);
  // The idle tester only needs syntax and the script type. Cancelling a long
  // simulation must not start another one to populate the setup form.
  const input = mode === 'inspect' ? noBars : bars;
  const options = mode === 'inspect' ? noSettings : settings;
  const request = useMemo(() => {
    if (!mode) return null;
    const selected = scripts.filter(s => mode === 'chart' ? s.enabled : s.id === activeId);
    return selected.length ? { mode, chart, settings: options, scripts: selected, replay } : null;
  }, [mode, chart, options, scripts, activeId, replay]);

  useEffect(() => {
    if (!request) { setOutput(null); return; }
    const client = pineClient();
    const stream = pineQueue(
      (snapshot) => client.run(request, snapshot),
      (results, snapshot) => setOutput({ request, results, last: snapshot.at(-1)?.time }),
      (error) => onError(error.message),
      replay ? 80 : 250
    );
    let checked;
    queue.current = (snapshot) => {
      // Diagnostics and input descriptions need a new script or candle range,
      // not every intrabar price change while the user types.
      if (mode === 'editor') {
        const range = [snapshot.length, snapshot[0]?.time, snapshot.at(-1)?.time].join('/');
        if (range === checked) return;
        checked = range;
      }
      stream.push(snapshot);
    };
    return () => {
      queue.current = null;
      stream.close();
      client.close();
    };
  }, [request, replay, mode, onError]);

  useEffect(() => {
    if (mode !== 'chart' || input.length) queue.current?.(input);
  }, [input, request, mode]);
  if (!request || output?.request !== request) return empty;
  if (mode === 'chart' && (!bars.length || output.last > bars.at(-1).time)) return empty;
  return output.results;
}

export async function runPineTest({ script, chart, settings, useStored, source, instrument, bars, signal }) {
  const client = pineClient();
  signal.addEventListener('abort', client.close, { once: true });
  try {
    let history;
    if (useStored) {
      // Only the window has the desktop session header. Transfer the raw bytes
      // to the worker for JSON decoding, IndexedDB reads and history merging.
      const params = new URLSearchParams({ frame: chart.frame, max: String(MAX_BARS) });
      if (instrument) params.set('instrument', instrument);
      const response = await fetch('/api/candles/all?' + params, {
        cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(25000)])
      });
      if (!response.ok) throw Error('Unable to load saved candles (' + response.status + ').');
      history = { source, fallback: cachedFallback(source, chart.frame), bytes: await response.arrayBuffer() };
    }
    signal.throwIfAborted();
    const results = await client.run({ mode: 'tester', scripts: [script], chart, settings, history }, useStored ? null : bars);
    return results.get(script.id);
  } finally {
    signal.removeEventListener('abort', client.close);
    client.close();
  }
}
