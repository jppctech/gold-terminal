// Human-readable exports use only the immutable results, never the live DB.
import { readFileSync,writeFileSync } from 'node:fs';
import { gradeAudit } from '../../lib/xau-audits.mjs';
import assert from 'node:assert/strict';
const file = f=>new URL(f,import.meta.url);
const load = f=>JSON.parse(readFileSync(file(f)));
const {modelId,reviews}=load('refit-replay.json');
const reserved=load('reserved-test.json');
assert.equal(modelId,reserved.id);
const ist=t=>t?new Date(Math.round(t*1000)+19800000).toISOString().slice(0,-1).replace('T',' '):null;
function csv(name,rows) {
  const quote=v=>{
    if(v==null) return '';
    if(typeof v==='number') return String(+v.toFixed(5));
    const text=String(v);
    return '"'+(/^[=+@-]/.test(text)?"'":'')+text.replaceAll('"','""')+'"';
  };
  const keys=Object.keys(rows[0]);
  const table=[keys,...rows.map(r=>keys.map(k=>r[k]))];
  writeFileSync(file(name),'\uFEFF'+table.map(r=>r.map(quote).join(',')).join('\r\n')+'\r\n');
}
csv('journal-review.csv',reviews.map(e=>{
  const m=e.specialist, u=e.ungated, a=gradeAudit(e,'specialist');
  return {example:e.id,primary:e.primary,kind:e.kind,side:e.side,source_IST:e.origin,reference_low:e.low,
    reference_high:e.high,test_IST:e.anchor,event:e.event,reference_signal_IST:ist(e.taught.clock),
    archived_price:e.taught.price,drawing_entry:e.entry,reference_stop:e.sl,stop_source:e.stopSource,
    reference_target:e.tp,reference_check:e.reference.reason,reference_risk_USD:e.reference.risk,
    reference_R:e.reference.rr,eligible_primary:!!(e.primary&&e.zoneLabel===1&&e.reference.eligible),
    baseline_band_match:e.baseline.pass,without_templates:e.blind.pass,stored_low:m.shape?.low,
    stored_high:m.shape?.high,source_overlap:m.iou,source_pass:m.pass,chosen_origin_IST:ist(m.opportunity?.zone.time),
    chosen_low:m.opportunity?.zone.low,chosen_high:m.opportunity?.zone.high,signal_IST:ist(m.confirmed),
    entry:m.position?.entry,stop:m.position?.sl,target:m.position?.tp,matched:m.matchedEntry,
    without_filter_match:u.matchedEntry,without_filter_entry:u.position?.entry,
    without_filter_stop:u.position?.sl,without_filter_target:u.position?.tp,decision:m.decision,
    execution:m.execution,original_result:e.taught.outcome,audit_expectation:a?.expected,audit_passed:a?.passed,
    lesson:e.lesson};
}));
csv('october-simulation.csv',reserved.ledger.filter(t=>t.lag===2000).map(t=>{
  const best=t.review?.match(/\+([0-9.]+)R/);
  return {variant:t.name,result:t.result,side:t.side,source_IST:ist(t.source),low:t.low,high:t.high,
    signal_IST:ist(t.confirmed),entry_IST:ist(t.entryTime),entry:t.entry,stop:t.sl,target:t.tp,
    planned_risk_USD:6*Math.abs(t.entry-t.sl),planned_R:Math.abs((t.tp-t.entry)/(t.entry-t.sl)),
    exit_IST:ist(t.exitTime),exit:t.exit,USD_before_fees:t.pnl,R:t.r,best_before_stop_R:best?Number(best[1]):null,
    score:t.score,reason:t.reason,review:t.review};
}));
