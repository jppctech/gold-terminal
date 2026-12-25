import { DatabaseSync } from 'node:sqlite';
import { readFileSync,writeFileSync } from 'node:fs';
import { clock } from '../xau-coach/tape.mjs';
export const file=name=>new URL(name,import.meta.url);
export const read=name=>JSON.parse(readFileSync(file(name)));
export const write=(name,value)=>writeFileSync(file(name),JSON.stringify(value,null,2)+'\n');
export const cases=read('../xau-g4/refit-replay.json').reviews;
const db=new DatabaseSync('data-mt5-utc120-local/market.sqlite',{readOnly:true});
const query=db.prepare('SELECT time,open,high,low,close,tick_volume FROM mt5_bars WHERE frame=? AND time BETWEEN ? AND ? ORDER BY time');
export const bars=(frame,start,end)=>query.all(frame,clock.toStored(start),clock.toStored(end)).map(b=>({...b,time:clock.toUtc(b.time)}));
const dateSet=e=>[...new Set([e.origin.slice(0,10),e.anchor.slice(0,10)])].sort();
const groupKeys=[...new Set(cases.map(e=>dateSet(e).join(',')))];
export const group=e=>groupKeys.indexOf(dateSet(e).join(','))+1;
// Remove both ends of each trade from every fit used to predict it.
// The six chart exercises and any shared dates are never training labels.
const charts=new Set(cases.filter(e=>e.kind==='chart test').flatMap(dateSet));
export const masks=['',...groupKeys].map((held,index)=>[true,...groupKeys.map(key=>
  key.split(',').every(day=>!charts.has(day)&&(!index||!held.split(',').includes(day))))]);
export const bandCase=e=>e.primary&&['chart test','drawing'].includes(e.kind);
export const eligible=e=>e.primary&&e.zoneLabel===1&&e.reference?.eligible;
