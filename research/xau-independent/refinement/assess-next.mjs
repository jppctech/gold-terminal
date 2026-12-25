// Read-only assessment of later feedback against the precomputed proposals.
// Never call training here. Reviewers see the suggestions, so this measures
// editing burden rather than a blind test of market performance.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {at,catalog,feedbackStore,same} from '../feedback.mjs';
import {matches,overlap} from './engine.mjs';
import assert from 'node:assert/strict';

export function assess(batch,records,updates){
  assert.equal(batch.digest,updates.batch);
  const byKey=new Map(records.map(r=>[r.key,r]));
  const groups={priority:[],other:[],journal:[]};
  for(const ref of batch.rows){
    const m=updates.rows[ref.key];
    if(m.phase==='held')continue;
    const saved=byKey.get(ref.key);
    const cohort=m.phase==='journal'?'journal':m.priority?'priority':'other';
    const row={key:ref.key,verdict:saved?.verdict??'pending'};
    groups[cohort].push(row);
    if(row.verdict==='pending')continue;
    if(saved.reviewModel!==updates.modelId||!same(saved.suggested??{},m.zone)){
      row.verdict='differentVersion';
      continue;
    }
    row.trade=saved.trade;
    if(row.verdict!=='accept')continue;
    const actual=saved.zone;
    row.match=matches(m.zone,actual);
    row.original=matches(ref.zone,actual);
    row.any=row.match||matches(m.custom.zone,actual)||matches(m.other,actual);
    row.priceOverlap=+overlap(m.zone,actual).toFixed(4);
    row.changedSource=actual.source!==m.zone.source;
    row.pair=saved.pair?.mode;
  }
  const summary={};
  for(const [group,list] of Object.entries(groups)){
    const count=fn=>list.filter(fn).length;
    const n=count(r=>r.verdict==='accept');
    summary[group]={total:list.length,pending:count(r=>r.verdict==='pending'),accepted:n,
      rejected:count(r=>r.verdict==='reject'),unsure:count(r=>r.verdict==='unsure'),
      otherVersion:count(r=>r.verdict==='differentVersion'),
      original:n?count(r=>r.original):null,revised:n?count(r=>r.match):null,
      withOptions:n?count(r=>r.any):null,paired:count(r=>r.pair)};
  }
  return {modelId:updates.modelId,summary,groups};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const batch=catalog(),updates=JSON.parse(readFileSync(at('editor-suggestions.json')));
  const out=assess(batch,feedbackStore(batch).all().records,updates);
  if(process.argv.includes('--json'))console.log(JSON.stringify(out,null,2));
  else console.table(out.summary);
}
