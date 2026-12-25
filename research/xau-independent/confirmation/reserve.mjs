import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {records,file,get,save,digest} from './io.mjs';
import {original} from './base.mjs';
import {revised as study} from './revised.mjs';
import {compile} from './model.mjs';
import {simulate} from '../minutes.mjs';
import {summary} from '../../xau-coach/tape.mjs';
import {rules,canEnter} from '../../../lib/xau-zone-bot.mjs';
import {signature} from './lock.mjs';


export function second(create=false){
  const archive=get('second-archive.json');
  assert.equal(archive.files.length,24);
  if(create)for(const [name,h] of archive.files)assert.equal(digest(readFileSync(file(name))),h);
  const files={};
  for(const name of ['SECOND.md','revised.mjs','reserve.py','reserve.mjs','journal.mjs']){
    files[name]=digest(readFileSync(new URL(name,import.meta.url)));
  }
  const v={parent:signature(),archive,files,years:[2011,2012],modes:['measure','revised'],stress:[0,.1]};
  if(create)save('second-lock.json',v,'wx');else assert.deepEqual(get('second-lock.json'),v);
  return digest(JSON.stringify(v));
}
export function earlier(year){
  assert([2011,2012].includes(year));
  const index=get('second-archive.json');
  const data=[];
  let last,flat=0,gaps=0,months=0;
  const lo=Date.UTC(year,0,1)/1000,hi=Date.UTC(year+1,0,1)/1000;
  for(const [name,sha,n] of index.files){
    if(!name.startsWith('paired-'+year+'-'))continue;
    const raw=readFileSync(file(name));assert.equal(digest(raw),sha);assert.equal(raw.length,n*72);
    const v=new Float64Array(raw.buffer,raw.byteOffset,n*9);
    months++;
    for(let i=0;i<v.length;i+=9){
      const time=v[i],open=v[i+1],high=v[i+2],low=v[i+3],close=v[i+4],ask=v[i+5],askHigh=v[i+6],askLow=v[i+7],askClose=v[i+8];
      assert(time>=lo&&time<hi&&time%60===0&&(!last||time>last.time));
      assert(low>0&&ask>=open&&askClose>=close&&askLow>=low&&askHigh>=high);
      if(high===low&&askHigh===askLow&&(!last||open===last.close&&ask===last.askClose)){flat++;continue;}
      if(last&&last.time+60!==time)gaps++;
      last={time,close,ask,askHigh,askLow,askClose,bar:{time,open,high,low,close}};
      data.push(last);
    }
  }
  assert.equal(months,12);
  return {data,coverage:{kept:data.length,flat,gaps}};
}

if(process.argv[2]==='--freeze-reserve')console.log(second(true));
else if(process.argv[1]&&/reserve[.]mjs$/.test(process.argv[1])){
const mode=process.argv[2],test=process.argv.includes('--development');
const artifact=get(test?'cpu.json':'gpu.json'),fit=compile(artifact);
assert.equal(get('manifest.json').digest,artifact.digest);
const frozen=test?null:second();
assert(test?mode==="revised":["measure","revised"].includes(mode));
const years=process.argv.slice(3).map(Number).filter(Number.isFinite);
assert(years.length);
for(const year of years){
  assert(test?[2015,2016,2024].includes(year):[2011,2012].includes(year));
  const {data,coverage}=test?records(year):earlier(year),runs=[];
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

}
