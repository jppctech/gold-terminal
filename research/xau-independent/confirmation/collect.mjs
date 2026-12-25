// R4 is completely unaware of labels and of the future tape. Record
// every available selected test and every actual next-open fill.
import assert from 'node:assert/strict';
import {records,save} from './io.mjs';
import {get as r4} from '../selection/io.mjs';
import {original} from './base.mjs';
import {simulate} from '../minutes.mjs';
import {reaction,confirmation,vector} from './features.mjs';

const years=process.argv.slice(2).map(Number);
assert(years.length&&years.every(y=>[2015,2016,2017,2018,2019,2020,2022,2023,2024].includes(y)));
// Measure a symmetric race from the known decision price. No price
// from a tie, missing minute or unresolved horizon is imputed.
function race(data,start,side,price,unit,limit,ask=false){
  for(let i=start;i<start+limit;i++){
    const r=data[i];
    if(!r||r.time!==data[start].time+(i-start)*60)return null;
    const hi=ask?r.askHigh:r.bar.high,lo=ask?r.askLow:r.bar.low;
    const up=hi>=price+unit-1e-9,down=lo<=price-unit+1e-9;
    if(up||down)return up===down?null:+(side==='long'?up:down);
  }
  return null;
}
for(const year of years){
  const {data}=records(year);
  const five=[],entries=[],bot=original(),tape=[];
  let i=-1,fields,one,obs;
  const wrapped={...bot,processMinute(s,b,opts){
    i++;
    if(tape.at(-1)?.time!==b.time-60)tape.length=0;
    tape.push(b);if(tape.length>36)tape.shift();
    bot.processMinute(s,b,{...opts,inspect:b.time%300===240&&opts.live&&bot.canEnter(b.time+60)&&!s.position?
      ({test,five:bar,target})=>{
        if(!test||!target)return;
        const {values,unit}=reaction(test.zone,bar,s.fives,s.minutes,test.quality);
        fields??=Object.keys(values);
        const y=data[i+1]?.time===b.time+60?race(data,i+1,test.zone.side,b.close,unit,45):null;
        five.push({a:bar.time,x:vector(values).map(v=>+v.toFixed(5)),y});
        if(!s.order&&!s.pending)obs={time:bar.time,values};
      }:null});
  },processQuote(s,q){
    const p=s.order,was=s.position;
    const result=bot.processQuote(s,q);
    if(!was&&s.position){
      const t=s.position;
      assert(p&&obs.time===t.anchorTime&&q.time===data[i+1].time);
      const x=confirmation(p,tape,q,Math.abs(t.entry-t.sl),t.rr);
      one??=Object.keys(x);
      const relief=race(data,i+1,p.side,t.entry,Math.abs(t.entry-t.sl),360,p.side==='short');
      entries.push({time:q.time,side:t.side,a:t.anchorTime,source:t.zone.time,entry:t.entry,
        sl:t.sl,tp:t.tp,score:t.score,x:vector(obs.values),m:vector(x),relief});
    }
    return result;
  }};
  const {trades}=simulate(data,wrapped,()=>{});
  assert.equal(trades.length,entries.length);
  for(const [k,t] of trades.entries()){
    const row=entries[k];
    assert.equal(row.time,t.entryTime);
    Object.assign(row,{r:t.r,exit:t.exitTime});
  }
  if(year<=2016){
    const old=r4('results.json').ledger.filter(t=>t.name==='both'&&t.protocol==='nextOpen'&&t.year===year);
    assert.deepEqual(entries.map(t=>[t.time,t.sl,t.tp,t.r]),old.map(t=>[t.entryTime,t.sl,t.tp,t.r]));
  }
  save('samples-'+year+'.json',{year,fields,one,five,entries});
  console.log(year,five.length,entries.length,entries.filter(t=>t.r>0).length);
}
