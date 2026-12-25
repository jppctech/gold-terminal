// At most one calculation in flight and one pending snapshot. A slow script
// must still publish completed frames when ticks arrive faster than it runs.
export function pineQueue(run, publish, onError, interval = 250) {
  let pending, timer, busy = false, closed = false, nextRun = 0;
  async function flush() {
    timer = undefined;
    if (closed || busy || !pending) return;
    const snapshot = pending;
    pending = undefined;
    busy = true;
    const start = performance.now();
    try {
      const result = await run(snapshot);
      if (!closed) publish(result, snapshot);
    } catch (error) {
      if (!closed) onError(error);
    } finally {
      busy = false;
      const end = performance.now();
      // Leave CPU time for the chart even when evaluating a very long history.
      nextRun = Math.max(start + interval, end + Math.min(interval, (end - start) / 2));
      schedule();
    }
  }
  function schedule() {
    if (!closed && pending && !busy && timer === undefined) {
      timer = setTimeout(flush, Math.max(0, nextRun - performance.now()));
    }
  }
  return {
    push(snapshot) { if (!closed) { pending = snapshot; schedule(); } },
    close() { closed = true; pending = undefined; clearTimeout(timer); }
  };
}
