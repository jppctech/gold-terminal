// Setup selection and fill probability answer different questions.
// Everything here is measurable at the close of the candidate M5 test.
export const styleKeys=['width','age','depth','outside','recovery','wick','body','move','efficiency',
  'sourceRange','sourceBody','sourceWick','departure','prominence','cluster','session','tests','sweep','reversal','pause'];
export function styleRow(t,x) {
  const z=t.zone;
  return [x[1],x[2],x[3],x[4],x[5],x[6],x[7],x[10],x[11],x[14],x[16],x[17],Math.log1p(z.departure),
    z.prominence??.5,z.cluster??1,Number(!!t.session),Math.log1p(z.tests),Number(t.swept),Number(t.reversal),Number(z.origin==='pause')];
}
export function compileStyle(model) {
  const ok=a=>Array.isArray(a)&&a.length===styleKeys.length&&a.every(v=>Number.isFinite(v)&&Math.abs(v)<100);
  if(!model || !ok(model.w)||!ok(model.sd)||!model.sd.every(v=>v>0)||!ok(model.mu)||
      JSON.stringify(model.keys)!==JSON.stringify(styleKeys)) throw Error('Invalid setup model');
  const score=x=>{
    if(!ok(x)) throw Error('Invalid setup input');
    return x.reduce((s,a,i)=>s+model.w[i]*Math.min(3,Math.max(-3,(a-model.mu[i])/model.sd[i])),0);
  };
  if(!Array.isArray(model.probes)||model.probes.length<3||!model.probes.every(([x,y])=>Math.abs(score(x)-y)<1e-5))
    throw Error('Setup model parity failure');
  return score;
}
