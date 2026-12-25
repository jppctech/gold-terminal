import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {digest} from '../competition/io.mjs';
export {digest};
export const file=n=>new URL('../private/vision-7/'+n,import.meta.url);
mkdirSync(file(''),{recursive:true});
export const get=n=>JSON.parse(readFileSync(file(n)));
export const save=(n,v)=>writeFileSync(file(n),JSON.stringify(v)+'\n');
