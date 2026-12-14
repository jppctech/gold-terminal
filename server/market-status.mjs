// Keep the periodic connection check independent of the size of the SQLite history.
export function marketStatus({ feed, instruments, market, gold, store, source, mt5 }, brief = false) {
  const status = {
    ...feed.state,
    primaryInstrument: instruments?.primaryInfo()?.id || null,
    quote: market.latest(),
    goldError: gold.state.error,
    historyError: gold.state.historyError,
    keyConfigured: gold.state.keyConfigured
  };
  if (brief) return status;
  return {
    ...status,
    goldReference: store.latest(),
    historyRequests: store.db.prepare('SELECT count(*) n FROM requests WHERE at>?').get(Date.now() - 3600000).n,
    quotes: store.db.prepare(source === 'mt5' ? 'SELECT count(*) n FROM mt5_quotes' : 'SELECT count(*) n FROM quotes').get().n,
    official: source === 'mt5'
      ? mt5.coverage()
      : store.db.prepare('SELECT frame,count(*) n,min(time) first,max(time) last FROM official GROUP BY frame').all(),
    history: store.db.prepare('SELECT grouping,aggregation,count(*) n FROM history GROUP BY grouping,aggregation').all(),
    blockedUntil: store.meta('historyBlockedUntil'),
    storage: store.stats()
  };
}
