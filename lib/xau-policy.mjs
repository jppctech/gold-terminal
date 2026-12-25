// The policy is deliberately outside persisted state. Only validated, immutable
// numerical exports can participate. The same feature code runs in replay.
import { zoneKeys, entryKeys, zoneVector, sourceShape } from './xau-coach.mjs';
const policies = new WeakMap();
export const policyFor = state => policies.get(state);
export function bindPolicy(state, policy) {
  if (policy) policies.set(state, policy);
  else policies.delete(state);
  return state;
}
const sgn = side => side === 'long' ? 1 : -1;
const cap = n => Math.max(-8, Math.min(8,n));
const span = b => b.high - b.low;
const med = a => a.sort((a,b)=>a-b)[a.length>>1] || 1;
const sourceKeys = ['side','width','range','activity','body','wick','first','second','distance','break','turn','cluster','age','bodyOffset','full','sessionExtreme','priorTrend','shelf'];
const contextKeys = [...zoneKeys,'departure','tests','sessionExtreme','reversal','visitSweep'];
export const schema = {
  edge: sourceKeys, quality: contextKeys, reject: contextKeys, entry: entryKeys,
  stop: ['width','sourceRange','testRange','sweep','recovery','wick','spread','volatility'],
  target: ['side','width','age','departure','visits','sessionExtreme','distance','relativeRange','body','wick','cluster']
};

export function overlap(a,b) {
  const union = Math.max(a.high,b.high)-Math.min(a.low,b.low);
  return union > 0 ? Math.max(0,Math.min(a.high,b.high)-Math.max(a.low,b.low))/union : 0;
}
export function eventAt(zone, bar) {
  if (bar.low>zone.high || bar.high<zone.low) return 'miss';
  return (zone.side==='long' ? bar.low<zone.low : bar.high>zone.high) ? 'sweep' : 'touch';
}
export function matchZone(z, expected, bar) {
  const iou = z ? overlap(z,expected) : 0;
  const sameSource = !!z && z.side===expected.side && z.time===expected.time && z.formed<=bar.time;
  const visit = z ? eventAt(z,bar) : 'missing';
  const sameVisit = visit===eventAt(expected,bar);
  return { iou, sameSource, visit, sameVisit, exact:sameSource && iou===1,
    pass: sameSource && sameVisit && iou>=0.9-1e-9 };
}
const atExtreme = (z,sessions=[]) => sessions.some(row=>row.from===row.start && z.time>=row.start &&
  z.time<row.end && (z.side==='long'?z.low===row.low:z.high===row.high));
export function sourceVector(z,hist,sessions=[]) {
  const idx=hist.findIndex(b=>b.time===z.time);
  if(idx<0 || idx+2>=hist.length) return null;
  const s=sgn(z.side), src=hist[idx], before=hist.slice(Math.max(0,idx-17),idx);
  const high = b=>s===1?b.high:-b.low, low = b=>s===1?b.low:-b.high;
  const unit=z.range || med(hist.map(span));
  const a=hist[idx+1],b=hist[idx+2],near=s===1?z.high:-z.low;
  return [s,(z.high-z.low)/unit,...sourceShape(z.side,src,before),
    s*(a.close-a.open)/unit,s*(b.close-b.open)/unit,(s*b.close-near)/unit,
    (s*b.close-high(src))/unit,(Math.min(...before.slice(-2).map(low),low(src)+unit)-low(src))/unit,
    z.cluster??1,(hist.at(-1).time-z.time)/300,((z.bodyTime??z.time)-z.time)/300,
    Number(Math.abs(z.high-z.low-span(src))<0.001), Number(atExtreme(z,sessions)),
    s*(src.open-(before.at(-5)?.open??src.open))/unit,Number(z.shelf??false)].map(cap);
}
// Candidates are knowable two closed bars after the origin. No excursion on
// the subsequent retest may change them. Include full candles and shared bases.
export function alternatives(seed, hist) {
  const s=sgn(seed.side), i=hist.findIndex(b=>b.time===seed.time), pivot=hist[i];
  if(!pivot) return [];
  const lo=b=>s===1?b.low:-b.high, body=b=>Math.min(s*b.open,s*b.close);
  const outer=lo(pivot), end=s===1?pivot.high:-pivot.low;
  const rows=[seed];
  function add(edge,bodyTime,kind) {
    if(edge<=outer || edge-outer>Math.max(seed.range*1.6,end-outer)) return;
    const z={...seed, low:s===1?outer:-edge,high:s===1?edge:-outer,bodyTime,
      variant:kind,shelf:kind==='shelf' || kind==='cluster'};
    if(!rows.some(r=>r.low===z.low && r.high===z.high)) rows.push(z);
  }
  add(body(pivot),pivot.time,'wick');
  if(seed.context && seed.context.formed<=hist.at(-1).time+300)
    add(s===1?seed.context.high:-seed.context.low,seed.context.bodyTime,'shelf');
  for(const b of hist.slice(Math.max(0,i-2),i+3)) {
    if(lo(b)>=outer && lo(b)<=outer+seed.range) add(body(b),b.time,'cluster');
  }
  add(end,pivot.time,'full');
  return rows.filter(z=>z.high>z.low);
}
export function selectEdge(seed,history,sessions,policy) {
  const local=policy.boundary?.(seed,history);
  if (local) return local;
  const options=alternatives(seed,history).map(z=>({...z,edgeScore:policy.edge(sourceVector(z,history,sessions))}));
  const best=options.sort((a,b)=>b.edgeScore-a.edgeScore)[0];
  return best && best.edgeScore>=policy.threshold.edge ? best : null;
}

// Lazy kernel regression over five completed bars. No case ID, clock,
// absolute price, future test or P&L enters a template. Distances are in
// units of the origin range. Retain the neural ranker away from examples.
export function geometry(side,history,time) {
  const i=history.findIndex(b=>b.time===time);
  if(i<2 || i+2>=history.length) return;
  const bars=history.slice(i-2,i+3);
  if(bars.some((b,k)=>b.time!==time+(k-2)*300)) return;
  const base=bars[2], unit=span(base), s=sgn(side);
  if(!(unit>0)) return;
  const pivot=s===1?base.low:base.high;
  const x=bars.flatMap(b=>[b.open,b.close,s===1?b.low:b.high,s===1?b.high:b.low]
    .map(v=>+((v-pivot)*s/unit).toFixed(5)));
  return {x,pivot,unit};
}
export function boundaryLibrary(examples) {
  if(!Array.isArray(examples) || examples.length>2000 || examples.some(r=>
    !finite(r.x,20) || !finite([r.start,r.end],2) || r.start>=r.end ||
    Math.abs(r.start)>2 || r.end>5 || !['short','long'].includes(r.side))) throw Error('Invalid geometry library');
  return (seed,hist)=>{
    const g=geometry(seed.side,hist,seed.time);
    if(!g) return;
    let total=0, start=0, end=0, proximity=0;
    for(const ref of examples) {
      if(ref.side!==seed.side) continue;
      let d=0;
      for(let i=0;i<20;i++) d+=(g.x[i]-ref.x[i])**2;
      const similarity=Math.exp(-d/1.6);
      const weight=similarity/(0.01+d);
      total+=weight;
      start+=weight*ref.start;
      end+=weight*ref.end;
      proximity=Math.max(proximity,similarity);
    }
    if(proximity<.48) return;
    const price=v=>Math.round((g.pivot+sgn(seed.side)*g.unit*v/total)*100)/100;
    const a=price(start),b=price(end);
    if(a===b) return;
    return {...seed,low:Math.min(a,b),high:Math.max(a,b),variant:'journal geometry',edgeScore:proximity};
  };
}
export function reactionVector(test,hist) {
  return [...zoneVector(test.zone,test.bar,hist),test.zone.departure||0,
    test.zone.tests||1,+!!test.session,+!!test.reversal,+!!test.swept].map(cap);
}
export function bufferVector(z,b,extreme,spread) {
  const s=sgn(z.side), width=span(z), range=span(b)||0.01, tip=s===1?b.low:-b.high;
  return [width,z.sourceShape?.[0]??1,range,Math.max(0,s*((s===1?z.low:z.high)-extreme)),
    (s*b.close-tip)/range,(Math.min(s*b.open,s*b.close)-tip)/range,spread,z.range||range].map(cap);
}
export function objectiveVector(z,close,time,sessions) {
  const u=z.range||1, price=z.side==='long'?z.high:z.low;
  return [sgn(z.side),span(z)/u,Math.log1p((time-z.time)/300),z.departure||0,z.tests||0,
    Number(atExtreme(z,sessions)),Math.abs(price-close)/u,z.sourceShape?.[0]??1,
    z.sourceShape?.[2]??0,z.sourceShape?.[3]??0,z.cluster||1].map(cap);
}
export function targetAttributes(z,close,time,sessions,policy) {
  const x=objectiveVector(z,close,time,sessions);
  return [policy.target(x),z.prominence??0.5,Number(z.origin==='pause'),
    x[1],x[2],Math.log1p(x[3]),x[4],x[5],x[7],x[8],x[9],x[10]];
}
export function structuralTarget(zones,side,close,time,sessions,policy) {
  const s=sgn(side);
  const ranked=zones.filter(z=>z.side!==side && z.armed && !z.invalid && !z.breakCount && z.formed<=time)
    .map(z=>({price:s===1?z.low:z.high,time:z.time,zoneId:z.id,
      strength:policy.rank?policy.rank(targetAttributes(z,close,time,sessions,policy)):
        policy.target(objectiveVector(z,close,time,sessions))}))
    .filter(o=>s*(o.price-close)>0).sort((a,b)=>s*(a.price-b.price));
  if(!ranked.length) return null;
  // A closer obstacle can only be passed on structural evidence. Neither
  // position size, entry price nor the minimum R ever enters the ranker.
  const picked=policy.rank
    ? ranked.find(o=>o.strength>=Math.max(...ranked.map(r=>r.strength))-Math.log(2))
    : ranked.find(o=>o.strength>=policy.threshold.target)??ranked[0];
  return {...picked,minor:ranked.slice(0,ranked.indexOf(picked))};
}
const finite=(x,n)=>Array.isArray(x) && x.length===n && x.every(i=>Number.isFinite(i) && Math.abs(i)<1e5);
export function compilePolicy(raw,examples=[]) {
  if(raw?.format!==2 || !/^[a-f0-9]{64}$/.test(raw.digest) ||
      typeof raw.gpu!=='string' || !/^(?:NVIDIA |Tesla |RTX PRO )[\w .-]{1,95}$/i.test(raw.gpu))
    throw Error('Unrecognized GPU candidate');
  const out={threshold:{},boundary:boundaryLibrary(examples)};
  for(const [name,keys] of Object.entries(schema)) {
    const head=raw.heads?.[name], n=keys.length;
    if(JSON.stringify(head?.keys)!==JSON.stringify(keys) || !finite(head.mu,n) ||
       !finite(head.sd,n) || head.sd.some(x=>x<=0) || !(head.cut>0 && head.cut<1) ||
       !Array.isArray(head.models) || !head.models.length || head.models.length>8) throw Error('Invalid head '+name);
    out.threshold[name]=head.cut;
    const models=head.models.map(m=>{
      const k=m.w?.length;
      if(!k || k>128 || !finite(m.b,k) || !finite(m.out,k) || !finite([m.bias],1) ||
        !m.w.every(row=>finite(row,n))) throw Error('Invalid weights '+name);
      return x=>{
        let a=m.bias;
        for(let j=0;j<k;j++) {
          let t=m.b[j];
          for(let i=0;i<n;i++) t+=m.w[j][i]*x[i];
          a+=Math.tanh(t)*m.out[j];
        }
        return name==='stop'?Math.expm1(Math.min(3,Math.max(0,a))):1/(1+Math.exp(-a));
      };
    });
    out[name]=row=>{
      if(!finite(row,n)) throw Error('Invalid '+name+' input');
      const x=row.map((v,i)=>Math.min(4,Math.max(-4,(v-head.mu[i])/head.sd[i])));
      return models.reduce((a,f)=>a+f(x),0)/models.length;
    };
    if(!head.probes?.length || !head.probes.every(([x,y])=>Number.isFinite(y) && Math.abs(out[name](x)-y)<0.0001))
      throw Error('Local and GPU output mismatch for '+name);
  }
  Object.freeze(out.threshold);
  return Object.freeze(out);
}
