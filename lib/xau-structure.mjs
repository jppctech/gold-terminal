// Feature extraction for the independent research scanner. Prediction accepts
// only closed candles. All prices are projected onto the same signed axis.
import { inferZone, signFor } from './xau-zones.mjs';
import { eventAt } from './xau-policy.mjs';
import { objectives, objectiveKeys } from './xau-objective.mjs';
import { rules } from './xau-zone-bot.mjs';

const span=b=>b.high-b.low;
const tip=(b,s)=>s===1?b.low:-b.high;
const top=(b,s)=>-tip(b,-s);
const body=(b,s)=>Math.min(b.open*s,b.close*s);
const log=Math.log1p;
const clamp=x=>Math.max(-6,Math.min(6,x));
const med=x=>x.sort((a,b)=>a-b)[x.length>>1];
export const fields={
  width:['wick','full','fraction','relativeWidth','logWidth','rangeInteraction','excessWidth','offShelf'],
  source:['age','relativeAge','first','count','prominence','moveAway','interveningSwing','priorSwing',
    'heightRatio','ageRatio','turn','return','cluster','localExtreme','tilt','sweepDepth','nearTip',
    'breakCount','outside','newLow','pivotRange','wickFraction','outsideLeg','beforeReturn','interveningBreak',
    'oppositeMove','firstReturn','priorNear','leftClear','recentPeak','freshAge'],
  intent:['recovery','wick','priorMove','clearedUnderPressure'],
  direction:['recovery','wick','body','expansion','through','depth','priorMove','accelerating','reversal',
    'extreme','followThrough','swept','reclaimed'],
  target:[...objectiveKeys,'withinLeg','legEnd','legDistance','distanceFromLeg','ageRatio',
    'nearby','proximity','clearOfPrior','untested','extremeBefore','covered','relativeWidth','newOpposition',
    'shortMove','excess','middle','stale','scaledDistance','virginSwing','oldBreak','prominentWick'],
  buffer:['range','band','reaction','penetration','wick','recovery','spread']
};
export function bandOptions(z,hist) {
  const s=signFor(z.side), bars=hist.slice(-5), b=bars[2], far=tip(b,s), size=span(b);
  if(size<=0 || b.time!==z.time || bars[4].time+300!==z.formed) return [];
  const u=z.range, w=body(b,s)-far;
  const nearBodies=bars.flatMap(o=>[body(o,s)-far,Math.max(s*o.open,s*o.close)-far])
    .filter(p=>p>0 && p<=Math.min(size*1.25,u*1.65));
  const center=med(nearBodies.slice())??w;
  const choices=[];
  const add=(width,name)=>{
    if(width<.005 || width>Math.max(size,u*1.5)) return;
    const edge=+(s*(far+width)).toFixed(2);
    if(choices.some(o=>o.edge===edge)) return;
    const fraction=width/size, full=Number(name==='full'), wick=Number(name==='wick');
    // Dollar spans are translation invariant. A wide spike needs different
    // clearance from a small candle with the same wick fraction.
    const budget=rules.maxRisk/(rules.lot*rules.contract);
    const x=[wick,full,fraction,width/u,log(width),(full-wick)*Math.log(size/budget),
      Math.max(0,width-u),Math.abs(width-center)/u].map(clamp);
    choices.push({edge,x,variant:name,side:z.side,time:z.time,formed:z.formed,
      low:s===1?b.low:edge,high:s===1?edge:b.high});
  };
  add(w,'wick');
  add(size,'full');
  add(Math.max(s*b.open,s*b.close)-far,'far body');
  for(const i of [1,3,0,4]) add(body(bars[i],s)-far,'cluster');
  add(center,'shelf');
  add((size+w)/2,'midpoint');
  // A spike can have a very long tail compared to the surrounding bars.
  if(size>u) {
    add(Math.min(u,w/2),'inner wick');
    add(u*u/size,'scaled shelf');
    for(const o of [bars[1],bars[3]]) add(tip(o,s)-far,'adjacent tip');
  }
  return choices;
}

export function makePivots(hist, model) {
  if(hist.length<5) return [];
  const local=hist.slice(-20), u=med(local.map(span));
  if(!(u>0)) return [];
  const pivots=[];
  for(const side of ['long','short']) {
    const z=inferZone(local,side,u,true);
    if(!z) continue;
    const options=bandOptions(z,local);
    if(!options.length) continue;
    const s=signFor(side),b=local.at(-3),past=local.slice(0,-3),far=tip(b,s);
    const prominence=past.filter(o=>tip(o,s)>=far).length/past.length;
    const best=model?pick(options,model.width):options[0];
    const prior=Math.max(...past.map(o=>top(o,s)));
    pivots.push({...z,low:best.low,high:best.high,variant:best.variant,options,prominence,
      size:span(b),wick:body(b,s)-far,prior,peak:Math.max(...local.slice(-2).map(o=>top(o,s))),
      away:Math.max(...local.slice(-2).map(o=>s*o.close)),lastVisit:0,broken:0,worst:Infinity});
  }
  return pivots;
}

export function updateBook(book,bar,model) {
  const hist=book.hist;
  if(hist.length && hist.at(-1).time>=bar.time) throw Error('Unordered M5');
  const gap=hist.length && hist.at(-1).time+300!==bar.time;
  hist.push(bar);
  while(hist[0].time<bar.time-36*3600) hist.shift();
  const tests=[];
  book.pivots=book.pivots.filter(z=>bar.time-z.time<=36*3600 && !(gap&&z.broken));
  for(const z of book.pivots) {
    const s=signFor(z.side),far=tip(z,s),near=top(z,s),p=tip(bar,s),close=s*bar.close;
    const prev=z.broken;
    const touched=eventAt(z,bar)!=='miss';
    const visit=touched || (prev>0 && close>=far);
    const away=z.away-near;
    if(away>=z.range || (z.tests && p>near && top(bar,s)>=near+z.range)) z.armed=true;
    if(visit && z.armed) {
      if(!z.visiting) {z.tests++;z.visiting=true;}
      z.worst=Math.min(z.worst,p);
      const test={zone:z,bar,extreme:s*z.worst,swept:z.worst<far,reversal:prev>0,
        outside:close<far,reclaimed:close>=near,tip:p,first:z.lastVisit!==bar.time-300};
      z.departure=Math.max(0,(z.away-near)/z.range);
      // Only the current touch or a distinct recovery may trigger a setup.
      if(span(bar)>0 && (close>=far || (touched && body(bar,s)>p))) {
        test.zone={...z};
        tests.push(test);
      }
      z.lastVisit=bar.time;
    }
    if(p>near && z.visiting && close>near+.5*z.range) {
      z.visiting=false;z.worst=Infinity;z.armed=top(bar,s)>=near+z.range;z.away=close;
    }
    if(close<far) {z.broken++; z.worst=Math.min(z.worst,p);}
    else z.broken=0;
    z.away=Math.max(z.away,close);
    z.peak=Math.max(z.peak,top(bar,s));
  }
  book.pivots=book.pivots.filter(z=>z.broken<3);
  const formed=makePivots(hist,model);
  book.pivots.push(...formed);
  return {formed,tests};
}

export function sourceFeatures(test,hist) {
  const {zone:z,bar:b}=test, s=signFor(z.side), far=tip(z,s);
  const age=(b.time-z.time)/300,u=z.range,r=span(b)||.01;
  const recent=hist.slice(-19,-1);
  const p=tip(b,s), leg=z.peak-far;
  const lastExtreme=Math.min(...recent.map(o=>tip(o,s)),p);
  const other=hist.filter(o=>o.time>z.time && o.time<b.time && tip(o,s)<far).length;
  const move=(s*(recent.at(-5)??b).open-p)/u;
  return [log(age),log(age)/log(432),Number(z.tests===1),log(z.tests),z.prominence,
    log(z.departure),log(Math.max(0,leg/u)),log(Math.max(0,(z.prior-far)/u)),
    leg/Math.max(u,z.prior-far),leg/u/Math.sqrt(age),Number(z.origin==='swing'),Number(test.first),
    log(z.cluster),Number(p===lastExtreme),(s*b.close-p)/r,(far-p)/u,Math.abs(p-far)/u,
    Number(test.reversal),Number(test.outside),Number(p<far),log(z.size/u),z.wick/z.size,
    (z.peak-z.prior)/u,(s*b.open-far)/u,log(other),move,Number(test.first&&z.tests===1),
    Math.abs(p-far)/r,Number(age>3&&other===0),Number(p===lastExtreme&&test.first),
    Math.max(0,log(age)-log(72))].map(clamp);
}

export function response(test,hist) {
  const {zone:z,bar:b}=test,s=signFor(z.side),u=z.range, p=tip(b,s), r=span(b)||.01;
  const prev=hist.slice(-7,-1), prior=prev.at(-1)??b;
  return [(s*b.close-p)/r,(body(b,s)-p)/r,s*(b.close-b.open)/r,log(r/u),
    (s*b.close-tip(z,s))/u,(tip(z,s)-p)/u,s*(b.open-(prev[0]??b).open)/u,
    (span(prior)-r)/u,Number(test.reversal),Number(prev.every(o=>tip(o,s)>=p)),
    s*(b.close-prior.close)/u,Number(test.swept),Number(test.reclaimed)].map(clamp);
}
export function intentFeatures(x) {
  const pressure=Math.max(0,-x[6]);
  return [x[0],x[1],Math.tanh(x[6]),x[0]/(1+pressure)];
}
export function destinationRows(hist,z) {
  const b=hist.at(-1), end=b.time+300, s=signFor(z.side);
  const {rows,unit:u}=objectives(hist,z.side,end);
  const leg=hist.filter(o=>o.time>z.time && o.time<b.time);
  if(!leg.length || !rows.length) return [];
  const peak=Math.max(...leg.map(o=>top(o,s))),room=Math.max(u,peak-s*b.close);
  const before=hist.filter(o=>o.time<=z.time);
  const prior=Math.max(...before.map(o=>top(o,s)),s*b.close);
  return rows.map(r=>{
    const level=r.price*s,d=level-b.close*s,until=b.time-r.time;
    const x=[...r.x,Number(r.time>z.time),Number(level===peak),d/room,Math.abs(level-peak)/u,
      log(until/Math.max(300,b.time-z.time)),Number(d<=u),log(d/u),
      Number(level>prior),Number(r.x[8] && r.x[13]===0),Math.abs(level-prior)/u,
      Number(level<peak),d/Math.max(u,span(z)),Number(until<=1200),
      Math.max(0,4-d/u),Math.max(0,d/u-9),Math.abs(log(d/u)-2),
      Math.max(0,log(until/300)-log(72)),Math.abs(log(d/u)-log(Math.max(1,room/u))),
      Number(r.x[8]&&r.x[14]),Number(!r.x[8]&&until>6*3600),
      r.x[14]*Math.min(r.x[4],r.x[5])].map(clamp);
    return {time:r.time,price:r.price,x};
  });
}
export function padding(test,spread) {
  const z=test.zone,b=test.bar,u=z.range,s=signFor(z.side),r=span(b)||.01;
  return [log(u),log(span(z)),log(r),log(Math.max(0,tip(z,s)-s*test.extreme)),
    (body(b,s)-tip(b,s))/r,(s*b.close-tip(b,s))/r,spread].map(clamp);
}
export function pick(rows,score) {
  let best=-Infinity,choice=null;
  for(const r of rows) {
    const v=score(r.x);
    if(v>best){best=v;choice=r;}
  }
  return choice;
}
