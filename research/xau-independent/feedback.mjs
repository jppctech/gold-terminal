import { existsSync,readFileSync,writeFileSync,mkdirSync } from 'node:fs';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

export const at=name=>new URL(name,import.meta.url);
export const location=fileURLToPath(at('private/zone-feedback.jsonl'));
export function catalog(){
  const batch=JSON.parse(readFileSync(at('editor-index.json'),'utf8'));
  const updates=JSON.parse(readFileSync(at('editor-suggestions.json'),'utf8'));
  const data=JSON.parse(readFileSync(at('editor-data.json'),'utf8'));
  if(updates.batch!==batch.digest||data.digest!==batch.digest)throw Error('Suggestions belong to a different review batch.');
  const bars=new Map(data.rows.map(r=>[r.key,r.five]));
  for(const ref of batch.rows){
    ref.five=bars.get(ref.key);
    const suggestion=updates.rows[ref.key];
    if(suggestion.phase!=='held'){
      ref.reviewModel=updates.modelId;
      ref.suggested=suggestion.zone;
    }
  }
  return batch;
}
export const same=(a,b)=>['source','low','high','side'].every(k=>a[k]===b[k]);
export function sanitize(input,reference){
  const fail=msg=>{throw Object.assign(new Error(msg),{status:400});};
  if(!reference||!input||input.key!==reference.key) fail('Unknown case.');
  const {key,zone,verdict,trade,notes,revision}=input;
  if(!Number.isSafeInteger(revision)||revision<0)fail('Invalid revision.');
  if(!zone||!['short','long'].includes(zone.side)||!reference.origins.includes(zone.source))fail('Choose an earlier M5 candle.');
  const price=x=>Number.isFinite(x)&&x>0&&x<1e6&&Math.abs(Math.round(x*100)-x*100)<1e-7;
  if(!price(zone.low)||!price(zone.high)||zone.low>=zone.high)fail('Check both zone prices.');
  if(!['pending','accept','reject','unsure'].includes(verdict)||
      !['undecided','take','skip'].includes(trade))fail('Choose a valid review.');
  if(typeof notes!=='string'||notes.length>4000)fail('Notes can contain up to 4,000 characters.');
  const clean={key,revision,verdict,trade,notes,zone:{side:zone.side,source:zone.source,low:zone.low,high:zone.high}};
  if(input.pair!==undefined){
    const {time,mode}=input.pair??{};
    if(!['tips','pair'].includes(mode)||time===zone.source||!reference.origins.includes(time))fail('Choose a different earlier M5 candle.');
    const a=reference.five.find(b=>b[0]===zone.source),b=reference.five.find(b=>b[0]===time);
    const i=zone.side==='long'?3:2;
    const low=mode==='tips'?Math.min(a[i],b[i]):Math.min(a[3],b[3]);
    const high=mode==='tips'?Math.max(a[i],b[i]):Math.max(a[2],b[2]);
    if(zone.low!==low||zone.high!==high)fail('The zone does not match the two candles.');
    clean.pair={mode,time};
  }
  if(input.reviewModel!==undefined){
    if(!reference.reviewModel||input.reviewModel!==reference.reviewModel)fail('Review version changed. Export your draft and reload.');
    clean.reviewModel=reference.reviewModel;
    clean.suggested=reference.suggested;
    clean.changedSuggestion=!same(reference.suggested,clean.zone);
  }
  return clean;
}

// Record corrections separately from the immutable example set. Preserve every
// saved revision, including a decision changed back to pending.
export function feedbackStore(batch,path=location){
  const cases=new Map(batch.rows.map(r=>[r.key,r]));
  const records=new Map();
  if(existsSync(path)){
    for(const line of readFileSync(path,'utf8').split(/\r?\n/)){
      if(!line) continue;
      const entry=JSON.parse(line);
      const ref=cases.get(entry.key);
      if(entry.batch!==batch.digest||!ref||!same(ref.zone,entry.original))throw Error('Feedback belongs to a different batch.');
      sanitize(entry,ref);
      if(entry.revision!==(records.get(entry.key)?.revision??0)+1) throw Error('Unexpected feedback revision.');
      records.set(entry.key,entry);
    }
  }
  function save(input){
    const ref=cases.get(input?.key);
    const row=sanitize(input,ref);
    if((records.get(row.key)?.revision??0)!==row.revision)throw Object.assign(
      Error('A newer edit exists. Export your draft or reload before editing.'),{status:409});
    const entry={...row,revision:row.revision+1,original:ref.zone,changed:!same(ref.zone,row.zone),
      savedAt:new Date().toISOString(),batch:batch.digest};
    mkdirSync(dirname(path),{recursive:true});
    writeFileSync(path,JSON.stringify(entry)+'\n',{encoding:'utf8',flag:'a',flush:true});
    records.set(row.key,entry);
    return entry;
  }
  return {save,all:()=>({version:1,batch:batch.digest,records:[...records.values()]})};
}
