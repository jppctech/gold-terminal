// Build quote labels with the candidate's actual zone, stop and target rules.
// No entry veto while collecting. Unverified outcomes never receive a label.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {days,play,summary,epoch} from '../xau-coach/tape.mjs';
import {bindPolicy,targetAttributes,schema} from '../../lib/xau-policy.mjs';
import {buildPolicy} from '../../lib/xau-repair.mjs';
import {createBotState,processMinute} from '../../lib/xau-zone-bot.mjs';
import { DatabaseSync } from 'node:sqlite';
import {clock} from '../xau-coach/tape.mjs';
const file=p=>new URL(p,import.meta.url);
const save=(name,x)=>writeFileSync(file(name),JSON.stringify(x)+'\n');
const sha=x=>createHash('sha256').update(x).digest('hex');
const bundle=JSON.parse(readFileSync(file('seed-bundle.json')));
const cases=JSON.parse(readFileSync(file('replay-cases.json')));
const seed={...buildPolicy(bundle),refined:true};
const db=new DatabaseSync('data-mt5-utc120-local/market.sqlite',{readOnly:true});
const query=db.prepare("SELECT time,open,high,low,close,tick_volume FROM mt5_bars WHERE frame='1m' AND time BETWEEN ? AND ? ORDER BY time");
const pairs=[], used=[];
for(const e of cases) {
  // Only destinations known from the drawing. Audit 2 is a documented
  // counterexample where the nearer newly confirmed shelf mattered.
  if((!e.primary||!e.tp||e.id==='28')&&e.id!=='audit-2') continue;
  const s=e.side==='long'?1:-1, a=epoch(e.anchor), asof=a+300, close=e.testBar.close;
  const state=bindPolicy(createBotState(),seed);
  for(const b of query.all(clock.toStored(a-36*3600),clock.toStored(a+240)))
    processMinute(state,{...b,time:clock.toUtc(b.time)});
  const price=e.id==='audit-2'?4171.90:e.tp;
  const opts=state.zones.filter(z=>z.armed&&!z.breakCount&&z.side!==e.side&&z.formed<=asof)
    .map(z=>({z,price:s===1?z.low:z.high,x:targetAttributes(z,close,asof,state.sessions,seed)}))
    .filter(o=>s*(o.price-close)>0).sort((a,b)=>Math.abs(a.price-price)-Math.abs(b.price-price));
  const best=opts[0];
  if(!best||Math.abs(best.price-price)>best.z.range*.65) continue;
  const skipped=opts.slice(1).filter(o=>s*(price-o.price)>.65*best.z.range);
  if(!skipped.length) continue;
  used.push(e.id);
  for(const o of skipped) pairs.push([best.x,o.x,1/skipped.length]);
}
db.close();
assert(used.length>=8);
const xs=pairs.flatMap(([a,b])=>[a,b]);
const avg=f=>xs.reduce((s,x)=>s+f(x),0)/xs.length;
const mean=xs[0].map((_,i)=>avg(x=>x[i]));
const sd=mean.map((m,i)=>Math.max(.1,Math.sqrt(avg(x=>(x[i]-m)**2))));
const norm=x=>x.map((v,i)=>Math.min(4,Math.max(-4,(v-mean[i])/sd[i])));
const delta=pairs.map(([a,b,w])=>[norm(a).map((v,i)=>v-norm(b)[i]),w]);
const weights=mean.map(()=>0);
// Ridge pairwise logistic ranking, each drawing contributes total weight 1.
for(let i=0;i<240;i++) {
  const g=weights.map(w=>-.15*w);
  for(const [x,w] of delta) {
    const p=w/(1+Math.exp(x.reduce((s,v,j)=>s+v*weights[j],0)))/used.length;
    x.forEach((v,j)=>{g[j]+=v*p;});
  }
  weights.forEach((v,j)=>{weights[j]+=.08*g[j];});
}
bundle.rank={mean,sd,weights,examples:used,pairs:pairs.length};
save('rank.json',bundle.rank);
console.log('Target choices',used.length,'pairs',pairs.length);
const policy=buildPolicy(bundle,true);
const data={format:1,keys:schema.entry,parent:sha(JSON.stringify(bundle))};
const rows={};
for(const [split,first,end] of [['fit','2025-05-27','2026-06-01'],['validation','2026-06-01','2026-08-01']]) {
  const dates=days.filter(d=>d>=first&&d<end);
  const {trades,stats}=play(dates,{lag:2000,configure:s=>{bindPolicy(s,policy);s.frozen=structuredClone(s.model);}});
  console.log(split,dates.length,stats.ticks,summary(trades));
  rows[split]=trades.filter(t=>Number.isFinite(t.r)).map(t=>[t.entryTime,t.exitTime,t.pnl,t.r,t.rr,t.id]);
  data[split]=trades.filter(t=>Number.isFinite(t.r)).map(t=>[Number(t.result==='win'),...t.entryInputs.with(9,t.rr)]);
}
assert(rows.fit.at(-1)[1]<rows.validation[0][0]);
save('entry-rows.json',rows);
save('tickspire-entry-data.json',data);
console.log('Fingerprint',sha(readFileSync(file('tickspire-entry-data.json'))));
