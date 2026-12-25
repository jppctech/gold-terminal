// Legacy Tickspire databases key MetaQuotes-Demo candles using a fixed offset.
// Retain those keys for drawings and links, while using the broker's seasonal
// clock for session evaluation. The broker is already part of the stored feed ID.
const clockName = 'metaquotes-eet';
const hour = 3600, day = 86400;
const offsets = new Map();
const localZone = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Athens', timeZoneName: 'shortOffset' });
const identity = time => time;

function readOffset(time) {
  const value = localZone.formatToParts(time * 1000).find(part => part.type === 'timeZoneName')?.value;
  const hours = Number(value?.replace('GMT', ''));
  return Number.isFinite(hours) ? hours * hour : 2 * hour;
}

function offsetAt(time) {
  const start = Math.floor(time / day) * day;
  let entry = offsets.get(start);
  if (!entry) {
    entry = [readOffset(start), readOffset(start + day - 1)];
    offsets.set(start, entry);
  }
  return entry[0] === entry[1] ? entry[0] : readOffset(time);
}

export function goldClockId(feed) {
  const [broker, , , clock] = String(feed || '').split('|');
  return chartClockId({ broker, offsetMinutes: clock === 'offset=7200' ? 120 : null });
}

export function chartClockId({ broker, brokerTz, offsetMinutes }) {
  return broker === 'MetaQuotes-Demo' && !brokerTz && offsetMinutes === 120 ? clockName : null;
}

export function goldHistoryClock(id) {
  if (id !== clockName) return { toUtc: identity, toStored: identity };
  return {
    toUtc(time) {
      const brokerSeconds = time + 2 * hour;
      const first = brokerSeconds - offsetAt(time);
      return brokerSeconds - offsetAt(first);
    },
    toStored(time) { return time + offsetAt(time) - 2 * hour; }
  };
}
