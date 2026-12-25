// Separate later-quarter regression. Both candidate policies are frozen
// before evaluating it. Results are simulated at the next bid/ask open.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {load,save,hash,local} from './snapshot.mjs';
import {simulate} from '../minutes.mjs';
import {summary} from '../../xau-coach/tape.mjs';
import {compileIndependent,makeScanner} from '../../../lib/xau-independent.mjs';
import * as live from '../../../lib/xau-zone-bot.mjs';
import {read} from '../journal.mjs';
import {at} from '../feedback.mjs';
import {compile} from './engine.mjs';
import {reviewedScanner} from './scanner.mjs';
import {selectiveScanner} from './selective.mjs';
const index=load('reserve.json');
const files={};
for(const [name,value] of Object.entries(read('freeze.json').files)){
  files[name]=hash(readFileSync(at(name)));assert.equal(files[name],value);
}
for(const name of ['engine.mjs','scanner.mjs','selective.mjs','reserve.mjs','reserve.py','../private/refinement-1/cpu.json']){
  files[name]=hash(readFileSync(new URL(name,import.meta.url)));
}
const lock={files,index};
if(process.argv.includes('--freeze')){
  writeFileSync(local('reserve-lock.json'),JSON.stringify(lock,null,2),{flag:'wx'});
  console.log('Reserved July to September 2021 for all four policies');process.exit();
}
assert.deepEqual(lock,load('reserve-lock.json'));
const data=[];let last,gaps=0,flat=0;
assert.equal(index.files.length,3);
for(const [filename,digest,n] of index.files){
  const bytes=readFileSync(local(filename));assert.equal(hash(bytes),digest);assert.equal(bytes.length,72*n);
  for(let i=0;i<bytes.length;i+=72){
    const [time,open,high,low,close,ask,askHigh,askLow,askClose]=Array.from({length:9},(_,j)=>bytes.readDoubleLE(i+j*8));
    assert(time>=Date.parse('2021-07-01T00:00Z')/1000&&time<Date.parse('2021-10-01T00:00Z')/1000);
    assert(time%60===0&&(!last||time>last.time)&&low>0&&ask>=open&&askClose>=close&&askLow>=low&&askHigh>=high);
    if(high===low&&askHigh===askLow&&(!last||open===last.close&&ask===last.askClose)){flat++;continue;}
    if(last&&last.time+60!==time)gaps++;
    last={time,close,ask,askClose,askHigh,askLow,bar:{time,open,high,low,close}};data.push(last);
  }
}
const base=compileIndependent(read('weights.json')),model=compile(load('cpu.json'));
const out={hash:hash(JSON.stringify(lock)),kept:data.length,flat,gaps,runs:[],ledger:[]};
for(const [name,bot] of Object.entries({current:live,independent:makeScanner(base),reviewed:reviewedScanner(base,model),selective:selectiveScanner(base,model)})){
  for(const [protocol,p] of Object.entries({nextOpen:{},adverse:{stress:.10}})){
    const {trades,stats}=simulate(data,bot,s=>{s.frozen=structuredClone(s.model);},p);
    const tally=new Map();
    for(const t of trades){
      assert(live.canEnter(t.entryTime)&&live.canEnter(t.confirmed)&&t.entryTime>=t.confirmed&&t.entryTime<t.confirmed+60);
      assert(t.risk<=live.rules.maxRisk+1e-8&&t.rr>=live.rules.minR-1e-9);
      const day=Math.floor((t.entryTime+19800)/86400);
      tally.set(day,(tally.get(day)??0)+1);assert(tally.get(day)<=live.rules.daily);
      out.ledger.push({name,protocol,side:t.side,entry:t.entry,entryTime:t.entryTime,risk:t.risk,r:t.r,pnl:t.pnl,reason:t.reason,exit:t.exit,exitTime:t.exitTime});
    }
    const result={name,protocol,...summary(trades)};
    console.log(result.name,result.protocol,result.n,result.netR,result.drawdownR,result.unknown);
    out.runs.push({...result,stats});
  }
}
save('reserve-results.json',out);
