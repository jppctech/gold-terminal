// Measured at the close of a return. A reflected chart must score identically.
const span=b=>b.high-b.low;
const tip=(b,s)=>s===1?b.low:-b.high;
const hi=(b,s)=>-tip(b,-s);
const clip=x=>Math.max(-3,Math.min(3,x));
const mean=x=>x.reduce((a,b)=>a+b,0)/Math.max(1,x.length);
const median=a=>a.sort((a,b)=>a-b)[a.length>>1];
const ln=x=>Math.log1p(Math.max(0,x));
const logSpan=n=>Math.log(Math.max(n,1));
const sign=z=>z.side==='long'?1:-1;
const maximum=(a,f,fallback)=>a.length?Math.max(...a.map(f)):fallback;
function evidence(t,h){
  const z=t.zone,s=sign(z),j=h.findLastIndex(b=>b.time===z.time),r=h.at(-1);
  if(j<0||j>=h.length-2||r.time!==t.bar.time||z.formed>r.time)throw Error('Noncausal source');
  const a=h[j],next=h[j+1],left=h.slice(Math.max(0,j-24),j),path=h.slice(j+1,-1);
  const u=Math.max(.01,median([...left,a,...path.slice(0,2)].map(span)));
  const bottom=b=>tip(b,s),top=b=>hi(b,s),close=b=>b.close*s;
  const far=bottom(z),near=top(z),origin=bottom(a),hit=bottom(r);
  const body=Math.abs(a.open-a.close),size=Math.max(span(a),.01),wick=Math.min(s*a.open,close(a))-origin;
  const width=near-far,step=(s*(a.close-a.open))/size;
  const leg=path.slice(0,4),before=left.slice(-5),context=h.slice(Math.max(0,j-5),j+6).filter(b=>b.time<r.time);
  const surge=maximum(leg,close,near),crest=maximum(path,top,near);
  const breakOf=bs=>(surge-maximum(bs,top,near))/u;
  const beyond=b=>bottom(b)<origin-.01;
  const prev=left.filter(beyond).length/Math.max(1,left.length);
  const after=path.slice(2),visit=after.filter(b=>bottom(b)<=near);
  const escape=path.findIndex(b=>bottom(b)>near),clear=after.filter(b=>bottom(b)>near);
  const last=after.findLastIndex(b=>bottom(b)<=near);
  const fresh=last<0?after:after.slice(last+1);
  const quiet=after.filter(b=>close(b)<far);
  const upper=h.slice(-5,-1);
  const scale=Math.max(.01,median(h.slice(-20,-1).map(span)));
  const across=(crest-near)/u;
  const change=(s*(next.close-next.open))/u;
  const pull=(maximum(upper,close,near)-hit)/scale;
  const age=path.length+1;
  const area=mean(after.map(b=>clip((bottom(b)-near)/u)));
  const nearTip=context.filter(b=>b!==a&&Math.abs(bottom(b)-origin)<.35*u);
  const defended=nearTip.filter(b=>close(b)>origin);
  const contact=(hit-far)/u;
  const approach=(hit-near)/scale;
  const local=left.slice(-12);
  const inside=before.filter(b=>bottom(b)>=origin).length/Math.max(1,before.length);
  const direction=Math.max(0,-step)*Math.max(0,change);
  return {
    x:{
      size:ln(size/u),tail:wick/size,wickVsBody:wick/Math.max(.15*u,body),body:body/u,step,
      reversal:direction,reclaim:(close(next)-top(a))/u,change,stall:(bottom(next)-origin)/u,
      front:inside,exposure:prev,deep:mean(local.map(b=>clip((bottom(b)-origin)/u))),
      attack:breakOf(before),swing:breakOf(left),speed:(surge-near)/u,
      displacement:ln(across),excursion:ln((crest-origin)/scale),area,
      departure:ln(escape<0?age:escape),discovery:mean(leg.map(b=>clip((close(b)-near)/u))),
      defended:ln(defended.length),cluster:ln(nearTip.length),paired:+!!z.paired,extended:+!!z.supportTime,
      sweep:+(hit<far),contact,miss:Math.abs(contact),distance:Math.abs(approach),
      centre:Math.abs(hit-(near+far)/2)/u,width:ln(width/u),recovery:(close(r)-near)/scale,
      inBody:+(s*r.open>=far&&s*r.open<=near),drift:pull,back:(close(r)-hit)/scale,
      visits:ln(visit.length),failed:ln(quiet.length),clear:clear.length/Math.max(1,after.length),
      intervening:mean(after.map(b=>+(bottom(b)<origin))),first:+!!t.first,
      fresh:ln(fresh.length)/2,reset:ln((maximum(fresh,close,near)-near)/u),
      age:logSpan(age)/2,staleness:ln((r.time-z.time)/(300*age)),decay:1/Math.sqrt(age),
      prolonged:ln(age/48),survival:ln(age)*inside/2,
      impulse:Math.max(0,change)*(1-prev),follow:direction*Math.max(0,breakOf(before)),
    },s,far,near,u,crest,origin,j,age
  };
}
export function describe(pool,h){
  const rows=pool.map(t=>evidence(t,h));
  return rows.map(a=>{
    const rivals=rows.filter(b=>b!==a&&b.s===a.s);
    const neighbors=rivals.filter(b=>a.far<=b.near&&a.near>=b.far);
    const peak=rivals.filter(b=>Math.abs(b.crest-a.crest)<.5*a.u);
    const leads=neighbors.filter(b=>a.j<b.j);
    const x={...a.x,
      localDepth:mean(neighbors.map(b=>clip((b.origin-a.origin)/a.u))),
      advantage:mean(neighbors.map(b=>clip(a.x.speed-b.x.speed))),
      lead:mean(peak.map(b=>Math.sign(b.j-a.j))),
      level:mean(rivals.map(b=>clip((b.far-a.far)/a.u))),
      excess:mean(rivals.map(b=>clip((a.crest-b.crest)/a.u))),
      crowded:ln(neighbors.length),tested:ln(leads.length),
      priorTurn:mean(leads.map(b=>+(a.origin<=b.origin))),
      insideLeg:mean(neighbors.map(b=>+(b.j<a.j&&b.crest>=a.crest&&b.origin<=a.origin))),
      dominant:mean(neighbors.map(b=>+(a.crest>=b.crest&&a.origin<=b.origin)))
    };
    if(!Object.values(x).every(Number.isFinite))throw Error('Invalid context');
    return Object.fromEntries(Object.entries(x).map(([k,v])=>[k,+clip(v).toFixed(5)]));
  });
}
export function vectors(pool,h,fields){
  return describe(pool,h).map(o=>{
    if(Object.keys(o).join('|')!==fields.join('|'))throw Error('Changed features');
    return Object.values(o);
  });
}
