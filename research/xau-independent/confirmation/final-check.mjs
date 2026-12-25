import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {file,get,save,digest,records} from './io.mjs';
import {earlier,second} from './reserve.mjs';
import {original} from './base.mjs';
import {revised} from './revised.mjs';
import {scoped} from './scoped.mjs';
import {compile} from './model.mjs';
import {simulate} from '../minutes.mjs';
import {summary} from '../../xau-coach/tape.mjs';
import {rules,canEnter} from '../../../lib/xau-zone-bot.mjs';

export function finalLock(create=false){
  const archive=get('last-archive.json'),files={};
  for(const name of ['SCOPED.md','last_archive.py','scoped.mjs','final-check.mjs'])
    files[name]=digest(readFileSync(new URL(name,import.meta.url)));
  assert.equal(archive.files.length,12);
  for(const [i,[name,sha,n]] of archive.files.entries()){
    assert.equal(name,'paired-2010-'+String(i+1).padStart(2,'0')+'.bin');
    assert(n>20000);
    if(create)assert.equal(digest(readFileSync(file(name))),sha);
  }
  const lock={parent:second(),files,archive,modes:['measure','revised','scoped'],stress:[0,.1]};
  if(create)save('last-lock.json',lock,'wx');
  else assert.deepEqual(get('last-lock.json'),lock);
  return digest(JSON.stringify(lock));
}
function paired(){
  const data=[];
  let last,flat=0,gaps=0;
  for(const [name,sha,count] of get('last-archive.json').files){
    const buf=readFileSync(file(name));assert.equal(digest(buf),sha);assert.equal(buf.length,count*72);
    for(let i=0;i<buf.length;i+=72){
      const [time,open,high,low,close,ask,askHigh,askLow,askClose]=new Float64Array(buf.buffer,buf.byteOffset+i,9);
      assert(time>=Date.UTC(2010,0,1)/1000&&time<Date.UTC(2011,0,1)/1000&&time%60===0&&(!last||time>last.time));
      assert(ask>=open&&askClose>=close&&askLow>=low&&askHigh>=high);
      if(high===low&&askHigh===askLow&&(!last||open===last.close&&ask===last.askClose)){flat++;continue;}
      if(last&&last.time+60!==time)gaps++;
      last={time,close,ask,askHigh,askLow,askClose,bar:{time,open,high,low,close}};
      data.push(last);
    }
  }
  return {data,coverage:{kept:data.length,flat,gaps}};
}
function check(year,mode){
  const holdout=year===2010;
  assert(holdout?['measure','revised','scoped'].includes(mode):[2011,2012,2015,2016,2024].includes(year)&&mode==='scoped');
  const signature=holdout?finalLock():second();
  const {data,coverage}=holdout?paired():year<=2012?earlier(year):records(year);
  const fit=compile(get('gpu.json')),runs=[];
  for(const stress of holdout?[0,.1]:[0]){
    const events=[],watch=e=>{if(e.type==='entry')events.push(e);};
    const bot=mode==='scoped'?scoped(original(),fit,watch):revised(original(),fit,mode,watch);
    const {trades,stats}=simulate(data,bot,()=>{},{stress}),daily=new Map();
    const ledger=trades.map(t=>{
      const {entry,sl,tp,r,rr,side,signal,anchorTime,entryTime,confirmed,prior,targetTime,zone,risk,score,
        confirmation,exitTime,result,pnl,exit,spread,reason,minute,review}=t;
      const s=side==='long'?1:-1;
      assert(zone.formed<=anchorTime&&anchorTime+420<=confirmed&&confirmed===entryTime&&signal.time+60===confirmed);
      assert(canEnter(confirmed)&&targetTime+300<=confirmed&&s*(signal.close-prior)>0&&s*(signal.close-signal.open)>0);
      assert(s*(entry-sl)>0&&risk<=rules.maxRisk+1e-8&&rr>=rules.minR-1e-9&&Math.abs((tp-entry)/(entry-sl)-rr)<1e-8);
      const day=Math.floor((entryTime+19800)/86400);
      daily.set(day,(daily.get(day)??0)+1);assert(daily.get(day)<=rules.daily);
      if(mode==='scoped'){
        const {m5,minute:b}=confirmation;
        assert(b.pass&&(b.reclaim||(m5.pass&&b.modelPass)));
      }
      return {year,mode,stress,entry,sl,tp,r,rr,side,signal,anchorTime,entryTime,confirmed,prior,targetTime,
        source:zone.time,low:zone.low,high:zone.high,formed:zone.formed,risk,score,confirmation,
        exitTime,result,pnl,exit,spread,reason,minute,review,oldScore:100*t.quality};
    });
    const metrics=summary(ledger);
    console.log(year,mode,stress,metrics);
    runs.push({year,mode,stress,metrics,stats,ledger,events});
  }
  save('run-'+mode+'-'+year+'.json',{signature,coverage,runs,development:!holdout},holdout?'wx':'w');
}
if(process.argv[1]&&/final-check[.]mjs$/.test(process.argv[1])){
  if(process.argv[2]==='--freeze')console.log(finalLock(true));
  else for(const y of process.argv.slice(3))check(+y,process.argv[2]);
}
