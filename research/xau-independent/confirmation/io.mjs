import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
export const file=n=>new URL('../private/confirmation-5/'+n,import.meta.url);
mkdirSync(file(''),{recursive:true});
export const get=n=>JSON.parse(readFileSync(file(n)));
export const save=(n,x,flag='w')=>writeFileSync(file(n),JSON.stringify(x)+'\n',{flag});
export const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export const directory=y=>y<=2014||y===2024?'confirmation-5':y<=2016||y>=2022?'selection-4':y===2020?'custom-2':'ranking-3';
export function records(year){
  assert([2013,2014,2015,2016,2017,2018,2019,2020,2022,2023,2024].includes(year));
  const folder=directory(year);
  const url=n=>new URL('../'+folder+'/'+n,file(''));
  const index=JSON.parse(readFileSync(url(year===2017?'extra.json':year>=2022?'dev.json':'archive.json')));
  const data=[];
  let last,flat=0,gaps=0,months=0;
  const lo=Date.UTC(year,0,1)/1000,hi=Date.UTC(year+1,0,1)/1000;
  for(const [name,sha,n] of index.files){
    if(!name.startsWith('paired-'+year+'-'))continue;
    const raw=readFileSync(url(name));assert.equal(digest(raw),sha);assert.equal(raw.length,n*72);
    const v=new Float64Array(raw.buffer,raw.byteOffset,n*9);
    months++;
    for(let i=0;i<v.length;i+=9){
      const time=v[i],open=v[i+1],high=v[i+2],low=v[i+3],close=v[i+4],ask=v[i+5],askHigh=v[i+6],askLow=v[i+7],askClose=v[i+8];
      assert(time>=lo&&time<hi&&time%60===0&&(!last||time>last.time));
      assert(low>0&&ask>=open&&askClose>=close&&askLow>=low&&askHigh>=high);
      if(high===low&&askHigh===askLow&&(!last||open===last.close&&ask===last.askClose)){flat++;continue;}
      if(last&&last.time+60!==time)gaps++;
      last={time,close,ask,askHigh,askLow,askClose,bar:{time,open,high,low,close}};
      data.push(last);
    }
  }
  assert.equal(months,12);
  return {data,coverage:{kept:data.length,flat,gaps}};
}
