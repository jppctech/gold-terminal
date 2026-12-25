import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {file,get} from '../research/xau-independent/competition/io.mjs';
import {describe} from '../research/xau-independent/competition/features.mjs';
import {contextual} from '../research/xau-independent/competition/context.mjs';
import {adjacent,compile,cols} from '../research/xau-independent/competition/local.mjs';
import {matches} from '../research/xau-independent/refinement/engine.mjs';
import {expireDisjoint} from '../research/xau-independent/competition/separation.mjs';

const h=[14,12,10,11,14,16,14,12,11].map((p,i)=>({
  time:300*(i+1),low:p,high:p+2,open:p+.5,close:p+1.5
}));
const testAt=j=>({zone:{side:'long',range:2,low:h[j].low,high:h[j].high,
  time:h[j].time,formed:h[j].time+900,origin:'swing',family:0},first:true,bar:h.at(-1)});
const pool=[testAt(2),testAt(3)];
const fields=Object.keys(describe(pool,h)[0]),extra=Object.keys(contextual(pool,h)[0]);
const manifest={names:['all'],fields,extra,cols,digest:'v'};
const vector=x=>[x.map(()=>0)];
const fit={schema:6,digest:'v',weights:vector(fields),context:vector(extra),near:vector(cols)};
test('Empty pools, lone zones and ties do not change the incumbent',()=>{
  const run=compile(fit,manifest);
  assert.equal(run([],null,h),null);
  assert.equal(run([pool[0]],pool[0],h),pool[0]);
  assert.equal(run(pool,pool[1],h),pool[1]);
  assert.throws(()=>run(pool,testAt(2),h),/outside/);
});
test('A mirrored M5 path gives equivalent supply and demand evidence',()=>{
  const mirror=x=>({...x,open:100-x.open,close:100-x.close,high:100-x.low,low:100-x.high});
  const chart=h.map(mirror),m=pool.map(t=>({...t,bar:chart.at(-1),zone:{...mirror(t.zone),side:'short'}}));
  const a=contextual(pool,h),b=contextual(m,chart);
  for(const [i,v] of a.entries())for(const k of extra)assert(Math.abs(v[k]-b[i][k])<1e-7,k);
  assert.deepEqual(contextual(pool.slice().reverse(),h).reverse(),a);
});
test('Exclude unreleased bars, invalid weights, distant alternatives and mere edge contact',()=>{
  assert.throws(()=>contextual(pool,h.slice(0,-1)),/Noncausal/);
  assert.throws(()=>contextual(pool,[...h,{...h.at(-1),time:3000}]),/Noncausal/);
  const future=structuredClone(pool);future[0].zone.formed=h.at(-1).time+300;
  assert.throws(()=>contextual(future,h),/Noncausal/);
  assert.throws(()=>compile({...fit,near:[[NaN]]},manifest));
  assert.throws(()=>compile({...fit,digest:'different'},manifest));
  const [a,b]=pool.map(t=>t.zone);
  assert(adjacent(a,b));assert(!adjacent(a,{...b,low:a.high}));
  assert(!adjacent(a,{...b,time:a.time+900}));assert(!adjacent(a,{...b,side:'short'}));
});
test('90 percent IoU never compensates for a different source, direction or missing zone',()=>{
  const target={side:'long',source:300,low:100,high:110};
  assert(matches(target,{...target,low:101}));
  for(const other of [null,{...target,source:600},{...target,side:'short'},{...target,low:101.01}])
    assert(!matches(other,target));
});
test('R6 hook preserves every frozen execution and risk check',()=>{
  const src=n=>readFileSync(new URL('../research/xau-independent/'+n+'/scanner.mjs',import.meta.url),'utf8').replaceAll('\r','');
  const expected=src('selection').replaceAll("from './","from '../selection/")
    .replace("targets=true","targets=true,rerank=null")
    .replace("const {pool,test}=choose(fresh,state.fives,model,fit);","const {pool,test:initial}=choose(fresh,state.fives,model,fit);\n      const test=rerank?rerank(pool,initial,state.fives):initial;")
    .replace("state.policyId='selection-'","state.policyId=(rerank?'competition-'+rerank.id+'-':'selection-')");
  assert.equal(src('competition'),expected);
});
test('Held-out months never contribute a preference label', {skip:!existsSync(file('manifest.json'))},()=>{
  const man=get('manifest.json'),{rows}=get('sets.json');
  assert.equal(man.names.length,18);
  for(const [k,{used}] of Object.entries(man.stats)){
    assert.equal(used.length,new Set(used).size);
    for(const i of used)assert(k!==rows[i].month&&(k!=='forward'||rows[i].month<'2026-01'));
  }
});
test('Diagnostic veto reset requires five complete minutes entirely beyond the other edge',()=>{
  const b=(i,x=14)=>({time:300+i*60,open:x,low:x,high:x+1,close:x+.1});
  const z={side:'short',low:10,high:13};
  const s={minutes:[0,1,2,3].map(i=>b(i)),vetoed:new Map([['short',z]]),lastTime:480};
  assert.equal(expireDisjoint(s,b(4,13)),0);
  assert.equal(expireDisjoint(s,b(5)),0);
  assert.equal(expireDisjoint({...s,minutes:s.minutes.slice(1)},b(4)),0);
  assert.equal(expireDisjoint(s,b(4)),1);
  assert.equal(s.vetoed.size,0);
});
test('Colab model is stable across every held month when the pool order is reversed',
  {skip:!existsSync(file('gpu.json'))},()=>{
  const man=get('manifest.json'),model=get('gpu.json'),{rows,sets}=get('sets.json');
  for(const {month,h,g} of rows){
    const {pool,prior}=sets[month][g],selector=compile(model,man,month);
    const result=selector(pool,pool[prior],h);
    assert.equal(result,selector(pool.slice().reverse(),pool[prior],h));
    assert(result?pool.includes(result):!pool.length);
  }
});
