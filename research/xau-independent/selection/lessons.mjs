import {readFileSync} from 'node:fs';
import {makeScanner,compileIndependent} from '../../../lib/xau-independent.mjs';
import {destinationRows} from '../../../lib/xau-structure.mjs';
import {rules,canEnter} from '../../../lib/xau-zone-bot.mjs';
import {simulate} from '../minutes.mjs';
import {teacher,tradeFeatures,obstacle,outcome} from './obstacle.mjs';
import {get,save,load} from './io.mjs';
import assert from 'node:assert/strict';

const year=Number(process.argv[2]);
assert([2022,2023].includes(year));
const {data,coverage}=load(get('dev.json'),year);
const base=compileIndependent(JSON.parse(readFileSync(new URL('../weights.json',import.meta.url))));
const lessons=[],examples=[],seen=new Set();
for(const policy of ['swing','prior']){
  const source=makeScanner(policy==='prior'?base:{...base,target:teacher});
  let i=-1,observation;
  const pending=new Map();
  const bot={...source,processMinute(s,b,options){
    i++;
    source.processMinute(s,b,{...options,inspect:options.live&&b.time%300===240&&!s.position?
      o=>{observation=o;}:null});
    assert.equal(data[i].time,b.time);
    const p=s.pending;
    if(!p||p.anchorTime!==b.time-240) return;
    const test=observation.test;
    assert.equal(test.zone.time,p.zone.time);
    const rows=destinationRows(s.fives,test.zone);
    const row=rows.find(r=>r.time===p.target.time&&r.price===p.target.price);
    const x=tradeFeatures(test,row);
    const sizes=s.fives.slice(-20).map(o=>o.high-o.low).sort((a,b)=>a-b),unit=sizes[sizes.length>>1];
    pending.set(p.anchorTime,{x,unit,pressure:test.pressure,recovery:test.recovery,wick:test.wick,
      quality:test.quality,visit:p.outside?'outside':test.swept?'sweep':test.reclaimed?'reclaim':'inside',
      intended:p.target.price,planned:p.target.time,protected:!!p.target.protected,peak:!!row?.x[16]});
    if(!unit)return;
    // One vote for each distinct structural tip at an M5 observation.
    // Take the nearest intact levels plus the intervening swing.
    const levels=rows.filter(r=>r.x[14]&&r.x[8]).sort((a,b)=>a.x[0]-b.x[0]);
    for(const [j,r] of levels.entries()){
      if(j>=5&&!r.x[16])continue;
      const key=[p.anchorTime,p.side,r.time].join('/');
      if(seen.has(key))continue;
      seen.add(key);
      const y=outcome(data,i,p.side,r.price,unit);
      if(y===null)continue;
      examples.push({x:obstacle(r.x),y,anchor:p.anchorTime,time:r.time,price:r.price,side:p.side});
    }
  }};
  const {trades}=simulate(data,bot,s=>{s.frozen=structuredClone(s.model);});
  for(const t of trades){
    const info=pending.get(t.anchorTime);
    assert(info&&t.risk<=rules.maxRisk+1e-8&&t.rr>=2-1e-10&&canEnter(t.entryTime));
    assert(t.zone.formed<=t.anchorTime&&t.confirmed>=t.anchorTime+420&&t.targetTime+300<=t.confirmed);
    const {side,entry,entryTime,confirmed,anchorTime,sl,tp,exitTime,exit,r,risk,rr,result,review,spread,prior,signal,minute,reaction}=t;
    lessons.push({policy,...info,side,entry,entryTime,confirmed,anchorTime,sl,tp,exitTime,exit,r,risk,rr,result,review,spread,
      prior,signal,minute,reaction,source:t.zone.time,formed:t.zone.formed,low:t.zone.low,high:t.zone.high,targetTime:t.targetTime});
  }
  console.log(year,policy,trades.length,examples.length);
}
save('lessons-'+year+'.json',{year,coverage,lessons,examples});
