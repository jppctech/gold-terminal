import {readFileSync,writeFileSync} from 'node:fs';
import {file} from './io.mjs';
const code=readFileSync(file('training.py'),'utf8');
const alt=readFileSync(new URL('portable.py',import.meta.url),'utf8')+'\n'+code.slice(code.indexOf('payload = ('));
if(!alt.includes('payload = ('))throw Error('Missing compressed training contrasts');
writeFileSync(file('portable-training.py'),alt);
