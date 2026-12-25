// Offline report only. The evaluation must be joined and locked first.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {aggregateFive} from '../../../lib/xau-zones.mjs';
import {file,get,load,digest} from './io.mjs';
const run=get('results.json'),lock=get('lock.json');
assert.equal(run.signature,digest(JSON.stringify(lock)));
const standard=run.ledger.filter(t=>t.protocol==='nextOpen');
const combined=standard.filter(t=>t.name==='both');
const singles=standard.filter(t=>t.name==='sources');
const match=(a,b)=>a.entryTime===b.entryTime&&a.side===b.side;
const byTime=(a,b)=>a.entryTime-b.entryTime;
const list=[];
function readYear(year) {
  const dev=year>2020;
  const trades=dev?get('trades.json').filter(t=>new Date(t.entryTime*1000).getUTCFullYear()===year)
    :[...combined,...singles.filter(t=>!combined.some(b=>match(t,b)))].filter(t=>t.year===year).sort(byTime);
  const {data}=load(get(dev?'dev.json':'archive.json'),year);
  const loc=new Map(data.map((r,i)=>[r.time,i]));
  const bid=b=>[b.time,b.open,b.high,b.low,b.close];
  const ask=r=>[r.time,r.ask,r.askHigh,r.askLow,r.askClose];
  function five(t,before,after){
    const center=loc.get(t);
    assert(Number.isInteger(center),'Unknown M5 anchor');
    const out=[];
    for(let i=Math.max(0,center-before*5);i<Math.min(data.length,center+(after+1)*5);i++){
      if(data[i].time%300)continue;
      const f=aggregateFive(data.slice(i,i+5).map(r=>r.bar));
      if(f)out.push(bid(f));
    }
    assert(out.some(b=>b[0]===t));
    return out;
  }
  for(const t of trades){
    const i=loc.get(t.entryTime);
    assert.equal(t.signal.time+60,t.entryTime);
    assert.equal(t.entry,t.side==='long'?data[i].ask:data[i].bar.open);
    const exitMinute=Math.floor(t.exitTime/60)*60;
    const k=loc.get(exitMinute)??(data.findIndex(r=>r.time>=exitMinute)<0?data.length:data.findIndex(r=>r.time>=exitMinute));
    const end=t.r==null?k:k+1;
    const exit=data.slice(Math.max(i-3,end-55),end).map(r=>t.side==='short'?ask(r):bid(r.bar));
    const group=dev?'lessons':t.name==='both'?'fresh':'only';
    const prev=group==='fresh'?singles.find(s=>match(t,s)):null;
    const {x,reason,pnl,...entry}=t;
    // Use only completed bars strictly before the exit minute. The
    // order of the high and low of the terminal candle is unknowable.
    const long=t.side==='long',unit=Math.abs(t.entry-t.sl);
    const path={bars:0,best:0,worst:0,adverseClose:null,touchedMajor:null};
    const obstacle=t.objective?.closerMajor?.filter(p=>long?p.price>t.entry:p.price<t.entry)
      .sort((a,b)=>Math.abs(a.price-t.entry)-Math.abs(b.price-t.entry))[0];
    for(let j=i;j<k;j++){
      const r=data[j],{bar:b}=r;
      const best=long?b.high-t.entry:t.entry-r.askLow;
      const worst=long?b.low-t.entry:t.entry-r.askHigh;
      path.bars++;
      path.best=Math.max(path.best,best/unit);
      path.worst=Math.min(path.worst,worst/unit);
      if(long?b.close<t.low:b.close>t.high)path.adverseClose??=r.time+60;
      if(obstacle&&(long?b.high>=obstacle.price:b.low<=obstacle.price))path.touchedMajor??=obstacle.price;
    }
    const record={...entry,year,group,path,priorRun:prev&&{tp:prev.tp,r:prev.r,sl:prev.sl,source:prev.source},
      setup:five(t.anchorTime,48,34),origin:five(t.source,18,24),
      trigger:data.slice(Math.max(0,i-31),i+16).map(r=>bid(r.bar)),exitBars:exit};
    assert(record.trigger.some(b=>b[0]===t.signal.time&&b[4]===t.signal.close));
    if(t.r!=null){
      const last=exit.at(-1);
      assert.equal(last[0],exitMinute);
      assert(t.side==='long'?(t.r>0?last[2]>=t.tp:last[3]<=t.sl):(t.r>0?last[3]<=t.tp:last[2]>=t.sl));
    }
    assert.equal(t.reaction.time,t.anchorTime);
    list.push(record);
  }
}
for(const year of [2015,2016,2022,2023])readYear(year);
assert.equal(list.length,combined.length+singles.filter(t=>!combined.some(b=>match(t,b))).length+get('trades.json').length);
const local=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const cases=JSON.parse(readFileSync(new URL('../../xau-g4/refit-replay.json',import.meta.url))).reviews;
const journal=get('journal.json').rows.map(row=>{
  const c=cases.find(c=>c.id===row.id);
  assert(c&&c.objective===row.expected);
  const {side,low,high,lesson}=c;
  return {...row,ref:{side,low,high,lesson,source:c.source.time}};
});
const data=JSON.stringify({list,journal}).replaceAll('<','\\u003c');
const html=local('book.html').replace('/*DATA*/',()=>data).replace('/*APP*/',()=>local('book-client.js'));
writeFileSync(file('trade-review.html'),html);
console.log('Offline review',list.length,'records,',html.length,'characters');
