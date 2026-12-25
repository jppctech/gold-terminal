// Research only. Change the candidate on the confirmation bar before it
// can be visited. A previous zone, even one under test, stays immutable.
import {makeScanner} from '../../../lib/xau-independent.mjs';
import {arrange,rankSources} from './rank.mjs';
import {overlap} from '../refinement/engine.mjs';

const margin=Math.log(1.5);
const far=(b,side)=>side==='long'?b.low:-b.high;
const near=(b,side)=>side==='long'?b.high:-b.low;
export function separation(ranked){
  const winner=ranked[0];
  if(!winner)return -Infinity;
  const alt=ranked.find(t=>overlap(t.zone,winner.zone)<.9);
  return alt?winner.score-alt.score:Infinity;
}
export function select(hist,book,z,model,{broad=false}={}){
  const j=hist.length-3,side=z.side,now=hist.at(-1).time+300;
  if(z.formed!==now||hist[j]?.time!==z.time||z.visiting||z.tests||z.broken)return null;
  const fresh=arrange(hist,j,side,model);
  const best=fresh[0];
  if(!best||best.formed!==now)return null;
  const tip=far(hist[j],side);
  const adjacent=book.filter(t=>t.side===side&&t.time<z.time&&t.time>=z.time-15*300&&
    !t.broken&&!t.visiting&&t.formed<now&&
    ((!t.tests&&overlap(t,best.zone)>=.5)||(far(t,side)>tip&&far(t,side)-tip<t.range)));
  if(adjacent.length){
    const allowed=new Set([z.time,...adjacent.map(t=>t.time)]);
    const [leader,runner]=rankSources(hist,j,side,model,allowed);
    if(leader?.source!==z.time&&runner&&leader.score-runner.score>=margin){
      const old=adjacent.find(t=>t.time===leader.source);
      const a=leader.candidates[0];
      // A fresh pivot can share the old cluster's inside edge only
      // after two more closes. Never move the old box to absorb a sweep.
      if(a.revision&&a.formed===now&&separation(leader.candidates)>=margin&&
         Math.abs(far(a.zone,side)-tip)<=.06*z.range+.01&&near(a.zone,side)>tip&&
         near(a.zone,side)<=near(hist[j],side)+.5*z.range){
        return {band:a.zone,method:a.method,supportTime:old.time,id:a.id};
      }
      if(!old.tests&&overlap(old,best.zone)>=.5)return {defer:true};
    }
  }
  if(separation(fresh)<margin)return null;
  // The second policy also changes ordinary wick and body selections.
  if(!broad&&best.id<2)return null;
  return {band:best.zone,method:best.method,id:best.id};
}

export function customScanner(base,model,{broad=false}={}){
  const scanner=makeScanner(base);
  function createBotState(){
    const s=scanner.createBotState();
    s.policyId=(broad?'broad-3-':'ranking-3-')+s.policyId;
    Object.assign(s.gates,{candidates:0,changed:0,revisions:0,preferredOlder:0,kept:0});
    return s;
  }
  function processMinute(state,b,options){
    const last=state.lastFive;
    scanner.processMinute(state,b,options);
    if(last===state.lastFive)return;
    const hist=state.fives,now=state.lastFive+300,book=state.book.pivots;
    for(const z of book.slice(-2)){
      if(z.formed!==now||z.time!==hist.at(-3)?.time)continue;
      state.gates.candidates++;
      const choice=select(hist,book,z,model,{broad});
      if(choice?.defer){
        book.splice(book.indexOf(z),1);
        state.gates.preferredOlder++;
        continue;
      }
      if(!choice||z.low===choice.band.low&&z.high===choice.band.high){
        state.gates.kept++;
        continue;
      }
      z.low=choice.band.low;
      z.high=choice.band.high;
      z.variant='ranking-3 '+choice.method;
      if(choice.supportTime!=null){
        state.gates.revisions++;
        z.supportTime=choice.supportTime;
      }
      state.gates.changed++;
    }
  }
  return {...scanner,createBotState,processMinute};
}
