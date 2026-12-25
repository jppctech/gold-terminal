// Opt-in research engine. No template library, current chart timeframe or broker.
import { fields, updateBook, sourceFeatures, response, padding, destinationRows, pick, intentFeatures } from './xau-structure.mjs';
import { aggregateFive, signFor } from './xau-zones.mjs';
import { bindPolicy } from './xau-policy.mjs';
import { featuresFor, observeMarket } from './xau-zone-learning.mjs';
import { zoneVector } from './xau-coach.mjs';
import * as paper from './xau-zone-bot.mjs';

const sigmoid=x=>1/(1+Math.exp(-x));
export function compileIndependent(artifact,fold=0) {
  const a=artifact?.folds?.[fold];
  if(artifact?.schema!==2 || JSON.stringify(artifact.fields)!==JSON.stringify(fields) ||
     !/^[a-f0-9]{64}$/.test(artifact.digest) || !a || !Number.isFinite(a.cut) || a.cut<=0 || a.cut>=1 ||
     Object.keys(a).length!==Object.keys(fields).length+1) throw Error('Invalid independent artifact');
  const model={cut:a.cut, id:artifact.digest.slice(0,12)+'-'+fold};
  for(const [name,keys] of Object.entries(fields)) {
    const w=a[name]?.slice();
    if(!Array.isArray(w)||w.length!==keys.length+1||!w.every(x=>Number.isFinite(x)&&Math.abs(x)<1e4))
      throw Error('Invalid '+name+' coefficients');
    const bias=w.pop();
    model[name]=x=>{
      if(x.length!==w.length) throw Error('Incorrect '+name+' feature count');
      const v=x.reduce((sum,value,i)=>sum+value*w[i],bias);
      if(!Number.isFinite(v)) throw Error('Nonfinite '+name+' prediction');
      return v;
    };
    if(!fold) {
      const probe=model[name](keys.map((_,i)=>i/(keys.length-1)-.5));
      if(!(Math.abs(artifact.probes?.[name]-probe)<1e-8)) throw Error('Parity failed '+name);
    }
  }
  return Object.freeze(model);
}

// A shelf of adjacent defended bodies that launched the current move is
// direct opposition. Its near edge caps even a distant high-ranked swing.
export function protectedShelf(hist,side) {
  const s=signFor(side);
  const ranges=hist.slice(-20).map(b=>b.high-b.low).sort((a,b)=>a-b);
  const unit=ranges[ranges.length>>1];
  if(!unit || hist.length<5) return null;
  const tip=b=>s===1?b.high:-b.low, body=b=>Math.max(b.open*s,b.close*s);
  const last=hist.at(-1).close*s;
  let best=null;
  for(let i=Math.max(2,hist.length-36);i<hist.length-2;i++) {
    const pivot=hist[i],cluster=hist.slice(i-2,i+1),after=hist.slice(i+1);
    if(after[1].time-cluster[0].time!==1200) continue;
    const far=tip(pivot), near=cluster.map(body).sort((a,b)=>a-b)[1];
    if(near<=last || far<=near || far-near>unit || (best&&best.price*s<=near)) continue;
    if(cluster.some(b=>tip(b)>far || tip(b)<near || Math.abs(body(b)-near)>.35*unit)) continue;
    if(after.some(b=>tip(b)>=near) || Math.min(...after.slice(0,2).map(b=>b.close*s))>far-1.5*unit) continue;
    best={time:pivot.time,price:near*s,protected:true};
  }
  return best;
}
export function destination(hist,z,model) {
  const pool=destinationRows(hist,z),chosen=pick(pool,model.target);
  const shelf=protectedShelf(hist,z.side);
  if(!chosen) return shelf;
  const s=signFor(z.side);
  if(shelf&&s*(shelf.price-chosen.price)<0) return shelf;
  const minor=pool.filter(o=>s*(o.price-chosen.price)<0).map(o=>({time:o.time,price:o.price}));
  return {time:chosen.time,price:chosen.price,minor};
}
export function assess(tests,hist,model) {
  const pool=tests.map(t=>{
    const x=response(t,hist);
    const outlook=sigmoid(model.direction(x));
    const intent=sigmoid(model.intent(intentFeatures(x)));
    // A sweep into an adverse leg needs more evidence as that leg grows.
    // A full recovery removes the adjustment. This is a score, not odds.
    const pressure=t.swept?Math.max(0,-x[6])*(1-x[0]):0;
    const quality=intent/(1+pressure);
    return {...t,x:sourceFeatures(t,hist),recovery:x[0],wick:x[1],quality,intent,pressure,outlook,
      strong:quality>=model.cut};
  });
  const test=pick(pool,model.source);
  return {pool,test,target:test&&destination(hist,test.zone,model)};
}
function drop(state,message) {
  state.pending=null;
  state.order=null;
  state.lastDecision=message;
}
function timeEntry(state,bar,five,model) {
  const p=state.pending, s=signFor(p.side),low=s===1?bar.low:-bar.high;
  const high=s===1?bar.high:-bar.low, far=s===1?p.zone.low:-p.zone.high;
  if(five) {
    if(s*five.close<far) return drop(state,'Lost far edge on M5.');
    const other=destination(state.fives,p.zone,model);
    if(other && s*(other.price-p.target.price)<0) p.target=other;
  }
  if(high>=s*p.target.price) return drop(state,'Target already reached.');
  p.extreme=s*Math.min(low,s*p.extreme);
  if(p.retry) {
    if(low<=s*p.retry.stop) return drop(state,'Crossed stop during pullback.');
    if(p.retry.waiting) {
      if(bar.time<p.retry.after) return;
      const near=s===1?p.zone.high:-p.zone.low;
      if(!p.retry.away || low>near || high<far) {
        if(low>near) p.retry.away=true;
        return;
      }
      p.retry.waiting=false;
      p.retry.reference=bar.time;
    }
  }
  const previous=p.previous;
  p.previous=bar;
  p.minute++;
  if(s*bar.close<far || !paper.confirmsEntry(p.side,previous,bar)) return;
  const prior=s===1?previous.high:previous.low;
  state.order={...p,prior,confirmed:bar.time+60,reason:p.reason+' Fresh M1 break on minute '+p.minute+'.'};
  state.pending=null;
  state.lastDecision='Checking the next quote.';
}

export function makeScanner(model,{ungated=false}={}) {
  const cut=ungated?0:model.cut;
  function createBotState() {
    const state=paper.createBotState();
    state.book={hist:state.fives,pivots:[]};
    state.policyId='independent-'+model.id+(ungated?'-unfiltered':'');
    state.frozen=structuredClone(state.model);
    state.gates={screened:0,weak:0,missing:0};
    state.vetoed=new Map();
    // Shared execution owns risk, timing, position limits, quotes and exits.
    // Target re-evaluation is handled above, using only closed M5 history.
    return bindPolicy(state,{threshold:{entry:cut},refined:true,
      entry:()=>state.checking.quality,
      stop:()=>{
        const p=state.checking;
        const x=padding({zone:p.zone,bar:p.reaction,extreme:p.extreme},p.spread);
        return Math.max(.01,Math.expm1(Math.min(6,model.buffer(x))));
      }});
  }
  function processQuote(state,q) {
    if(!state.order || !q || ![q.bid,q.ask,q.time].every(Number.isFinite) ||
      q.bid<=0 || q.bid>q.ask || q.time<state.order.confirmed) return paper.processQuote(state,q);
    const p=state.order, s=signFor(p.side);
    // A lost break is stale even if the outer line still holds.
    if(s*(q.bid-p.prior)<=0) {
      drop(state,'Lost the confirming M1 break before the fill.');
      return null;
    }
    state.checking={...p,spread:q.ask-q.bid};
    try {return paper.processQuote(state,q);}
    finally {delete state.checking;}
  }
  function processMinute(state,input,{live=false,onReactions,inspect}={}) {
    const {time,open,high,low,close,tick_volume}=input,end=time+60;
    if(!Number.isInteger(time)||time%60||![open,high,low,close].every(Number.isFinite)||
       low<=0||low>Math.min(open,close)||high<Math.max(open,close)) throw Error('Invalid M1');
    if(state.lastTime!==null && time<=state.lastTime) return;
    const gap=state.lastTime!==null && time!==state.lastTime+60;
    const day=Math.floor((end+19800)/86400);
    if(day!==state.day) {state.day=day;state.dayCount=0;}
    const active=live&&!gap&&paper.canEnter(end)&&!state.halted&&!state.position&&state.dayCount<paper.rules.daily;
    if(!active&&(state.pending||state.order)) drop(state,'No active entry window.');
    if(state.order) drop(state,'Expired quote.');
    if(gap || time%300===0) state.minutes=[];
    const bar={time,open,high,low,close,tick_volume:tick_volume??null};
    state.minutes.push(bar);
    const five=aggregateFive(state.minutes);
    const result=five?updateBook(state.book,five,model):null;
    if(five) state.lastFive=five.time;
    if(five && state.vetoed.size) {
      for(const [id,z] of state.vetoed) {
        if(five.time-z.time>36*3600 || (z.side==='long'?five.low>z.high:five.high<z.low))
          state.vetoed.delete(id);
      }
    }
    if(active&&state.pending) timeEntry(state,bar,five,model);
    if(result && (inspect || (active && !state.pending && !state.order))) {
      // An adjacent pivot inside the rejected move is not a fresh retest.
      // Require separation from the failed band before rearming that side.
      const fresh=result.tests.filter(t=>!state.vetoed.has(t.zone.side));
      const {pool,test,target}=assess(fresh,state.fives,model);
      inspect?.({five,formed:result.formed,pool,test,target});
      if(pool.length) onReactions?.(pool,state.fives);
      if(active && !state.pending && !state.order && test) {
        state.gates.screened++;
        if(test.quality<cut) {
          state.gates.weak++;
          state.vetoed.set(test.zone.side,test.zone);
          state.lastDecision='Weak M5 rejection below learned threshold.';
        } else if(!target) {
          state.gates.missing++;
          state.lastDecision='No prior structural objective.';
        } else {
          const {options,...zone}=test.zone;
          const side=zone.side;
          state.pending={zone,side,anchorTime:five.time,minute:0,previous:null,
            extreme:test.extreme,target,features:featuresFor(test,state.market),
            chart:zoneVector(zone,five,state.fives),quality:test.quality,rejection:test.quality,
            reaction:five,outside:test.outside,
            reason:side+' '+zone.variant+' '+zone.low+'–'+zone.high+'. M5 '+(test.swept?'sweep':'touch')+
              ', intent '+Math.round(test.quality*100)+'/100.'};
          state.lastDecision=state.pending.reason;
        }
      }
    }
    observeMarket(state.market,bar);
    state.lastTime=time;
    state.observations++;
    if(live) state.liveMinutes++;
  }
  return {createBotState,processMinute,processQuote,canEnter:paper.canEnter,interruptBot:paper.interruptBot};
}
