// Secondary paired M1 feed. Open is the only fill sample. Intrabar paths
// are unknown, so ties are unresolved. There is no synthetic tick sequence.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const file=name=>new URL(name,import.meta.url);
export function external() {
  const {files}=JSON.parse(readFileSync(file('external.json')));
  assert.equal(files.length,6);
  const data=[];
  let last,flat=0,gaps=0;
  for(const [month,hash,n] of files) {
    const bytes=readFileSync(file('private/'+month));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),hash);
    assert.equal(bytes.length,n*72);
    for(let i=0;i<bytes.length;i+=72) {
      const [time,open,high,low,close,ask,askHigh,askLow,askClose]=
        Array.from({length:9},(_,j)=>bytes.readDoubleLE(i+8*j));
      assert(time>=1609459200 && time<1625097600 && time%60===0 && (!last||time>last.time));
      assert(low>0&&ask>=open&&askClose>=close&&askLow>=low&&askHigh>=high);
      if(high===low && askHigh===askLow && (!last||open===last.close&&ask===last.askClose)) {
        flat++;
        continue;
      }
      if(last && last.time+60!==time) gaps++;
      const bar={time,open,high,low,close};
      last={time,close,askClose,ask,askHigh,askLow,bar};
      data.push(last);
    }
  }
  return {data,coverage:{kept:data.length,flat,gaps}};
}

export function exitOnBar(p,row,stress=0) {
  const long=p.side==='long';
  const low=long?row.bar.low:row.askLow+stress;
  const high=long?row.bar.high:row.askHigh+stress;
  const stopped=long?low<=p.sl:high>=p.sl;
  const target=long?high>=p.tp:low<=p.tp;
  if(stopped&&target) return 'ambiguous';
  return stopped?p.sl:target?p.tp:null;
}
export function simulate(data,bot,configure,{delay=false,stress=0}={}) {
  const s=bot.createBotState();
  configure(s);
  let last=null;
  const stats={orders:0,ambiguous:0,expired:0,interrupted:0,skipped:{}},trades=[];
  const finish=t=>{if(t) trades.push(t);};
  const gap=(time,reason)=>{
    if(s.position) stats.interrupted++;
    finish(bot.interruptBot(s,reason,time));
  };
  for(const row of data) {
    const {time,ask,bar:b}=row;
    if(last && time!==last+60) gap(time,'Missing minutes');
    const quote={time,bid:b.open,ask:ask+stress};
    if(s.position) finish(bot.processQuote(s,quote));
    if(s.order) {
      stats.orders++;
      if(delay) {
        // The original signal expires before another open. Do not reuse
        // an expired order, even if that would improve the outcome.
        stats.expired++;
        s.order=null;
      } else {
        finish(bot.processQuote(s,quote));
        if(!s.position) {
          const key=s.lastDecision.replace(/[0-9.]+/g,'#');
          stats.skipped[key]=(stats.skipped[key]??0)+1;
        }
      }
    } else if(s.pending?.retry) finish(bot.processQuote(s,quote));
    if(s.position) {
      const p=s.position;
      const px=exitOnBar(p,row,stress);
      if(px==='ambiguous') {
        stats.ambiguous++;
        finish(bot.interruptBot(s,'Both barriers in one minute',time+59));
      } else if(px!=null) {
        // Settlement at the threshold. Do not infer price improvement.
        finish(bot.processQuote(s,{time:time+59,bid:px,ask:px}));
        assert(!s.position);
      }
    }
    // No order based on this close can interact with this candle's extremes.
    bot.processMinute(s,b,{live:last===time-60&&s.fives.length>=5});
    last=time;
  }
  gap(last+60,'End of sample');
  return {trades,stats:{...stats,gates:s.gates}};
}
