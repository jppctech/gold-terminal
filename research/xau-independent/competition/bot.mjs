import {compileIndependent} from '../../../lib/xau-independent.mjs';
import {get as r4} from '../selection/io.mjs';
import {compile as select} from '../selection/model.mjs';
import {fitted} from '../ranking/io.mjs';
import {compile as geometry} from '../ranking/rank.mjs';
import {original} from '../confirmation/base.mjs';
import {scoped} from '../confirmation/scoped.mjs';
import {study} from '../confirmation/policy.mjs';
import {get as r5} from '../confirmation/io.mjs';
import {compile as confirm} from '../confirmation/model.mjs';
import {readFileSync} from 'node:fs';
import {get} from './io.mjs';
import {compile} from './local.mjs';
import {scanner} from './scanner.mjs';

const weights=JSON.parse(readFileSync(new URL('../weights.json',import.meta.url)));
const draw=geometry(fitted('gpu.json')),source=select(r4('gpu.json')),fit=confirm(r5('gpu.json'));
const rerank=compile(get('gpu.json'),get('manifest.json'));
export function bot(mode,fold=0,watch,compete){
  if(mode==='R4')return study(original(fold),fit,'measure',watch);
  if(mode==='R5c')return scoped(original(fold),fit,watch);
  if(mode!=='R6')throw Error('Unknown policy');
  const select=Object.assign((pool,initial,h)=>{
    const winner=rerank(pool,initial,h);
    if(initial&&winner!==initial)compete?.(initial,winner);
    return winner;
  },{id:rerank.id});
  return scoped(scanner(compileIndependent(weights,fold),draw,source,{rerank:select}),
    {...fit,id:fit.id+'-'+rerank.id},watch);
}
