// Journal diagnostics only. No reserved prices or P&L enter this session.
import { readFileSync,writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import {clock} from '../xau-coach/tape.mjs';
import {objectiveKeys,objectives,rankObjective} from '../../lib/xau-objective.mjs';

const file=f=>new URL(f,import.meta.url);
const replay=JSON.parse(readFileSync(file('refit-replay.json')));
const db=new DatabaseSync('data-mt5-utc120-local/market.sqlite',{readOnly:true});
const query=db.prepare("SELECT time,open,high,low,close FROM mt5_bars WHERE frame='5m' AND time BETWEEN ? AND ? ORDER BY time");
const examples=replay.reviews.filter(r=>r.primary && Number.isFinite(r.tp)).map(e=>{
  const end=e.testBar.time+300;
  const bars=query.all(clock.toStored(end-36*3600),clock.toStored(end-300)).map(b=>({...b,time:clock.toUtc(b.time)}));
  assert.equal(bars.at(-1).time,end-300);
  const {unit,rows}=objectives(bars,e.side,end);
  const s=e.side==='long'?1:-1;
  const error=o=>Math.abs(o.price-e.tp)/unit;
  const best=rows.slice().sort((a,b)=>error(a)-error(b))[0];
  return {id:e.id,days:[e.origin.slice(0,10),e.anchor.slice(0,10)],unit,tp:e.tp,s,rows,best,
    assumed:e.kind==='chart test',usable:best&&error(best)<=.65&&s*(e.tp-e.testBar.close)>0};
});
db.close();

// Give equal weight to cases, then equal weight to available sides of the
// chosen objective. Farther alternatives matter even at high reward ratios.
function train(examples,both) {
  const groups=[];
  for(const r of examples.filter(e=>e.usable)) {
    const alternatives=[-1,...(both?[1]:[])].map(sign=>r.rows.filter(o=>
      sign*r.s*(o.price-r.tp)>.65*r.unit)).filter(list=>list.length);
    if(!alternatives.length) continue;
    const pairs=alternatives.flatMap(list=>list.map(o=>({a:r.best.x,b:o.x,w:1/list.length/alternatives.length})));
    groups.push({id:r.id,pairs});
  }
  assert(groups.length>0);
  const all=groups.flatMap(g=>g.pairs);
  const avg=f=>all.reduce((a,p)=>a+p.w*(f(p.a)+f(p.b))/2,0)/groups.length;
  const mean=objectiveKeys.map((_,i)=>avg(x=>x[i]));
  const sd=mean.map((m,i)=>Math.max(.1,Math.sqrt(avg(x=>(x[i]-m)**2))));
  const norm=x=>x.map((v,i)=>Math.max(-4,Math.min(4,(v-mean[i])/sd[i])));
  const delta=all.map(({a,b,w})=>{
    const y=norm(b);
    return {x:norm(a).map((v,i)=>v-y[i]),w:w/groups.length};
  });
  const weights=mean.map(()=>0);
  for(let it=0;it<160;it++) {
    const grad=weights.map(w=>-.15*w);
    for(const {x,w} of delta) {
      let dot=0;
      for(let i=0;i<x.length;i++) dot+=x[i]*weights[i];
      const step=w/(1+Math.exp(dot));
      for(let i=0;i<x.length;i++) grad[i]+=step*x[i];
    }
    for(let i=0;i<weights.length;i++) weights[i]+=.08*grad[i];
  }
  return {weights,mean,sd,keys:objectiveKeys,training:groups.map(g=>g.id)};
}

const human=examples.filter(e=>!e.assumed);
const cases=examples.map(r=>{
  const trainRows=human.filter(o=>!o.days.some(d=>r.days.includes(d)));
  const fit=both=>train(trainRows,both);
  const score=model=>{
    const pick=rankObjective(model,r.rows);
    if(!pick) return null;
    const error=(pick.price-r.tp)*r.s;
    return {...pick,error,relative:Math.abs(error)/r.unit,within:Math.abs(error)<=.25*r.unit};
  };
  const model=fit(true);
  return {id:r.id,assumed:r.assumed,truth:r.tp,unit:r.unit,training:model.training,
    bestAvailable:r.best?.price,closerOnly:score(fit(false)),twoSided:score(model)};
});
for(const assumed of [false,true]) for(const name of ['closerOnly','twoSided']) {
  const set=cases.filter(r=>r.assumed===assumed);
  const error=set.flatMap(r=>r[name]?[r[name].relative]:[]).sort((a,b)=>a-b);
  const n=error.length;
  console.log({assumed,name,examples:set.length,forecasts:n,within:set.filter(r=>r[name]?.within).length,
    median:(error[(n-1)>>1]+error[n>>1])/2,mean:error.reduce((a,b)=>a+b,0)/n});
}
writeFileSync(file('target-study.json'),JSON.stringify({modelId:replay.modelId,model:train(human,true),cases},null,2)+'\n');
