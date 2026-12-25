// Compare the service on the original screenshots. Also probe sample-only
// app quotes after the last journal date without assuming full tick coverage.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync,writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createXauBot } from '../../server/xau-bot.mjs';
import { serviceReplay } from '../xau-trade-journal/october-audit/controls.mjs';
import { windows,readWindow } from '../xau-trade-journal/october-audit/replay.mjs';
import { epoch, stamp, summary } from './tape.mjs';
import * as bot from '../../lib/xau-zone-bot.mjs';
import { compileCoach, attachCoach } from '../../lib/xau-coach-model.mjs';
const file=f=>new URL(f,import.meta.url);
const saved=name=>JSON.parse(readFileSync(file(name)));
const model=saved('../../lib/xau-coach-reviewed.json');
const library=saved('../../lib/xau-coach-cases.json');
const shadow=compileCoach(model,{library});
const charts=windows.map(readWindow);
const before=charts.flatMap(c=>serviceReplay(c));
const after=charts.flatMap(c=>serviceReplay(c,createXauBot));
const latency=tr=>Math.round((tr.entryTime-tr.confirmed)*1000);
const shared=after.map(tr=>{
  const old=before.find(t=>t.id===tr.id);
  assert.ok(old && tr.assessment.mode==='shadow');
  return {time:stamp(tr.confirmed),before:latency(old),after:latency(tr),pnl:tr.pnl};
});
const service={shared,before:summary(before),after:summary(after)};
console.log(service);
const db=new DatabaseSync('data-mt5-utc120-local/market.sqlite',{readOnly:true});
assert.equal(db.prepare('SELECT feed FROM mt5_identity').get().feed,'MetaQuotes-Demo|XAUUSD|bid|offset=7200');
// These late-October through December broker dates all have winter UTC+2.
const bars=db.prepare("SELECT time,open,high,low,close,tick_volume FROM mt5_bars WHERE frame='1m' AND time>=? AND time<=? ORDER BY time");
const first=epoch('2026-12-17 04:30'), last=epoch('2026-12-19 02:30');
const tape=db.prepare('SELECT raw FROM mt5_quotes WHERE time_msc>=? AND time_msc<? ORDER BY time_msc')
  .all(first*1000,last*1000).map(row=>JSON.parse(row.raw)).filter(q=>q.raw.symbol==='XAUUSD');
const m1=bars.all(first-2200*60,last);
function forward(coach) {
  const s=attachCoach(bot.createBotState(),coach);
  const trades=[];
  let ix=0, prev=0, gaps=0, release=0, confirmations=0;
  const save=t=>{if(t)trades.push(t);};
  for(const {time_msc:ms,bid,ask} of tape) {
    if (ms<=prev || !(ask>=bid && bid>0)) continue;
    const now=ms/1000;
    if(ms-prev>30000) {
      if(prev)gaps++;
      save(bot.interruptBot(s,'No continuous quote stream',now));
      release=Math.ceil(now/60)*60;
    }
    prev=ms;
    while(ix+1<m1.length && m1[ix+1].time<=now) {
      const b=m1[ix++];
      const live=b.time>=release && now<b.time+120 && s.lastTime===b.time-60 && s.fives.length>=5;
      bot.processMinute(s,b,{live});
      if(s.order) { confirmations++; s.order.proof=now; }
    }
    if(s.order && s.order.proof>=now)continue;
    save(bot.processQuote(s,{time:now,bid,ask}));
  }
  save(bot.interruptBot(s,'End of recorded sample',prev/1000));
  return {gaps,liveMinutes:s.liveMinutes,confirmations,...summary(trades),positions:trades.map(t=>({
    side:t.side,origin:stamp(t.zone.time),low:t.zone.low,high:t.zone.high,trigger:stamp(t.confirmed),entry:t.entry,
    stop:+t.sl.toFixed(2),target:t.tp,rr:+t.rr.toFixed(2),result:t.result,pnl:t.pnl,exit:t.exit,
    reason:t.reason,review:t.review,modelFlag:t.assessment.below
  }))};
}
const forwardCheck={sampledQuotes:tape.length,first:stamp(tape[0].time_msc/1000),last:stamp(tape.at(-1).time_msc/1000),
  repaired:forward(shadow),candidate:forward(compileCoach(model,{mode:'candidate'}))};
console.log(forwardCheck);

// Isolate each anchor with a history-only warm-up. Never feed a case's
// expected prices, signal, side or result to the scanner.
const examples=[];
for(const c of saved('case-index.json').filter(c=>+c.id>=37)) {
  const start=epoch(c.anchor), end=epoch(c.confirmed);
  const s=attachCoach(bot.createBotState(),shadow);
  let observed=[];
  for(const b of bars.all(start-2200*60,end-60)) {
    bot.processMinute(s,b,{live:b.time>=start,onReactions(events) {
      if(b.time+60===start+300) observed=events.filter(t=>t.zone.side===c.side);
    }});
  }
  const match=observed.find(t=>t.zone.time===epoch(c.origin));
  const z=match?.zone, o=s.order;
  const same=Boolean(o && o.anchorTime===start && o.side===c.side && o.minute===c.minute);
  const row={id:c.id,originFound:!!z,expected:[c.low,c.high],detected:z && [z.low,z.high],
    context:z?.context && [z.context.low,z.context.high],knownAt:z?.context && stamp(z.context.formed),
    selected:same && [o.zone.low,o.zone.high],recovery:match && +match.recovery.toFixed(3),
    strong:match?.strong,confirmedSame:same,minute:c.minute,nearTarget:match?.target?.price};
  if(same) {
    // Use the recorded bid or ask plus the real contemporaneous spread.
    const quoteFile=new URL('../xau-retest/cache/quotes/'+c.confirmed.slice(0,10)+'.npy',import.meta.url);
    const bytes=readFileSync(quoteFile);
    const midnight=Date.parse(c.confirmed.slice(0,10)+'T00:00:00+02:00');
    let j=10+bytes.readUInt16LE(8);
    while(j<bytes.length && bytes.readInt32LE(j)+midnight<end*1000+2000)j+=13;
    const at=(bytes.readInt32LE(j)+midnight)/1000;
    assert.ok(at<end+60);
    bot.processQuote(s,{time:at,bid:bytes.readInt32LE(j+4)/100,ask:bytes.readInt32LE(j+8)/100});
    row.decision=s.lastDecision;
  } else row.decision=match && !match.strong?'Weak reaction. Watch only.':s.lastDecision;
  examples.push(row);
}
console.table(examples);
db.close();
writeFileSync(file('review.json'),JSON.stringify({service,forwardCheck,examples},null,2)+'\n');
