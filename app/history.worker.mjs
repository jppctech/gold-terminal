import { getBarCacheStats, loadCachedBars, mergeBarBuffers, saveCachedBars } from '../lib/bar-cache.mjs';
import { packBars } from '../lib/bar-transfer.mjs';

async function handle({ id, action, source, frame, fallback, bytes, changes }) {
  if (action === 'stats') {
    self.postMessage({ id, stats: await getBarCacheStats(fallback) });
    return;
  }
  const stored = bytes ? JSON.parse(new TextDecoder().decode(bytes)).bars : null;
  const existing = action === 'replay' ? [] : await loadCachedBars(source, frame, fallback);
  const incoming = stored || changes;
  const bars = incoming?.length ? mergeBarBuffers(existing, incoming) : existing;
  if (action !== 'write') {
    const packed = packBars(bars, true);
    self.postMessage({ id, packed }, [packed.values.buffer]);
  }
  if (action !== 'replay' && incoming?.length) {
    const count = await saveCachedBars(source, frame, bars, []);
    if (!count) self.postMessage({ source, frame, recent: bars.slice(-1500) });
  }
  if (action === 'write') self.postMessage({ id });
}

// Serialize read/merge/write operations so an older request cannot overwrite
// the result of a newer one. A chart can render before persistence completes.
let pending = Promise.resolve();
self.onmessage = ({ data }) => {
  pending = pending.then(() => handle(data)).catch(error => {
    self.postMessage({ id: data.id, error: error.message });
  });
};
