// Broader training observations. Each selected M5 return can label one
// strict fresh M1 break, even if its hypothetical target is too near
// or it would fail the M5 intent screen. These are never placed trades.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {original} from './base.mjs';
import {get,records,save} from './io.mjs';
import {reaction,confirmation,vector} from './features.mjs';
import {confirmsEntry,canEnter,rules} from '../../../lib/xau-zone-bot.mjs';
import {compileIndependent} from '../../../lib/xau-independent.mjs';
import {padding} from '../../../lib/xau-structure.mjs';
const model=compileIndependent(JSON.parse(readFileSync(new URL('../weights.json',import.meta.url))));
function teach(data,i,test,five,hist,minutes,target,used){
  const {zone,quality}=test,side=zone.side,long=side==='long',s=long?1:-1;
  const far=long?zone.low:-zone.high;
  let extreme=test.extreme;
  for(let j=i+1;j<Math.min(i+31,data.length-1);j++){
    const a=data[j-1].bar,b=data[j].bar,t=b.time+60,row=data[j+1];
    if(b.time!==a.time+60||row.time!==t||!canEnter(t))return;
    if((long?b.high:-b.low)>=s*target.price||t%300===0&&s*b.close<far)return;
    extreme=long?Math.min(extreme,b.low):Math.max(extreme,b.high);
    if(j===i+1||s*b.close<far||!confirmsEntry(side,a,b))continue;
    const prior=long?a.high:a.low,bid=row.bar.open,ask=row.ask,spread=ask-bid;
    if(s*(bid-prior)<=0||s*bid<far||test.outside&&s*bid-far<spread)return;
    const entry=long?ask:bid;
    const pad=Math.max(.01,spread,Math.expm1(Math.min(6,model.buffer(padding({zone,bar:five,extreme},spread)))));
    const sl=s*Math.floor((Math.min(far,s*extreme)-pad)*100+1e-7)/100;
    const stop=s*(entry-sl),room=s*(target.price-entry);
    if(stop<=spread||stop*rules.contract*rules.lot>rules.maxRisk||room<=0||used.has(t))return;
    used.add(t);
    // Only observations, including sub-2R. Do not use their TP labels.
    const p={confirmed:t,prior,anchorTime:five.time,side,zone,reaction:five};
    const m=confirmation(p,data.slice(Math.max(0,j-35),j+1).map(r=>r.bar),{time:t,bid,ask},stop,room/stop);
    const x=reaction(zone,five,hist,minutes,quality).values;
    for(let k=j+1;k<=j+360;k++){
      const r=data[k];
      if(!r||r.time!==data[k-1].time+60)return;
      const hi=long?r.bar.high:r.askHigh,lo=long?r.bar.low:r.askLow;
      const up=hi>=entry+stop-1e-9,down=lo<=entry-stop+1e-9;
      if(up&&down)return;
      if(up||down)return {time:t,x:vector(x).map(v=>+v.toFixed(5)),m:vector(m).map(v=>+v.toFixed(5)),relief:+(long?up:down)};
    }
    return;
  }
}
for(const year of process.argv.slice(2).map(Number)){
  assert([2015,2016,2017,2018,2019,2020,2022,2023].includes(year));
  const {data}=records(year),bot=original(),s=bot.createBotState(),rows=[];
  const used=new Set(get('samples-'+year+'.json').entries.map(t=>t.time));
  for(let i=0;i<data.length;i++){
    const b=data[i].bar;
    bot.processMinute(s,b,{inspect:b.time%300===240&&canEnter(b.time+60)?({test,target,five})=>{
      if(!test||!target)return;
      const a=teach(data,i,test,five,s.fives,s.minutes,target,used);
      if(a)rows.push(a);
    }:null});
  }
  save('aux-'+year+'.json',rows);
  console.log(year,rows.length,rows.filter(e=>e.relief).length);
}
