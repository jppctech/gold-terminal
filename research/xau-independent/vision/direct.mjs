// Secondary diagnostic only. No chart or label edits and no weight updates.
import './freeze.mjs';
import assert from 'node:assert/strict';
import {get,save,digest} from './io.mjs';
import {bot,screen,configure} from './engine.mjs';
import {compile} from './portable.mjs';
import {journal} from './journal.mjs';
import {audit} from '../competition/market.mjs';
import {bytes} from '../competition/lock.mjs';
import {play,summary} from '../../xau-coach/tape.mjs';
const {meta,daysOut,margin,lag,hashes}=get('manifest.json');
for(const day of daysOut)assert.equal(digest(bytes(day)),hashes[day]);
const score=compile(get('numeric-weights.json'),margin),cache=get('numeric.json').tuned;
const known=new Map(meta.flatMap((m,i)=>['journal','ticks'].includes(m.role)?[[m.key,i]]:[]));
function direct(){
  const data={requests:0,missing:0,changed:0,changesOutside:0,short:0};
  const select=(pool,order,h)=>{
    data.requests++;
    if(h.length<10){data.short++;return order[0]}
    const {id,input,indices}=screen(pool,order,h);
    const k=known.get(id),base=indices.indexOf(order[0]);
    const {scores,choice}=score(input,base);
    if(k===undefined){
      data.missing++;
      if(choice!==base)data.changesOutside++;
    }else{
      assert.equal(meta[k].base,base);
      assert(scores.every((v,i)=>Math.abs(v-cache[k][i])<.0001));
    }
    if(choice!==base)data.changed++;
    return indices[choice];
  };
  return {select,data};
}
const j=direct(),m=direct();
const {rows,...cases}=journal(j.select,false);
const {trades}=play(daysOut,{bot:bot(m.select),configure,lag});
const ledger=audit(trades,'R6',true),market=summary(ledger);
const cached=get('bench-numeric.json');
for(const row of rows)assert(cached.journal.rows.some(r=>r.id===row.id));
const unchangedMarket=JSON.stringify(ledger)===JSON.stringify(cached.market.ledger);
const unchangedJournal=JSON.stringify(rows)===JSON.stringify(cached.journal.rows);
const result={cases,market,journalRequests:j.data,marketRequests:m.data,unchangedMarket,unchangedJournal};
save('direct.json',{...result,rows,ledger});
console.log(result);
