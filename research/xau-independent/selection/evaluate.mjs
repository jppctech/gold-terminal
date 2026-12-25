import assert from 'node:assert/strict';
import {bars,read as local} from '../journal.mjs';
import {scanner} from './scanner.mjs';
import {compileIndependent} from '../../../lib/xau-independent.mjs';
import {compile as rank} from '../ranking/rank.mjs';
import {read,fitted} from '../ranking/io.mjs';
import {matches,overlap} from '../refinement/engine.mjs';
import {compile} from './model.mjs';
import {get,save} from './io.mjs';
const base=compileIndependent(local('weights.json')),raw=fitted('gpu.json'),model=get('gpu.json');
const audit=get('audit.json'),prev=read('funnel.json').rows;
const clean=z=>z?{source:z.time,side:z.side,low:z.low,high:z.high,variant:z.variant,formed:z.formed}:null;
function scan(r,fold){
  const bot=scanner(base,rank(raw,fold),compile(model,fold)),s=bot.createBotState();
  const a=r.anchor,t=r.target,same=z=>z?.side===t.side&&z.source===t.source;
  let before,seen;
  for(const b of bars('1m',a-36*3600,a+240)){
    if(b.time===a)before=s.book.pivots.map(clean).filter(same);
    bot.processMinute(s,b,{inspect:b.time===a+240?({pool,test,target})=>{
      const selected=clean(test?.zone);
      const drawing=before.some(z=>matches(z,t));
      const qualified=pool.some(p=>matches(clean(p.zone),t));
      const matched=matches(selected,t);
      const strong=!!(matched&&test.strong);
      if(matched)assert(drawing&&qualified);
      const reason=!before.length?'No source':!drawing?'Boundary':!qualified?'Contact':
        !same(selected)?'Other candle':!matched?'Other boundary':!strong?'Weak rejection':'Selected';
      const best=before.sort((x,y)=>overlap(y,t)-overlap(x,t))[0]??null;
      seen={visible:best,selected,active:!!before.length,drawing,qualified,picked:same(selected),matched,strong,reason,
        overlap:selected&&same(selected)?overlap(selected,t):0,target:target?.price};
    }:null});
  }
  assert(seen);
  return seen;
}
const data=audit.map((r,i)=>{
  assert.equal(r.id,prev[i].id);
  return {id:r.id,anchor:r.anchor,custom:r.custom,month:r.month,target:r.target,before:prev[i].scanner,
    now:scan(r,r.month),forward:r.month>='2026-01'?scan(r,'forward'):null};
});
const count=(a,key)=>Object.fromEntries(['active','drawing','qualified','picked','matched','strong'].map(n=>[n,a.filter(r=>r[key][n]).length]));
const stats={};
for(const [k,d] of Object.entries({all:data,custom:data.filter(r=>r.custom),forward:data.filter(r=>r.forward)})){
  stats[k]={n:d.length,...count(d,k==='forward'?'forward':'now')};
}
console.log(stats);
const gains=data.filter(r=>!r.before.matched&&r.now.matched),losses=data.filter(r=>r.before.matched&&!r.now.matched);
for(const d of [gains,losses])console.log(d.length,d.filter(r=>r.custom).map(r=>r.id));
save('review.json',{stats,data});
