// The same scorer works on a pre-return review prefix or the current M5
// book. Earlier drawings keep their own availability time. No anchor bar,
// price path after it, case id, note, next return, or outcome is an input.
import {families,sourceOptions,view,compile as compileBase,shapes} from '../custom/bands.mjs';
import {overlap} from '../refinement/engine.mjs';
export {view};
const clip=n=>Math.min(3,Math.max(-3,n));
const dot=(w,x)=>w.reduce((a,v,i)=>a+v*x[i],0);
const med=a=>a.sort((a,b)=>a-b)[a.length>>1];
const dir=side=>side==='long'?1:-1;
const extreme=(b,s)=>s>0?b.low:-b.high;
const span=b=>b.high-b.low;
const maxC=(a,s)=>Math.max(...a.map(b=>b.close*s));
const unit=(bars,i)=>med(bars.slice(Math.max(i-18,0),i).map(span))||.01;
export const fields={
  origin:['seed','lag','priceGap','deeper','priorTurn','nextTurn','move','failed','body','break','wick','relativeBody','backing','backedLaunch','nextBody','smaller','stranded','signedLag','outside','size','deeperTurn','adjacent','closeTurn','impulseCluster',
    'heldFloor','laterCloses','breakPrevious','firstLeg','previousBreak','overlap','failedLeg','lastOpposition','compactPredecessor','furthest','otherLaunch','sameTip','smallGap','distanceFromLow','legWide','largeFollow'],
  band:['full','wick','half','pair','local','expanded','sizeFull','sizeTail','sizeHalf','tailShare','above60','wickLength','bodyCut','against','narrow','tailOverhang','fast','weak','matchMid','bigTail','signed','compactPair','tightPair','pairAfter','pairFull','twoWicks','shelf','cluster','impulse','touch','earlySweep','lateSweep','matchesOuter','widerTurn','engulfing','range','tight','huge','midpoint','continuation','extra','bodyEdge','touchFar','touchNear','clearance','afterBody','nearWick','nearFull','nearHalf','tailDrive','smallTail','defended','expansion','chopped','thin','widthInteraction','deepSweep','oldBreak']
};
export function origins(bars,j,side){
  const s=dir(side),tip=b=>extreme(b,s),p=tip(bars[j]),u=unit(bars,j);
  return sourceOptions(bars,j,side).map(o=>{
    const i=o.i,b=bars[i],t=tip(b),d=span(b),ahead=bars.slice(i+1,i+9);
    const before=bars.slice(Math.max(0,i-6),i);
    const after=bars.slice(i+1,i+37);
    const next=ahead[0],pastHigh=Math.max(...before.map(y=>-extreme(y,-s)));
    const breakSwing=(maxC(ahead,s)-pastHigh)/u;
    const worst=Math.min(...after.map(y=>y.close*s));
    const deepest=Math.min(...after.map(tip));
    const prev=before.at(-1),gap=Math.abs(p-t)/u;
    const follow=(next.close-next.open)*s/u;
    const leg=(maxC(ahead.slice(0,4),s)-t)/u,against=(b.open-b.close)*s/u;
    const near=Math.abs(t-tip(next))<.45*u;
    const strong=leg>2&&breakSwing>0;
    const compact=span(next)>d*1.35&&follow>.8&&near;
    const additional=[+(worst>=t),(worst-t)/u,breakSwing,leg,(maxC(ahead.slice(0,4),s)-pastHigh)/u,
      +near,+(against>0&&follow>0&&next.close*s>b.open*s),+(against>0&&strong&&near),+compact,
      +(deepest>=t),+(strong&&gap<.5),+(Math.abs(t-tip(prev))<.1*u),+(gap<.5),(deepest-t)/u,
      +((b.close-b.open)*s>u&&gap<.6&&breakSwing>0),+(follow>1&&gap<.5)];
    // A deeper, intact launch in the same base can displace the seed.
    // Do not cross half an hour to join two unrelated legs on weak evidence.
    const rotation=worst>=t&&deepest>=t&&p>t+.05*u&&gap<1.5&&Math.abs(i-j)<=6;
    const earlier=i<j&&rotation&&d>1.35*u&&leg>1.5;
    const later=i>j&&rotation&&strong&&leg>2.5;
    const anti=i===j-1&&against>0&&near&&follow>0&&strong&&t>p;
    const prior=o.prior+Number(earlier||later||anti)*2;
    return {...o,prior,x:[...o.x,...additional.map(clip)]};
  });
}
// Competitors share measurements. One conditional choice across all widths
// avoids a softmax of its own for each family with an arbitrary option count.
export function bands(bars,i,side){
  const fs=families(bars,i,side);
  if(!fs.length)return [];
  const b=bars[i],s=dir(side),p=extreme(b,s),size=span(b),u=unit(bars,i),k=size/u;
  const body=Math.abs(b.open-b.close),w=Math.min(b.open*s,b.close*s)-p,tail=w/size;
  const tip=y=>extreme(y,s),after=bars.slice(i+1,i+39),next=after[0];
  const early=after.slice(0,2),neighbours=bars.slice(Math.max(i-8,0),i).concat(early).filter(y=>y.time>=b.time-2400);
  const near=neighbours.filter(y=>Math.abs(tip(y)-p)<.18*u).length;
  const cluster=neighbours.some(y=>Math.abs(y.time-b.time)<=600&&Math.abs(tip(y)-p-.5*size)<.1*size);
  const midTip=neighbours.filter(y=>Math.abs(y.time-b.time)<=600&&tip(y)>p+.20*size&&tip(y)<p+.8*size);
  const launch=(maxC(early,s)-p)/u;
  const push=(maxC(after.slice(0,4),s)-p)/u;
  const low=Math.min(...after.slice(2,-2).map(tip),p);
  const bodyLow=Math.min(...after.map(y=>y.close*s));
  const sweep=(p-low)/u,held=bodyLow>=p-.005;
  const outer=(p-tip(next))/u;
  const rising=(next.close-next.open)*s/u;
  const contact=tail>.5&&k<1&&outer<0&&tip(next)<p+w+.18*u&&next.close*s>p+size&&rising<1.5;
  const big=k>1.35&&body>u&&tail<.3&&k<2.6;
  const backing=k>1.5&&near>=2&&(b.close-b.open)*s>u;
  const follow=after[1].close*s;
  return fs.flatMap(f=>f.options.map(o=>{
    const {method:m,zone:z}=o;
    const lo=tip(z),hi=-extreme(z,-s),width=(hi-lo)/u;
    const [full,wick,half,pair,local,expanded]=[0,1,2,3,4,5].map(h=>+(f.id===h));
    const mid=+(m==='Wick to wick'),two=+(m==='Two candles'),impulse=+(m==='Impulse shelf');
    const delta=(p-lo)/u;
    const late=+(o.formed>b.time+900),extension=+(lo<p-.005&&sweep>.10&&held&&Math.abs(lo-low)<.08*u);
    const defended=neighbours.filter(t=>Math.abs(tip(t)-hi)<.1*u).length;
    const nearW=+(Math.abs((hi-p)-w)<.05*u),nearFull=+(Math.abs(hi-p-size)<.05*u);
    const ratio=Math.abs(hi-p-size/2)/size;
    const inside=+(hi>p+.16*size&&hi<p+.84*size);
    const x=[full,wick,half,pair,local,expanded,
      full*Math.log(k),wick*Math.log(k),half*Math.log(k),wick*tail,wick*Number(w>=body*.6),
      wick*w/u,half*body/u,full*Number((b.close-b.open)*s<0),full*Number(k<.85),wick*(size-body-w)/size,
      full*push,full*Number(launch<k),half*Number(cluster),wick*Number(k>1.35&&w>=.6*body),
      full*(b.close-b.open)*s/u,pair*Number(contact),pair*Number(outer>0&&outer<.5&&rising>0),
      pair*Number(Math.abs(hi+extreme(next,-s))<.01),two,mid,+(m==='Body shelf'),mid*Number(midTip.some(t=>Math.abs(tip(t)-hi)<.01)),
      impulse,local*near,expanded*Number(outer>0),late,extension,extension*Number(sweep>.3),
      full*Number(rising>1),width,Math.max(0,.4-width),Math.max(0,width-1.5),ratio,
      (follow-hi)/u,delta,Math.abs(hi-p-w)/u,neighbours.filter(t=>Math.abs(tip(t)-lo)<.1*u).length,
      defended,(next.close*s-hi)/u,+(Math.abs(hi-next.close*s)<.01),
      nearW,nearFull,inside,wick*push,wick*Number(k<=1&&tail>.5),extension*nearW,
      extension*nearFull,extension*Number(sweep>.10&&sweep<.6),+(width<.2),
      full*Math.max(0,k-1.3),wick*Number(sweep>.12),full*Number(!held)].map(clip);
    // Preferences in the notes supply a prior. Apply them to individual
    // candidates only where the corresponding geometry actually exists.
    let prior=0;
    if(full)prior=1.2-clip(4*(k-1.35))*.65+(launch<k&&tail<.45?1.5:0);
    else if(wick)prior=.55*clip(4*(k-1.35))+(w>=body*.60?.9:-.6)+(tail>.25?.5:0)+(tail>.45?.8:0);
    else if(half)prior=big&&(cluster||k>1.75)&&tail>.15?2.4:big?.3:-1.5;
    else if(pair)prior=(contact?2:-1.4)+(two&&Math.abs(hi+extreme(next,-s))<.01?1.6:0);
    else if(local)prior=impulse&&backing?3:(mid&&inside?0:-1.2);
    else prior=extension?0:-1.5;
    // Distinguish a defended outer tip from a displaced candle body.
    // Let the width of the original wick govern how much gets extended.
    // Rejection versus ordinary range. Prefer the defended wick if
    // the body is outsized or price stalled at its inner boundary.
    const supported=extension&&late&&sweep<.8&&tail<.70&&launch<3*k&&
      (k<1.4&&sweep>.18||k>=1.3&&launch<k*1.1&&w/u<.5&&tail>.10);
    const cut=k>=1.3||launch<k||contact&&sweep>.3;
    const proximal=tail>.50&&sweep<.3?'close':cut&&w/u>.10?'wick':'full';
    const buffer=sweep<.2||k>=2;
    const preferred=proximal==='wick'&&buffer?'Buffered wick':'Confirmed '+proximal;
    const revision=Boolean(supported&&m===preferred);
    const join=Boolean(two&&contact&&x[23]&&width<1.8&&tail<.8&&
      (k<.8||s*b.close>s*b.open)&&!(held&&sweep>.3&&sweep<.8));
    if(revision)prior+=4;
    if(join)prior+=1.5;
    if(wick&&tail>.5&&k>.8&&width>=.35&&!contact)prior+=1.6;
    if(wick&&tail<.15)prior-=1.5;
    if(wick&&tail>.5&&k>.8&&rising<.5)prior+=1;
    if(half&&big&&k<1.7&&launch<k*1.1)prior-=1;
    if(m==='Wider base'&&outer>0&&outer<.5&&rising>0&&s*b.open>s*b.close&&
       Math.abs(lo-tip(next))<.01)prior+=2;
    return {zone:z,method:m,formed:o.formed,id:f.id,x,prior,revision,join};
  }));
}
export function compile(raw,fold='all',base=raw.base){
  if(raw.version!==3||JSON.stringify(raw.fields)!==JSON.stringify(fields)||!/^[a-f0-9]{64}$/.test(raw.digest))throw Error('Invalid ranker');
  const out={};
  for(const [name,names] of Object.entries(fields)){
    const w=raw.folds[fold]?.[name];
    if(!Array.isArray(w)||w.length!==names.length||!w.every(x=>Number.isFinite(x)&&Math.abs(x)<100))throw Error('Bad '+name);
    out[name]=Object.freeze(w.slice());
  }
  if(base)out.base=compileBase(base,fold);
  return Object.freeze(out);
}
export function sortRows(pool,weights){
  const rows=pool.map(o=>({...o,score:dot(weights,o.x)+o.prior})).sort((a,b)=>b.score-a.score);
  // Keep the margin in score units. It does not claim a trade probability.
  return rows;
}
export function arrange(bars,i,side,model){
  const ranked=sortRows(bands(bars,i,side),model.band);
  if(!model.base||!ranked.length)return ranked;
  // Let the older family head regularize the ordinary one-candle
  // decisions. A size-limited pair or a newly confirmed extension
  // competes on direct evidence, free of the old family-size penalty.
  const ref=shapes(bars,i,side,model.base);
  const key=z=>z.low+'/'+z.high;
  const scores=new Map(ref.map(o=>[key(o.zone),o.merit]));
  for(const t of ranked){
    t.direct=t.score;
    t.merit=scores.get(key(t.zone));
    const penalty=Math.min(2,Math.log(ref[0].merit/t.merit));
    t.score-=t.join||t.revision?0:1.5*penalty;
    if(ref[0].family===1&&t.merit===ref[0].merit)t.score+=.35;
  }
  return ranked.sort((a,b)=>b.score-a.score);
}
export function rankSources(bars,j,side,model,allowed=null){
  const sources=sortRows(origins(bars,j,side).filter(o=>!allowed||allowed.has(o.source)),model.origin);
  const choices=[];
  const ref=model.base?sourceOptions(bars,j,side):[];
  for(const a of sources){
    const candidates=arrange(bars,a.i,side,model);
    if(!candidates.length)continue;
    const best=candidates[0],prev=ref.find(o=>o.i===a.i);
    const reference=prev?prev.prior+dot(model.base.source,prev.x):0;
    const oldSupport=prev?Math.max(...candidates.map(o=>o.merit)):1;
    // Keep source and edge evidence separate. Give the old pivot
    // distribution a vote when the band is simple and unambiguous.
    const combined=model.base?.source?
      .35*a.score+.65*(reference+Math.log(Math.max(.05,oldSupport))/.8):a.score;
    const score=combined+(best.revision||best.join?1.5:0)+
      (best.id===1&&oldSupport>.8?1:0);
    choices.push({source:a.source,formed:a.formed,candidates,score});
  }
  return choices.sort((a,b)=>b.score-a.score);
}
export function propose(r,model){
  const {bars,j,side}=view(r);
  const choices=rankSources(bars,j,side,model).flatMap(a=>a.candidates.map(o=>{
    const {zone,method,formed,id}=o;
    return {zone,method,id,formed:Math.max(formed,a.formed),score:a.score+o.score-a.candidates[0].score};
  }));
  choices.sort((a,b)=>b.score-a.score);
  if(!choices.length)throw Error('No causal choices');
  const first=choices[0],same=t=>t.zone.source===first.zone.source;
  const options=[first,choices.find(t=>same(t)&&overlap(t.zone,first.zone)<.90),choices.find(t=>!same(t))].filter(Boolean);
  return {choices,options};
}
