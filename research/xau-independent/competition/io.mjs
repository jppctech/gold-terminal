import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
export {digest} from '../confirmation/io.mjs';
export const file=n=>new URL('../private/competition-6/'+n,import.meta.url);
mkdirSync(file(''),{recursive:true});
export const get=n=>JSON.parse(readFileSync(file(n)));
export const save=(n,x,flag='w')=>writeFileSync(file(n),JSON.stringify(x)+'\n',{flag});
