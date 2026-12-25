import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {play,summary} from '../../xau-coach/tape.mjs';
import {configure} from '../vision/engine.mjs';
import {audit} from '../competition/market.mjs';
import {bytes} from '../competition/lock.mjs';
import {bot} from './bot.mjs';
import {get,file,save,digest} from './io.mjs';
import {simulate} from '../minutes.mjs';
import {freeze} from './freeze.mjs';

function paired(){
  const m=get('archive.json'),buf=readFileSync(file('august.bin')),data=[];
  assert.equal(buf.length,72*m.paired);
  let last,flat=0,gaps=0;
  for(let i=0;i<buf.length;i+=72){
    const [time,open,high,low,close,ask,askHigh,askLow,askClose]=Array.from({length:9},(_,j)=>buf.readDoubleLE(i+j*8));
    assert(time%60===0&&(!last||time>last.time)&&low>0&&ask>=open&&askClose>=close&&askLow>=low&&askHigh>=high);
    if(high===low&&askHigh===askLow&&(!last||open===last.close&&ask===last.askClose)){flat++;continue;}
    if(last&&last.time+60!==time)gaps++;
    last={time,close,ask,askHigh,askLow,askClose,bar:{time,open,high,low,close}};
    data.push(last);
  }
  return {data,coverage:{kept:data.length,flat,gaps,start:data[0].time,end:data.at(-1).time}};
}
const f=freeze(),key=process.argv[2],suites={primary:f.blocks,august:[],october:[f.old],
  regression:[...new Set(f.regression.map(d=>d.slice(0,7)))].map(m=>f.regression.filter(d=>d.startsWith(m)))};
const blocks=suites[key],raw=key==='august'?paired():null;
for(const d of blocks.flat())assert.equal(digest(bytes(d)),f.quotes[d]);
const runs=[];
for(const stress of ['primary','august'].includes(key)?f.stress:[0]){
  for(const mode of ['R7','R8']){
    const switches=[],engine=bot(mode,0,x=>switches.push(x));
    const playBot=stress?{...engine,processQuote:(s,q)=>engine.processQuote(s,{...q,ask:q.ask+stress})}:engine;
    const groups=raw?[simulate(raw.data,engine,configure,{stress})]:
      blocks.map(dates=>play(dates,{bot:playBot,configure,lag:f.lag}));
    const trades=groups.flatMap(g=>g.trades);
    const ledger=audit(trades,'R6',!raw);
    const metrics=summary(ledger);
    if(mode==='R7'&&key==='october')assert(metrics.n===3&&metrics.netR===.76);
    runs.push({mode,stress,metrics,ledger,switches,stats:groups.map(r=>r.stats)});
    console.log(key,mode,stress,metrics,switches.length);
  }
}
save(key+'.json',{signature:f.signature,key,runs,blocks,coverage:raw?.coverage});
