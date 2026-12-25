import {readFileSync} from 'node:fs';
import {compileIndependent} from '../../../lib/xau-independent.mjs';
import {get as r4} from '../selection/io.mjs';
import {compile as select} from '../selection/model.mjs';
import {fitted} from '../ranking/io.mjs';
import {compile as geometry} from '../ranking/rank.mjs';
import {scoped} from '../confirmation/scoped.mjs';
import {get as r5} from '../confirmation/io.mjs';
import {compile as confirm} from '../confirmation/model.mjs';


import {scanner} from '../competition/scanner.mjs';


const weights=JSON.parse(readFileSync(new URL('../weights.json',import.meta.url)));
const draw=geometry(fitted('gpu.json')),source=select(r4('gpu.json')),fit=confirm(r5('gpu.json'));
import {aggregateFive} from '../../../lib/xau-zones.mjs';
import {screen,rank} from '../vision/engine.mjs';
import {compile as portable} from '../vision/portable.mjs';
import {get as r7} from '../vision/io.mjs';
import {candidate} from '../selection/origins.mjs';
import {createBook,advance,asTest} from '../structure8/structure.mjs';
import {compile} from '../structure8/rank.mjs';
import {get} from '../structure8/io.mjs';
import {bot as replay8} from '../structure8/bot.mjs';
import {record,blocked,advanceLosses} from './failed.mjs';
import {decider} from './decide.mjs';
const challenger=decider();
const incumbent=rank('all'),score=portable(r7('numeric-weights.json'),r7('manifest.json').margin);
const decide=compile(),policy=get('policy.json').combined;
function choose(pool,order,h){
  if(h.length<10)return order[0];
  const {indices,input}=screen(pool,order,h);
  return indices[score(input,indices.indexOf(order[0])).choice];
}
export function bot(mode,fold=0,observe=()=>{}){
  if(mode==='R8')return replay8(mode,fold);
  if(!['guard','R9','rank'].includes(mode))throw Error('Unrecognized policy');
  const refs=new WeakMap(),model=compileIndependent(weights,fold);
  const previous=(pool,initial,h)=>{
    const {s,book,hits}=refs.get(h);
    if(book.hist.at(-1).time!==h.at(-1).time)throw Error('Diverged M5 clocks');
    let old=initial;
    if(pool.length>=2){
      const {order}=incumbent(pool,initial,h);
      old=pool[choose(pool,order,h)];
    }
    const prior=old&&{...old.zone,source:old.zone.time};
    const options=hits.filter(v=>!s.vetoed.has(v.origin.side));
    const pick=decide(options,prior,'all',policy);
    let {hit,band}=pick;
    // Preserve a defended parent when the old scanner has no proposal.
    if(!prior){
      const parent=options.find(v=>v.origin.carried&&v.origin.defended&&
        book.parents.some(p=>p.time===v.origin.time&&p.side===v.origin.side)&&
        v.bands.some(b=>b.variant==='Defended base'));
      if(parent){hit=parent;band=hit.bands.find(b=>b.variant==='Defended base')}
    }
    if(!hit)return old;
    const t=asTest(hit,band),z=t.zone;
    if(!prior&&(t.outside||(!z.defended&&(z.departure<2||z.prominence<.8||
        !t.first||z.tests>2||pick.margin<1))))return old;
    const next=candidate(t,book.hist,model);
    next.score=next.prior+source.source(next.rankX);
    if(![next.score,next.quality].every(Number.isFinite))throw Error('Invalid ranking');
    return next;
  };
  const rerank=Object.assign((pool,initial,h)=>{
    const old=previous(pool,initial,h);
    if(!old)return old;
    const {book,hits,s,memory}=refs.get(h);
    const time=h.at(-1).time;
    let selected=old;
    if(mode!=='guard'){
      const prior={...old.zone,source:old.zone.time};
      const decision=challenger(hits.filter(v=>!s.vetoed.has(v.origin.side)),prior,book.hist,'all');
      if(decision.hit){
        const next=candidate(asTest(decision.hit,decision.band),book.hist,model);
        next.score=next.prior+source.source(next.rankX);
        if(![next.quality,next.score].every(Number.isFinite))throw Error('Invalid proposal');
        if(!next.outside){
          selected=next;
          observe({action:decision.why,at:time,from:prior.source,to:decision.z.source,
            side:decision.z.side,old:[prior.low,prior.high],now:[decision.z.low,decision.z.high]});
        }
      }
    }
    if(mode!=='rank'){
      const veto=blocked(memory,selected.zone,time);
      if(veto){
        observe({action:'Blocked',at:time,source:selected.zone.time,side:selected.zone.side,
          reason:veto.why,failed:veto.m.time,exit:veto.m.exit});
        return null;
      }
    }
    return selected;
  },{id:'decision9-'+mode});
  const base=scoped(scanner(model,draw,source,{rerank}),{...fit,id:fit.id+'-decision9-'+mode});
  function createBotState(){
    const s=base.createBotState();
    refs.set(s.fives,{s,book:createBook(),hits:[],memory:[]});
    return s;
  }
  function processMinute(s,b,opts){
    if(s.lastTime!==null&&b.time<=s.lastTime)return;
    const ref=refs.get(s.fives);
    if(!ref)throw Error('Unknown replay state');
    if(b.time%300===240&&s.minutes.length===4&&s.lastTime===b.time-60){
      const bar=aggregateFive(s.minutes.concat([b]));
      if(bar){advanceLosses(ref.memory,bar);ref.hits=advance(ref.book,bar)}
    }
    return base.processMinute(s,b,opts);
  }
  function processQuote(s,q){
    const {memory}=refs.get(s.fives);
    if(mode!=='rank'&&s.order&&blocked(memory,s.order.zone,s.order.anchorTime)){
      s.order=null;s.pending=null;s.lastDecision='Failed zone still blocked.';return null;
    }
    const result=base.processQuote(s,q);
    record(memory,result);
    return result;
  }
  return {...base,createBotState,processMinute,processQuote};
}
