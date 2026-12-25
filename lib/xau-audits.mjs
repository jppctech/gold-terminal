// Human-reviewed expectations for existing chart excerpts. This file is
// only used to grade completed replays. No inference module imports it.
const checks = new Map([
  ['audit-1', ['avoid', 'Weak recovery from supply']],
  ['audit-2', ['avoid', 'The closer demand band at 4170.57–4171.90 reduced the original plan below 2R']],
  ['audit-3', ['avoid', 'The recovery failed on the executable bid']],
  ['audit-4', ['review', 'Valid sweep with a losing outcome']],
  ['audit-5', ['review', 'Valid retest with a losing outcome']],
  ['audit-6', ['avoid', 'Weak recovery against the approach']],
  ['audit-7', ['recognize', 'The fresh confirmation arrived on minute 11']]
]);

export function gradeAudit(row,model) {
  const annotation=checks.get(row.id);
  if(!annotation) return null;
  const [expected,reason]=annotation;
  const result=row[model];
  // Test only the setup at the annotated return. An unrelated later
  // position belongs to the detailed log, not this particular label.
  const atReturn=result.opportunity?.anchor===row.testBar.time;
  const filled=!!result.position && atReturn;
  const passed=expected==='review' ? null : expected==='avoid' ? !filled : !!result.matchedEntry;
  return {expected,reason,passed,filled};
}
