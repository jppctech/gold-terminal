// Research extension of the frozen independent M5/M1 state machine.
// Reuse its original quote handling and policy binding for every fill.
import {makeScanner,destination} from '../../../lib/xau-independent.mjs';
import {updateBook} from '../../../lib/xau-structure.mjs';
import {aggregateFive,signFor} from '../../../lib/xau-zones.mjs';
import {featuresFor,observeMarket} from '../../../lib/xau-zone-learning.mjs';
import {zoneVector} from '../../../lib/xau-coach.mjs';
import * as paper from '../../../lib/xau-zone-bot.mjs';
import {draw,choose} from '../selection/origins.mjs';
import {target as structural} from '../selection/target.mjs';

function drop(state,message) {
  state.pending=null;
  state.order=null;
  state.lastDecision=message;
}
function timeEntry(state,bar,five,objective) {
  const p=state.pending, s=signFor(p.side),low=s===1?bar.low:-bar.high;
  const high=s===1?bar.high:-bar.low, far=s===1?p.zone.low:-p.zone.high;
  if(five) {
    if(s*five.close<far) return drop(state,'Lost far edge on M5.');
    const other=objective(state.fives,p.zone);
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


export function scanner(model,geometry,fit,{targets=true,rerank=null}={}){
  const previous=makeScanner(model),cut=model.cut;
  function createBotState(){
    const state=previous.createBotState();
    state.policyId=(rerank?'competition-'+rerank.id+'-':'selection-')+(targets?'combined-':'origins-')+fit.id+'-'+model.id;
    Object.assign(state.gates,{major:0,protected:0,withMinor:0,withMajor:0,under2:0,subset:0});
    return state;
  }
  function objective(hist,z){
    return targets?structural(hist,z,model,fit):destination(hist,z,model);
  }
  function processQuote(state,q){
    const order=state.order;
    const result=previous.processQuote(state,q);
    if(order&&!state.order){
      const t=order.target;
      if(state.position){
        state.position.objective={why:t.why,protected:t.protected,major:t.major,hold:t.hold,
          closerMajor:t.opposition,minor:t.minor};
      }else if(state.lastDecision.includes('below 2R')){
        state.gates.under2++;
        if(t.minor?.length||t.opposition?.length)state.gates.subset++;
        state.lastDecision=state.lastDecision.replace('Nearest opposing zone','Selected objective');
      }
    }
    return result;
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
    if(five){
      state.lastFive=five.time;
      draw(state.book,result,geometry,{refine:true});
    }
    if(five && state.vetoed.size) {
      for(const [id,z] of state.vetoed) {
        if(five.time-z.time>36*3600 || (z.side==='long'?five.low>z.high:five.high<z.low))
          state.vetoed.delete(id);
      }
    }
    if(active&&state.pending) timeEntry(state,bar,five,objective);
    if(result && (inspect || (active && !state.pending && !state.order))) {
      // An adjacent pivot inside the rejected move is not a fresh retest.
      // Require separation from the failed band before rearming that side.
      const fresh=result.tests.filter(t=>!state.vetoed.has(t.zone.side));
      const {pool,test:initial}=choose(fresh,state.fives,model,fit);
      const test=rerank?rerank(pool,initial,state.fives):initial;
      const target=test&&objective(state.fives,test.zone);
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
          if(target.major)state.gates.major++;
          if(target.protected)state.gates.protected++;
          if(target.minor?.length)state.gates.withMinor++;
          if(target.opposition?.length)state.gates.withMajor++;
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
