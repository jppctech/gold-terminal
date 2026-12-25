import {get,save,records} from './io.mjs';
import {finalLock} from './final-check.mjs';
import {scoped} from './scoped.mjs';
import {earlier,second} from './reserve.mjs';
import {compile} from './model.mjs';
import {revised} from './revised.mjs';
import {original} from './base.mjs';
import {simulate} from '../minutes.mjs';
import assert from 'node:assert/strict';
const model=compile(get('gpu.json'));
const latest=process.argv.includes('--scoped'),mode=latest?'scoped':'revised';
const lock=latest?finalLock():second();
const years=process.argv.slice(2).filter(y=>y!=='--scoped').map(Number);
for(const year of years.length?years:[2015,2016,2011,2012]){
  assert([2011,2012,2015,2016].includes(year));
  const {data}=year<2015?earlier(year):records(year);
  const signals=year<2015?get('run-measure-'+year+'.json').runs[0].ledger.map(t=>({
    a:t.anchorTime,time:t.entryTime,side:t.side,source:t.source
  })):get('samples-'+year+'.json').entries;
  const anchor=new Map(signals.map(e=>[e.a,e.time])),quotes=new Map(signals.map(e=>[e.time,e.a]));
  const status={},events=[],blocks=new Map(),resets=new Map();
  assert.equal(anchor.size,signals.length);
  const watch=e=>{if(anchor.has(e.anchor))events.push(e);};
  const bot=latest?scoped(original(),model,watch):revised(original(),model,mode,watch);
  const wrapped={...bot,processMinute(s,b,opts){
    const end=b.time+60;
    if(anchor.has(b.time-240)&&b.time%300===240){
      const time=anchor.get(b.time-240);
      status[time]={prior:s.position?'Open trade':s.pending?'Previous setup active':s.dayCount>=4?'Daily limit':'No competing position'};
    }
    const at=anchor.get(b.time-240),prior=s.pending,old=s.gates.resetAfterLoss;
    const before=new Map(s.vetoed);
    const inspected=({test})=>{
      const side=signals.find(t=>t.time===at).side;
      const held=s.vetoed.get(side);
      Object.assign(status[at],{held:held?{source:held.time,since:blocks.get(side)}:null,
        selected:test?.zone?.time});
    };
    bot.processMinute(s,b,at?{...opts,inspect:inspected}:opts);
    if(s.gates.resetAfterLoss>old)resets.set(prior.anchorTime,b.time+60);
    for(const [side,z] of s.vetoed)if(z!==before.get(side))blocks.set(side,b.time+60);
    if(anchor.has(b.time-240)&&b.time%300===240){
      const time=anchor.get(b.time-240);
      Object.assign(status[time],{anchorState:s.lastDecision,candidate:s.pending?.zone.time});
    }
    if(quotes.has(end))Object.assign(status[end],{atBreak:s.lastDecision,waitingFor:s.pending?.anchorTime,order:s.order?.anchorTime,reset:resets.get(quotes.get(end))});
  }};
  const {trades}=simulate(data,wrapped,()=>{});
  const expected=get('run-'+mode+'-'+year+'.json').runs[0].ledger;
  const summary=a=>a.map(t=>[t.entryTime,t.side,t.sl,t.tp,t.r]);
  assert.deepEqual(summary(trades),summary(expected));
  save((latest?'scoped-trace-':'trace-')+year+'.json',{status,events,lock});
  console.log(year,signals.length,events.length);
}
