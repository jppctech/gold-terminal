// Re-run missing cells of the retrospective comparison only. Each
// year has already been opened. Never overwrite the frozen evaluations.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {digest,file,get,records,save} from './io.mjs';
import {earlier} from './reserve.mjs';
import {finalLock} from './final-check.mjs';
import {original} from './base.mjs';
import {compile} from './model.mjs';
import {scoped} from './scoped.mjs';
import {revised} from './revised.mjs';
import {simulate} from '../minutes.mjs';
import {summary} from '../../xau-coach/tape.mjs';

function firstYear(){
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
const model=compile(get('gpu.json')),lock=finalLock();
for(const arg of process.argv.slice(2)){
  const [mode,d]=arg.split('-'),year=Number(d);
  assert(['combined','revised','scoped'].includes(mode)&&year>=2010&&year<=2014);
  const {data,coverage}=year===2010?firstYear():year<=2012?earlier(year):records(year);
  assert.deepEqual(coverage,get('run-measure-'+year+'.json').coverage);
  const runs=[];
  for(const stress of [0,.1]){
    const bot=mode==='scoped'?scoped(original(),model):revised(original(),model,mode);
    const {trades,stats}=simulate(data,bot,()=>{},{stress});
    const ledger=trades.map(({entryTime,side,sl,tp,r,pnl,risk,rr,confirmed})=>{
      assert(risk<=50+1e-8&&rr>=2-1e-9&&entryTime===confirmed&&bot.canEnter(entryTime));
      return {entryTime,side,sl,tp,r,pnl};
    });
    const metrics=summary(ledger);
    runs.push({mode,year,stress,metrics,ledger});
    console.log(arg,stress,metrics.n,metrics.netR);
  }
  save('backfill-'+arg+'.json',{lock,development:true,runs});
}
