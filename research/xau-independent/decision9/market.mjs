import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {summary,play} from '../../xau-coach/tape.mjs';
import {audit} from '../competition/market.mjs';
import {configure} from '../vision/engine.mjs';
import {bytes} from '../competition/lock.mjs';
import {get as r8} from '../structure8/io.mjs';
import {simulate} from '../minutes.mjs';
import {get,file,digest,save} from './io.mjs';
import {bot} from './bot.mjs';
import {freeze,bind,modes} from './freeze.mjs';
import {playTicks,bids} from './ticks.mjs';
const f=freeze(),key=process.argv[2],ticks=key==='ticks',early=key==='early';
assert(['ticks','early','primary','regression'].includes(key));
const cold=f.base.regression;
const blocks=ticks||early?bind(key):key==='primary'?f.base.blocks:
 [...new Set(cold.map(d=>d.slice(0,7)))].map(m=>cold.filter(d=>d.startsWith(m)));
const groups=ticks||early?blocks.map(b=>b.key):blocks.map(b=>b[0]);
if(!ticks&&!early)for(const day of blocks.flat())assert.equal(digest(bytes(day)),f.base.quotes[day]);
const runs=[];
for(const stress of ticks||early?f.stress:[0]){
  for(const mode of modes){
    const decisions=[],engine=bot(mode,0,r=>decisions.push(r));
    const parts=blocks.map((b,j)=>{
      let result;
      if(ticks||early){
        const data=readFileSync(file(b.key+'.bin'));
        result=ticks?playTicks(data,engine,configure,stress,f.lag):
          simulate(bids(data,f.spread+stress),engine,configure);
      }else result=play(b,{bot:engine,lag:f.lag,configure});
      const ledger=audit(result.trades,'R6',!early);
      const repeated=ledger.filter((v,i)=>ledger.slice(0,i).some(t=>t.result==='loss'&&
        t.source===v.source&&t.side===v.side&&t.exitTime<v.entryTime&&v.entryTime-t.exitTime<36*3600));
      if(mode==='guard'||mode==='R9')assert.equal(repeated.length,0);
      return {id:groups[j],ledger,stats:result.stats,repeats:repeated.length,metrics:summary(ledger)};
    });
    const ledger=parts.flatMap(p=>p.ledger),metrics=summary(ledger);
    if(mode==='R8'&&!ticks&&!early)assert.deepEqual(metrics,r8(key+'.json').runs[1].metrics);
    const repeat=parts.reduce((a,b)=>a+b.repeats,0);
    const actions=Object.fromEntries(['Candle','Width','Blocked'].map(k=>[k,decisions.filter(d=>d.action===k).length]));
    console.log(key,mode,stress,JSON.stringify({metrics,repeat,actions}));
    runs.push({mode,stress,parts,metrics,repeat,actions,decisions});
  }
}
save(key+'.json',{key,groups,signature:f.signature,runs});
