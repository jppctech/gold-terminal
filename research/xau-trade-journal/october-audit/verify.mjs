import assert from 'node:assert/strict';
import { ist, utc } from './replay.mjs';

// Match the screenshots against already-recorded prices. This assertion is
// outside the replay. The final NY range on 21 October goes beyond the crop.
export function verifyCharts(data) {
  const all = [...data.warm, ...data.minutes];
  const dates = data.name === '4' ? [13] : [20, 21];
  const prices = {
    13: [[4200.36, 4150.54], [4193.72, 4156.76], [4190.58, 4146.82]],
    20: [[4147.16, 4115.49], [4155.32, 4111.60], [4155.32, 4112.42]],
    21: [[4129.39, 4106.01], [4141.76, 4111.45], [4141.76, 4121.41]]
  };
  for (const day of dates) {
    const times = [[utc(day+' 05:30'),utc(day+' 14:30')], [utc(day+' 12:30'),utc(day+' 21:30')],
      [utc(day+' 17:30'),utc((day+1)+' 02:30')]];
    times.forEach(([from, until], i) => {
      const rows = all.filter(b => b.time >= from && b.time < until);
      assert.deepEqual([Math.max(...rows.map(b => b.high)), Math.min(...rows.map(b => b.low))], prices[day][i]);
    });
  }
}

const eligible = time => {
  const hm = ist(time).slice(11, 16);
  return hm >= '06:00' && hm < '23:30';
};
function firstTick(rows, ms) {
  let l = 0, r = rows.length;
  while (l < r) {
    const m = (l + r) >>> 1;
    if (rows[m].ms < ms) l = m + 1;
    else r = m;
  }
  return l;
}

// An independent timing and payoff check. Do not import confirmation, target,
// risk, position, exit or scoring functions from the strategy here.
export function evaluate(data, gaps, event, delay = 2000) {
  const { zone, bar, target } = event;
  const long = zone.side === 'long', s = long ? 1 : -1;
  const start = bar.time + 300;
  const info = {};
  const done = check => ({ ...info, check });
  if (!eligible(start)) return done('hours');
  if (!target) return done('no target');
  let worst = event.extreme, prev = null;
  const rows = data.minutes;
  let i = rows.findIndex(b => b.time === start);
  if (i < 0) return done('end');
  for (let minute = 1; i < rows.length; i++, minute++) {
    const b = rows[i], at = b.time + 60;
    if (gaps.some(g => g.from >= start && g.to <= at)) return done('gap');
    if (b.time !== start + (minute - 1) * 60 || !data.firstBids.has(at)) return done('no next bar');
    if (!eligible(at)) return done('hours');
    if (long ? b.high >= target.price : b.low <= target.price) return done('target before entry');
    const outside = long ? b.close < zone.low : b.close > zone.high;
    if (at % 300 === 0 && outside) return done('far edge');
    worst = long ? Math.min(worst, b.low) : Math.max(worst, b.high);
    const broke = prev && (long ? b.close > b.open && b.close > prev.high : b.close < b.open && b.close < prev.low);
    if (!broke || outside) {
      prev = b;
      continue;
    }
    Object.assign(info, { minute, at, prior: long ? prev.high : prev.low, close: b.close });
    const ix = firstTick(data.ticks, Math.max(data.firstBids.get(at), at * 1000 + delay));
    const q = data.ticks[ix];
    if (!q || q.ms >= (at + 60) * 1000 || !eligible(q.ms / 1000)) return done('late');
    if (gaps.some(g => g.from >= start && g.to * 1000 <= q.ms)) return done('gap');
    const entry = long ? q.ask : q.bid;
    const stop = long ? Math.min(worst, zone.low) - 2 : Math.max(worst, zone.high) + 2;
    const risk = Math.round((entry - stop) * s * 600) / 100;
    const rr = (target.price - entry) / (entry - stop);
    Object.assign(info, { entry, bid: q.bid, ask: q.ask, time: q.ms / 1000, stop, risk, rr, worst,
      lost: long ? q.bid < zone.low : q.bid > zone.high });
    if (risk <= 6 * (q.ask - q.bid) + 1e-8 || rr <= 0) return done('outside plan');
    if (risk > 50) return done('risk');
    if (rr < 2 - 1e-10) return done('reward');
    let bestR = 0, worstR = (q.bid - q.ask) / Math.abs(entry - stop);
    let last = q.ms;
    for (let k = ix + 1; k < data.ticks.length; k++) {
      const x = data.ticks[k];
      if (x.ms === last) continue;
      if (x.ms - last > 30000) break;
      last = x.ms;
      const exit = long ? x.bid : x.ask;
      const r = (exit - entry) / (entry - stop);
      bestR = Math.max(bestR, r);
      worstR = Math.min(worstR, r);
      const won = long ? exit >= target.price : exit <= target.price;
      if (won || (long ? exit <= stop : exit >= stop)) {
        return { ...info, check: 'pass', result: won ? 'win' : 'loss', exit, exitTime: x.ms / 1000, r,
          bestR, worstR, pnl: Math.round(600 * s * (exit - entry)) / 100 };
      }
    }
    return { ...info, check: 'pass', result: 'unverified' };
  }
  return done('end');
}

export function verify(data, replay) {
  const counts = new Map();
  const map = new Map([
    ['risk', /planned risk/], ['reward', /below 2R/], ['target before entry', /opposing zone before entry/],
    ['far edge', /through the far edge/], ['gap', /Interrupted/], ['pass', /Entered/], ['hours', /window closed/],
    ['end', /cutoff/], ['no next bar', /cutoff/], ['outside plan', /outside the plan/]
  ]);
  for (const event of replay.tests) {
    const { bar, zone, target, order, selected } = event;
    assert.ok(zone.formed <= bar.time && zone.time < zone.formed);
    if (target) assert.ok(target.time < bar.time);
    const shadow = evaluate(data, replay.gaps, event);
    event.shadow = shadow;
    if (!selected) continue;
    assert.match(event.status, map.get(shadow.check), ist(bar.time) + ' ' + event.status + ' vs ' + shadow.check);
    if (!order) continue;
    assert.equal(order.confirmed, shadow.at);
    assert.equal(order.minute, shadow.minute);
    assert.equal(order.prior, shadow.prior);
    assert.equal(order.extreme, shadow.worst);
    assert.equal(order.previous.close, shadow.close);
    assert.equal(event.quote.ms, Math.round(shadow.time * 1000));
    if (shadow.check !== 'pass') continue;
    const tr = replay.trades.find(a => a.id === event.trade);
    const date = ist(tr.entryTime).slice(0, 10);
    counts.set(date, (counts.get(date) || 0) + 1);
    assert.ok(counts.get(date) <= 4 && tr.minute >= 2 && eligible(tr.entryTime));
    assert.equal(tr.entryTime, shadow.time);
    assert.equal(tr.sl, shadow.stop);
    assert.equal(tr.tp, target.price);
    assert.equal(tr.result, shadow.result);
    for (const key of ['entry', 'risk', 'rr', 'exit', 'exitTime', 'r', 'pnl', 'bestR', 'worstR']) {
      assert.ok(Math.abs(tr[key] - shadow[key]) < 1e-8, key + ' mismatch at ' + ist(tr.entryTime));
    }
  }
  assert.equal(replay.tests.filter(e => e.selected && e.shadow.check === 'pass').length, replay.trades.length);
  for (let i = 0; i < replay.trades.length; i++) {
    const tr = replay.trades[i];
    assert.equal(tr.sample, i);
    assert.equal(tr.update.sample, i + 1);
    if (i) assert.ok(replay.trades[i - 1].exitTime <= tr.entryTime);
  }
}
