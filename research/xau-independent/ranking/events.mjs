import {compileIndependent,makeScanner} from '../../../lib/xau-independent.mjs';
import {read as local,bars} from '../journal.mjs';
import {kept,read,save,path,hash} from './io.mjs';
import {columns,features} from './contest.mjs';
import {gzipSync} from 'node:zlib';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const base=compileIndependent(local('weights.json')),bot=makeScanner(base),labels=kept(),examples=[];
const months=read('manifest.json').months;
const masks={all:labels.map(()=>true),forward:labels.map(t=>t.month<'2026-01'),original:labels.map(t=>!t.m.priority)};
for(const month of months)masks[month]=labels.map(t=>t.month!==month);
let missing=0,single=0;
for(const [g,{r,v}] of labels.entries()){
  const state=bot.createBotState();
  let pool;
  for(const b of bars('1m',r.anchor-36*3600,r.anchor+240)){
    bot.processMinute(state,b,{inspect:b.time===r.anchor+240?o=>{pool=o.pool;}:null});
  }
  const targets=pool.map(o=>+(o.zone.time===v.zone.source&&o.zone.side===v.zone.side));
  if(!targets.includes(1)){missing++;continue;}
  if(pool.length===1){single++;continue;}
  assert.equal(targets.reduce((s,x)=>s+x,0),1);
  const x=pool.map(t=>features(t.x)),prior=pool.map(t=>base.source(t.x));
  examples.push({g,x,prior,targets,weight:1});
}
const raw=Buffer.from(JSON.stringify({version:1,fields:{contest:columns},examples:{contest:examples},reg:{contest:.1},masks}));
writeFileSync(path('events.gz'),gzipSync(raw,{level:9}));
const stats={digest:hash(raw),groups:examples.length,missing,single,competitors:examples.reduce((n,t)=>n+t.x.length,0)};
save('events.json',stats);console.log(stats);
