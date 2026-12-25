import {readFileSync,writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {get,save,digest,file} from './io.mjs';
import {kept,fitted,read} from '../ranking/io.mjs';
import {bars,read as local} from '../journal.mjs';
import {compileIndependent} from '../../../lib/xau-independent.mjs';
import {aggregateFive} from '../../../lib/xau-zones.mjs';
import {updateBook} from '../../../lib/xau-structure.mjs';
import {compile} from '../ranking/rank.mjs';
import {matches,overlap} from '../refinement/engine.mjs';
import {draw,choose,sourceFields} from './origins.mjs';
import {obstacleFields,resultFields} from './obstacle.mjs';

const labels=kept(),geom=fitted('gpu.json'),base=compileIndependent(local('weights.json'));
const examples={source:[],obstacle:[],result:[]},audit=[];
const fields={source:sourceFields,obstacle:obstacleFields,result:resultFields};
const slots=labels.map(({month})=>month);
const masks={all:slots.map(()=>true),forward:slots.map(m=>m<'2026-01')};
for(const m of read('manifest.json').months)masks[m]=slots.map(k=>m!==k);
const clean=z=>z?{source:z.time,side:z.side,low:z.low,high:z.high,formed:z.formed,variant:z.variant}:null;
function add(head,x,targets,prior,g,weight=1){
  assert(x.length===targets.length&&targets.length===prior.length&&Math.abs(targets.reduce((s,t)=>s+t,0)-1)<1e-8);
  assert(x.every(a=>a.length===fields[head].length&&a.every(Number.isFinite)),head+' features');
  assert(prior.every(Number.isFinite));
  examples[head].push({x:x.map(a=>a.map(x=>+x.toFixed(5))),targets,prior,g,weight});
}
for(const [g,{r,v,e,month}] of labels.entries()){
  const hist=[],book={hist,pivots:[]},target=v.zone;
  const geometry=compile(geom,month);
  const tape=bars('1m',r.anchor-36*3600,r.anchor+240);
  let minutes=[],observed;
  const match=z=>z.time===target.source&&z.side===target.side;
  for(const b of tape){
    if(b.time%300===0)minutes=[];
    minutes.push(b);
    const five=aggregateFive(minutes);
    if(!five)continue;
    if(five.time===r.anchor)observed=book.pivots.filter(match).map(clean);
    const result=updateBook(book,five,base);
    if(five.time!==r.anchor){draw(book,result,geometry);continue;}
    const {pool}=choose(result.tests,hist,base);
    const exact=pool.filter(t=>matches(clean(t.zone),target));
    const same=pool.filter(t=>match(t.zone)).sort((a,b)=>overlap(b.zone,target)-overlap(a.zone,target));
    const custom=e.selectedShape==='Custom';
    const winners=exact.length?exact:same.slice(0,1);
    const indices=pool.map(t=>winners.includes(t)?1/winners.length:0);
    const f={id:r.name,g,month,custom,anchor:r.anchor,target,observed,
      pool:pool.map(t=>({z:clean(t.zone),strong:t.strong,x:t.rankX,prior:t.prior}))};
    assert(f.pool.every(t=>t.z.formed<=r.anchor));
    audit.push(f);
    if(winners.length&&pool.length>1)add('source',pool.map(t=>t.rankX),indices,pool.map(t=>t.prior),g,
      (custom?2.5:1)*(exact.length?1:.55));
  }
}
assert.equal(audit.length,123);save('audit.json',audit);
const dev=[2022,2023].map(y=>get('lessons-'+y+'.json'));
const all=dev.flatMap(o=>o.lessons),unique=new Map();
for(const t of all){
  const key=[t.side,t.source,t.anchorTime,t.entryTime,t.tp,t.sl].join('/');
  const prior=unique.get(key);
  if(prior){assert.equal(prior.result,t.result);continue;}
  unique.set(key,t);
}
const trades=[...unique.values()].sort((a,b)=>a.entryTime-b.entryTime);
save('trades.json',trades);
function binary(head,pairs){
  const counts=[0,0];
  for(const {y} of pairs)counts[y]++;
  for(const {x,y,year} of pairs)add(head,[Array(x.length).fill(0),x],[1-y,y],[0,0],year-2022,pairs.length/(2*counts[y]));
  return counts;
}
const counts={obstacle:binary('obstacle',dev.flatMap(d=>d.examples.map(e=>({...e,year:d.year})))),
  result:binary('result',trades.filter(t=>Number.isFinite(t.r)).map(t=>({y:+(t.result==='win'),x:t.x,year:new Date(1000*t.entryTime).getUTCFullYear()})))};
const payload={fields,examples,masks,reg:{source:.065,obstacle:.012,result:.075}};
const raw=Buffer.from(JSON.stringify(payload));
writeFileSync(file('input.gz'),gzipSync(raw,{level:9}));
const stats={digest:digest(raw),cases:labels.length,groups:examples.source.length,counts,
  submitted:all.length,distinct:trades.length,unknown:trades.filter(t=>!Number.isFinite(t.r)).length};
save('manifest.json',stats);console.log(stats);
for(const rows of [audit,audit.filter(t=>t.custom)]){
  console.log('cases, active, drawn, touched, available',rows.length,rows.filter(r=>r.observed.length).length,
    rows.filter(r=>r.observed.some(z=>matches(z,r.target))).length,
    rows.filter(r=>r.pool.some(t=>t.z.source===r.target.source&&t.z.side===r.target.side)).length,
    rows.filter(r=>r.pool.some(t=>matches(t.z,r.target))).length);
}
