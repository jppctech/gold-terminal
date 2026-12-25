// Formation is causal. An extension receives its own ID and clock, and
// must depart and return again. An active trade never inherits a later box.
import {arrange} from '../ranking/rank.mjs';
import {fields as base,sourceFeatures,response,intentFeatures} from '../../../lib/xau-structure.mjs';
import {signFor} from '../../../lib/xau-zones.mjs';
import {sourceShape} from '../../../lib/xau-coach.mjs';

const tip=(b,s)=>s===1?b.low:-b.high;
const top=(b,s)=>-tip(b,-s);
const span=b=>b.high-b.low;
const clip=n=>Math.max(-3,Math.min(3,n));
const median=a=>a.sort((a,b)=>a-b)[a.length>>1];
const sig=x=>1/(1+Math.exp(-x));
const key=o=>o.side+'-'+o.time;

export function pair(hist,side){
  const last=hist.slice(-5);
  if(last.length<5||last[4].time-last[0].time!==1200)return null;
  const [a,b,c,d,e]=last,s=signFor(side),p=tip(c,s),q=tip(d,s);
  const local=hist.slice(-20),u=median(local.map(span));
  if(!u||!span(c)||!span(d)||q>=p||q<p-u||tip(e,s)<q)return null;
  const against=s*(c.open-c.close),reversal=(d.close-d.open)*s;
  const left=p<=Math.min(tip(a,s),tip(b,s));
  // A lower wick alone is insufficient. Require the second member
  // to reclaim the first body, followed by an actual move away.
  if(!left||against<=0||reversal<=0||d.close*s<=s*c.close||e.close*s<=p+u||
     Math.max(e.close*s,d.close*s)<c.open*s)return null;
  const past=local.slice(0,-3),time=c.time;
  return {time,id:side+'-'+time,side,origin:'swing',range:u,formed:e.time+300,
    sourceShape:sourceShape(side,c,past),cluster:2,prior:Math.max(...past.map(b=>top(b,s))),
    prominence:past.filter(b=>tip(b,s)>=p).length/past.length,wick:Math.min(c.open*s,c.close*s)-p,size:span(c),
    peak:Math.max(top(d,s),top(e,s)),away:Math.max(d.close*s,e.close*s),
    bodyTime:d.time,paired:true,tests:0,visiting:false,armed:false,lastVisit:0,broken:0,
    departure:0,worst:Infinity};
}
function install(z,choice,hist){
  const s=signFor(z.side);
  z.low=choice.zone.low;z.high=choice.zone.high;
  z.variant=choice.method;
  z.family=choice.id;
  z.evidence=choice.edgeEvidence;
  const i=hist.findLastIndex(b=>b.time===z.time);
  const launch=hist.slice(i+1,i+5);
  z.launch=(Math.max(...launch.map(b=>b.close*s))-tip(z,s))/z.range;
  z.clearance=(Math.max(...launch.map(b=>b.close*s))-z.prior)/z.range;
}
function options(hist,j,side,geometry){
  const ranked=arrange(hist,j,side,geometry);
  if(!ranked.length)return [];
  const first=ranked[0];
  first.edgeEvidence=clip(first.score-(ranked[1]?.score??first.score));
  return ranked;
}
export function draw(book,result,geometry,{refine=false}={}){
  const h=book.hist,j=h.length-3,now=h.at(-1).time+300;
  if(j<2)return;
  const made=result.formed.slice();
  for(const side of ['long','short']){
    if(made.some(z=>z.side===side))continue;
    const z=pair(h,side);
    if(!z)continue;
    const s=signFor(side),a=h[j],b=h[j+1];
    const lo=tip(b,s),hi=top(a,s);
    if(hi-lo>2.6*z.range)continue;
    install(z,{zone:{low:s===1?lo:-hi,high:s===1?hi:-lo},method:'Paired reversal',id:3,edgeEvidence:1},h);
    book.pivots.push(z);result.formed.push(z);
  }
  for(const z of made){
    const ranked=options(h,j,z.side,geometry);
    const [best]=ranked;
    const s=signFor(z.side),p=tip(h[j],s);
    if(best?.formed===now){
      let selected=best;
      // A large full candle can engulf the entire first departure.
      // If the previous width model preferred the wick, retain that
      // alternative for outsized bars. No stop or quote is known here.
      if(refine&&best.id===0&&z.variant==='wick'&&z.size>=6)
        selected=ranked.find(o=>o.id===1)??best;
      if(refine&&z.origin==='base'&&best.id===0){
        const inside=Math.max(s*h[j].open,s*h[j].close);
        if(inside>p&&inside-p<span(h[j])*.6){
          selected={zone:{low:s===1?p:-inside,high:s===1?inside:-p},
            id:4,edgeEvidence:1,method:'Impulse body'};
        }
      }
      install(z,selected,h);
    }
    // A more extreme, confirmed pivot may establish a new cluster
    // with an earlier defended candle. Preserve the old band and its tests.
    for(const old of book.pivots.slice()){
      const age=(z.time-old.time)/300;
      if(age<3||age>36||old.side!==z.side||old.broken||old.supportTime||old.paired||
         !(p<tip(old,s)&&p>=tip(old,s)-old.range)||h[j-age]?.time!==old.time)continue;
      const from=j-age;
      const [choice]=options(h,from,z.side,geometry);
      if(!choice?.revision||choice.formed!==now||Math.abs(tip(choice.zone,s)-p)>.08*old.range+.01)continue;
      const next={...old,id:key(old)+'-'+z.time,supportTime:z.time,formed:now,tests:0,armed:false,
        broken:0,visiting:false,lastVisit:0,worst:Infinity,departure:0,peak:z.peak,away:z.away};
      install(next,choice,h);
      book.pivots.push(next);result.formed.push(next);
    }
  }
}

export const sourceFields=[...base.source,'pair','extended','impulse','half','double','ordinary','wick','inner',
  'overrun','nested','newLeg','drive','distinct','closeLeft','fresh','rejected','weakFollow','selectedWidth',
  'pairedSwing','shelfSwing','extendedTurn','tipDrive','together','earlyBreak','swingHeight','smallerBase','cutWick',
  'cleanImpulse','recentApproach','priorRank','secondTurn','doubleLaunch','departureFromInside','testedInside','agePenalty'];
export function candidate(test,hist,base){
  const z=test.zone,s=signFor(z.side),u=z.range,b=test.bar;
  const sx=sourceFeatures(test,hist),rx=response(test,hist),swept=test.swept;
  const intent=sig(base.intent(intentFeatures(rx))),pressure=swept?Math.max(0,-rx[6])*(1-rx[0]):0;
  const quality=intent/(1+pressure),strong=quality>=base.cut;
  const pair=+(z.family===3),late=+!!z.supportTime,half=+(z.family===2),joint=+!!z.paired;
  const impulse=+(z.variant==='Impulse shelf'),swing=sx[10],distance=sx[16],width=span(z)/u;
  const launch=z.launch??0,drive=z.clearance??0,delta=(top(z,s)-tip(b,s))/u;
  const clean=sx[28],ratio=z.size/u,prior=base.source(sx);
  const extras=[pair,late,impulse,half,joint,+(z.family===0),+(z.family===1),delta,
    Math.max(0,-delta+width),Math.abs(delta-.5*width),launch,drive,z.evidence??0,
    z.prominence*clean,+test.first,rx[0],Math.min(0,launch-1),width,
    swing*pair,swing*impulse,swing*late,distance*launch,+!!(z.cluster>=2),+(drive>0),
    ratio*swing,z.wick/u,z.wick/z.size*half,clean*launch,rx[6],swing*z.prominence,
    +test.reversal,pair*launch,sx[5]-width,+(!test.outside&&!test.reclaimed),sx[30]];
  // The base scorer is a residual prior. Strong paired and impulse
  // candles have defending evidence that its original inputs could not see.
  const bias=prior*.38+.6*swing+.65*pair+.85*impulse+.8*late+.35*joint;
  return {...test,x:sx,rankX:[...sx,...extras].map(clip),prior:bias,quality,intent,pressure,
    strong,recovery:rx[0],wick:rx[1],outlook:sig(base.direction(rx))};
}
export function choose(tests,hist,base,fit){
  const pool=tests.map(t=>candidate(t,hist,base));
  for(const t of pool)t.score=t.prior+(fit?fit.source(t.rankX):0);
  const ranked=pool.slice().sort((a,b)=>b.score-a.score);
  const lead=ranked[0];
  if(!lead)return {pool,test:null};
  // A pair competes with its own second candle. Treat the original
  // launch as the anchor only if both bodies mattered, the second
  // range expanded, and the pattern broke the preceding swing.
  const adjacent=ranked.find(t=>{
    const z=t.zone,b=lead.zone;
    if(!z.paired||b.side!==z.side||b.time!==z.time+300||b.supportTime||
       !(z.clearance>0)||lead.score-t.score>Math.log(4))return false;
    const j=hist.findLastIndex(o=>o.time===z.time),a=hist[j],c=hist[j+1];
    return c&&span(c)>span(a)&&[a,c].every(o=>Math.abs(o.close-o.open)>.5*span(o));
  });
  // Prefer a defended multi-bar shelf over an overlapping later
  // minor wick on a near tie. Give independent swings their own vote.
  const cluster=ranked.find(t=>{
    const z=t.zone,b=lead.zone;
    return !z.paired&&(z.family===3||z.variant==='Impulse shelf')&&
      z.side===b.side&&z.time<b.time&&z.tests>1&&t.x[28]&&t.x[16]<1&&
      b.low<=z.high&&b.high>=z.low&&(b.family===1||z.variant==='Impulse shelf')&&
      lead.score-t.score<1;
  });
  // A new, independently launched swing can be the distal support
  // for an older band. Keep its own clock when both explain the test.
  const tipOrigin=lead.zone.supportTime&&ranked.find(t=>t.zone.time===lead.zone.supportTime&&
    t.zone.side===lead.zone.side&&!t.zone.supportTime&&t.zone.origin==='swing'&&
    lead.score-t.score<Math.log(2)&&t.x[28]);
  const impulse=ranked.find(t=>t.zone.variant==='Impulse body'&&t.x[28]&&t.first&&
    t.x[16]<.15&&t.zone.launch>1.25&&lead.score-t.score<1);
  return {pool,test:impulse??adjacent??cluster??tipOrigin??lead};
}
