import { zoneKeys, entryKeys } from './xau-coach.mjs';

// A scanner checkpoint contains only its current decision and online state.
// The offline export is immutable and shared, never copied to SQLite per tick.
const attached = new WeakMap();
export const coachFor = state => attached.get(state);
export function attachCoach(state, coach) {
  if (coach) attached.set(state, coach);
  return state;
}

const vector = (arr,n) => Array.isArray(arr) && arr.length===n && arr.every(Number.isFinite);
const dot = (a,b) => a.reduce((v,w,i)=>v+w*b[i],0);
function compile(head, keys, version) {
  const n=keys.length, m=head?.[version], k=m?.w?.length;
  if (JSON.stringify(head?.keys)!==JSON.stringify(keys) || !vector(head.mu,n) || !vector(head.sd,n) ||
      head.sd.some(v=>v<=0) || !k || k>64 || !m.w.every(w=>vector(w,n)) || !vector(m.b,k) ||
      !vector(m.out,k) || !Number.isFinite(m.bias) || !(head.cutoff>0 && head.cutoff<1)) {
    throw Error('Incompatible XAU scoring export');
  }
  const normalize = row=>row.map((v,i)=>Math.min(4,Math.max(-4,(v-head.mu[i])/head.sd[i])));
  function score(row) {
    if (!vector(row,n)) throw Error('Invalid '+version+' XAU chart input');
    const x=normalize(row);
    const h=m.w.map((w,i)=>Math.tanh(dot(w,x)+m.b[i]));
    return 1/(1+Math.exp(-dot(h,m.out)-m.bias));
  }
  return {score,normalize,cutoff:head.cutoff};
}

export function compileCoach(model,{version='coached',mode='shadow',library}={}) {
  if (model?.version!==1 || !/^[a-f0-9]{64}$/.test(model.digest) ||
      !['history','coached'].includes(version) || !['shadow','candidate'].includes(mode)) throw Error('Unknown XAU scoring model');
  const zone=compile(model.heads.zone,zoneKeys,version);
  const entry=compile(model.heads.entry,entryKeys,version);
  if (library && (library.digest!==model.digest || !Array.isArray(library.lessons) ||
      !library.lessons.every(item=>vector(item.x,zoneKeys.length) && typeof item.note==='string') ||
      !Array.isArray(library.examples) || !Number.isInteger(library.training?.zones))) {
    throw Error('Mismatched XAU journal library');
  }
  const cases=version==='coached' && library ? library.lessons.map(l=>({...l,x:zone.normalize(l.x)})):[];
  function similar(row) {
    let nearest, best=Infinity;
    const x=zone.normalize(row);
    for(const item of cases) {
      if(item.x[0]!==x[0]) continue;
      const dist=x.reduce((d,v,i)=>d+(v-item.x[i])**2,0);
      if(dist<best) { best=dist; nearest=item; }
    }
    if(nearest) return {id:nearest.id,note:nearest.note};
  }
  const study=library && version==='coached' ? {
    training:library.training,examples:library.examples,
    validation:['zone','entry'].map(k=>({
      name:k,loss:model.heads[k].validation,constant:model.heads[k].constant
    }))
  } : undefined;
  return {mode,version,id:model.digest.slice(0,12),zone,entry,similar,study};
}
