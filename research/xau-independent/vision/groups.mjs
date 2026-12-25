import {get as r6} from '../competition/io.mjs';
import {get,file} from './io.mjs';
import {writeFileSync} from 'node:fs';
const {meta}=get('manifest.json');
const training=r6('sets.json').rows.filter(r=>r.month<'2026-01').sort((a,b)=>a.a-b.a).map(r=>r.g);
writeFileSync(file('groups.json'),JSON.stringify(meta.map(t=>t.role==='fit'?training.indexOf(t.g):-1)));
