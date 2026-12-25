// Post-test attribution. Never eligible for model selection or promotion.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {file,get,save,digest} from './io.mjs';
import {lock,windows,bytes} from './lock.mjs';
import {bot} from './bot.mjs';
import {audit} from './market.mjs';
import {play,summary} from '../../xau-coach/tape.mjs';
import {separated} from './separation.mjs';

const signature=lock(),f=get('freeze.json');
const previous=JSON.parse(readFileSync(new URL('../freeze.json',import.meta.url)));
const report=[];
for(const block of [...windows,'dev']){
  const dates=block==='dev'?previous.dates:Object.keys(f.quotes).filter(d=>d.startsWith(block));
  if(block!=='dev')for(const d of dates)assert.equal(digest(bytes(d)),f.quotes[d]);
  for(const mode of ['R5c','R6']){
    let resets=0;
    const {stats,trades}=play(dates,{bot:separated(bot(mode),n=>resets+=n),lag:f.lag,configure:s=>{s.frozen=structuredClone(s.model);}});
    const ledger=audit(trades,mode,true),metrics=summary(ledger);
    report.push({block,mode,resets,metrics,ledger,ticks:stats.ticks});
  }
}
const code=['diagnostic.mjs','separation.mjs'].map(k=>digest(readFileSync(new URL(k,import.meta.url))));
save('diagnostic.json',{signature,code,developmentOnly:true,report});
for(const m of ['R5c','R6']){
  const selected=report.filter(t=>t.mode===m);
  console.log(m,summary(selected.slice(0,3).flatMap(t=>t.ledger)),selected[3].metrics);
}
