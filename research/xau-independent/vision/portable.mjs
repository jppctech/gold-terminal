import {performance} from 'node:perf_hooks';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {file,get,save} from './io.mjs';

// Offline CPU companion to local.py. Never constructs a trade or changes a zone.
function vector(prices,[sign,age,low,high]){
  const [far,near]=sign>0?[low,high]:[-high,-low];
  const reflect=([o,h,l,c])=>sign===1?[o,h,l,c]:[-o,-l,-h,-c];
  const [o,h,l,c]=reflect(prices.at(-1));
  const width=Math.max(1,near-far);
  age=Math.max(1,age);
  const x=[sign,Math.log1p(age),far/100,near/100,width/100,(l-far)/width,
    (c-near)/width,(c-l)/Math.max(1,h-l),(Math.min(c,o)-l)/100,(c-o)/100,
    sign*prices.at(-4)[3]/100,sign*prices.at(-10)[3]/100];
  if(age>=prices.length)return [...x,...new Array(13).fill(0)];
  const launch=prices.slice(-age-1,-1).map(reflect);
  const [a,b,d,e]=launch[0],away=launch.map(v=>v[1]),peak=Math.max(...away);
  return x.concat([1,(e-a)/100,(Math.min(e,a)-d)/100,(d-far)/width,(Math.max(e,a)-near)/width,
    (Math.max(...away.slice(0,4))-near)/100,(peak-near)/100,
    launch.filter(v=>v[2]>near).length/age,launch.filter(v=>v[3]<far).length/age,
    (Math.min(...launch.map(v=>v[2]))-far)/100,(e-d)/Math.max(1,b-d),
    (age-1-away.indexOf(peak))/age,(launch.at(-1)[3]-near)/100]);
}
const silu=v=>v/(1+Math.exp(-v));
export function compile(model,cut=.65){
  const {mean,std,state}=model;
  const layer=(key,n,d)=>{
    const w=state[key+'.weight'],b=state[key+'.bias'];
    assert(w.length===d&&w.every(row=>row.length===n&&row.every(Number.isFinite))&&b.length===d&&b.every(Number.isFinite));
    return x=>w.map((r,j)=>r.reduce((s,v,i)=>s+x[i]*v,b[j]));
  };
  assert(mean.length===25&&std.length===25&&mean.every(Number.isFinite)&&std.every(v=>Number.isFinite(v)&&v>0));
  assert(cut>=.5&&cut<=1);
  const l0=layer('point.0',25,32),l1=layer('point.2',32,16);
  const v0=layer('vote.0',32,16),v1=layer('vote.2',16,1),omit=layer('omit',16,1);
  return ([prices,options],base)=>{
    if(!Number.isInteger(base)||base<0||base>=options.length||!options.length||options.length>4||prices.length<10)
      throw Error('Invalid candidate list');
    const z=options.map(option=>{
      const x=vector(prices,option).map((v,i)=>(Math.max(-8,Math.min(v,8))-mean[i])/std[i]);
      return l1(l0(x).map(silu)).map(silu);
    });
    const context=z[0].map((_,i)=>z.reduce((s,v)=>s+v[i],0)/z.length);
    const scores=z.map(v=>v1(v0(v.concat(context)).map(silu))[0]);
    while(scores.length<4)scores.push(-1e4);
    scores.push(omit(context)[0]);
    if(!scores.every(Number.isFinite))throw Error('Invalid score');
    const best=Math.max(...scores),raw=scores.indexOf(best);
    const preference=1/scores.reduce((s,v)=>s+Math.exp(v-best),0);
    const choice=raw<options.length&&preference>=cut?raw:base;
    return {scores,preference,raw,choice};
  };
}
if(process.argv[1]?.endsWith('portable.mjs')){
  const {meta,margin}=get('manifest.json'),expected=get('numeric.json').tuned;
  const rows=JSON.parse(gunzipSync(readFileSync(file('reviews.gz'))));
  const select=compile(get('numeric-weights.json'),margin);
  let error=0;
  for(const [i,[row]] of rows.entries()){
    const out=select(row,meta[i].base),ref=expected[i];
    const best=Math.max(...ref),idx=ref.indexOf(best),p=1/ref.reduce((s,v)=>s+Math.exp(v-best),0);
    error=Math.max(error,...ref.map((v,k)=>Math.abs(v-out.scores[k])));
    assert.equal(out.raw,idx);
    assert.equal(out.choice,idx<row[1].length&&p>=margin?idx:meta[i].base);
  }
  assert(error<.0001);
  const durations=[];
  for(let j=0;j<10;j++)for(const [i,[row]] of rows.entries()){
    const start=performance.now();
    select(row,meta[i].base);
    durations.push(performance.now()-start);
  }
  durations.sort((a,b)=>a-b);
  const report={verified:rows.length,error,samples:durations.length,
    medianMs:durations[Math.floor(durations.length*.50)],p95Ms:durations[Math.floor(durations.length*.95)]};
  save('portable.json',report);console.log(report);
}
