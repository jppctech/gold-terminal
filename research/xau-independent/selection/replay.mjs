import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import * as paper from '../../../lib/xau-zone-bot.mjs';
import {compileIndependent} from '../../../lib/xau-independent.mjs';
import {compile as rank} from '../ranking/rank.mjs';
import {customScanner} from '../ranking/scanner.mjs';
import {read,fitted,at} from '../ranking/io.mjs';
import {get,file,save,load,digest} from './io.mjs';
import {compile} from './model.mjs';
import {scanner} from './scanner.mjs';
import {simulate} from '../minutes.mjs';
import {summary} from '../../xau-coach/tape.mjs';

const prior=read('contest-lock.json'),files={};
for(const [name,sha] of Object.entries(prior.files)){
  const h=digest(readFileSync(at(name)));assert.equal(h,sha,name);files[name]=h;
}
for(const f of ['PLAN.md','archive.py','dev.py','io.mjs','obstacle.mjs','model.mjs','origins.mjs','scanner.mjs',
    'target.mjs','fit.py','prepare.mjs','lessons.mjs','ticks.mjs','evaluate.mjs','journal.mjs','replay.mjs','notebook.mjs','verify.mjs',
    '../minutes.mjs','../../xau-coach/tape.mjs']){
  files['selection/'+f]=digest(readFileSync(new URL(f,import.meta.url)));
}
for(const f of ['input.gz','dev.json','gpu.json','manifest.json','trades.json','parity.json','cpu.json','review.json',
    'journal.json','ticks-sources.json','ticks-both.json','lessons-2022.json','lessons-2023.json']){
  files['private/selection-4/'+f]=digest(readFileSync(file(f)));
}
const fresh=get('gpu.json');
assert.equal(fresh.digest,get('manifest.json').digest);
assert.equal(get('parity.json').sha256,files['private/selection-4/gpu.json']);
const base=compileIndependent(JSON.parse(readFileSync(at('weights.json')))),geometry=rank(fitted('gpu.json'));
const fit=compile(fresh);
const methods={current:paper,r3:customScanner(base,geometry),sources:scanner(base,geometry,fit,{targets:false}),
  both:scanner(base,geometry,fit)};
const index=get('archive.json'),periods=[2015,2016],protocols={nextOpen:{},adverse:{stress:.1}};
assert.equal(index.files.length,24);
const lock={files,index,periods,protocols,policies:Object.keys(methods)},signature=digest(JSON.stringify(lock));
const [mode,arg]=process.argv.slice(2);
if(mode==='--freeze'){
  for(const [name,sha] of index.files)assert.equal(digest(readFileSync(file(name))),sha);
  save('lock.json',lock,'wx');console.log('Locked',signature);process.exit(0);
}
assert.deepEqual(get('lock.json'),lock);
if(mode==='--join'){
  const report={signature,coverage:{},runs:[],ledger:[],pairs:[]};
  for(const name of lock.policies){
    for(const year of periods){
      const run=get('replay-'+name+'-'+year+'.json');
      assert.equal(run.signature,signature);
      if(!report.coverage[year])report.coverage[year]=run.coverage;
      assert.deepEqual(report.coverage[year],run.coverage);
      assert.equal(run.runs.length,2);
      for(const r of run.runs){
        assert.equal(r.year,year);assert.equal(r.name,name);
        const trades=run.ledger.filter(t=>t.protocol===r.protocol);
        assert.deepEqual(summary(trades),r.metrics);
        report.runs.push(r);
      }
      report.ledger.push(...run.ledger);
    }
    for(const protocol of Object.keys(protocols)){
      const trades=report.ledger.filter(t=>t.protocol===protocol&&t.name===name);
      const row={name,protocol,...summary(trades)};
      report.pairs.push(row);console.log(name,protocol,row.n,row.wins,row.unknown,row.netR,row.drawdownR);
    }
  }
  save('results.json',report);process.exit(0);
}
const year=Number(arg),bot=methods[mode];
assert(lock.policies.includes(mode)&&periods.includes(year));
const {data,coverage}=load(index,year),report={signature,coverage,runs:[],ledger:[]};
for(const [protocol,options] of Object.entries(protocols)){
  const {trades,stats}=simulate(data,bot,s=>{s.frozen=structuredClone(s.model);},options);
  const daily=new Map();
  for(const t of trades){
    assert(paper.canEnter(t.entryTime)&&paper.canEnter(t.confirmed)&&t.entryTime>=t.confirmed&&t.entryTime<t.confirmed+60);
    assert(t.risk<=paper.rules.maxRisk+1e-8&&t.rr>=paper.rules.minR-1e-9);
    assert(t.zone.formed<=t.anchorTime&&t.confirmed>=t.anchorTime+420&&t.targetTime+300<=t.confirmed);
    assert(t.signal.time+60===t.confirmed&&
      (t.side==='long'?t.signal.close>t.prior&&t.signal.close>t.signal.open:t.signal.close<t.prior&&t.signal.close<t.signal.open));
    const day=Math.floor((t.entryTime+19800)/86400);
    daily.set(day,(daily.get(day)??0)+1);assert(daily.get(day)<=paper.rules.daily);
    const {side,entry,entryTime,confirmed,anchorTime,sl,tp,exitTime,exit,r,risk,rr,score,result,pnl,reason,signal,prior,
      targetTime,objective,minute,reaction,spread,review}=t;
    report.ledger.push({name:mode,year,protocol,side,entry,entryTime,confirmed,anchorTime,sl,tp,exitTime,exit,r,risk,rr,score,
      result,pnl,reason,source:t.zone.time,supportTime:t.zone.supportTime,formed:t.zone.formed,variant:t.zone.variant,
      low:t.zone.low,high:t.zone.high,targetTime,objective,minute,signal,prior,reaction,spread,review});
  }
  const metrics=summary(trades);
  report.runs.push({year,protocol,name:mode,metrics,stats});
  console.log(mode,year,protocol,metrics.n,metrics.netR,metrics.unknown);
}
save('replay-'+mode+'-'+year+'.json',report);
