// No change to paper execution. The R4 engine still owns stops, targets,
// timestamps, quote validity, pulling back after excess risk and exits.
import {policyFor,bindPolicy} from '../../../lib/xau-policy.mjs';
import {reaction,confirmation} from './features.mjs';
const pct=x=>(x*100).toFixed(1);
export function study(base,model,mode='combined',observe=()=>{}){
  const m5=['reaction','combined'].includes(mode),m1=['minute','combined'].includes(mode);
  const useConfidence=['confidence','combined'].includes(mode);
  if(!['measure','reaction','minute','confidence','combined'].includes(mode))throw Error('Invalid policy');
  function createBotState(){
    const state=base.createBotState();
    state.policyId='confirmation-'+model.id+'-'+mode;
    state.tape=[];
    Object.assign(state.gates,{rejectedM5:0,deniedM1:0,deniedScore:0,resetAfterLoss:0});
    const policy=policyFor(state);
    bindPolicy(state,{...policy,threshold:{entry:0},entry:()=>{
      const {order:p,q}=state.probe;
      const entry=p.side==='long'?q.ask:q.bid;
      // The policy's stop hook has already seen the actual quote.
      // Avoid the clipped entry vector for stop distance and R.
      const stop=state.probe.stop;
      const rr=Math.abs(p.target.price-entry)/stop;
      const values=confirmation(p,state.tape,q,stop,rr);
      const breakout=model.breakout(p.five,values),confidence=model.confidence(p.five,values);
      const denied=m1&&!breakout.pass?'M1':useConfidence&&!confidence.pass?'Score':null;
      state.probe.decision={breakout,confidence,denied,rr,values};
      return denied?-1:confidence.score;
    }});
    const bound=policyFor(state);
    // Reproduce rounding from openPaper, including a prior over-risk stop.
    bindPolicy(state,{...bound,stop:x=>{
      const padding=policy.stop(x);
      const {order:p,q}=state.probe;
      const s=p.side==='long'?1:-1,outer=Math.min(s*p.extreme,s===1?p.zone.low:-p.zone.high);
      const clearance=Math.max(.01,q.ask-q.bid,padding);
      const edge=Math.min(Math.floor((outer-clearance)*100+1e-7)/100,p.retry?s*p.retry.stop:Infinity);
      state.probe.stop=s*(s===1?q.ask:q.bid)-edge;
      return padding;
    }});
    return state;
  }
  function processMinute(s,b,opts={}){
    if(s.lastTime!==null&&b.time<=s.lastTime)return;
    if(s.lastTime!==null&&b.time!==s.lastTime+60)s.tape=[];
    s.tape.push(b);if(s.tape.length>36)s.tape.shift();
    const pending=s.pending;
    const res=base.processMinute(s,b,opts);
    const p=s.pending;
    if(p&&p.anchorTime===b.time-240&&!p.five){
      p.five=reaction(p.zone,p.reaction,s.fives,s.minutes,p.quality).values;
      p.read=model.reaction(p.five);
      p.reason+=' M5 response '+pct(p.read.score)+'/100.';
      observe({type:'M5',anchor:p.anchorTime,source:p.zone.time,side:p.side,read:p.read,denied:m5&&!p.read.pass});
      if(m5&&!p.read.pass){
        s.gates.rejectedM5++;s.vetoed.set(p.side,p.zone);s.pending=null;
        s.lastDecision='M5 follow-through score below the trained threshold.';
      }
    }
    // A close through the far edge invalidates the reference. The first
    // minute back on the defended side can only be the next reference.
    if(m1&&p&&p===pending&&p.previous&&
      (p.side==='long'?b.close<p.zone.low:b.close>p.zone.high)&&!p.retry?.waiting){
      p.previous=null;s.gates.resetAfterLoss++;
    }
    return res;
  }
  function processQuote(s,q){
    const p=s.order;
    if(!p)return base.processQuote(s,q);
    s.probe={order:p,q};
    try{
      const res=base.processQuote(s,q);
      const d=s.probe.decision;
      if(!d)return res;
      observe({type:'entry',anchor:p.anchorTime,source:p.zone.time,side:p.side,time:q.time,read:p.read,...d});
      if(d.denied){
        s.gates['denied'+d.denied]++;
        s.lastDecision=d.denied==='M1'?'Unconvincing M1 break. Waiting for a fresh pair.':'Estimated target score below the trained threshold.';
        if(d.denied==='M1'){
          const {confirmed,prior,...wait}=p;
          s.pending={...wait,previous:null,minute:0,deferred:(p.deferred??0)+1};
        }
      }else if(s.position){
        if(Math.abs(d.rr-s.position.rr)>1e-8)throw Error('Mismatched quote risk');
        const t=s.position;
        t.confirmation={m5:p.read,minute:d.breakout,confidence:d.confidence,deferred:p.deferred??0};
        t.reason+=' Fresh break '+pct(d.breakout.score)+'/100. Target score '+pct(d.confidence.score)+'/100.';
      }
      return res;
    }finally{delete s.probe;}
  }
  return {...base,createBotState,processMinute,processQuote};
}
