// Inputs are immutable snapshots of bars closed by the decision. All
// distances use the direction of the prospective position as positive.
const span=b=>b.high-b.low;
const med=a=>a.sort((x,y)=>x-y)[a.length>>1]||.01;
const scale=a=>Math.max(.01,med(a.map(span)));
const sign=side=>side==='long'?1:-1;
const lo=(b,s)=>s===1?b.low:-b.high;
const hi=(b,s)=>s===1?b.high:-b.low;
const safe=x=>{
  if(!Number.isFinite(x))throw Error('Invalid feature');
  return Math.max(-5,Math.min(5,x));
};
const clip=z=>Object.fromEntries(Object.entries(z).map(([k,v])=>[k,safe(v)]));
export function reaction(zone,bar,hist,minutes,intent){
  const s=sign(zone.side),c=bar.close*s,near=hi(zone,s),far=lo(zone,s),tip=lo(bar,s);
  const prev=hist.filter(b=>b.time<bar.time).slice(-18);
  const u=scale(prev.length?prev:[bar]),size=Math.max(span(bar),.01),width=Math.max(.01,near-far);
  const parts=minutes.filter(b=>b.time>=bar.time&&b.time<bar.time+300);
  if(parts.length!==5||parts.some((b,i)=>b.time!==bar.time+60*i))throw Error('Incomplete reaction');
  const j=parts.findLastIndex(b=>lo(b,s)===tip);
  if(j<0)throw Error('M5/M1 mismatch');
  const leg=prev.slice(-6),start=leg[0]?.open??bar.open;
  const path=leg.reduce((n,b)=>n+span(b),0)||.01;
  const closes=parts.slice(j).map(b=>b.close*s);
  const recovery=(c-tip)/size,wick=(Math.min(s*bar.open,c)-tip)/size;
  const body=(c-s*bar.open)/size,drive=s*(bar.open-start)/path;
  const last=parts[4],prior=parts[3];
  return {unit:u,values:clip({intent,recovery,wick,body,range:size/u,width:width/u,
    near:(c-near)/u,far:(c-far)/u,sweep:Math.max(far-tip,0)/u,
    depth:(near-tip)/width,inside:+(c>=far&&c<near),outside:+(c<far),
    drive,against:Math.max(-drive,0)*(1-recovery),trend:s*(bar.open-start)/u,
    afterTip:(4-j)/4,lateGiveback:(Math.max(...closes)-c)/size,
    microBreak:(c-hi(prior,s))/u,lastDrive:s*(last.close-last.open)/u,
    defence:closes.filter(x=>x>=near).length/closes.length,
    clean:+(parts.every(b=>s*b.close>=far)),newTip:+(tip<lo(prev.at(-1)??bar,s)),
    reclaim:+(c>=near),turn:recovery*(1-4*Math.pow(recovery-.5,2))})};
}
export function confirmation(p,tape,q,stop,rr){
  const s=sign(p.side),t=p.confirmed;
  const b=tape.at(-1),a=tape.at(-2);
  if(!b||!a||b.time+60!==t||a.time+60!==b.time||a.time<p.anchorTime+300||q.time<t||q.time>=t+60||
    !(s*(b.close-b.open)>0&&s*b.close>hi(a,s)&&s*p.prior===hi(a,s)))throw Error('Stale or invalid M1 evidence');
  const u=scale(tape.slice(-18,-1)),spread=q.ask-q.bid,body=s*(b.close-b.open),range=Math.max(.01,span(b));
  const c=s*b.close,near=hi(p.zone,s),far=lo(p.zone,s),prior=hi(a,s);
  const fresh=tape.filter(o=>o.time>=p.anchorTime+300).slice(0,-1);
  const recent=fresh.slice(-4),barrier=Math.max(...recent.map(o=>hi(o,s)));
  const worst=Math.min(...fresh.map(o=>s*o.close));
  const reaction=p.reaction,margin=c-prior;
  return clip({brk:margin/u,netBreak:(s*q.bid-prior-spread)/u,breakBody:margin/range,
    close:(c-lo(b,s))/range,body:body/range,bodySize:body/u,priorSize:span(a)/u,
    stretch:range/u,localHigh:(c-barrier)/u,clears:+(c>barrier),
    cleanSince:+(worst>=far),lost:(far-worst)/u,clearsBand:+(c>near),
    distance:(c-near)/stop,break5:(c-hi(reaction,s))/u,
    fromReaction:(c-s*reaction.close)/u,sustain:(c-s*reaction.close)/stop,
    elapsed:Math.log1p((t-p.anchorTime-300)/60),room:rr,cost:spread/stop,
    noise:spread/u,stopUnits:stop/u,quoteDrift:(s*q.bid-c)/u,against:Math.max(0,-s*(a.close-a.open))/u});
}
export const vector=x=>Object.values(x);
