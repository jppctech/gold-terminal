import {get,save} from './io.mjs';
import {bars,read} from '../journal.mjs';
import {clock,days,stamp} from '../../xau-coach/tape.mjs';
import {bytes} from '../competition/lock.mjs';
import {compileIndependent} from '../../../lib/xau-independent.mjs';
import {compile} from '../selection/model.mjs';
import {get as r4} from '../selection/io.mjs';
import {target} from '../selection/target.mjs';
import {padding} from '../../../lib/xau-structure.mjs';
import {canEnter,rules} from '../../../lib/xau-zone-bot.mjs';
import {checkLong} from './trap.mjs';
import {followUp} from './recheck.mjs';
import assert from 'node:assert/strict';

const fit=compile(r4('gpu.json')),model=compileIndependent(read('weights.json'),0);
const stats=get('carry-history.json');
function* quotes(t){
  const d=new Date((clock.toStored(t)+7200)*1000).toISOString().slice(0,10);
  if(!days.includes(d))return;
  const raw=bytes(d),start=clock.toUtc(Date.parse(d+'T00:00:00+02:00')/1000);
  const offset=10+raw.readUInt16LE(8);
  assert(raw.toString('ascii',10,offset).includes("[('ms', '<i4'), ('bid', '<i4'), ('ask', '<i4'), ('isbid', '|b1')]"));
  let low=0,high=(raw.length-offset)/13;
  while(low<high){
    const m=(low+high)>>1;
    if(start+raw.readInt32LE(offset+13*m)/1000<t-60)low=m+1;
    else high=m;
  }
  for(let i=offset+13*low;i<raw.length;i+=13){
    const time=start+raw.readInt32LE(i)/1000;
    if(time>=t+3600)break;
    yield {time,bid:raw.readInt32LE(i+4)/100,ask:raw.readInt32LE(i+8)/100,bidUpdate:!!raw[i+12]};
  }
}

function simulate(c,extra){
  const {zone:z,bar:b,signal:s}=c,t=s.confirmed;
  if(c.alternatives>1)return {status:'multiple possible origins'};
  let proof,prev,entry,lastBid;
  const history=bars('5m',b.time-7*86400,b.time).slice(-432);
  assert.equal(history.at(-1).time,b.time);
  const targetInfo=target(history,z,model,fit);
  const range=history.slice(-20).map(o=>o.high-o.low).sort((a,b)=>a-b)[10];
  if(targetInfo)assert(targetInfo.time+300<=b.time+300);
  for(const q of quotes(t)){
    if(q.time<t){
      if(q.bidUpdate)lastBid=q.bid;
      prev=q.time;continue;
    }
    if(!entry){
      if(lastBid!==s.close)return {status:'unverified previous close'};
      if(prev==null||q.time-prev>30)return {status:'quote gap'};
      prev=q.time;
      if(!proof&&q.bidUpdate)proof=q.time;
      if(!proof||q.time<=proof||q.time<t+2)continue;
      if(q.time>=t+60||!canEnter(q.time))return {status:'expired'};
      if(!targetInfo)return {status:'no target'};
      const ask=q.ask+extra,spread=ask-q.bid;
      if(q.bid<=s.reference||ask>=z.low)return {time:q.time,bid:q.bid,ask,status:'stale or no longer below'};
      const buffer=Math.max(.01,spread,Math.expm1(Math.min(6,model.buffer(padding({zone:{...z,range},bar:b,extreme:b.low},spread)))));
      const stop=Math.floor((b.low-buffer)*100+1e-7)/100;
      const screen=checkLong(s,{...q,ask},stop,targetInfo.price);
      const plan={time:q.time,ask,bid:q.bid,stop,tp:targetInfo.price,origin:targetInfo.time,why:targetInfo.why,rr:screen?.rr,risk:screen?.risk};
      if(!screen?.passesRisk)return {...plan,status:screen?.risk>rules.maxRisk?'over risk':'under 2R'};
      entry=plan;
    }else{
      if(q.time-prev>30)return {...entry,status:'gap after quote'};
      if(q.bid<=entry.stop||q.bid>=entry.tp){
        return {...entry,status:q.bid<=entry.stop?'stop':'target',exit:q.bid,exitTime:q.time};
      }
      prev=q.time;
    }
  }
  if(entry)return {...entry,status:'unresolved after one hour or file end'};
  return {status:'no usable tape'};
}
const studies=stats.ledger.map(c=>({at:c.start,signal:stamp(c.signal.confirmed),alsoRolling:c.signal.rolling,
  normal:simulate(c,0),wider:simulate(c,.1)}));
const counts={};
for(const name of ['normal','wider']){
  counts[name]=Object.fromEntries(Object.entries(Object.groupBy(studies,s=>s[name].status)).map(([g,r])=>[g,r.length]));
}
// The first-signal test remains unchanged. A supplemental check asks whether
// the stale quote could be replaced after a new minute closes as in Trade 44.
const follow=[];
for(const [i,c] of stats.ledger.entries()){
  const {zone,signal,bar:rejection}=c;
  const first=studies[i].normal;
  if(first.status!=='stale or no longer below')continue;
  const requested={at:c.start,first};
  follow.push(requested);
  if(first.ask>=zone.low||first.bid<=rejection.low){
    requested.result='left window';continue;
  }
  const [prior]=bars('5m',rejection.time-300,rejection.time-300);
  const m=bars('1m',rejection.time+300,rejection.time+540);
  const now=rejection.time+659;
  const sample=[];
  for(const q of quotes(signal.confirmed)){
    if(q.time>now)break;
    sample.push(q);
  }
  // Only use a retry time if the same signal and clock would survive the
  // completed bars. The full risk and bid-update checks run again in simulate.
  const eligible=[first];
  for(const b of m){
    const t=b.time+60;
    if(t<=signal.confirmed)continue;
    let proof,prev,close;
    for(const q of sample){
      if(q.time<t){if(q.bidUpdate)close=q.bid;prev=q.time;continue}
      if(q.time>=t+60||!prev||q.time-prev>30||close!==b.close)break;
      prev=q.time;
      if(!proof&&q.bidUpdate)proof=q.time;
      if(proof&&q.time>proof&&q.time>=t+2){eligible.push(q);break}
    }
  }
  const events=followUp({zone,prior,rejection,minutes:m,quotes:eligible,now,sl:rejection.low,tp:zone.high});
  assert.equal(events[0]?.status,'quote failed');
  const retry=events[1];
  if(!retry){requested.result='no fresh confirmation';continue}
  if(!retry.quote){requested.result=retry.status;continue}
  const again={...signal,confirmed:retry.confirmed,close:retry.close,minute:retry.minute};
  const screened=simulate({...c,signal:again},0);
  requested.when=stamp(retry.confirmed);
  requested.result=screened.status;
  requested.screened=screened;
}
const different=stats.ledger.flatMap((c,i)=>c.signal.minute>1&&!c.signal.rolling?
  [{at:c.start,minute:c.signal.minute,observed:c.result,decision:studies[i].normal.status}]:[]);
console.log(counts,follow.map(r=>[r.at,r.result]),different);
save('entry-study.json',{counts,studies,follow,different});
