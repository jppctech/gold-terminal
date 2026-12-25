const maxSpan = 7 * 86400;
const invalid = message => Object.assign(Error(message), { status: 400 });

export function readQuery(params, now = Math.floor(Date.now()/1000)+1) {
  const mode = params.get('mode') || 'session';
  const width = Number(params.get('width') || 0);
  const end = Number(params.get('end') || now);
  const custom = mode === 'fixed' || mode === 'visible';
  const start = custom ? Number(params.get('start')) : 0;
  if (!['session', 'previous', 'visible', 'fixed'].includes(mode) ||
      !Number.isFinite(width) || width < 0 || width > 1e8 ||
      !Number.isSafeInteger(end) || end <= 0 || end > now + 86400) throw invalid('Invalid profile settings.');
  if (custom && (!Number.isSafeInteger(start) || start <= 0 || start >= Math.min(now,end) || end-start > maxSpan))
    throw invalid('Choose a range of up to seven days.');
  return { mode, start, end: Math.min(now, end), width, zones: params.get('zones') === '1' };
}

// Coalesce identical pane requests and bound outstanding history work.
export function createProfileReader(worker) {
  const pending = new Map();
  const recent = new Map();
  return async function read(instrument, params) {
    const query = readQuery(params);
    const key = JSON.stringify([instrument.feed, query]);
    const cached = recent.get(key);
    if (cached && Date.now()-cached.at < 15000) return cached.data;
    if (pending.has(key)) return pending.get(key);
    if (pending.size >= 8) throw Object.assign(Error('Profiles are loading. Retry shortly.'), {status:429});
    const request = worker.call({command:'profile',symbol:instrument.symbol,feed:instrument.feed,...query}, 45000)
      .then(data => {
        if (recent.size >= 10) recent.delete(recent.keys().next().value);
        recent.set(key,{at:Date.now(),data});
        return data;
      }).finally(()=>pending.delete(key));
    pending.set(key,request);
    return request;
  };
}
