import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
export {digest} from '../competition/io.mjs';
export const file=n=>new URL('../private/structure-8/'+n,import.meta.url);
mkdirSync(file(''),{recursive:true});
export const get=n=>JSON.parse(readFileSync(file(n)));
export const save=(n,v,flag='w')=>writeFileSync(file(n),JSON.stringify(v)+'\n',{flag});
