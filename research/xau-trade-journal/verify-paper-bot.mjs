// Local, in-memory walk-forward diagnostic on this project's UTC+2 winter
// archive. No bot database, broker connection or uploads. Run from repo root.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { canEnter, confirmsEntry, createBotState, interruptBot, processMinute, processQuote } from '../../lib/xau-zone-bot.mjs';
import { newModel } from '../../lib/xau-zone-learning.mjs';

const db = new DatabaseSync('data-mt5-utc120-local/market.sqlite', { readOnly: true });
assert.equal(db.prepare('SELECT feed FROM mt5_identity').get().feed, 'MetaQuotes-Demo|XAUUSD|bid|offset=7200');
const query = db.prepare("SELECT time,open,high,low,close,tick_volume FROM mt5_bars WHERE frame='1m' AND time>=? AND time<? ORDER BY time");
const utc = ist => Date.parse(ist.replace(' ', 'T') + ':00+05:30') / 1000;
const stamp = time => new Date((time + 19800) * 1000).toISOString().slice(0,16).replace('T',' ');
const delay = Number(process.argv.find(v => v.startsWith('--delay-ms='))?.split('=')[1] || 2000);
assert.ok(Number.isFinite(delay) && delay >= 0 && delay < 60000);
const frozen = process.argv.includes('--frozen');
const tests = readFileSync(new URL('./chart-test/levels.csv',import.meta.url),'utf8').trim().split(/\r?\n/);
const keys = tests.shift().split(',');
const examples = tests.map(row => Object.fromEntries(row.split(',').map((v,i) => [keys[i],v])));
for (const e of examples) {
  const open = utc(e.date + ' ' + e.M5_open);
  const confirmed = utc(e.date + ' ' + e.confirmed);
  const rows = query.all(open + 300, confirmed);
  assert.equal(rows.length, Number(e.minute));
  const i = rows.findIndex((r,i) => i > 0 && confirmsEntry(e.direction.toLowerCase(),rows[i-1],r));
  assert.equal(i + 1, Number(e.minute));
  assert.equal(rows[i].time + 60, confirmed);
  assert.equal(rows[i].close, Number(e.M1_close));
  assert.equal(canEnter(confirmed), e.id !== '02B');
}
const bot = createBotState(), history = [], reactions = [], orders = [];
let lastMs = 0, days = 0, quoteCount = 0, blocked = 0, maxPerDay = 0;
const startDay = Date.parse('2026-10-29T00:00:00+02:00');
const endDay = Date.parse('2026-12-16T00:00:00+02:00');
function settle(t) {
  if (t) history.push(t);
  if (frozen) bot.model = newModel();
}
for (let day = startDay; day <= endDay; day += 86400000) {
  const date = new Date(day + 7200000);
  if ([0,6].includes(date.getUTCDay())) continue;
  const name = date.toISOString().slice(0,10);
  const data = readFileSync('research/xau-retest/cache/quotes/' + name + '.npy');
  const offset = 10 + data.readUInt16LE(8);
  assert.equal(data.toString('ascii',1,6),'NUMPY');
  assert.equal(data[6],1);
  const descriptor = data.toString('ascii',10,offset);
  assert.ok(descriptor.includes("[('ms', '<i4'), ('bid', '<i4'), ('ask', '<i4'), ('isbid', '|b1')]"));
  assert.equal((data.length-offset)%13,0);
  const bars = query.all(day/1000,(day+86400000)/1000);
  let i = 0, matched = 0;
  for (let j = offset; j < data.length; j += 13) {
    const ms = day + data.readInt32LE(j);
    const bid = data.readInt32LE(j+4)/100, ask = data.readInt32LE(j+8)/100;
    assert.ok(ms >= lastMs && ms < day + 86400000 && ask >= bid && bid > 0);
    const gap = ms-lastMs > 30000;
    if (gap && (bot.pending || bot.order || bot.position)) settle(interruptBot(bot,'No observed quote for 30 seconds.',ms/1000));
    while (i < bars.length && bars[i].time * 1000 + 60000 <= ms) {
      const bar = bars[i++];
      const live = !gap && bar.time + 120 > ms / 1000 && bot.fives.length >= 5;
      processMinute(bot,bar,{live});
      if (bot.pending?.minute === 0) reactions.push(bot.pending);
      if (bot.order) orders.push(bot.order);
    }
    if (i < bars.length && Math.floor(ms/60000) * 60 === bars[i].time && bid === bars[i].open &&
        Math.floor(lastMs/60000) !== Math.floor(ms/60000)) matched++;
    if (bot.position || (bot.order && ms >= bot.order.confirmed * 1000 + delay)) {
      const waiting = bot.order;
      const result = processQuote(bot,{time:ms/1000,bid,ask});
      if (waiting && !bot.position) blocked++;
      if (bot.position) {
        assert.ok(canEnter(bot.position.entryTime) && bot.dayCount <= 4 && bot.position.rr >= 2 - 1e-9);
        assert.ok(bot.position.risk <= 50 + 1e-9 && bot.position.confirmed <= bot.position.entryTime);
        assert.ok(bot.position.zone.formed <= bot.position.anchorTime && bot.position.targetTime < bot.position.anchorTime);
        maxPerDay = Math.max(maxPerDay,bot.dayCount);
      }
      if (result) settle(result);
    }
    lastMs=ms;
    quoteCount++;
  }
  // Tick opens are an alignment check only, never input into signal selection.
  assert.ok(matched > bars.length * .8, name + ' broker clock or bid data mismatch ' + matched + '/' + bars.length);
  days++;
}
if (bot.position) settle(interruptBot(bot,'Archive ended.',lastMs/1000));
db.close();
const verified = history.filter(t => t.r !== null);
assert.equal(new Set(history.map(t=>t.id)).size, history.length);
if (!frozen) assert.equal(bot.model.samples,verified.length);
if (process.argv.includes('--details')) {
  console.table(history.map(t => ({
    at:stamp(t.entryTime),side:t.side,score:Math.round(t.score),zone:t.zone.low + '–' + t.zone.high,
    entry:t.entry,sl:t.sl.toFixed(2),tp:t.tp,result:t.result,r:t.r?.toFixed(2)
  })));
}
const comparison = examples.filter(e=>e.id!=='02B').map(e=>{
  const open = utc(e.date + ' ' + e.M5_open);
  const matches = t => t.anchorTime === open && t.side === e.direction.toLowerCase();
  const p = reactions.find(matches);
  return { example:e.id, anchor:stamp(open), direction:e.direction,
    sameReaction:!!p, band:p ? p.zone.low + '–' + p.zone.high : null,
    sameMinute:orders.some(o=>matches(o) && o.minute === +e.minute), paperEntry:history.some(matches) };
});
console.table(comparison);
console.log(JSON.stringify({
  from:'2026-10-29',through:'2026-12-16',days,quoteCount,delayMs:delay,frozen,knownTimingChecks:examples.length,
  reactions:reactions.length,confirmations:orders.length,blocked,positions:history.length,
  longs:history.filter(t=>t.side==='long').length,shorts:history.filter(t=>t.side==='short').length,
  wins:verified.filter(t=>t.result==='win').length,losses:verified.filter(t=>t.result==='loss').length,
  interrupted:history.length-verified.length, maxPerDay, totalObservedR:+verified.reduce((n,t)=>n+t.r,0).toFixed(2),
  weightUpdates:frozen ? 0 : bot.model.samples
},null,2));
