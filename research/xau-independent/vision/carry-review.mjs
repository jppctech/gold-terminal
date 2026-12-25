import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {epoch,stamp} from '../../xau-coach/tape.mjs';
import {bars} from '../journal.mjs';
import {carryDemand,trapSignals} from './carry.mjs';
import {overlap} from '../refinement/engine.mjs';
import {bot} from './engine.mjs';
import {save} from './io.mjs';
const book=JSON.parse(readFileSync(new URL('../../xau-trade-journal/43-44.json',import.meta.url)));
const at=t=>epoch(book.date+' '+t);
const h=bars('5m',epoch('2026-12-16 01:00'),at('14:20'));
const a=h.filter(o=>o.time<=at('08:50'));
const recovered=carryDemand(a).filter(z=>z.low<a.at(-1).close&&z.high>a.at(-1).low);
const minutes=bars('1m',at('14:15'),at('14:24'));
const hits=trapSignals(h,minutes,at('14:19'));
assert.equal(hits.length,1);
assert.equal(recovered.length,1);
assert.deepEqual(recovered[0],hits[0].zone);
const iou=overlap(hits[0].zone,book.demand);
assert(iou>=.9);
assert.equal(trapSignals(h,minutes,at('14:18')).length,0);
assert.equal(trapSignals(h.filter(b=>b.time>=at('04:30')),minutes,at('14:19')).length,0);
const base=bot((p,o)=>o[0]),s=base.createBotState(),before=[];
for(const b of bars('1m',epoch('2026-12-18 17:00'),at('14:19'))){
  base.processMinute(s,b,{inspect:[at('08:49'),at('08:54'),at('14:09'),at('14:14'),at('14:19')].includes(b.time)?
    ({five,pool,test:t})=>before.push({time:stamp(five.time),candidates:pool.length,
        zone:t?[t.zone.low,t.zone.high]:null}):null});
}
const details={zone:hits[0].zone,signal:hits[0].signal,iou,before};
console.log(details);save('carry.json',details);
