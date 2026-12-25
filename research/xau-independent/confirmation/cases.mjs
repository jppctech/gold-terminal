import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {file,get,save,digest} from './io.mjs';
import {file as prior} from '../selection/io.mjs';
import {compile} from './model.mjs';
import {evaluateBreak} from './revised.mjs';
import {signature} from './lock.mjs';
import {second} from './reserve.mjs';

import {stamp,compare} from './compare.mjs';
import {finalLock} from './final-check.mjs';

const model=compile(get('gpu.json'));
const old=JSON.parse(readFileSync(prior('trade-review.html'),'utf8').split('id="tape">')[1].split('</script>')[0]);
const list=old.list.filter(t=>t.group==='fresh'&&t.r!=null);
const fmt=v=>Number(v).toFixed(2),f=v=>Number(v).toFixed(3);
const rate=x=>fmt(x*100);
const column=(names,values)=>Object.fromEntries(names.map((k,i)=>[k,values[i]]));
const cases=[];
for(const year of [2015,2016]){
  const trace=get('trace-'+year+'.json'),row=get('samples-'+year+'.json');
  const replay=get('run-revised-'+year+'.json').runs[0];
  const latest=get('run-scoped-'+year+'.json').runs[0],recent=get('scoped-trace-'+year+'.json');
  assert.equal(recent.lock,finalLock());assert.equal(trace.lock,second());
  for(const t of list.filter(t=>t.year===year)){
    const e=row.entries.find(u=>u.time===t.entryTime);
    assert(e&&t.entry===e.entry&&t.source===e.source&&t.r===e.r);
    const x=column(row.fields,e.x),m=column(row.one,e.m);
    const a=model.reaction(x),b=evaluateBreak(model.breakout(x,m),m),c=model.confidence(x,m);
    const priorDecision=compare(t,trace,replay.ledger),current=compare(t,recent,latest.ledger);
    const early=t.r<0&&t.path.best<1,long=t.side==='long',s=long?1:-1;
    const k=early?'early':t.r>0?'winner':'late';
    const n=t.exitBars.at(-1),unit=Math.abs(t.entry-t.sl);
    if(early)assert((long?n[2]-t.entry:t.entry-n[3])<unit-1e-9);
    const gain=s*(t.signal.close-t.prior),trend=s*(t.signal.close-t.reaction.close);
    const geometry=(x.inside?'inside the band':x.outside?'past the far edge':'past the near edge');
    const five='The '+stamp(e.a).slice(-5)+' M5 bar recovered '+rate(x.recovery)+'% of its range and closed '+geometry+
      '. '+(x.afterTip===0?'The last minute made the extreme.':Math.round(x.afterTip*4)+(x.afterTip===.25?' full minute':' full minutes')+' remained after the extreme.')+
      (x.lateGiveback>.15?' It surrendered '+rate(x.lateGiveback)+'% of the range after the bounce.':'');
    const minute='The close cleared the prior extreme by '+f(gain)+' with a spread of '+f(t.spread)+'. '+
      'At the next bid the margin was '+f((long?t.entry-t.spread-t.prior:t.prior-t.entry))+'. It closed '+f(Math.abs(trend))+
      (trend>=0?' ahead of':' behind')+' the M5 close in the trade direction. '+
      (!m.cleanSince?'An earlier minute closed through the far edge.':m.clears?'It cleared the recent M1 swing.':'It did not clear the recent M1 swing.');
    const event=t.path.adverseClose?'First M1 close through the far edge after '+Math.round((t.path.adverseClose-t.entryTime)/60)+'m. ':
      'No full minute closed beyond the far edge before exit. ';
    const result='Best full-minute move '+fmt(t.path.best)+'R. '+event+
      (t.path.touchedMajor?'Bid reached the closer major pivot at '+f(t.path.touchedMajor)+'.':
      early?'Even the exit minute stayed short of +1R. A nearer target at 2R or more could not have rescued this fill with the same stop.':
      t.r>0?'The target was reached before the stop.':'The trade gave back at least 1R before stopping out.');
    const decision={group:k,id:(early?'L':t.r>0?'W':'G')+String(1+cases.filter(z=>z.group===k).length).padStart(2,'0'),
      time:e.time,side:e.side,entry:t.entry,sl:t.sl,tp:t.tp,score:t.score,r:t.r,rr:t.rr,oldEarly:early,
      source:t.source,low:t.low,high:t.high,read:a,breakout:b,target:c,
      ...priorDecision,current,liveClear:m.netBreak>0,relief:e.relief,
      five,minute,result,spread:t.spread,gain,trend,best:t.path.best,afterTip:x.afterTip,adverseClose:t.path.adverseClose};
    cases.push(decision);Object.assign(t,{group:k,decision});
  }
}
assert.equal(list.filter(t=>t.group==='early').length,32);
save('cases.json',{signature:signature(),second:second(),final:finalLock(),cases});
const reference=get('journal-scoped.json').rows;
const journal=old.journal.map(t=>({...t,latest:reference.find(r=>r.id===t.id).scoped}));
const read=n=>readFileSync(new URL(n,import.meta.url),'utf8');
// Reuse only the original offline drawing primitives. The controls and
// the evidence for this round are maintained in their own script.
const parent=read('../selection/book-client.js');
const parts=parent.slice(0,parent.indexOf('const changed='))+
  parent.slice(parent.indexOf('function draw('),parent.indexOf('const band='));
assert(parts.includes('function draw(')&&parts.includes('const table='));
const app=parts+read('viewer.js');
const html=read('../selection/book.html')
  .replace(/<select id="group"[\s\S]*?<\/select>/,
    '<select id="group" aria-label="Case group"><option value="early">32 stops below +1R</option><option value="winner">12 winners</option><option value="late">8 stops after +1R</option><option value="mixed">All 52 decisions</option></select>')
  .replace(/<select id="verdict"[\s\S]*?<\/select>/,
    '<select id="verdict" aria-label="Latest action"><option value="">All decisions</option><option value="same">Same minute</option><option value="changed">Changed or skipped</option></select>')
  .replace('RESEARCH &nbsp; 04','RESEARCH &nbsp; 05').replace('Trade review</h1>','Entry audit</h1>')
  .replace('Paper simulations · IST','2015–16 · Development · IST')
  .replace('round 3 and round 4','the baseline and latest model')
  .replace('<div class="stats" id="numbers"></div>', '<div class="stats" id="numbers"></div><p class="muted" style="padding:8px 20px">Scores at the original quote, out of 100. M5 measures the reaction, M1 measures follow-through and TP estimates the chance of reaching the objective. TP is advisory. These examples contributed to training.</p>')
  .replace('Opposing pivots and alternative target','Target selection and opposing pivots')
  .replace('/*APP*/',()=>app).replace('/*DATA*/',()=>JSON.stringify({list,journal}).replaceAll('<','\\u003c'));
writeFileSync(file('entry-review.html'),html);
console.log(cases.length,'reviews',digest(html).slice(0,12));
