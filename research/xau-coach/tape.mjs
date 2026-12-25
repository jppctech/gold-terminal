// A quote-only tape. M1 bars can be released only after the first bid
// update in a later minute. No use of final OHLC in the execution loop.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { goldHistoryClock } from '../../lib/gold-history-clock.mjs';
import * as engine from '../../lib/xau-zone-bot.mjs';
import { zoneVector } from '../../lib/xau-coach.mjs';
const dir = new URL('../xau-retest/cache/quotes/',import.meta.url);
export const clock = goldHistoryClock('metaquotes-eet');
export const days = readdirSync(dir).filter(x => /^\d{4}-\d\d-\d\d\.npy$/.test(x)).sort().map(x => x.slice(0,10));
export const stamp = time => new Date(Math.round(time*1000)+19800000).toISOString().slice(0,16).replace('T',' ');
export const epoch = t => Date.parse(t.replace(' ','T')+':00+05:30')/1000;

export function play(dates, {bot=engine, lag=2000, collect=false, configure, observe}={}) {
  const s = bot.createBotState();
  configure?.(s);
  const trades=[], zones=[], pending=[], stats={ticks:0,minutes:0,gaps:0,ambiguous:0,confirmed:0,skips:{}};
  let last=0, bar, eligible, when, tick;
  const finish = trade => { if(trade) trades.push(trade); };
  function onReactions(events, history) {
    if (!bot.canEnter(events[0].bar.time+300)) return;
    // A symmetric M5 direction label, independent of target, leverage or a
    // hypothetical fill. Discard censored races. This is never an M1 timer.
    const ranges = history.slice(0,-1).map(b=>b.high-b.low).sort((a,b)=>a-b);
    const distance = 1.5*ranges[ranges.length>>1];
    if (!(distance>0)) return;
    const weight=1/events.length;
    for(const {zone:z,bar:b} of events) {
      const x = zoneVector(z,b,history);
      pending.push({x,weight,start:b.time+300,price:b.close,distance,side:z.side==='long'?1:-1});
    }
  }
  function interrupt(t) {
    if (s.pending || s.order || s.position) finish(bot.interruptBot(s,'Quote gap',t));
    pending.length=0;
  }
  for(const date of dates) {
    const midnight = clock.toUtc(Date.parse(date+'T00:00:00+02:00')/1000)*1000;
    const data=readFileSync(new URL(date+'.npy',dir));
    const offset=10+data.readUInt16LE(8);
    assert.equal(data.toString('ascii',1,6),'NUMPY');
    assert.equal(data[6],1);
    assert.ok(data.toString('ascii',10,offset).includes("[('ms', '<i4'), ('bid', '<i4'), ('ask', '<i4'), ('isbid', '|b1')]"));
    assert.equal((data.length-offset)%13,0);
    for(let i=offset;i<data.length;i+=13) {
      const ms=midnight+data.readInt32LE(i);
      const bid=data.readInt32LE(i+4)/100, ask=data.readInt32LE(i+8)/100;
      if (ms<last || bid<=0 || ask<bid || ms>=midnight+86400000) throw Error('Invalid tape '+date+' at '+i);
      stats.ticks++;
      const gap = ms-last>30000;
      if (gap) { interrupt(ms/1000); stats.gaps++; }
      if (data[i+12]) {
        const time=Math.floor(ms/60000)*60;
        if (time!==bar?.time) {
          if(bar) {
            const live=!gap && bar.time+60===time && s.lastTime===bar.time-60 && s.fives.length>=5;
            bot.processMinute(s,bar,{live,onReactions:live && collect ? onReactions : undefined});
            stats.minutes++;
            if (s.order) {
              eligible=Math.max(ms+1,s.order.confirmed*1000+lag);
              stats.confirmed++;
            }
          }
          bar={time,open:bid,high:bid,low:bid,close:bid,tick_volume:0};
        }
        bar.high=Math.max(bar.high,bid);
        bar.low=Math.min(bar.low,bid);
        bar.close=bid;
        bar.tick_volume++;
      }
      if (ms===last) continue;
      last=ms;
      for(let j=pending.length-1;j>=0;j--) {
        const z=pending[j], delta=(bid-z.price)*z.side;
        if (ms/1000>z.start+3600) {pending.splice(j,1);stats.ambiguous++;continue;}
        if (Math.abs(delta)<z.distance) continue;
        zones.push({time:z.start,x:z.x,y:Number(delta>0),weight:z.weight});
        pending.splice(j,1);
      }
      if (!s.position && !s.pending?.retry && !(s.order && ms>=eligible)) continue;
      when=ms/1000;
      const order=s.order;
      tick={time:when,bid,ask};
      finish(bot.processQuote(s,tick));
      if (order && !s.order) {
        observe?.(order,tick,s);
        if(!s.position) {
          const why=s.lastDecision.replace(/^Skipped (long|short)\. /,'').replace(/[\d.]+/g,'#');
          stats.skips[why]=(stats.skips[why]||0)+1;
        }
      }
    }
  }
  interrupt(last/1000);
  return {trades,zones,stats};
}

export function summary(trades) {
  const complete=trades.filter(t=>Number.isFinite(t.r));
  let high=0,r=0,dd=0,usd=0;
  for(const t of complete) {
    r+=t.r; usd+=t.pnl; high=Math.max(high,r); dd=Math.max(dd,high-r);
  }
  return {n:complete.length, wins:complete.filter(t=>t.r>0).length,unknown:trades.length-complete.length,
    netR:+r.toFixed(2),usd:+usd.toFixed(2),drawdownR:+dd.toFixed(2)};
}
