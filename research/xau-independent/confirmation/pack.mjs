import {gzipSync} from 'node:zlib';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {file,get,save,digest} from './io.mjs';
const input=[2015,2016,2017,2018,2019,2020,2022,2023].map(y=>get('samples-'+y+'.json'));
const five=input[0].fields,one=input[0].one;
const trend=['recovery','wick','near','range','width','afterTip','lateGiveback','against','microBreak','defence'];
const timing=['netBreak','breakBody','close','bodySize','priorSize','localHigh','cleanSince','clearsBand','break5','sustain','elapsed','cost','stopUnits'];
const names=[...trend.map(k=>'M5.'+k),...timing.map(k=>'M1.'+k)];
const heads={reaction:{names:five,rows:[]},breakout:{names,rows:[]},confidence:{names:[...names,'M1.room'],rows:[]}};
const q=x=>Math.round(x*1000);
for(const [i,d] of input.entries()){
  assert.deepEqual(d.fields,five);assert.deepEqual(d.one,one);
  const push=(arr,x,y)=>{if(y!==null){assert([0,1].includes(y)&&x.length===arr.names.length&&x.every(Number.isFinite));arr.rows.push([i,y,...x.map(q)]);}};
  for(const e of d.five)push(heads.reaction,e.x,e.y);
  // Limit near-duplicate hypothetical breaks. Select the earliest labelled break
  // per 90-minute block, excluding blocks with an actual R4 fill.
  const block=e=>Math.floor(e.time/5400);
  const used=new Set(d.entries.map(block)),extra=[];
  const aux=get('aux-'+d.year+'.json').sort((a,b)=>a.time-b.time);
  for(const e of aux)if(!used.has(block(e))){extra.push(e);used.add(block(e));}
  for(const e of [...d.entries,...extra]){
    const x=[...trend.map(k=>e.x[five.indexOf(k)]),...timing.map(k=>e.m[one.indexOf(k)])];
    push(heads.breakout,x,e.relief);
    if('r' in e)push(heads.confidence,[...x,e.m[one.indexOf('room')]],e.r==null?null:+(e.r>0));
  }
}
const raw=Buffer.from(JSON.stringify(heads));
const stats={digest:digest(raw),groups:input.map(y=>y.year),counts:Object.fromEntries(Object.entries(heads).map(([k,h])=>[k,[h.rows.length,h.rows.filter(r=>r[1]).length]]))};
const packed=gzipSync(raw,{level:9});
writeFileSync(file('input.gz'),packed);save('manifest.json',stats);console.log(stats,packed.length);
