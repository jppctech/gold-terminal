import {readFileSync} from 'node:fs';
import {compileIndependent} from '../../../lib/xau-independent.mjs';
import {get as r4} from '../selection/io.mjs';
import {compile as select} from '../selection/model.mjs';
import {fitted} from '../ranking/io.mjs';
import {compile as geometry} from '../ranking/rank.mjs';
import {scoped} from '../confirmation/scoped.mjs';
import {get as r5} from '../confirmation/io.mjs';
import {compile as confirm} from '../confirmation/model.mjs';
import {get as r6} from '../competition/io.mjs';
import {compile} from '../competition/local.mjs';
import {scanner} from '../competition/scanner.mjs';
import {digest} from './io.mjs';

const weights=JSON.parse(readFileSync(new URL('../weights.json',import.meta.url)));
const draw=geometry(fitted('gpu.json')),source=select(r4('gpu.json')),fit=confirm(r5('gpu.json'));
export const rank=fold=>compile(r6('gpu.json'),r6('manifest.json'),fold).rank;
const base=rank('all');
export const configure=s=>{s.frozen=structuredClone(s.model);};
export function bot(pick,fold=0){
  const rerank=Object.assign((pool,initial,h)=>{
    if(pool.length<2)return initial;
    const {order}=base(pool,initial,h);
    const winner=pick(pool,order,h);
    if(!order.includes(winner))throw Error("Unknown contact");
    return pool[winner];
  },{id:'visual-study'});
  return scoped(scanner(compileIndependent(weights,fold),draw,source,{rerank}),
    {...fit,id:fit.id+'-'+rerank.id});
}

// Price translation and scale independent. No dates, identities, outcomes,
// user boxes, or post-decision bars travel to the visual model.
export function screen(pool,order,h,offset=0){
  const last=h.at(-1),r=h.slice(-36).map(b=>b.high-b.low).sort((a,b)=>a-b);
  const scale=Math.max(.01,r[r.length>>1]),p=v=>Math.round((v-last.close)*100/scale);
  const options=order.slice(0,4);
  const prices=h.slice(-108).map(b=>[b.open,b.high,b.low,b.close].map(p));
  const keys=options.map(i=>{
    const z=pool[i].zone,age=h.findLastIndex(v=>v.time===z.time);
    if(z.time>=last.time || z.formed>last.time)throw Error('Future source');
    return [z.side==='long'?1:-1,age<0?999:h.length-age-1,p(z.low),p(z.high)];
  });
  const id=digest(JSON.stringify([prices,keys]));
  // Cyclic rotations prevent "always choose A" from learning the shortlist order.
  const shift=(parseInt(id.slice(0,6),16)+offset)%options.length;
  const roll=a=>[...a.slice(shift),...a.slice(0,shift)];
  return {id,indices:roll(options),input:[prices,roll(keys)]};
}
