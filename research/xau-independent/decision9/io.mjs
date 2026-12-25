import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
export {digest} from '../competition/io.mjs';
export const file=n=>new URL('../private/decision-9/'+n,import.meta.url);
mkdirSync(file(''),{recursive:true});
export const get=n=>JSON.parse(readFileSync(file(n)));
export const save=(n,o,flag='w')=>writeFileSync(file(n),JSON.stringify(o)+'\n',{flag});
