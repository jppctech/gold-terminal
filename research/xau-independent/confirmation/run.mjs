import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {records,file,get,save,digest} from './io.mjs';
import {original} from './base.mjs';
import {study} from './policy.mjs';
import {compile} from './model.mjs';
import {simulate} from '../minutes.mjs';
import {summary} from '../../xau-coach/tape.mjs';
import {rules,canEnter} from '../../../lib/xau-zone-bot.mjs';
import {signature} from './lock.mjs';

const mode=process.argv[2],test=process.argv.includes('--development');
const artifact=get(test?'cpu.json':'gpu.json'),fit=compile(artifact);
assert.equal(get('manifest.json').digest,artifact.digest);
const frozen=test?null:signature();
const years=process.argv.slice(3).map(Number).filter(Number.isFinite);
assert(years.length);
for(const year of years){
  assert(test?[2015,2016,2024].includes(year):[2013,2014].includes(year));
  const {data,coverage}=records(year),runs=[];
  for(const stress of (test?[0]:[0,.10])){
    const events=[],source=original(),bot=study(source,fit,mode,e=>{
      if(e.type==='entry')events.push(e);
    });
    const {trades,stats}=simulate(data,bot,()=>{},{stress});
    const daily=new Map();
    const ledger=trades.map(t=>{
      const {entry,sl,tp,r,rr,source,side,signal,anchorTime,entryTime,confirmed,prior,targetTime,zone,risk,score,
        confirmation,exitTime,result,pnl,exit,spread,reason,minute,review}=t;
      const s=side==='long'?1:-1;
      assert(zone.formed<=anchorTime&&anchorTime+420<=confirmed&&confirmed===entryTime&&signal.time+60===confirmed);
      assert(canEnter(confirmed)&&targetTime+300<=confirmed&&s*(signal.close-prior)>0&&s*(signal.close-signal.open)>0);
      assert(s*(entry-sl)>0&&risk<=rules.maxRisk+1e-8&&rr>=rules.minR-1e-9&&Math.abs((tp-entry)/(entry-sl)-rr)<1e-8);
      const d=Math.floor((entryTime+19800)/86400);
      daily.set(d,(daily.get(d)??0)+1);assert(daily.get(d)<=rules.daily);
      return {year,mode,stress,entry,sl,tp,r,rr,side,signal,anchorTime,entryTime,confirmed,prior,targetTime,
        source:zone.time,low:zone.low,high:zone.high,formed:zone.formed,risk,score,confirmation,
        exitTime,result,pnl,exit,spread,reason,minute,review,oldScore:100*t.quality};
    });
    if(test&&mode==='measure')assert.deepEqual(ledger.map(t=>[t.entryTime,t.sl,t.tp,t.r]),
      get('samples-'+year+'.json').entries.map(t=>[t.time,t.sl,t.tp,t.r]));
    const metrics=summary(ledger);
    runs.push({year,mode,stress,metrics,stats,ledger,events});
    console.log(year,mode,stress,metrics.n,metrics.wins,metrics.unknown,metrics.netR,metrics.drawdownR);
  }
  save('run-'+mode+'-'+year+'.json',{signature:frozen,coverage,runs},test?'w':'wx');
}
