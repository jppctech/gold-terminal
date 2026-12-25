import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {simulate} from '../minutes.mjs';
import {summary} from '../../xau-coach/tape.mjs';
import {compileIndependent} from '../../../lib/xau-independent.mjs';
import * as paper from '../../../lib/xau-zone-bot.mjs';
import {compile as oldCompile} from '../custom/bands.mjs';
import {customScanner as versionTwo} from '../custom/scanner.mjs';
import {compile} from './rank.mjs';
import {customScanner} from './scanner.mjs';
import {read,save,hash,path,at,fitted,prior} from './io.mjs';
const file=n=>JSON.parse(readFileSync(at(n)));
import {compete} from './contest.mjs';
const initial=read('lock.json'),index=read('extra.json'),files={};
assert.equal(index.files.length,12);
for(const [name,digest] of Object.entries(initial.files)){
  files[name]=hash(readFileSync(at(name)));
  assert.equal(files[name],digest,name);
}
for(const n of ['contest.mjs','contest-replay.mjs','contest-check.mjs','CONTEST.md','events.mjs',
  'fit-contest.py','extra.py','funnel.mjs','../private/ranking-3/events.gz','../private/ranking-3/contest.json']){
  files['ranking/'+n]=hash(readFileSync(new URL(n,import.meta.url)));
}
const base=compileIndependent(file('weights.json')),gpu=compile(fitted('gpu.json')),extra=read('contest.json');
assert.equal(extra.digest,read('events.json').digest);
const methods={current:paper,specialist:versionTwo(base,oldCompile(prior('gpu.json')),{specialist:true}),
  ranking:customScanner(base,gpu),contest:customScanner(compete(base,extra),gpu)};
const protocols=initial.protocols;
const periods={year2017:['2017-01-01','2018-01-01',12]};
const lock={files,index,policies:Object.keys(methods),periods,protocols};
const digest=hash(JSON.stringify(lock));
const mode=process.argv[2];
if(mode==='--freeze'){
  for(const [name,sha] of index.files)assert.equal(hash(readFileSync(path(name))),sha);
  save('contest-lock.json',lock,'wx');
  console.log('Locked',digest);process.exit(0);
}
assert.deepEqual(lock,read('contest-lock.json'));
function tape([start,stop,count]){
  const data=[];let last,flat=0,gaps=0,months=0;
  const lo=Date.parse(start)/1000,hi=Date.parse(stop)/1000;
  for(const [name,sha,n] of index.files){
    if(!name.startsWith('paired-'+start.slice(0,4)))continue;
    const bytes=readFileSync(path(name));assert.equal(hash(bytes),sha);assert.equal(bytes.length,n*72);
    months++;
    for(let o=0;o<bytes.length;o+=72){
      const [time,open,high,low,close,ask,askHigh,askLow,askClose]=Array.from({length:9},(_,k)=>bytes.readDoubleLE(o+k*8));
      assert(time>=lo&&time<hi&&time%60===0&&(!last||time>last.time));
      assert(low>0&&ask>=open&&askClose>=close&&askLow>=low&&askHigh>=high);
      if(high===low&&askHigh===askLow&&(!last||open===last.close&&ask===last.askClose)){flat++;continue;}
      if(last&&last.time+60!==time)gaps++;
      last={time,close,ask,askClose,askHigh,askLow,bar:{time,open,high,low,close}};
      data.push(last);
    }
  }
  assert.equal(months,count);
  return {data,coverage:{kept:data.length,flat,gaps}};
}
if(mode==='--join'){
  const combined={digest,coverage:null,runs:[],ledger:[]};
  for(const name of lock.policies){
    const r=read('contest-replay-'+name+'.json');
    assert.equal(r.digest,digest);assert.equal(r.runs.length,2);
    if(!combined.coverage)combined.coverage=r.coverage;
    assert.deepEqual(r.coverage,combined.coverage);
    combined.runs.push(...r.runs);
    combined.ledger.push(...r.ledger);
    for(const protocol of Object.keys(protocols)){
      const trades=r.ledger.filter(t=>t.protocol===protocol);
      const row={name,protocol,period:'year2017',...summary(trades)};
      assert.equal(row.n,r.runs.filter(t=>t.protocol===protocol).reduce((n,t)=>n+t.n,0));
      assert.equal(row.netR,r.runs.find(v=>v.protocol===protocol).netR);
      console.log(name,protocol,row.n,row.wins,row.unknown,row.netR,row.drawdownR);
    }
  }
  save('contest-results.json',combined);process.exit(0);
}
assert(lock.policies.includes(mode));
const bot=methods[mode],out={digest,coverage:{},runs:[],ledger:[]};
for(const [period,range] of Object.entries(periods)){
  const {data,coverage}=tape(range);out.coverage[period]=coverage;
  for(const [protocol,options] of Object.entries(protocols)){
    const {trades,stats}=simulate(data,bot,s=>{s.frozen=structuredClone(s.model);},options);
    const daily=new Map();
    for(const t of trades){
      assert(paper.canEnter(t.entryTime)&&paper.canEnter(t.confirmed)&&t.entryTime>=t.confirmed&&t.entryTime<t.confirmed+60);
      assert(t.risk<=paper.rules.maxRisk+1e-8&&t.rr>=paper.rules.minR-1e-9);
      if(mode!=='current'){
        assert(t.zone.formed<=t.anchorTime&&t.confirmed>=t.anchorTime+420&&t.targetTime+300<=t.confirmed);
      }
      const day=Math.floor((t.entryTime+19800)/86400);
      daily.set(day,(daily.get(day)??0)+1);assert(daily.get(day)<=paper.rules.daily);
      const {side,entry,entryTime,confirmed,anchorTime,sl,tp,exitTime,exit,r,risk,rr,score,result,pnl,reason}=t;
      out.ledger.push({name:mode,period,protocol,side,entry,entryTime,confirmed,anchorTime,sl,tp,exitTime,exit,r,risk,rr,score,result,pnl,reason,
        source:t.zone?.time,supportTime:t.zone?.supportTime,formed:t.zone?.formed,variant:t.zone?.variant,low:t.zone?.low,high:t.zone?.high});
    }
    const metrics=summary(trades);
    out.runs.push({period,protocol,name:mode,...metrics,stats});
    console.log(mode,period,protocol,metrics.n,metrics.netR,metrics.unknown);
  }
}
save('contest-replay-'+mode+'.json',out);
