// Experimental structural objective selector. All inputs end at the closed
// rejection candle. It cannot see the stop, minimum R, future path or case ID.
const median = a => a.sort((a,b)=>a-b)[a.length>>1];
const log = Math.log1p;
export const objectiveKeys = ['distance','distanceSquared','duration','pivotHeight','before','after',
  'priorRank','subsequentRank','unbroken','clearance','recentDeparture','wick','range','repeat','edge'];

export function objectives(bars, side, end) {
  if (!['short','long'].includes(side) || !Number.isFinite(end)) throw Error('Missing objective context');
  const hist=bars.filter(b=>b.time+300<=end && b.time>=end-36*3600);
  const unit=median(hist.slice(-20).map(b=>b.high-b.low));
  if (!unit || hist.length<5) return {unit,rows:[]};
  const s=side==='long'?1:-1, close=hist.at(-1).close*s;
  const tip=b=>s===1?b.high:-b.low, root=b=>s===1?b.low:-b.high;
  const rows=[];
  for (let i=2;i<hist.length-2;i++) {
    const b=hist[i], edge=tip(b), body=Math.max(s*b.open,s*b.close);
    if (edge<=close || hist[i+2].time!==hist[i-2].time+1200 ||
        hist.slice(i-2,i+3).some(o=>tip(o)>edge)) continue;
    const prior=hist.slice(Math.max(0,i-36),i), after=hist.slice(i+1);
    const before=prior.slice(-12), next=after.slice(0,12);
    const prominence=v=>Math.max(0,edge-Math.min(...v.map(root)))/unit;
    const rank=v=>v.filter(o=>tip(o)<=edge).length/v.length;
    const left=prominence(before),right=prominence(next);
    const clearance=(edge-Math.max(...after.map(o=>s*o.close)))/unit;
    const repeats=after.filter(o=>Math.abs(tip(o)-edge)<=unit*.2).length;
    for(const level of new Set([edge,body])) {
      if(level<=close) continue;
      const d=log((level-close)/unit);
      const x=[d,d*d,log((end-b.time)/300),log(Math.min(left,right)),log(left),log(right),
        rank(prior),rank(after),Number(clearance>=0),Math.asinh(clearance),
        log(prominence(after.slice(0,2))),log((edge-body)/unit),log((edge-root(b))/unit),
        log(repeats),Number(level===edge)];
      rows.push({price:s*level,time:b.time,x});
    }
  }
  return {unit,rows};
}

export function rankObjective(model,rows) {
  const ok=a=>Array.isArray(a)&&a.length===objectiveKeys.length&&a.every(Number.isFinite);
  if(!ok(model?.weights)||!ok(model.mean)||!ok(model.sd)||!model.sd.every(v=>v>0)||
    JSON.stringify(model.keys)!==JSON.stringify(objectiveKeys)) throw Error('Invalid objective model');
  let picked=null;
  for(const o of rows) {
    if(!ok(o.x)) throw Error('Invalid objective features');
    const score=o.x.reduce((v,x,i)=>v+model.weights[i]*Math.max(-4,Math.min(4,(x-model.mean[i])/model.sd[i])),0);
    if(!picked || score>picked.score) picked={price:o.price,time:o.time,score};
  }
  return picked;
}
