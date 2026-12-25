import { nextBucket } from './market.mjs';

export const studies = [
  ['profile','Volume profile','Bid updates at each price, with point of control and value area.'],
  ['tpo','TPO · Market profile','One visit per price row per 30 minutes. Includes the first hour’s balance.'],
  ['delta','Quote delta','Rising bids minus falling bids. Measures changes in quoted prices.'],
  ['zones','Supply & demand','Rejections at the previous session’s value edges. Watch for follow-through or a break.']
];
export const isProfileStyle = kind => ['Time price opportunity','Session volume profile','Volume footprint'].includes(kind);
export const activeFlow = settings => studies.some(([key])=>settings?.[key]);
export function flowSettings(value = {}, kind) {
  const config = value && typeof value === 'object' ? value : {};
  const time = x => Number.isSafeInteger(x) && x > 0 && x < 253402300800 ? x : null;
  return {
    profile: config.profile === true || kind === 'Session volume profile' || kind === 'Volume footprint',
    tpo: config.tpo === true || kind === 'Time price opportunity',
    delta: config.delta === true || kind === 'Volume footprint',
    zones: config.zones === true,
    cumulative: config.cumulative === true, nodes: config.nodes !== false, divergences: config.divergences === true,
    mode: ['visible','fixed','previous'].includes(config.mode) ? config.mode : 'session',
    width: Number.isFinite(config.width) && config.width>0 && config.width<=1e8 ? config.width : 0,
    valueArea: [68,70,80].includes(config.valueArea) ? config.valueArea : 70,
    from:time(config.from), to:time(config.to)
  };
}

export function valueArea(rows, field, fraction) {
  const total = rows.reduce((s,row)=>s+row[field],0);
  if (!total) return null;
  let peak=0;
  const center=(rows.length-1)/2;
  for(let i=1;i<rows.length;i++) {
    const moreCentral=Math.abs(i-center)<Math.abs(peak-center);
    if(rows[i][field]>rows[peak][field] || (moreCentral && rows[i][field]===rows[peak][field])) peak=i;
  }
  let from=peak,to=peak,count=rows[peak][field];
  while(count<total*fraction && (from || to<rows.length-1)){
    const l=rows[from-1]?.[field]??-1, h=rows[to+1]?.[field]??-1;
    if(l>h || (l===h && peak-from<=to-peak)) count+=rows[--from][field];
    else count+=rows[++to][field];
  }
  return {peak,from,to,poc:rows[peak].low,low:rows[from].low,high:rows[to].high,total};
}

export function distribution(bars,width,fraction) {
  let min=Infinity,max=-Infinity;
  for(const b of bars) for(const [key] of b.rows) {
    min=Math.min(min,key);
    max=Math.max(max,key);
  }
  if(!Number.isFinite(min) || max-min>1000) return null;
  const rows=Array.from({length:max-min+1},(_,i)=>({
    low:(min+i)*width,high:(min+i+1)*width,activity:0,tpo:0,net:0,visits:[]
  }));
  bars.forEach((b,index)=>{
    for(const [key,n,d] of b.rows){
      const row=rows[key-min];
      row.activity+=n;
      row.net+=d??0;
      if(row.visits.at(-1)!==index){row.visits.push(index);row.tpo++;}
    }
  });
  const volume=valueArea(rows,'activity',fraction);
  const time=valueArea(rows,'tpo',fraction);
  // Three-row smoothing reduces alternating extrema in sparse tails.
  const smooth=rows.map((r,i)=>(2*r.activity+(rows[i-1]?.activity||0)+(rows[i+1]?.activity||0))/4);
  const nodes=[];
  if(volume) for(let i=2;i<rows.length-2;i++){
    const v=smooth[i], around=[smooth[i-2],smooth[i-1],smooth[i+1],smooth[i+2]];
    if(i!==volume.peak && v>Math.max(...around) && v>=volume.total/rows.length*1.2) nodes.push({i,type:'HVN'});
    if(v<Math.min(...around) && v<volume.total/rows.length*.7) nodes.push({i,type:'LVN'});
  }
  return {rows,volume,time,nodes};
}

export function detectRejections(bars,area,until,start){
  if(!area) return [];
  const {low,high}=area;
  const complete=bars.filter(b=>b.time>=start && b.time+1800<=until);
  const events=[];
  complete.forEach((b,i)=>{
    if(b.open<low || b.open>=high || b.close<low || b.close>=high) return;
    for(const lower of [true,false]){
      if(lower?b.low>=low:b.high<high) continue;
      const later=complete.slice(i+1);
      const next=later[0]?.time===b.time+1800 ? later[0] : null;
      const follow=next ? (lower?next.close>b.high:next.close<b.low) : null;
      const broken=later.find(v=>lower?v.close<b.low:v.close>b.high);
      const retest=later.find(v=>(!broken || v.time<broken.time) && (lower?v.low<=low:v.high>=high));
      events.push({time:b.time,lower,edge:lower?low:high,extreme:lower?b.low:b.high,follow,
        broken:broken?broken.time+1800:null,retest:retest?retest.time+1800:null});
    }
  });
  return events;
}

// Compare consecutive confirmed 30-minute pivots inside one session. The
// confirmation time, not the pivot time, determines when a marker can appear.
export function quoteDivergences(bars,end) {
  const signals=[];
  let points=[],sum=0,high=null,low=null;
  for(const b of bars){
    if(b.time+1800>end || !Number.isFinite(b.delta))continue;
    if(points.length && points.at(-1).time+1800!==b.time){
      points=[];sum=0;high=null;low=null;
    }
    sum+=b.delta;
    points.push({...b,sum});
    if(points.length<3)continue;
    const [a,p,c]=points;
    if(p.high>a.high && p.high>c.high){
      if(high && p.high>high.high && p.sum<high.sum)signals.push({time:c.time+1800,price:p.high,up:false});
      high=p;
    }
    if(p.low<a.low && p.low<c.low){
      if(low && p.low<low.low && p.sum>low.sum)signals.push({time:c.time+1800,price:p.low,up:true});
      low=p;
    }
    points.shift();
  }
  return signals;
}

export function analyzeFlow(data, config){
  const fraction=config.valueArea/100;
  const result=distribution(data.bars,data.width,fraction);
  if(!result) return null;
  const prev=data.reference && data.reference.basis===data.basis && !data.reference.gaps?.length
    ?distribution(data.reference.bars,data.width,fraction)?.volume:null;
  const sessionBars=data.bars.filter(b=>b.time>=data.session);
  const first=sessionBars[0];
  const gaps=data.gaps||[];
  const ib=first && data.start<=data.session && sessionBars[1]?.time===first.time+1800 && first.time+3600<=data.end &&
    !gaps.some(g=>g>=data.session&&g<first.time+3600)
    ?{high:Math.max(first.high,sessionBars[1].high),low:Math.min(first.low,sessionBars[1].low)}:null;
  const verified=sessionBars.filter(b=>b.time>=data.start && !gaps.some(g=>g>=b.time&&g<b.time+1800));
  return {...result,...data,prev,ib,events:detectRejections(verified,prev,data.end,Math.max(data.start,data.session)),
    signals:config.delta && config.divergences?quoteDivergences(verified,data.end):[],
    net:data.basis==='bid'?data.delta.reduce((s,v)=>s+v[1],0):null};
}

// Aggregate to actual chart timestamps, including broker-offset hourly candles.
// Never add unmatched timestamps, which would shift the chart's logical scale.
export function deltaSeries(data,bars,frame,cumulative) {
  if(!bars.length || !data?.delta.length) return [];
  const result=[];
  const resets=[...(data.starts||[]),...(data.gaps||[]).map(t=>t+60)].sort((a,b)=>a-b);
  let cursor=0,total=0,reset=0;
  for(const [time,value] of data.delta){
    if(time<data.start || time>=data.end) continue;
    while(reset<resets.length && resets[reset]<=time){total=0;reset++;}
    total+=value;
    if(time<bars[0].time) continue;
    while(cursor+1<bars.length && bars[cursor+1].time<=time) cursor++;
    const t=bars[cursor].time;
    if(time>=nextBucket(t,frame)) continue;
    let point=result.at(-1);
    if(point?.time!==t) {
      point={time:t,value:0};
      result.push(point);
    }
    point.value=cumulative?total:point.value+value;
    if(!cumulative) point.color=point.value>=0?'#119686':'#dc5067';
  }
  // A partial candle has no reliable signed sum. Leave a whitespace point.
  for(const t of data.gaps||[]){
    for(const point of result){
      if(point.time>=t+60) break;
      if(nextBucket(point.time,frame)>t){delete point.value;delete point.color;}
    }
  }
  return result;
}
