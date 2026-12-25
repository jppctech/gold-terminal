import {test} from 'node:test';
import {existsSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {summary} from '../../xau-coach/tape.mjs';
import {freeze,modes} from './freeze.mjs';
import {get,file,digest} from './io.mjs';

const saved={skip:!existsSync(file('ticks.json'))};
test('Replay summaries, clocks, daily limits and paired inputs reconcile',saved,()=>{
  const f=freeze();
  let rows=0,runs=0;
  for(const feed of ['primary','regression','early','ticks']){
    const data=get(feed+'.json');
    assert.equal(data.signature,f.signature);
    const recorded=feed!=='early';
    const costs=['early','ticks'].includes(feed)?f.stress:[0];
    assert.deepEqual(data.runs.map(r=>[r.mode,r.stress]),costs.flatMap(s=>modes.map(m=>[m,s])));
    for(const r of data.runs){
      assert.deepEqual(r.parts.map(p=>p.id),data.groups);
      const counts=new Map();
      const trades=r.parts.flatMap(p=>p.ledger);
      assert.deepEqual(summary(trades),r.metrics);
      for(const part of r.parts){
        assert.deepEqual(summary(part.ledger),part.metrics);
        if(feed==='ticks')assert.equal(part.stats.ticks,get('archive.json').months.find(v=>v.key===part.id).n);
      }
      if(['guard','R9'].includes(r.mode))assert.equal(r.repeat,0);
      for(const t of trades){
        const seconds=(t.entryTime+19800)%86400,day=Math.floor((t.entryTime+19800)/86400);
        assert(seconds>=6*3600&&seconds<23.5*3600);
        counts.set(day,(counts.get(day)??0)+1);
        assert(counts.get(day)<=4);
        assert(t.risk>0&&t.risk<=50+1e-8&&t.rr>=2-1e-9);
        assert(t.source<t.formed&&t.formed<=t.anchorTime&&t.anchorTime+420<=t.confirmed);
        assert.equal(t.signal.time+60,t.confirmed);
        assert(recorded?t.entryTime>=t.confirmed+f.lag/1000:t.entryTime===t.confirmed);
        assert.equal(Number.isFinite(t.r),t.result!=='unverified');
      }
      rows+=trades.length;
      runs++;
    }
  }
  const lines=n=>readFileSync(new URL(n,import.meta.url),'utf8').trimEnd().split('\n').length-1;
  assert.equal(lines('metrics.csv'),runs);assert.equal(lines('trades.csv'),rows);
  assert.equal(lines('zone-attribution.csv'),153);assert.equal(lines('diagnosis.csv'),153);
});
test('Both scored market sources match their pre-score seals',saved,()=>{
  const f=freeze();
  for(const key of ['ticks','early']){
    const {archive,signature}=get(key+'-seal.json');
    assert.equal(signature,f.signature);
    for(const s of archive.months??[{...archive,key:'early'}]){
      const raw=readFileSync(file(s.key+'.bin'));
      assert.equal(raw.length,s.n*(key==='early'?40:24));
      assert.equal(digest(raw),s.sha);
    }
  }
});
