import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import vm from 'node:vm';
import {reaction,confirmation} from '../research/xau-independent/confirmation/features.mjs';
import {evaluateBreak} from '../research/xau-independent/confirmation/revised.mjs';
import {qualify,scoped} from '../research/xau-independent/confirmation/scoped.mjs';
import {compile} from '../research/xau-independent/confirmation/model.mjs';
import {evaluateScores} from '../research/xau-independent/confirmation/metrics.mjs';
import {bindPolicy,policyFor} from '../lib/xau-policy.mjs';
import {canEnter,rules} from '../lib/xau-zone-bot.mjs';

const bar=(time,open,high,low,close)=>({time,open,high,low,close});
const five=bar(300,101,104,97,103),zone={low:98,high:100,side:'long'};
const parts=[bar(300,101,102,99,100),bar(360,100,101,97,98),bar(420,98,100,98,99),
  bar(480,99,102,99,101),bar(540,101,104,101,103)];
const a=bar(600,103,104,101,102),b=bar(660,102,106,102,105);
const signal={zone,side:'long',prior:104,confirmed:720,anchorTime:300,reaction:five};
const q={time:720,bid:105,ask:105.25};
const mirror=b=>({...b,open:200-b.open,close:200-b.close,high:200-b.low,low:200-b.high});

test('M5 reaction uses five aligned minutes, ignores future candles and mirrors direction',()=>{
  const r=reaction(zone,five,[],parts,.63);
  assert.equal(r.values.recovery,6/7);
  assert.equal(r.values.afterTip,.75);
  assert.equal(r.values.clean,1);
  assert.deepEqual(reaction(zone,five,[five,b],[...parts,a,b],.63),r);
  const flipped=reaction({low:100,high:102,side:'short'},mirror(five),[],parts.map(mirror),.63);
  assert.equal(flipped.unit,r.unit);
  for(const [k,v] of Object.entries(r.values))assert(flipped.values[k]===v,k);
  assert.throws(()=>reaction(zone,five,[],parts.slice(1),.63),/Incomplete/);
  assert.throws(()=>reaction(zone,{...five,low:94},[],parts,.63),/mismatch/);
});

test('M1 evidence needs two closed post-reaction minutes, a directional break and a timely quote',()=>{
  const m=confirmation(signal,[a,b],q,8,2.1);
  assert(m.netBreak>0&&m.sustain>0&&m.cleanSince&&m.clearsBand);
  assert(m.netBreak>confirmation(signal,[a,b],{...q,ask:106},8,2.1).netBreak);
  const short={...signal,prior:96,side:'short',zone:{low:100,high:102},reaction:mirror(five)};
  assert.deepEqual(confirmation(short,[a,b].map(mirror),{...q,bid:95,ask:95.25},8,2.1),m);
  for(const tape of [[b],[{...a,time:540},b],[a,{...b,close:a.high}],[a,{...b,open:105}],[a,b,{...b,time:720}]]){
    assert.throws(()=>confirmation(signal,tape,q,8,2.1),/invalid M1/);
  }
  for(const bad of [{prior:103},{anchorTime:600},{confirmed:721}]){
    assert.throws(()=>confirmation({...signal,...bad},[a,b],q,8,2.1),/invalid M1/);
  }
  for(const time of [719,780])assert.throws(()=>confirmation(signal,[a,b],{...q,time},8,2.1),/invalid M1/);
  assert.equal(confirmation(signal,[{...a,low:96,close:97},b],q,8,2.1).cleanSince,0);
});

test('weak M5 or M1 needs all four independent reclaim conditions',()=>{
  const valid={netBreak:.1,clearsBand:1,sustain:.1,cleanSince:1};
  for(const m5 of [true,false])for(const m1 of [true,false]){
    assert(qualify({pass:m5},{pass:m1},valid).pass);
    for(const key of Object.keys(valid)){
      const bad={...valid,[key]:0};
      assert.equal(evaluateBreak({pass:m1},bad).pass,m1);
      assert.equal(qualify({pass:m5},{pass:m1},bad).pass,m1&&m5);
    }
  }
});

test('a weak M5 does not blacklist another source and a rejected quote discards the old reference',()=>{
  const base={
    createBotState(){
      const s={lastTime:null,fives:[],minutes:[],gates:{},vetoed:new Map()};
      bindPolicy(s,{stop:()=>.3});
      return s;
    },
    processMinute(s,v){
      s.lastTime=v.time;
      s.minutes.push(v);
      if(v.time===540)s.pending={...signal,quality:.9,reason:'',extreme:97,target:{price:125}};
    },
    processQuote(s,quote){
      const p=policyFor(s);p.stop({});
      const score=p.entry({});
      if(score>=0)s.position={reason:'',rr:s.probe.decision.rr};
      s.order=null;
    }
  };
  const fit={id:'test',reaction:()=>({score:.1,pass:false}),breakout:()=>({score:.8,pass:true}),confidence:()=>({score:.1,pass:false})};
  const bot=scoped(base,fit);
  for(const spread of [.25,1]){
    const s=bot.createBotState();
    for(const v of [...parts,a,b])bot.processMinute(s,v);
    assert.equal(s.vetoed.size,0);assert(s.pending);
    s.order={...s.pending,previous:b};s.pending=null;
    bot.processQuote(s,{...q,ask:q.bid+spread});
    assert(!s.probe);
    if(spread===1){
      assert(!s.position);assert.equal(s.pending.previous,null);
      assert.equal(s.pending.deferred,1);assert(!s.pending.confirmed);
      assert.equal(s.gates.deniedM1,1);
    }else{
      assert(s.position.confirmation.confidence.advisory);
      assert(s.position.confirmation.minute.reclaim);
      assert.equal(s.gates.deniedScore,0);
    }
  }
});

test('the portable scorer validates features, scale, and finite weights',()=>{
  const h={mean:[0],sd:[1],beta:[0,1],slope:1,offset:0,cut:.5,names:['wick']};
  const row={schema:5,digest:'0'.repeat(64),heads:{reaction:h,breakout:{...h,names:['M1.cost']},confidence:{...h,names:['M5.wick']}}};
  const fit=compile(row);
  assert.equal(fit.reaction({wick:0}).score,.5);
  assert(fit.breakout({},{cost:.5}).score>.5);
  assert.equal(fit.confidence({wick:-1},{}).weakest,'M5.wick');
  assert.throws(()=>fit.breakout({},{}),/Missing feature/);
  for(const v of [{sd:[0]},{beta:[Infinity,1]},{slope:-1},{cut:1}]){
    assert.throws(()=>compile({...row,heads:{...row.heads,reaction:{...h,...v}}}));
  }
});

test('same-fill score evaluation excludes unknowns and gives half credit to ties',()=>{
  const t=(r,p)=>({r,oldScore:42,confirmation:{minute:{score:p},m5:{score:p},confidence:{score:p}}});
  const scores=evaluateScores([t(null,.9),t(-1,.25),t(2,.75)],.5);
  assert.equal(scores.n,2);assert.equal(scores.old,.5);assert.equal(scores.confidence,1);
  assert.equal(scores.brier,.0625);assert.equal(scores.constant,.25);
});

const path=n=>new URL('../research/xau-independent/private/confirmation-5/'+n,import.meta.url);
const text=n=>readFileSync(path(n),'utf8');
const get=n=>JSON.parse(text(n));
const optional=n=>({skip:!existsSync(path(n))&&'Local training artifacts are absent'});

test('every original case, comparison and chart view works offline with a blind review mode',optional('entry-review.html'),()=>{
  const html=text('entry-review.html');
  assert(!/<script[^>]+src=|<link[^>]+href=/i.test(html));
  const nodes=Object.fromEntries([...html.matchAll(/\bid="([^"]+)"/g)].map(([,key])=>[key,{setAttribute(){},value:''}]));
  nodes.tape.textContent=html.split('id="tape">')[1].split('</script>')[0];
  nodes.group.value='early';
  const ctx=vm.createContext({document:{getElementById:id=>nodes[id]}});
  vm.runInContext(html.split('<script>')[1].split('</script>')[0],ctx);
  assert.equal((nodes.journal.innerHTML.match(/<tr>/g)||[]).length,22);
  assert.doesNotMatch(nodes.journal.innerHTML,/NaN|undefined|Infinity/);
  for(const [group,n] of [['early',32],['winner',12],['late',8],['mixed',52]]){
    nodes.group.value=group;nodes.group.onchange();
    assert.equal(vm.runInContext('rows.length',ctx),n);
    if(group==='mixed'){nodes.mask.checked=true;nodes.mask.onchange();}
    for(let i=0;i<n;i++){
      nodes.pick.value=String(i);nodes.pick.onchange();
      for(const key of ['origin','setup','trigger','exitBars']){
        if(nodes[key].disabled)continue;
        nodes[key].onclick();
        assert.match(nodes.chart.innerHTML,/<svg/);
        assert.doesNotMatch(nodes.chart.innerHTML+nodes.steps.innerHTML+nodes.numbers.innerHTML,/NaN|Infinity|undefined/);
      }
    }
  }
  assert(nodes.exitBars.disabled&&nodes.verdict.disabled&&nodes.group.disabled);
  assert.equal(nodes.outcome.textContent,'Outcome hidden');
  assert.doesNotMatch(nodes.pick.innerHTML,/Unresolved|[+-]\d+\.\d+R|[LWG]\d\d ·/);
  assert.doesNotMatch(nodes.steps.innerHTML,/target reached|stop reached|best full-minute|same fill/i);
  nodes.mask.checked=false;nodes.mask.onchange();
  nodes.group.value='early';nodes.verdict.value='same';nodes.verdict.onchange();
  assert.equal(vm.runInContext('rows.length',ctx),22);
});

test('frozen ledger signatures, trading limits and historical outcomes remain consistent',optional('results.json'),async()=>{
  const {signature}=await import('../research/xau-independent/confirmation/lock.mjs');
  const {second}=await import('../research/xau-independent/confirmation/reserve.mjs');
  const {finalLock}=await import('../research/xau-independent/confirmation/final-check.mjs');
  const {summary}=await import('../research/xau-coach/tape.mjs');
  const report=get('results.json');
  assert.deepEqual(report.hashes,[signature(),second(),finalLock()]);
  assert.equal(report.promoted,false);
  for(const trial of report.totals){
    const ledger=trial.years.flatMap(y=>get('run-'+trial.m+'-'+y+'.json').runs.find(r=>r.stress===trial.stress).ledger);
    const daily=new Map();
    for(const t of ledger){
      const day=Math.floor((t.entryTime+19800)/86400);
      daily.set(day,(daily.get(day)??0)+1);assert(daily.get(day)<=rules.daily);
      assert(t.risk<=rules.maxRisk+1e-8&&t.rr>=rules.minR-1e-9);
      assert(canEnter(t.entryTime)&&t.anchorTime+420<=t.entryTime&&t.signal.time+60===t.entryTime);
      assert(t.targetTime+300<=t.entryTime&&t.formed<=t.anchorTime);
      assert(t.side==='long'?t.signal.close>t.prior:t.signal.close<t.prior);
      if(trial.m==='scoped'){
        assert(!t.confirmation.minute.weakM5||t.confirmation.minute.reclaim);
        assert(t.confirmation.confidence.advisory);
      }
    }
    const metrics=summary(ledger);
    for(const [k,v] of Object.entries(metrics))assert.equal(trial[k],v);
  }
  assert.equal(report.scores[3].n,171);
  assert.equal(report.journals.at(-1).bad,0);
  const early=get('cases.json').cases.filter(t=>t.group==='early');
  assert.equal(early.length,32);assert(early.every(t=>t.best<1));
  assert.equal(early.filter(t=>t.current.exact).length,22);
  assert.equal(early.filter(t=>t.relief!=null).length,31);
});

test('iteration scorecard compares identical windows and recomputes each change',optional('progress.json'),async()=>{
  const {ticks,five,fresh}=get('progress.json');
  const {summary}=await import('../research/xau-coach/tape.mjs');
  const delta=(a,b)=>+(a-b).toFixed(2);
  for(const [i,row] of ticks.entries()){
    if(i)assert.equal(row.delta,delta(row.netR,ticks[i-1].netR));
    if(i>1)assert.equal(row.journalDelta,row.matches-ticks[i-1].matches);
  }
  for(const [i,row] of five.entries()){
    for(const [cost,metric] of [[0,'base'],[.1,'wide']]){
      const trades=row.annual.flatMap((_,index)=>{
        const key=row.mode+'-'+(2010+index)+'.json';
        const data=get((existsSync(path('backfill-'+key))?'backfill-':'run-')+key);
        return data.runs.find(t=>t.stress===cost).ledger;
      });
      assert.deepEqual(summary(trades),row[metric]);
      if(i)assert.equal(cost?row.adverseDelta:row.delta,delta(row[metric].netR,five[i-1][metric].netR));
    }
  }
  assert.deepEqual(fresh.map(t=>t.dates),['2013–14','2011–12','2010']);
  assert.deepEqual(fresh.map(t=>t.delta),[3.59,-10.38,.17]);
  assert.deepEqual(fresh.map(t=>t.adverseDelta),[6.12,-8.72,-1.17]);
});
