// Read-only reconstruction for the human review. No model imports this file.
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {clock,stamp} from '../../xau-coach/tape.mjs';
import {bytes} from '../competition/lock.mjs';
import {freeze} from './freeze.mjs';
import {file,get,digest} from './io.mjs';
const f=freeze(),cards=[];
function add(arr,time,price,step){
  const at=Math.floor(time/step)*step;
  const b=arr.at(-1);
  if(b?.[0]!==at)arr.push([at,price,price,price,price]);
  else{b[2]=Math.max(b[2],price);b[3]=Math.min(b[3],price);b[4]=price}
}
function time(t){return stamp(t)+':'+String(Math.floor(t%60)).padStart(2,'0')}
for(const key of ['ticks','primary']){
  const data=get(key+'.json');
  assert.equal(data.signature,f.signature);
  const archive=get('ticks-seal.json').archive;
  for(const [i,group] of data.groups.entries()){
    const m=[],h=[],events=new Map(),list=[];
    function tick(ms,bid,ask,update){
      if(update){add(m,ms/1000,bid,60);add(h,ms/1000,bid,300)}
      if(events.has(ms))events.set(ms,[bid,ask]);
    }
    for(const r of data.runs.filter(v=>!v.stress&&['R8','R9'].includes(v.mode)))
      for(const t of r.parts[i].ledger){
        for(const at of [t.entryTime,t.exitTime])events.set(Math.round(at*1000),null);
        list.push({model:r.mode,t});
      }
    if(key==='ticks'){
      const b=readFileSync(file(group+'.bin'));
      assert.equal(digest(b),archive.months[i].sha);
      for(let k=0;k<b.length;k+=24)tick(b.readDoubleLE(k),b.readDoubleLE(k+8),b.readDoubleLE(k+16),true);
    }else for(const date of f.base.blocks[i]){
      const b=bytes(date),start=clock.toUtc(Date.parse(date+'T00:00:00+02:00')/1000)*1000;
      assert.equal(digest(b),f.base.quotes[date]);
      for(let k=10+b.readUInt16LE(8);k<b.length;k+=13)
        tick(start+b.readInt32LE(k),b.readInt32LE(k+4)/100,b.readInt32LE(k+8)/100,!!b[k+12]);
    }
    for(const {model,t} of list){
      const quote=at=>events.get(Math.round(at*1000));
      const sign=t.side==='long'?1:0;
      assert(Math.abs(quote(t.entryTime)[sign]-t.entry)<1e-6);
      assert(Math.abs(quote(t.exitTime)[1-sign]-t.exit)<1e-6);
      const bars=(list,from,to)=>list.filter(b=>b[0]>=from&&b[0]<=to).map(b=>[...b,stamp(b[0]).slice(11)]);
      const five=bars(h,t.source-10*300,t.exitTime+3*300);
      const one=bars(m,t.anchorTime-12*60,t.entryTime+8*60);
      assert(five.some(b=>b[0]===t.source));
      assert(one.some(b=>b[0]===t.signal.time&&Math.abs(b[4]-t.signal.close)<1e-7));
      const other=list.find(v=>v.model!==model&&v.t.anchorTime===t.anchorTime&&v.t.side===t.side);
      const veto=data.runs.find(v=>v.mode==='R9'&&!v.stress).decisions.find(v=>
        v.at===t.anchorTime&&v.action==='Blocked'&&v.side===t.side);
      const compare=other?'Same M5 test in '+other.model+' at '+time(other.t.entryTime).slice(11)+' with zone '+other.t.low+'–'+other.t.high+'.':
        model==='R8'&&veto?'R9 blocked this M5 test. '+veto.reason+' after the stop at '+time(veto.exit)+' IST.':
        'No matching fill in '+(model==='R8'?'R9':'R8')+' for this M5 test and side.';
      const {low,high,side,source,anchorTime,confirmed,entryTime,exitTime,entry,sl,tp,exit,rr,r,pnl,reason,review}=t;
      cards.push({key,model,low,high,side,source,anchorTime,confirmed,entryTime,exitTime,entry,sl,tp,exit,rr,r,pnl,reason,review,
        compare,five,one,start:time(entryTime),end:time(exitTime),origin:stamp(source),test:stamp(anchorTime),confirm:stamp(confirmed)});
    }
  }
}
const template=readFileSync(new URL('replay.html.in',import.meta.url),'utf8');
writeFileSync(new URL('replay.html',import.meta.url),template.replace('/*DATA*/[]',()=>JSON.stringify(cards).replaceAll('<','\\u003c')));
console.log(cards.length,'charts validated against original quotes');
