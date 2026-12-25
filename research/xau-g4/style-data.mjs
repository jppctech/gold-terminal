import { DatabaseSync } from 'node:sqlite';
import {readFileSync,writeFileSync} from 'node:fs';
import {clock,epoch} from '../xau-coach/tape.mjs';
import {zoneVector} from '../../lib/xau-coach.mjs';
import {eventAt} from '../../lib/xau-policy.mjs';
import {styleKeys,styleRow} from '../../lib/xau-style.mjs';
import {inferZone} from '../../lib/xau-zones.mjs';
const file=p=>new URL(p,import.meta.url);
const cases=JSON.parse(readFileSync(file('replay-cases.json')));
const db=new DatabaseSync('data-mt5-utc120-local/market.sqlite',{readOnly:true});
const q=db.prepare("SELECT time,open,high,low,close,tick_volume FROM mt5_bars WHERE frame='5m' AND time BETWEEN ? AND ? ORDER BY time");
const examples=[], index=[];
for(const e of cases.filter(r=>r.primary&&!r.trigger&&r.event!=='miss'&&r.zoneLabel===1)) {
  const a=epoch(e.anchor), t=epoch(e.origin);
  const candles=q.all(clock.toStored(a-36*3600),clock.toStored(a)).map(b=>({...b,time:clock.toUtc(b.time)}));
  const b=candles.at(-1), pool=[];
  if(b.time!==a) throw Error('Test bar missing');
  for(let i=4;i<candles.length-1;i++) {
    const history=candles.slice(Math.max(0,i-19),i+1);
    const range=history.map(c=>c.high-c.low).sort((l,r)=>l-r)[history.length>>1];
    if(!range) continue;
    for(const side of ['long','short']) {
      const z=inferZone(history,side,range,true);
      if(!z||z.formed>a||z.high<=z.low||eventAt(z,b)==='miss') continue;
      const s=side==='long'?1:-1,near=s===1?z.high:z.low,far=s===1?z.low:z.high;
      const tip=o=>s===1?o.low:o.high;
      const past=candles.slice(i-1,-1);
      z.departure=Math.max(0,...past.map(o=>s*(o.close-near)/range));
      if(z.departure<1) continue;
      let breaks=0,invalid=false,touch=false,visits=0;
      for(const o of past.slice(2)) {
        breaks=s*(o.close-far)<0?breaks+1:0;
        if(breaks>2){invalid=true;break;}
        const hit=eventAt(z,o)!=='miss';
        if(!touch&&hit) visits++;
        touch=hit;
      }
      if(invalid) continue;
      const prior=history.slice(0,-3);
      z.prominence=prior.filter(o=>s*(tip(o)-far)>=0).length/prior.length;
      z.tests=visits+1;
      const test={zone:z,swept:s*(tip(b)-far)<0,reversal:breaks>0};
      const x=styleRow(test,zoneVector(z,b,candles.slice(-20)));
      pool.push({selected:z.time===t&&side===e.side,x});
    }
  }
  const k=pool.findIndex(o=>o.selected);
  index.push({id:e.id,choices:pool.length,found:k>=0});
  if(k<0 || pool.length<2) continue;
  // Source rank only. Do not feed original prices, exact drawings, model
  // scores trained on the journal, outcomes, dates, or the next M1 candle.
  examples.push({group:e.anchor.slice(0,10),sourceDay:e.origin.slice(0,10),chosen:k,x:pool.map(o=>o.x)});
}
db.close();
writeFileSync(file('style-data.json'),JSON.stringify({keys:styleKeys,examples})+'\n');
writeFileSync(file('style-index.json'),JSON.stringify(index,null,2)+'\n');
console.log('Eligible, retrievable, contested, groups',index.length,index.filter(e=>e.found).length,
  examples.length,new Set(examples.map(e=>e.group)).size);
