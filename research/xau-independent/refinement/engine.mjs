// All zone geometry is computed at formation. The caller passes a prefix
// ending with the second completed M5 bar after the nominated pivot.
const clamp=(x,a=-3,b=3)=>Math.max(a,Math.min(b,x));
const money=x=>Math.round(x*100)/100;
const median=a=>a.slice().sort((x,y)=>x-y)[a.length>>1];
const span=b=>b.high-b.low;
const far=(b,s)=>s===1?b.low:-b.high;
const top=(b,s)=>-far(b,-s);
const body=(b,s)=>Math.min(s*b.open,s*b.close);
const direction=side=>side==='long'?1:-1;
const dot=(x,w)=>x.reduce((v,a,i)=>v+a*w[i],0);
const width=z=>z.high-z.low;
export const unpack=([time,open,high,low,close])=>({time,open,high,low,close});
export function overlap(a,b){
  return Math.max(0,Math.round(100*(Math.min(a.high,b.high)-Math.max(a.low,b.low))))/
    Math.max(1,Math.round(100*(Math.max(a.high,b.high)-Math.min(a.low,b.low))));
}
export const matches=(a,b)=>a!=null&&b!=null&&a.source===b.source&&a.side===b.side&&overlap(a,b)>=.9;
export const equal=(a,b)=>a&&b&&a.source===b.source&&a.side===b.side&&a.low===b.low&&a.high===b.high;
export const fields={
  origin:['pivot','distance','separation','deeper','reversal','firstClose','departure','failedMove','body','nearby','wick','opposite'],
  shape:['full','wick','adjacent','cluster','extended','shelf','logSize','wickShare','bodyShare','tail60','relativeWick',
    'largeBody','compact','departure','direction','neighbour','touches','width','wide','upperTail','insideBase'],
  intent:['recovery','through','outside','largePush','wick','pressure','bias']
};
export function context(input,side){
  const bars=input.slice(-21),j=bars.length-3,s=direction(side);
  if(j<2||bars.at(-1).time-bars[j-2].time!==1200)return null;
  const unit=median(bars.slice(0,j).map(span))||median(bars.map(span));
  if(!(unit>0))return null;
  return {bars,j,s,side,unit};
}
export function origins(ctx){
  const {bars,j,s,side,unit:u}=ctx,pivot=bars[j],extreme=far(pivot,s),out=[];
  for(let i=j+1;i>=Math.max(j-14,1);i--){
    const b=bars[i],a=bars[i-1],next=bars[i+1];
    if(pivot.time-b.time!==(j-i)*300)break;
    const p=far(b,s),n=body(b,s),range=span(b);
    const end=bars.slice(i+1,i+3);
    const departure=Math.max(...end.map(x=>s*x.close))-p;
    const depth=(extreme-p)/u;
    if(range<=0||i!==j&&(Math.abs(depth)>1.6||departure<.55*u))continue;
    const turn=p<=far(a,s)&&p<=far(next,s);
    const against=(b.close-b.open)*s<0;
    const failed=against&&next.close*s>=s*b.open;
    const near=bars.slice(Math.max(0,i-3),i+3).filter(o=>o!==b&&Math.abs(far(o,s)-p)<.25*u).length;
    const x=[+(i===j),Math.log1p(Math.abs(j-i)),Math.abs(depth),depth,+turn,(next.close*s-p)/u,
      departure/u,+failed,Math.abs(b.close-b.open)/range,near,(n-p)/range,+against].map(v=>clamp(v));
    out.push({i,source:b.time,side,x});
  }
  return out;
}
export function bands(ctx,i){
  const {bars,s,unit:u,side}=ctx,src=bars[i],size=span(src);
  if(!src||size<=0)return [];
  const p=far(src,s),inner=body(src,s),w=inner-p,upper=top(src,s);
  const bs=Math.abs(src.close-src.open),next=bars[i+1],prev=bars[i-1];
  const local=bars.slice(Math.max(i-4,0),i+3).filter(b=>b!==src&&Math.abs(b.time-src.time)<=1200);
  const out=[],nearby=Math.min(Math.abs(far(prev,s)-p),Math.abs(far(next,s)-p))/u;
  function add(lo,hi,method){
    const zone={side,source:src.time,low:money(s===1?lo:-hi),high:money(s===1?hi:-lo)};
    const d=width(zone);
    if(d<.009||out.some(o=>equal(o.zone,zone)))return;
    const full=+(method==='Full candle'),wick=+(method==='Wick'),edge=wick-full;
    const touches=local.filter(b=>far(b,s)>=lo-.1*u&&far(b,s)<=hi+.03*u&&body(b,s)>=hi-.18*u).length;
    const x=[full,wick,+(method==='Two candles'),+(method==='Neighbour wick'),+(method==='Outer wick'),+(method==='Body shelf'),
      edge*Math.log(size/u),edge*(w/size-.4)*3,edge*bs/size,edge*Number(w>.60*bs),edge*Math.log1p(w/u),
      edge*Math.max(0,bs/u-1),full*Math.max(0,1-size/u),edge*(next.close*s-upper)/u,
      edge*Math.sign((src.close-src.open)*s),full*nearby,touches/2,d/u,Math.max(0,d/u-1.5),
      edge*(size-bs-w)/size,+(lo<=p&&hi>=inner)].map(v=>clamp(v));
    out.push({zone,method,x});
  }
  add(p,upper,'Full candle');
  add(p,inner,'Wick');
  // A pair of small neighbouring bars can define a wider base. Other
  // choices require a real extreme or a body from an adjacent bar.
  const pair=[next,prev].filter(o=>Math.abs(o.time-src.time)===300).sort((a,b)=>far(a,s)-far(b,s))[0];
  if(pair){
    const lo=Math.min(p,far(pair,s)),hi=Math.max(upper,top(pair,s));
    if(hi-lo<=2.3*u)add(lo,hi,'Two candles');
  }
  const tips=local.map(b=>far(b,s));
  const middle=tips.filter(q=>q>p+.12*size&&q<upper-.06*size);
  if(middle.length)add(p,median(middle),'Neighbour wick');
  const beyond=tips.filter(q=>q<p-.02&&q>p-u);
  if(beyond.length)add(Math.min(...beyond),Math.max(inner,p+.01),'Outer wick');
  const shelf=local.map(b=>body(b,s)).filter(q=>q>p+.02&&q<upper+.3*u&&Math.abs(q-inner)<.55*u);
  if(shelf.length)add(p,median(shelf),'Body shelf');
  return out;
}
export function intentFeatures(zone,bar,prev,unit){
  const s=direction(zone.side),p=far(bar,s),outer=far(zone,s),d=span(bar)||.01;
  return [(bar.close*s-p)/d,(outer-bar.close*s)/unit,+(bar.close*s<outer),
    (bar.open-bar.close)*s/unit,(body(bar,s)-p)/d,(prev.open-bar.close)*s/unit,1].map(x=>clamp(x));
}
export function compile(artifact,fold='all'){
  if(artifact?.version!==1||JSON.stringify(artifact.fields)!==JSON.stringify(fields)||!/^[0-9a-f]{64}$/.test(artifact.digest))throw Error('Invalid boundary model');
  const model={};
  for(const [k,names] of Object.entries(fields)){
    const v=artifact.folds?.[fold]?.[k];
    if(!Array.isArray(v)||v.length!==names.length||!v.every(x=>Number.isFinite(x)&&Math.abs(x)<100))throw Error('Invalid '+k+' model');
    model[k]=Object.freeze(v.slice());
  }
  return Object.freeze(model);
}
function ranked(rows,weights){
  if(!rows.length)return [];
  const scores=rows.map(v=>({...v,score:dot(v.x,weights)})).sort((a,b)=>b.score-a.score);
  const sum=scores.reduce((n,v)=>n+Math.exp(v.score-scores[0].score),0);
  return scores.map(v=>({...v,support:Math.exp(v.score-scores[0].score)/sum}));
}
export function predict(bars,side,model){
  const ctx=context(bars,side);
  if(!ctx)return null;
  const sources=ranked(origins(ctx),model.origin);
  if(!sources.length)return null;
  const base=sources[0],choices=ranked(bands(ctx,base.i),model.shape);
  if(!choices.length)return null;
  const pick=choices[0],other=sources[1]&&ranked(bands(ctx,sources[1].i),model.shape)[0];
  const alt=choices.find(o=>overlap(pick.zone,o.zone)<.9);
  const candle=ctx.bars[base.i],w=body(candle,ctx.s)-far(candle,ctx.s);
  return {zone:pick.zone,method:pick.method,formed:ctx.bars.at(-1).time+300,
    support:base.support*pick.support,sourceSupport:base.support,shapeSupport:pick.support,
    sizeRatio:money(span(candle)/ctx.unit),wickShare:money(w/span(candle)*100),
    runner:alt?.zone??null,other:other?.zone??null,unit:ctx.unit};
}
export const intentScore=(model,x)=>1/(1+Math.exp(-dot(model.intent,x)));
