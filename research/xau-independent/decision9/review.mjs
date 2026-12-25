import {get,save} from './io.mjs';
import {get as r8} from '../structure8/io.mjs';
import {get as r6} from '../competition/io.mjs';
import {same} from '../structure8/rank.mjs';
import {matches,overlap} from '../refinement/engine.mjs';
import {decider} from './decide.mjs';
import {journal} from './journal.mjs';
import {freeze} from './freeze.mjs';
import assert from 'node:assert/strict';
const {signature}=freeze(),report={signature};
const decide=decider(),cpu=decider(get('cpu.json')),screens=r8('screens.json'),older=r8('review.json');
const {rows}=r6('sets.json');
for(const key of ['later','byMonth']){
  const list=older[key].list.map(r=>{
    const {id,a,month,target,custom,combined:previous}=r;
    const h=rows.find(o=>o.id===id).h,fold=key==='later'?'forward':month;
    const args=[screens[id],previous.z,h,fold];
    const {z,why,gain,lift}=decide(...args);
    assert.deepEqual(cpu(...args).z,z);
    const r9={z,match:!!matches(z,target),source:same(z,target),iou:overlap(z,target)};
    const match=previous.match===r9.match?'unchanged':r9.match?'gained':'lost';
    return {id,a,month,target,custom,r8:previous,r9,why,gain,lift,match};
  });
  const stats={};
  for(const k of ['r8','r9']){
    const n=test=>list.filter(o=>test(o[k],o)).length;
    stats[k]={n:list.length,source:n(x=>x.source),strict:n(x=>x.match),
      custom:n((x,r)=>x.match&&r.custom),meanIoU:numeric(list.map(o=>o[k].source?o[k].iou:0))};
  }
  const keys=k=>list.filter(o=>o.match===k).map(o=>o.id);
  const result={stats,gained:keys('gained'),lost:keys('lost'),candle:list.filter(o=>o.why==='Candle').length,
    width:list.filter(o=>o.why==='Width').length};
  console.log(key,result);
  report[key]={...result,list};
}
function numeric(a){return +(a.reduce((s,x)=>s+x,0)/a.length).toFixed(5)}
report.journal={};
for(const mode of ['R8','R9']){
  const {rows,...count}=journal(mode,false);
  if(mode==='R8')assert.deepEqual(count,older.journal.R8.count);
  console.log(mode,count);
  report.journal[mode]={rows,count};
}
save('review.json',report);
