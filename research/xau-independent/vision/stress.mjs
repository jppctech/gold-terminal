import './freeze.mjs';
import {get,save,digest} from './io.mjs';
import {bot,configure,screen} from './engine.mjs';
import {get as r6} from '../competition/io.mjs';
import {bytes,windows} from '../competition/lock.mjs';
import {audit} from '../competition/market.mjs';
import {compile} from './portable.mjs';
import {play,summary} from '../../xau-coach/tape.mjs';
import assert from 'node:assert/strict';

const selector=compile(get('numeric-weights.json'),get('manifest.json').margin);
const {quotes,lag}=r6('freeze.json');
const periods=[];
for(const month of windows){
  const dates=Object.keys(quotes).filter(d=>d.startsWith(month));
  const before=r6('market-'+month+'.json').runs.find(r=>r.mode==='R6'&&r.feed==='ticks');
  for(const d of dates)assert.equal(digest(bytes(d)),quotes[d]);
  const stats={seen:0,replaced:0,short:0};
  const model=bot((pool,order,h)=>{
    stats.seen++;
    if(h.length<10){stats.short++;return order[0]}
    const {indices,input}=screen(pool,order,h);
    const base=indices.indexOf(order[0]);
    const {choice}=selector(input,base);
    if(choice!==base)stats.replaced++;
    return indices[choice];
  });
  const {trades}=play(dates,{bot:model,configure,lag});
  const ledger=audit(trades,'R6',true);
  periods.push({month,days:dates.length,stats,prior:before.metrics,after:summary(ledger),ledger});
  console.log(month,stats,before.metrics.netR,summary(ledger).netR);
}
save('historical-stress.json',periods);
