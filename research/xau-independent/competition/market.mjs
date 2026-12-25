import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {lock,windows,modes,bytes} from './lock.mjs';
import {bot} from './bot.mjs';
import {get,save,file,digest} from './io.mjs';
import {play,summary} from '../../xau-coach/tape.mjs';
import {rules,canEnter} from '../../../lib/xau-zone-bot.mjs';
import {simulate} from '../minutes.mjs';
import {earlier} from '../confirmation/reserve.mjs';
import {get as before,records,file as old} from '../confirmation/io.mjs';

function unpack(entries,path){
  const data=[];
  let last,flat=0,gaps=0;
  for(const [name,sha,count] of entries){
    const buf=readFileSync(path(name));
    assert.equal(digest(buf),sha);assert.equal(buf.length,72*count);
    for(let i=0;i<buf.length;i+=72){
      const [time,open,high,low,close,ask,askHigh,askLow,askClose]=new Float64Array(buf.buffer,buf.byteOffset+i,9);
      assert(time%60===0&&(!last||time>last.time)&&low>0&&ask>=open&&askClose>=close&&askLow>=low&&askHigh>=high);
      if(high===low&&askHigh===askLow&&(!last||open===last.close&&ask===last.askClose)){flat++;continue;}
      if(last&&last.time+60!==time)gaps++;
      last={time,close,ask,askHigh,askLow,askClose,bar:{time,open,high,low,close}};
      data.push(last);
    }
  }
  return {data,coverage:{kept:data.length,flat,gaps}};
}
export function audit(trades,mode,ticks){
  const daily=new Map();
  return trades.map(t=>{
    const {entry,sl,tp,r,rr,side,signal,anchorTime,entryTime,confirmed,prior,targetTime,zone,risk,score,
        confirmation,exitTime,result,pnl,exit,spread,reason,minute,review}=t;
    const s=side==='long'?1:-1;
    assert(zone.side===side&&zone.time<zone.formed&&zone.formed<=anchorTime&&anchorTime+420<=confirmed);
    assert(signal.time+60===confirmed&&entryTime>=confirmed&&entryTime<confirmed+60);
    if(!ticks)assert.equal(entryTime,confirmed);
    assert(canEnter(confirmed)&&canEnter(entryTime)&&targetTime+300<=confirmed);
    assert(s*(signal.close-prior)>0&&s*(signal.close-signal.open)>0);
    assert(s*(entry-sl)>0&&risk<=rules.maxRisk+1e-8&&rr>=rules.minR-1e-9&&Math.abs((tp-entry)/(entry-sl)-rr)<1e-8);
    const day=Math.floor((entryTime+19800)/86400);
    daily.set(day,(daily.get(day)??0)+1);assert(daily.get(day)<=rules.daily);
    if(mode!=='R4'){
      const {m5,minute:b}=confirmation;
      assert(b.pass&&(b.reclaim||(m5.pass&&b.modelPass)));
    }
    return {entry,sl,tp,r,rr,side,signal,anchorTime,entryTime,confirmed,prior,targetTime,
      source:zone.time,low:zone.low,high:zone.high,formed:zone.formed,risk,score,confirmation,
      exitTime,result,pnl,exit,spread,reason,minute,review};
  });
}
function run(mode,tape,dates,stress,lag){
  const switches=[];
  const model=bot(mode,0,undefined,(old,current)=>{
    const z=old.zone,p=current.zone;
    switches.push([old.bar.time,z.time,z.side,p.time,p.side]);
  });
  const {trades,stats}=dates?play(dates,{bot:model,lag,configure:s=>{s.frozen=structuredClone(s.model);}}):
    simulate(tape,model,()=>{},{stress});
  const ledger=audit(trades,mode,!!dates),metrics=summary(ledger);
  return {mode,stress,feed:dates?'ticks':'paired',stats,switches,metrics,ledger};
}
function main(window){
  const dev=/^201[0-4]$/.test(window);
  assert(dev||windows.includes(window));
  const signature=lock(),f=get('freeze.json'),runs=[];
  const y=Number(window);
  const {data,coverage}=!dev?unpack([f.paired.files[windows.indexOf(window)]],file):
    y===2010?unpack(before('last-archive.json').files,old):y<=2012?earlier(y):records(y);
  const dates=Object.keys(f.quotes).filter(d=>d.startsWith(window));
  if(!dev){
    assert(dates.length>=19);
    for(const d of dates)assert.equal(digest(bytes(d)),f.quotes[d]);
  }
  for(const m of dev?['R6']:modes){
    if(!dev)runs.push(run(m,null,dates,0,f.lag));
    for(const s of f.stress)runs.push(run(m,data,null,s));
  }
  save('market-'+window+'.json',{signature,window,coverage,dev,runs},'wx');
  console.log(window,runs.map(x=>x.mode+'/'+x.feed+'/'+x.stress+' '+x.metrics.netR+'R').join(', '));
}
if(process.argv[1]&&/competition[\\/]market\.mjs$/.test(process.argv[1]))for(const w of process.argv.slice(2))main(w);
