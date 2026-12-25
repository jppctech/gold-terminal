import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
import {buildPolicy,residual} from '../../lib/xau-repair.mjs';
import {days,clock,epoch} from '../xau-coach/tape.mjs';
const file=f=>new URL(f,import.meta.url);
const bytes=f=>readFileSync(file(f)), read=f=>JSON.parse(bytes(f));
const sha=x=>createHash('sha256').update(x).digest('hex');
const raw='../../lib/tickspire-refit-fcbad94912ae.json',base='../../lib/tickspire-g4-5815de52d0c0.json';
assert.equal(sha(bytes(raw)),'0618de7f3ac756c336dcffa064bb176efdf3cf23854340f81398d40451006462');
assert.equal(sha(bytes(base)),'23ec0934b7a1b1752b41d233412791ca403f7dac71f405f57441b6148aab34a2');
const model=read(raw),input=read('tickspire-entry-data.json');
assert.equal(sha(bytes('style-data.json')),model.styleDigest);
assert.equal(sha(bytes('tickspire-entry-data.json')),model.calibration.digest);
const seed=read('seed-bundle.json');
assert.equal(sha(JSON.stringify(seed.artifact)),sha(JSON.stringify(read(base))));
const pre={...seed,rank:read('rank.json')};
assert.equal(sha(JSON.stringify(pre)),model.calibration.parent);
const bundle={...pre,...model},refit=buildPolicy(bundle),l4=buildPolicy(seed);
const c=bundle.calibration;
const upper=c.bias+3*c.weights.reduce((s,x)=>s+Math.abs(x),0);
const train=input.fit.map(([, ...x])=>residual(refit.entry(x),x[9])).sort((a,b)=>a-b);
// Additional ranking experiment, specified without using test returns. Compare
// only with training-set peers. This is NOT an expected profit threshold.
const rankCut=train[Math.floor(.75*train.length)];
const test=input.validation;
const prior=input.fit.reduce((s,x)=>s+x[0],0)/input.fit.length;
const scores={};
for(const [name,fn] of Object.entries({constant:()=>prior,L4:x=>l4.entry(x.with(9,Math.min(8,x[9]))),
  barriers:x=>1/(1+x[9]),refit:refit.entry})){
  const metrics=test.map(([y,...x])=>[y,fn(x)]);
  const avg=f=>metrics.reduce((s,[y,p])=>s+f(y,p),0)/metrics.length;
  scores[name]={loss:avg((y,p)=>-Math.log(y?p:1-p)),brier:avg((y,p)=>(p-y)**2)};
}
assert(Math.abs(scores.refit.loss-c.metrics.loss)<1e-8);
assert(Math.abs(scores.refit.brier-c.metrics.brier)<1e-8);
const windows=read('replay-cases.json').map(e=>[Math.min(epoch(e.origin)-7200,epoch(e.anchor)-36*3600),epoch(e.anchor)+36*3600]);
const excluded=new Set(read('replay-cases.json').flatMap(e=>[e.origin,e.anchor,e.confirmed].filter(Boolean).map(d=>d.slice(0,10))));
const reserved=days.filter(d=>{
  if(d<'2026-10-01'||excluded.has(d))return false;
  const from=clock.toUtc(Date.parse(d+'T00:00:00+02:00')/1000);
  return !windows.some(([a,b])=>from<b&&from+86400>a);
});
assert(reserved.length>0);
const paths=['xau-policy','xau-zones','xau-zone-bot','xau-zone-learning','xau-coach','xau-repair','xau-style','gold-history-clock','trading-sessions'].map(n=>'../../lib/'+n+'.mjs').concat(['../xau-coach/tape.mjs','validate.mjs','replay.mjs']);
const hashes=Object.fromEntries(paths.map(f=>[f,sha(bytes(f))]));
const locked={bundle,rankCut,upper,scores,reserved,hashes,delays:[2000,100,4000],primary:'specialist'};
const id=sha(JSON.stringify(locked));
const name='locked.json';
if(existsSync(file(name))) assert.equal(read(name).id,id,'Frozen run differs. Use a new prospective window.');
else writeFileSync(file(name),JSON.stringify({id,...locked}));
console.log({id,rankCut,upper,scores,reserved});
