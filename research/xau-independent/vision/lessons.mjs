import {records,get as history} from '../confirmation/io.mjs';
import {gzipSync} from 'node:zlib';
import {writeFileSync} from 'node:fs';
import {file,save} from './io.mjs';
import {bot,screen} from './engine.mjs';
import {canEnter} from '../../../lib/xau-zone-bot.mjs';
import assert from 'node:assert/strict';

// This ledger records attribution. Model preferences and price races are weak
// evidence, never accepted drawings, executed trades or supervised visual labels.
const origins=[],reaction=[],minute=[],passes=[],rejects=[],orders=[];
const keys=new Set();
const scanner=bot((pool,order,h)=>{
  if(order.length<3||origins.length>=5000)return order[0];
  const {id,indices,input}=screen(pool,order,h);
  if(!keys.has(id)){
    keys.add(id);
    origins.push({id,input,teacher:indices.indexOf(order[0]),rivals:order.slice(1,3).map(i=>indices.indexOf(i))});
  }
  return order[0];
});
for(const year of [2017,2018,2019,2020,2022,2023]){
  const samples=history('samples-'+year+'.json');
  if(origins.length<5000){
    const s=scanner.createBotState(),{data}=records(year);
    for(const {bar:b} of data){
      scanner.processMinute(s,b,{inspect:b.time%300===240&&canEnter(b.time+60)?()=>{}:null});
      if(origins.length>=5000)break;
    }
  }
  for(const t of samples.five){
    const arr=t.y===1?passes:t.y===0?rejects:null;
    if(arr&&arr.length<5000)arr.push(t);
  }
  if(minute.length<10000){
    const seen=new Set();
    for(const r of history('aux-'+year+'.json')){
      if(seen.has(r.time))continue;
      seen.add(r.time);minute.push(r);
      if(minute.length===10000)break;
    }
  }
  for(const {time,side,entry,sl,tp,r} of samples.entries)
    orders.push({time,side,entry,sl,tp,r});
  if(!reaction.length)reaction.push(samples.fields,samples.one);
}
const examples={origins,passes,rejects,minute,orders,columns:reaction};
const stats={origins:origins.length,rivalPairs:2*origins.length,
  constructiveM5:passes.length,adverseM5:rejects.length,freshM1:minute.length,
  simulations:orders.length,positive:orders.filter(t=>t.r>0).length,negative:orders.filter(t=>t.r<0).length};
assert(origins.every(x=>x.teacher>=0&&x.rivals.every(i=>i>=0&&x.teacher!==i)));
writeFileSync(file('reference.gz'),gzipSync(JSON.stringify(examples)));
save('reference.json',stats);
console.log(stats);
