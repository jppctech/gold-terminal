// Propose possible teaching examples. All features, including the category,
// are available by the close of the return candle. No P&L or future path.
import { canEnter } from '../../lib/xau-zone-bot.mjs';
const median=values=>values.toSorted((a,b)=>a-b)[Math.floor(values.length/2)];
const round=v=>Math.round(v*100)/100;
const direction=side=>side==='long'?1:-1;
const tip=(b,s)=>s===1?b.low:-b.high;
const body=(b,s)=>Math.min(s*b.open,s*b.close);
const top=(b,s)=>-tip(b,-s);
const width=b=>b.high-b.low;
const day=t=>Math.floor((t+19800)/86400);
export const categories=['Retest','Sweep','Repeat test','Weak reaction','Close through','Near miss'];

// Formation sees only the preceding candles, pivot and two confirming bars.
export function form(bars,i,side) {
  const s=direction(side),b=bars[i],u=median(bars.slice(i-18,i).map(width));
  if(!u || width(b)<=0 || bars[i+2].time-bars[i-6].time!==8*300) return;
  const far=tip(b,s),edge=body(b,s);
  const window=bars.slice(i-2,i+3);
  if(window.slice(0,2).some(o=>tip(o,s)<=far)||window.slice(3).some(o=>tip(o,s)<far))return;
  const defended=window.filter(o=>tip(o,s)<=edge+.12*u && Math.abs(body(o,s)-edge)<=.23*u);
  const nearby=defended.map(o=>body(o,s));
  const launch=Math.max(...window.slice(3).map(o=>o.close*s))-far;
  if(launch<.85*u)return;
  let near=edge,method='Wick';
  // A close that becomes the next open is a single print. Look for
  // independent tails separated by a bar before calling a base defended.
  const repeat=defended.filter(o=>body(o,s)-tip(o,s)>.04*u);
  if(repeat.length>1&&repeat.at(-1).time-repeat[0].time>=600&&median(nearby)>far) {
    method='Body cluster';
    near=median(nearby);
  } else if(width(b)<=u && launch>=1.55*u && edge-far<.6*width(b)) {
    method='Full candle';
    near=top(b,s);
  }
  const size=near-far;
  if(size<Math.max(.12,u*.075)||size>2*u)return;
  const prior=Math.max(...bars.slice(i-6,i).map(o=>top(o,s)));
  const zone={side,source:b.time,low:round(s===1?far:-near),high:round(s===1?near:-far)};
  return {zone,near,far,method,unit:u,prior,defended:defended.map(o=>o.time)};
}

export function propose(bars) {
  const events=[];
  for(let i=18;i<bars.length-2;i++) for(const side of ['long','short']){
    const source=form(bars,i,side);
    if(!source)continue;
    const {zone,near,far,method,unit:u,prior,defended}=source,s=direction(side);
    let armed=false,away=-Infinity,peak=-Infinity,turn=0,visits=0;
    for(let j=i+1;j<Math.min(i+85,bars.length);j++){
      const b=bars[j],p=tip(b,s),close=s*b.close;
      if(b.time-zone.source!==(j-i)*300 || day(b.time)!==day(zone.source))break;
      if(j>i+2 && armed && p<=near+.32*u && top(b,s)>=far) {
        const contact=p<=near+1e-8, miss=!contact&&p<=near+.32*u&&p>near+.02;
        const recovery=(close-p)/(width(b)||1);
        const category=miss?'Near miss':close<far?'Close through':recovery<.38?'Weak reaction':
          visits?'Repeat test':p<far?'Sweep':'Retest';
        if((contact||miss) && (!miss || tip(bars[j-1],s)>near+.32*u) &&
           j-i>=8 && j-turn>=2 && canEnter(b.time+300) &&
           peak>prior && away>=near+1.6*u && p>=far-2.5*u) {
          const prominence=(peak-near)/u;
          events.push({zone,method,anchor:b.time,category,visits,intervening:bars[turn].time,
            peak:round(peak*s),defended,unit:round(u),recovery:round(recovery),
            rank:Math.min(7,prominence)+Math.min(3,(away-near)/u)+Math.min(j-i,42)/18-
              Math.abs(p-far)/u - Math.max(0,(j-i-60)/20)});
        }
        if(contact){visits++;armed=false;away=-Infinity;}
      }
      if(close<far||visits>=3) break;
      if(top(b,s)>peak){peak=top(b,s);turn=j;}
      away=Math.max(away,close);
      if(p>near&&away>=near+1.6*u)armed=true;
    }
  }
  return events;
}

export function choose(events,perCell=20) {
  // Round robin, one origin / one return / one date. Alternate side, shape
  // and month. Sorting uses the visible swings, never the eventual trade.
  const bins=categories.flatMap((category,i)=>[0,1].map(n=>{
    const side=(i+n)%2?'short':'long';
    const pool=events.filter(e=>e.category===category&&e.zone.side===side)
      .sort((a,b)=>b.rank-a.rank||a.anchor-b.anchor);
    return {category,side,pool,selected:[]};
  }));
  const used=new Set(),months=new Map();
  const month=t=>new Date((t+19800)*1000).toISOString().slice(0,7);
  for(let round=0;round<perCell;round++){
    for(const bin of bins.toSorted((a,b)=>a.pool.length-b.pool.length)){
      const method=['Wick','Body cluster','Full candle'][round%3];
      const pool=bin.pool.filter(e=>!used.has(day(e.anchor)));
      const score=e=>e.rank+(e.method===method?6:0)-(months.get(month(e.anchor))??0)*.45;
      const best=pool.reduce((a,b)=>!a||score(b)>score(a)?b:a,null);
      if(!best)throw Error('Not enough separate days for '+bin.category+' '+bin.side);
      used.add(day(best.anchor));months.set(month(best.anchor),(months.get(month(best.anchor))??0)+1);
      bin.selected.push(best);
    }
  }
  const selected=Array.from({length:perCell},(_,i)=>bins.map(bin=>bin.selected[i])).flat();
  const byTime=new Map();
  for(const e of events){
    if(!byTime.has(e.anchor))byTime.set(e.anchor,[]);
    byTime.get(e.anchor).push(e);
  }
  return selected.map(e=>{
    const alt=byTime.get(e.anchor).filter(o=>o.zone.source!==e.zone.source&&o.zone.side===e.zone.side)
      .sort((a,b)=>b.rank-a.rank)[0];
    return {...e,alternative:alt?.zone??null};
  });
}
