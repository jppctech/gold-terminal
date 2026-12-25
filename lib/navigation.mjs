export const sections = {
  chart: 'Chart', markets: 'Markets', trade: 'Demo trading', prop: 'Prop Firm', alerts: 'Alerts', studio: 'Studio', settings: 'Settings'
};

export function sectionPath(section) {
  return section === 'chart' || !Object.hasOwn(sections, section) ? '/' : '/' + section;
}

export function sectionFromPath(pathname) {
  const id = pathname?.split('/')[1];
  return Object.hasOwn(sections, id) ? id : 'chart';
}

export function quoteIsFresh(quote, now, seconds = 15) {
  if (!quote || quote.cached || quote.error || !Number.isFinite(quote.price)) return false;
  const age = now - (quote.time_msc ?? quote.time * 1000);
  return age >= -5000 && age <= seconds * 1000;
}

export function evaluateAlerts(scopes, quotes, now, seconds = 15) {
  const fired = [];
  const next = { ...scopes };
  for (const [scope, alerts] of Object.entries(scopes)) {
    const quote = quotes[scope];
    if (!quoteIsFresh(quote, now, seconds)) continue;
    next[scope] = alerts.map((alert) => {
      if (alert.fired || !(alert.direction === 'above' ? quote.price >= alert.price : quote.price <= alert.price)) return alert;
      const result = { ...alert, fired: quote.time || Math.floor(quote.time_msc / 1000) };
      fired.push({ ...result, scope });
      return result;
    });
  }
  return { fired, scopes: fired.length ? next : scopes };
}

// On a frame change keep later candles available but reveal only completed bars up to the playhead.
export function replayWindow(bars, cutoff, frame, nextBucket) {
  const after = bars.findIndex((bar) => nextBucket(bar.time, frame) > cutoff);
  const index = after === -1 ? bars.length - 1 : after - 1;
  return index < 0 ? null : { bars, index, cutoff };
}
