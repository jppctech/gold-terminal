import { cacheFallbacks, cachedFallback, clearBarCache as clearStorage, saveFallback } from '../lib/bar-cache.mjs';
import { unpackBars } from '../lib/bar-transfer.mjs';

let worker, serial = 0;
const requests = new Map();

function stop(error) {
  worker?.terminate();
  worker = null;
  for (const task of requests.values()) task.reject(error);
  requests.clear();
}

function request(action, source, frame, payload = {}) {
  return new Promise((resolve, reject) => {
    if (!worker) {
      worker = new Worker(new URL('./history.worker.mjs', import.meta.url), { type: 'module' });
      worker.onerror = worker.onmessageerror = () => stop(Error('History worker failed to load.'));
      worker.onmessage = ({ data }) => {
        if (data.recent) return saveFallback(data.source, data.frame, data.recent);
        const task = requests.get(data.id);
        if (!task) return;
        requests.delete(data.id);
        if (data.error) task.reject(new Error(data.error));
        else task.resolve(data.packed ? unpackBars(data.packed, task.frame) : data.stats);
      };
    }
    const id = ++serial;
    const fallback = action === 'stats' ? cacheFallbacks() : cachedFallback(source, frame);
    worker.postMessage({ id, action, source, frame, fallback, ...payload }, payload.bytes ? [payload.bytes] : []);
    requests.set(id, { resolve, reject, frame });
  });
}

export const loadCachedBars = (source, frame, bytes) => request('read', source, frame, { bytes });
export const loadReplayBars = (frame, bytes) => request('replay', null, frame, { bytes });
export const saveCachedBars = (source, frame, changes) => request('write', source, frame, { changes });
export const getBarCacheStats = () => request('stats');
export function clearBarCache() {
  stop(new DOMException('Clearing cache', 'AbortError'));
  return clearStorage();
}
