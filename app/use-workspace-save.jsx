'use client';

import { useEffect, useRef, useState } from 'react';

const pendingWrites = new Set();

// The desktop window waits for both the chart and the watchlists to finish
// saving. Keep the local pending flag for retry if the server is unavailable.
export function useDesktopSession(ready) {
  useEffect(() => {
    const desktop = window.chrome?.webview;
    if (!desktop || !ready) return;
    const onMessage = async ({ data }) => {
      if (data !== 'closing') return;
      await Promise.allSettled(Array.from(pendingWrites, flush => flush()));
      desktop.postMessage('workspace-flushed');
    };
    desktop.addEventListener('message', onMessage);
    desktop.postMessage('workspace-ready');
    return () => desktop.removeEventListener('message', onMessage);
  }, [ready]);
}

// Browser changes are synchronous. Serialize writes and retry a failed PUT with the latest version.
export function useWorkspaceSave(key, storageKey, payload) {
  const last = useRef(null);
  const queue = useRef(Promise.resolve());
  const [state, setState] = useState('Loading');
  useEffect(() => {
    if (!key) return;
    const body = JSON.stringify(payload);
    const pending = storageKey + '.pending';
    if (last.current?.key !== key) {
      last.current = { key, body };
      let dirty = false;
      try { dirty = localStorage.getItem(pending) === '1'; } catch {}
      if (!dirty) { last.current.synced = true; setState('Saved'); return; }
    }
    if (last.current.body === body && last.current.synced) return;
    const version = { key, body };
    last.current = version;
    let local = false;
    try {
      localStorage.setItem(storageKey, body);
      localStorage.setItem(pending, '1');
      local = true;
    } catch {}
    setState('Saving');
    let disposed = false;
    const save = () => {
      timer = null;
      queue.current = queue.current.then(async () => {
        if (disposed) return;
        try {
          const response = await fetch('/api/workspace?key=' + encodeURIComponent(key), {
            method: 'PUT', headers: { 'Content-Type': 'application/json' }, body, signal: AbortSignal.timeout(12000)
          });
          if (disposed) return;
          if (!response.ok) throw Error('Could not save workspace');
          version.synced = true;
          try {
            if (local && localStorage.getItem(storageKey) === body) localStorage.removeItem(pending);
          } catch {}
          setState(local ? 'Saved' : 'Saved on server');
        } catch {
          if (disposed) return;
          setState(local ? 'Saved in browser only' : 'Save failed');
          timer = setTimeout(save, 5000);
        }
      });
    };
    let timer = setTimeout(save, 400);
    const flush = () => {
      if (timer !== null) {
        clearTimeout(timer);
        save();
      }
      return queue.current;
    };
    pendingWrites.add(flush);
    return () => {
      disposed = true;
      clearTimeout(timer);
      pendingWrites.delete(flush);
    };
  }, [key, storageKey, payload]);
  return state;
}
