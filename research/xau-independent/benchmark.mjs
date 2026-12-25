import assert from 'node:assert/strict';
import { readFileSync,writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { days,play,summary,stamp } from '../xau-coach/tape.mjs';
import * as original from '../../lib/xau-zone-bot.mjs';
import { buildPolicy } from '../../lib/xau-repair.mjs';
import { bindPolicy } from '../../lib/xau-policy.mjs';
import { compileIndependent,makeScanner } from '../../lib/xau-independent.mjs';
import { external,simulate } from './minutes.mjs';

const file=name=>new URL(name,import.meta.url);
const read=name=>JSON.parse(readFileSync(file(name)));
const save=(name,result,flag='w')=>writeFileSync(file(name),JSON.stringify(result,null,2)+'\n',{flag});
const hash=b=>createHash('sha256').update(b).digest('hex');
const old=read('../xau-g4/locked.json'),weights=read('weights.json');
const code=['xau-structure','xau-independent','xau-zone-bot','xau-zones','xau-repair','xau-policy',
  'xau-style','xau-coach','xau-coach-model','xau-zone-learning','xau-objective','gold-history-clock','trading-sessions'];
const locks=['PLAN.md','weights.json','manifest.json','external.json','verification.json','minutes.mjs',
  'benchmark.mjs','review.mjs','fit.py','data.mjs','journal.mjs','../xau-g4/locked.json','../xau-g4/refit-replay.json',
  '../xau-coach/tape.mjs',...code.map(f=>'../../lib/'+f+'.mjs')];
const files=Object.fromEntries(locks.map(n=>[n,hash(readFileSync(file(n)))]));
assert.equal(read('verification.json').sha256,files['weights.json']);
assert.equal(read('manifest.json').digest,weights.digest);
const dates=days.filter(d=>d>='2026-08-01'&&d<'2026-10-01');
assert.equal(dates.length,43);
const lock={files,dates,lag:2000,stress:.10,hash:hash(JSON.stringify(files))};
if(process.argv.includes('--freeze')) {
  save('freeze.json',lock,'wx');
  console.log('Frozen',lock.hash);
  process.exit(0);
}
assert.deepEqual(lock,read('freeze.json'));
const model=compileIndependent(weights);
const blind=buildPolicy({...old.bundle,templates:[],rankCut:old.rankCut});
const variants={current:original,blind:original,independent:makeScanner(model),unfiltered:makeScanner(model,{ungated:true})};
const mt5=process.argv.includes('--mt5');
const label=mt5?'regression':'external-test';
const source=mt5?null:external();
const results={hash:lock.hash,coverage:source?.coverage,runs:[],ledger:[]};
const protocols=mt5?{ticks:{}}:{nextOpen:{},adverse:{stress:lock.stress},delayed:{delay:true}};
for(const [name,bot] of Object.entries(variants)) {
  const configure=s=>{
    s.frozen=structuredClone(s.model);
    if(name==='blind') bindPolicy(s,blind);
  };
  for(const [protocol,params] of Object.entries(protocols)) {
    const {trades,stats}=mt5?play(dates,{bot,configure,lag:lock.lag}):simulate(source.data,bot,configure,params);
    const result={name,protocol,...summary(trades),stats};
    const byDay=new Map();
    for(const t of trades) {
      const day=stamp(t.entryTime).slice(0,10);
      byDay.set(day,(byDay.get(day)??0)+1);
      assert(original.canEnter(t.entryTime)&&original.canEnter(t.confirmed));
      assert(byDay.get(day)<=original.rules.daily && t.risk<=original.rules.maxRisk+1e-8 && t.rr>=original.rules.minR-1e-9);
      assert(t.entryTime>=t.confirmed&&t.entryTime<t.confirmed+60&&t.confirmed>=t.anchorTime+420);
      assert(t.zone.formed<=t.anchorTime && t.targetTime+300<=t.confirmed);
      assert(Number.isFinite(t.score));
      results.ledger.push({name,protocol,day,side:t.side,origin:stamp(t.zone.time),low:t.zone.low,high:t.zone.high,
        anchor:stamp(t.anchorTime),confirmed:t.confirmed,entryTime:t.entryTime,entry:t.entry,score:t.score,
        sl:t.sl,tp:t.tp,target:stamp(t.targetTime),risk:t.risk,rr:t.rr,exitTime:t.exitTime,exit:t.exit,
        result:t.result,r:t.r,pnl:t.pnl,reason:t.reason});
    }
    const {stats:_,...small}=result;
    console.log(JSON.stringify(small));
    results.runs.push(result);
  }
}
save(label+'.json',results);
