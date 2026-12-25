import {catalog,feedbackStore,at} from './feedback.mjs';
import {readFileSync} from 'node:fs';
import {compareFeedback} from './compare-feedback.mjs';
const batch=catalog();
const reviews=feedbackStore(batch).all().records;
const rows=new Map(JSON.parse(readFileSync(at('editor-data.json'))).rows.map(r=>[r.key,r]));
const edits=reviews.map(r=>compareFeedback(rows.get(r.key),r));
if(process.argv.includes('--json')) console.log(JSON.stringify(edits,null,2));
else{
  const n=v=>edits.filter(x=>x.verdict===v).length;
  console.log({total:batch.rows.length,accepted:n('accept'),rejected:n('reject'),unsure:n('unsure'),
    pending:batch.rows.length-edits.length+n('pending'),changed:edits.filter(x=>x.changed).length,
    keptOriginalWithin90:edits.filter(x=>x.verdict==='accept'&&x.matches90).length,
    keptWithMajorCorrection:edits.filter(x=>x.verdict==='accept'&&!x.matches90).length});
  for(const e of edits)console.log(e.case,e.verdict,e.trade,e.zone.side,e.zone.low,e.zone.high,e.selectedShape,e.sameSource?'same source':'new source or side',e.overlapPct+'% overlap',e.notes);
}
