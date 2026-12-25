import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {days,play,summary,stamp} from '../../xau-coach/tape.mjs';
import {canEnter,rules} from '../../../lib/xau-zone-bot.mjs';
import {compileIndependent} from '../../../lib/xau-independent.mjs';
import {external,simulate} from '../minutes.mjs';
import {at} from '../feedback.mjs';
import {load,save,local} from './snapshot.mjs';
import {compile} from './engine.mjs';
import {selectiveScanner as reviewedScanner} from './selective.mjs';

const read=n=>JSON.parse(readFileSync(at(n)));
const freeze=read('freeze.json');
const files={...freeze.files};
for(const [n,v] of Object.entries(files))assert.equal(createHash('sha256').update(readFileSync(at(n))).digest('hex'),v,n);
for(const n of ['engine.mjs','selective.mjs','prepare.mjs','fit.py','selective-replay.mjs','PLAN.md','../private/refinement-1/cpu.json','../private/refinement-1/labels.json']){
  files[n]=createHash('sha256').update(readFileSync(new URL(n,import.meta.url))).digest('hex');
}
if(process.argv.includes('--freeze')){
  writeFileSync(local('selective-lock.json'),JSON.stringify(files,null,2),{flag:'wx'});console.log('Locked candidate');process.exit(0);
}
assert.deepEqual(files,load('selective-lock.json'));
const model=compile(load('cpu.json'));
const bot=reviewedScanner(compileIndependent(read('weights.json')),model);
const mt5=process.argv.includes('--mt5'),dates=days.filter(d=>d>='2026-08-01'&&d<'2026-10-01');
assert.deepEqual(dates,freeze.dates);
const feed=mt5?null:external();
const name=mt5?'regression':'external-test',prior=read(name+'.json');
assert.equal(prior.hash,freeze.hash);
const results={runs:[],ledger:[]};
const configure=s=>{s.frozen=structuredClone(s.model);};
for(const [protocol,params] of Object.entries(mt5?{ticks:{}}:{nextOpen:{},adverse:{stress:freeze.stress},delayed:{delay:true}})){
  const {trades,stats}=mt5?play(dates,{bot,configure,lag:freeze.lag}):simulate(feed.data,bot,configure,params);
  const count=new Map();
  for(const t of trades){
    const day=stamp(t.entryTime).slice(0,10);
    count.set(day,(count.get(day)??0)+1);
    assert(canEnter(t.entryTime)&&canEnter(t.confirmed)&&count.get(day)<=rules.daily);
    assert(t.risk<=rules.maxRisk+1e-8&&t.rr>=rules.minR-1e-9);
    assert(t.entryTime>=t.confirmed&&t.entryTime<t.confirmed+60&&t.confirmed>=t.anchorTime+420);
    assert(t.zone.formed<=t.anchorTime&&t.targetTime+300<=t.confirmed);
    results.ledger.push({protocol,day,side:t.side,source:t.zone.time,anchor:t.anchorTime,
      low:t.zone.low,high:t.zone.high,entry:t.entry,entryTime:t.entryTime,confirmed:t.confirmed,
      risk:t.risk,rr:t.rr,score:t.score,tp:t.tp,sl:t.sl,result:t.result,r:t.r,exit:t.exit,exitTime:t.exitTime,pnl:t.pnl,reason:t.reason});
  }
  const {stats:ignore,...baseline}=prior.runs.find(r=>r.name==='independent'&&r.protocol===protocol);
  const {stats:other,...current}=prior.runs.find(r=>r.name==='current'&&r.protocol===protocol);
  const after=summary(trades);
  console.log(protocol,baseline.netR,'->',after.netR,'DD',baseline.drawdownR,'->',after.drawdownR,'N',after.n,'unknown',after.unknown);
  results.runs.push({protocol,baseline,current,after,stats});
  save('selective-'+name+'.json',results);
}
