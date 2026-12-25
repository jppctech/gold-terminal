import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {bindPolicy} from '../../lib/xau-policy.mjs';
import {buildPolicy} from '../../lib/xau-repair.mjs';
import {play,summary,days} from '../xau-coach/tape.mjs';
import {canEnter,rules} from '../../lib/xau-zone-bot.mjs';
const file=f=>new URL(f,import.meta.url);
const load=f=>JSON.parse(readFileSync(file(f)));
const save=(f,v)=>writeFileSync(file(f),JSON.stringify(v,null,2)+'\n');
const hash=b=>createHash('sha256').update(b).digest('hex');
const {id,...locked}=load('locked.json');
assert.equal(hash(JSON.stringify(locked)),id);
for(const [name,h] of Object.entries(locked.hashes)) assert.equal(hash(readFileSync(file(name))),h,name);
const {bundle,rankCut,reserved,delays,scores}=locked;
const models={baseline:null,g4:buildPolicy({artifact:bundle.artifact,templates:bundle.templates}),
  strict:buildPolicy(bundle),specialist:buildPolicy({...bundle,rankCut}),ungated:buildPolicy(bundle,true)};
const runs=[],ledger=[];
for(const [set,dates] of Object.entries({reserved,reviewed:days.filter(d=>d>='2026-08-01'&&d<'2026-10-01')})){
  // A new segment never carries zones, quotes, positions or supervision over
  // an excluded date. Unknown trades on each cut remain explicit.
  const groups=[];
  for(const d of dates) {
    if(!groups.length || days.indexOf(d)!==days.indexOf(groups.at(-1).at(-1))+1) groups.push([]);
    groups.at(-1).push(d);
  }
  for(const [name,policy] of Object.entries(models)) for(const lag of delays) {
    const trades=[];
    let ticks=0,confirmed=0,entryVeto=0;
    for(const group of groups) {
      const result=play(group,{lag,configure:s=>{bindPolicy(s,policy);s.frozen=structuredClone(s.model);},
        observe:(order,q,s)=>{if(!s.position&&s.lastDecision.includes('Entry quality')) entryVeto++;}});
      trades.push(...result.trades);
      ticks+=result.stats.ticks;
      confirmed+=result.stats.confirmed;
    }
    let peak=0,dd=0,cash=0;
    const counts={};
    for(const t of trades) {
      const day=Math.floor((t.entryTime+19800)/86400);
      counts[day]=(counts[day]??0)+1;
      assert(counts[day]<=rules.daily&&canEnter(t.entryTime)&&canEnter(t.confirmed)&&
        t.entryTime>=t.confirmed&&t.entryTime<t.confirmed+60&&t.risk<=rules.maxRisk+1e-9&&
        t.rr>=rules.minR-1e-9&&t.minute>=2&&t.zone.formed<=t.anchorTime);
      assert.equal(t.entry,t.side==='long'?t.quote.ask:t.quote.bid);
      if(t.pnl!=null){cash+=t.pnl;peak=Math.max(peak,cash);dd=Math.max(dd,peak-cash);}
      const {zone,entry,sl,tp,pnl,r,side,result,entryTime,exitTime,exit,score,confirmed,reason,review}=t;
      ledger.push({set,name,lag,side,source:zone.time,low:zone.low,high:zone.high,entry,sl,tp,pnl,r,
        result,entryTime,exitTime,exit,score,confirmed,reason,review});
    }
    const row={set,name,lag,dates:dates.length,ticks,confirmed,entryVeto,...summary(trades),ddUsd:+dd.toFixed(2)};
    runs.push(row);
    console.log(set,name,lag,row.n,row.wins,row.unknown,row.netR,row.usd,row.drawdownR);
  }
  save(set+'-test.json',{id,scores,dates,runs:runs.filter(r=>r.set===set),ledger:ledger.filter(r=>r.set===set)});
}
const report=load('refit-replay.json');
assert.equal(report.modelId,id);
const {specialist,blind}=report.stats;
const checks={journal:specialist.check.passed,
  withoutTemplates:blind.check.passed,
  calibration:['barriers','constant','L4'].every(k=>scores.refit.loss<scores[k].loss && scores.refit.brier<scores[k].brier),
  reserved:delays.every(lag=>{
    const row=name=>runs.find(r=>r.name===name&&r.set==='reserved'&&r.lag===lag);
    const c=row('specialist'),b=row('baseline');
    return c.n>0&&c.usd>Math.max(0,b.usd)&&c.netR>Math.max(0,b.netR)&&c.drawdownR<=b.drawdownR&&c.ddUsd<=b.ddUsd;
  })};
const result={id,reserved,scores,runs,checks,entry:bundle.calibration.metrics,style:bundle.style.metrics,
  upper:locked.upper,rankCut,eligibleForForward:Object.values(checks).every(Boolean)};
save('validation.json',result);
// Publish only the diagnostics. No trainer or model installation on this path.
save('../../lib/xau-replays.json',{...report,result});
console.log(checks);
