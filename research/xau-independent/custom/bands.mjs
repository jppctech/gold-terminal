// Signed integer cents make the midpoint rule the same on both sides.
// Two subsequent closes confirm the base. A later version has its own time.
import {overlap,unpack} from '../refinement/engine.mjs';
const bounded=x=>Math.max(-3,Math.min(3,x));
const cents=x=>Math.round(100*x);
const dot=(x,w)=>x.reduce((s,v,i)=>s+v*w[i],0);
const median=a=>a.sort((x,y)=>x-y)[a.length>>1];
export const fields={
  source:['original','lag','gap','depth','left','right','launch','failed','signedBody','recovery','wick','bodySize','neighbors','backedImpulse','nextMoves','smallerAtTip','stranded','lagSigned','outside','localRange','deeperTurn','smallSame','strongClose','impulseCluster'],
  family:['whole','tail','cut','combined','shelf','extended','wholeSize','tailSize','cutSize','wickRatio','longWick','wickRange','against','bodyCut','bigBody','compact','smallPair','outerPair','narrow','neighbors','tipNearHalf','pairedDeparture','sizeWick','smallTail','tipImpulse','edgeContact','otherWick'],
  edge:['width','difference','gap','pair','bodyPair','tip','body','extension','tipCount','bodyCount','extremeCount','offCenter','broad','close','half','sweep','later','pairedTip']
};
function signed(b,s){
  const p=s===1?cents(b.low):-cents(b.high),h=s===1?cents(b.high):-cents(b.low);
  const o=s*cents(b.open),c=s*cents(b.close),a=Math.min(o,c),d=h-p;
  return {time:b.time,p,h,o,c,a,d,w:a-p,k:Math.abs(c-o)};
}
function context(bars,i,side){
  if(i<2||i+2>=bars.length||bars[i+2].time-bars[i-2].time!==1200)return null;
  const s=side==='long'?1:-1;
  const v=bars.slice(Math.max(i-18,0),i+3).map(b=>signed(b,s)),b=v.at(-3);
  const u=median(v.slice(0,-3).map(o=>o.d));
  if(!(u>0&&b.d>0))return null;
  const before=v.slice(0,-3).filter(o=>o.time>=b.time-8*300),after=v.slice(-2),local=before.concat(after);
  const near=local.filter(o=>Math.abs(o.p-b.p)<=.18*u).length;
  return {u,s,b,before,after,local,near,side,formed:after[1].time+300};
}
export function sourceOptions(bars,j,side){
  const pivot=context(bars,j,side);
  if(!pivot)return [];
  const {u,b:ref}=pivot,choices=[];
  for(let i=Math.max(2,j-15);i<=Math.min(bars.length-3,j+15);i++){
    if(bars[i].time-bars[j].time!==(i-j)*300)continue;
    const c=context(bars,i,side);
    if(!c)continue;
    const {b,before,after,near}=c;
    const gap=(ref.p-b.p)/u;
    if(Math.abs(gap)>2.5)continue;
    const [n,m]=after,peak=Math.max(n.c,m.c),dist=Math.abs(i-j);
    const turn=before.slice(-2).concat(after).every(y=>y.p>=b.p);
    const deeper=turn&&gap>.05&&gap<1.5&&b.d>1.35*u&&peak-b.p>1.45*u;
    const adjacent=dist===1&&Math.abs(gap)<.08&&b.d<ref.d*.65&&peak-b.p>u;
    const closeTurn=turn&&gap>.1&&dist<=6&&b.d>ref.d&&peak-b.p>u;
    const cluster=near>=2&&b.c-b.o>u&&gap>.1&&dist<=6;
    const x=[+Boolean(i===j),Math.log1p(dist),Math.abs(gap),gap,
      +before.slice(-2).every(y=>y.p>=b.p),+after.every(y=>y.p>=b.p),(peak-b.p)/u,
      +(b.c<b.o&&n.c>=b.o),(b.c-b.o)/u,(peak-b.h)/u,b.w/b.d,b.k/u,near/2,
      Math.min(near,2)*Math.max(0,b.c-b.o)/u,(n.c-n.o)/u,
      +(Math.abs(gap)<.08&&b.d<ref.d*.65),+(m.c<b.p),(i-j)/8,+(gap>.15),b.d/u,
      3*deeper,3*adjacent,3*closeTurn,3*cluster].map(bounded);
    // A matching tip immediately before a much larger engulfing bar
    // merits a distinct prior when it launched in the same direction.
    const prior=adjacent&&i<j&&n.c>n.o?3:0;
    choices.push({i,source:b.time,formed:Math.max(pivot.formed,c.formed),x,prior});
  }
  return choices;
}
export function families(bars,i,side){
  const ctx=context(bars,i,side);
  if(!ctx)return [];
  const {s,b,u,local,after,near,formed}=ctx,{p,h,w,d,a,k}=b;
  const size=d/u,tail=w/d,body=k/u;
  const mid=p+Math.ceil(d/2);
  const tips=local.filter(o=>Math.abs(o.p-mid)<.1*d);
  const backing=local.filter(o=>Math.abs(o.p-p)<.12*u);
  const by=new Map(),seen=new Set();
  function add(l,r,id,method,lag=0,available=formed){
    if(r<=l||seen.has(l+','+r)||id>=3&&(r-l>2.6*u||r-l<.15*u||l<p-u))return;
    seen.add(l+','+r);
    const zone={side,source:b.time,low:(s===1?l:-r)/100,high:(s===1?r:-l)/100};
    const width=(r-l)/u;
    const tipCount=local.filter(o=>Math.abs(o.p-r)<.1*u).length;
    const bodyCount=local.filter(o=>Math.abs(o.a-r)<.1*u).length;
    const extremes=local.filter(o=>Math.abs(o.p-l)<.1*u).length;
    const x=[width,Math.abs(1-width),Math.abs(lag),+(id===3),+(method==='Body pair'),
      +(method==='Wick to wick'),+(method==='Body shelf'),+(id===5),tipCount,bodyCount,
      extremes,Math.abs(r-mid)/u,Math.max(0,width-1.2),Math.abs(r-a)/u,+(id===2),(p-l)/u,
      +(available>formed),+(method==='Impulse shelf')].map(bounded);
    if(!by.has(id))by.set(id,[]);
    const prior=(method==='Impulse shelf'?2:0)+(method==='Wick to wick'?1:0)+(method==='Two candles'?1:0);
    by.get(id).push({zone,method,formed:available,x,prior});
  }
  add(p,h,0,'Full candle');
  add(p,a,1,'Wick');
  add(p,mid,2,'Outer half');
  // An impulse with several near-equal tips can extend a half band
  // to the neighbouring wick or to a narrow common rejection shelf.
  if(b.c>b.o&&backing.length>=2&&body>1&&size>1.5){
    add(p,p+Math.ceil(.55*d),4,'Impulse shelf');
  }
  for(const o of local){
    const lag=(o.time-b.time)/300;
    if(o.p>h+.3*u||o.p<p-u)continue;
    if(Math.abs(lag)===1){
      add(Math.min(p,o.p),Math.max(h,o.h),3,'Two candles',lag);
      add(Math.min(p,o.p),Math.max(b.o,b.c,o.o,o.c),3,'Body pair',lag);
    }
    if(o.p>p)add(p,o.p,4,'Wick to wick',lag);
    if(o.a>p)add(p,o.a,4,'Body shelf',lag);
    if(o.p<p){
      add(o.p,a,5,'Extended wick',lag);
      add(o.p,mid,5,'Paired half',lag);
      for(const n of after)add(o.p,n.c,5,'Paired close',lag);
      add(o.p,p,5,'Outer tips',lag);
      add(o.p,h,5,'Wider base',lag);
    }
  }
  // Wider context is a second, explicitly dated version. A later sweep
  // requires a turn and two more closes. Never backdate the updated edges.
  for(let k=Math.max(2,i-24);k<=Math.min(i+36,bars.length-3);k++){
    if(k>=i-8&&k<=i+2)continue;
    const o=signed(bars[k],s),lag=k-i;
    if(o.time-b.time!==lag*300||o.p>=p||o.p<p-u)continue;
    const next=bars.slice(k+1,k+3).map(o=>signed(o,s));
    if(next[1].time-o.time!==600||next.some(t=>t.p<o.p)||Math.max(...next.map(t=>t.c))<=p)continue;
    const available=Math.max(formed,next[1].time+300);
    add(o.p,a,5,'Confirmed wick',lag,available);
    const pad=Math.round(.05*u);
    if(pad>0&&a>p)add(o.p-pad,a+pad,5,'Buffered wick',lag,available);
    add(o.p,h,5,'Confirmed full',lag,available);
    add(o.p,after[0].c,5,'Confirmed close',lag,available);
    add(o.p,after[1].c,5,'Confirmed follow-through',lag,available);
  }
  return [...by].map(([id,options])=>{
    const f=+(id===0),t=+(id===1),c=+(id===2),pair=+(id===3),shelf=+(id===4),out=+(id===5);
    const narrow=!!(d<=.8*u),engulf=after[0].c>=b.o&&b.c<b.o;
    const x=[f,t,c,pair,shelf,out,f*Math.log(size),t*Math.log(size),c*Math.log(size),
      t*(tail-.35)*3,t*Number(w>=.6*k),t*w/u,f*Number(engulf),c*body,c*Number(body>1&&tail<.35),
      f*Number(narrow),pair*Math.max(0,1-size)*3,pair*Number(after[0].p<p),t*Number(narrow),
      out*near,shelf*tips.length,pair*(after[1].c-h)/u,t*Number(size>1.35&&w>=.6*k),
      f*Number(size<1.25&&w>=.6*k),c*Number(backing.length>=2&&b.c>b.o),
      shelf*near,t*(d-w-k)/d].map(bounded);
    // Scale and wick preferences from the notes act as soft logit offsets.
    // Learn residuals, including exceptions, from the held-in rows only.
    const large=bounded(4*(size-1.35)),longTail=w>=.60*k;
    const push=(Math.max(...after.map(t=>t.c))-p)/u;
    const half=body>1&&tail<.30&&size>1.35&&size<2.6;
    const paired=size<.8&&tail>.55&&after[0].p>p&&after[0].p<a+.15*u&&after[0].c>h;
    const contact=tips.some(t=>Math.abs(t.time-b.time)<=600);
    const backedCut=half&&(contact||size>1.75)&&tail>.15;
    const shallow=push<size&&tail<.45;
    const backed=options.some(o=>o.method==='Impulse shelf');
    const prior=[
      1.2-large*.65+(shallow?1.5:0),
      .55*large+(longTail?.9:-.6)+(tail>.25?.5:0)+(tail>.45?.8:0),
      backedCut?2.4:half?.3:-1.5,
      paired?3:-1.4,
      backed?2.8:-1,
      -1
    ][id];
    return {id,x,options,size,body,tail,formed,prior};
  });
}
export function compile(raw,fold='all'){
  if(raw.version!==2||JSON.stringify(raw.fields)!==JSON.stringify(fields)||!/^[0-9a-f]{64}$/.test(raw.digest))throw Error('Invalid custom model');
  const out={};
  for(const [h,f] of Object.entries(fields)){
    const w=raw.folds[fold]?.[h];
    if(!Array.isArray(w)||w.length!==f.length||!w.every(x=>Number.isFinite(x)&&Math.abs(x)<100))throw Error('Bad head '+h);
    out[h]=Object.freeze(w.slice());
  }
  return Object.freeze(out);
}
function rank(rows,weights){
  const logits=rows.map(o=>dot(o.x,weights)+o.prior),max=Math.max(...logits);
  const sum=logits.reduce((s,x)=>s+Math.exp(x-max),0);
  return rows.map((o,i)=>({...o,support:Math.exp(logits[i]-max)/sum})).sort((a,b)=>b.support-a.support);
}
export function shapes(bars,i,side,model){
  return rank(families(bars,i,side),model.family).flatMap(f=>
    rank(f.options,model.edge).map((o,i)=>({zone:o.zone,method:o.method,formed:o.formed,
      family:f.id,size:f.size,body:f.body,tail:f.tail,support:f.support,edge:o.support,first:i===0,
      merit:f.support*Math.sqrt(o.support)}))).sort((a,b)=>b.merit-a.merit);
}
export function view(r){
  const bars=r.five.filter(b=>b[0]+300<=r.anchor).map(unpack);
  return {bars,j:bars.findIndex(b=>b.time===r.zone.source),side:r.zone.side};
}
export function propose(r,model){
  const {bars,j,side}=view(r);
  const origins=rank(sourceOptions(bars,j,side),model.source);
  const choices=[];
  for(const o of origins){
    const opts=shapes(bars,o.i,side,model);
    for(const a of opts){
      // Discounts uncertain picks among several plausible edges. Temper
      // the supplied pivot prior so a much clearer alternative can win.
      choices.push({...a,formed:Math.max(a.formed,o.formed),score:Math.pow(o.support,.8)*a.merit});
    }
  }
  choices.sort((a,b)=>b.score-a.score);
  const best=choices[0];
  if(!best)throw Error('No valid base '+r.name);
  // Reserve one alternative for a distinct source, one for a distinct band.
  const other=choices.find(t=>t.zone.source!==best.zone.source);
  const alt=choices.find(t=>t.zone.source===best.zone.source&&overlap(t.zone,best.zone)<.9);
  return {options:[best,alt,other].filter(Boolean),choices,origins};
}
