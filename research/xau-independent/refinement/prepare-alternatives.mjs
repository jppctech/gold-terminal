import {writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {compareFeedback} from '../compare-feedback.mjs';
import {labels,local,load} from './snapshot.mjs';
import {inputs,beforeReturn,bases,siblings} from './alternatives.mjs';
import {overlap} from './engine.mjs';
import assert from 'node:assert/strict';
const {months}=load('manifest.json');
const masks={all:months.map(()=>true),forward:months.map(m=>m<'2026-01')};
for(const m of months)masks[m]=months.map(k=>m!==k);
const examples={origin:[],custom:[]};
for(const {r,label:v} of labels()){
  const month=new Date((r.anchor+19800)*1000).toISOString().slice(0,7),g=months.indexOf(month);
  const ctx=beforeReturn(r),i=ctx.bars.findIndex(b=>b.time===v.zone.source);
  const caseInfo=compareFeedback(r,v);
  const add=(head,options,values)=>{
    if(!options.length||Math.max(...values)===0)return;
    const x=options.map(o=>o.x.map(f=>+f.toFixed(6)));
    assert(x.every(v=>v.length===inputs[head].length&&v.every(Number.isFinite)));
    const total=values.reduce((a,b)=>a+b);
    examples[head].push({x,targets:values.map(v=>v/total),g});
  };
  if(!caseInfo.sameSource){
    const pool=bases(ctx);
    add('origin',pool,pool.map(o=>Number(o.i===i)));
  }
  if(caseInfo.selectedShape==='Custom'){
    const pool=siblings(ctx,i);
    add('custom',pool,pool.map(o=>overlap(o.zone,v.zone)**8));
  }
}
const raw=JSON.stringify({version:1,fields:inputs,examples,masks});
writeFileSync(local('comparisons.gz'),gzipSync(raw));
console.log('Alternate sources',examples.origin.length,'Custom examples',examples.custom.length);
