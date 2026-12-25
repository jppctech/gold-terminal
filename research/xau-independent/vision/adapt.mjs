import {get,save} from './io.mjs';
import {bars} from '../journal.mjs';
import {epoch} from '../../xau-coach/tape.mjs';
import {carryDemand} from './carry.mjs';
import {overlap} from '../refinement/engine.mjs';
import {screen,bot} from './engine.mjs';


// Separate post-study fit. Label only generated proposals, never inject
// the trader rectangle as a choice. Truth data only enters the label.
const inputs=[],audit=[];
for(const row of get('study.json').rows){
  if(!row.anchor||!row.band.every(Number.isFinite)||row.zoneLabel!==1)continue;
  const anchor=epoch(row.anchor),end=anchor+240;
  const past=bars('5m',anchor-7*86400,anchor);
  if(!past.length||past.at(-1).time!==anchor) continue;
  let choices=[];
  const model=bot((p,o)=>o[0]),s=model.createBotState();
  for(const b of bars('1m',anchor-36*3600,end)){
    model.processMinute(s,b,{inspect:b.time===end?({pool})=>{choices=pool.map(i=>i.zone)}:null});
  }
  // Broken bands may no longer be in the active book. Retain displaced context
  // and earlier session demand as additional candidates for either direction.
  const last=past.at(-1);
  function distance(z){return Math.max(0,z.low-last.high,last.low-z.high)}
  const zones=[...choices,...carryDemand(past),...s.book.pivots].filter(z=>z.time<anchor&&z.formed<=anchor);
  const unique=[...new Map(zones.map(z=>[[z.time,z.side,z.low,z.high].join('/'),z])).values()];
  const selected=unique.sort((a,b)=>distance(a)-distance(b)).slice(0,4);
  const proposed=selected.map(({side,low,high,time})=>({side,low,high,time}));
  if(!selected.length){audit.push({id:row.id,reason:'empty'});continue}
  const label=z=>z.side===row.side&&overlap(z,{low:row.band[0],high:row.band[1]})>=.90;
  const total=selected.length,indices=selected.map((v,i)=>i);
  const fit=selected.findIndex(label);
  audit.push({id:row.id,total,fit,proposed});
  if(fit<0)continue; // Missing journal drawing is not a confirmed skip.
  const shown=screen(selected.map(zone=>({zone})),indices,past);
  inputs.push({id:row.id,input:shown.input,label:shown.indices.indexOf(fit)});
}
save('adapt.json',{inputs,audit});
console.log(inputs.length,audit.length,audit.slice(-2).map(x=>[x.id,x.total,x.fit]));
