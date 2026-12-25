// Post-score audit. Labels are used here only to name the error after the choice.
import {choices,compile} from './choices.mjs';
import {get} from './io.mjs';
import {get as r8} from '../structure8/io.mjs';
import {get as r6} from '../competition/io.mjs';
import {freeze} from './freeze.mjs';
import {asTest} from '../structure8/structure.mjs';
import {same} from '../structure8/rank.mjs';
import {matches,overlap} from '../refinement/engine.mjs';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';

const report=get('review.json'),policy=get('policy.json'),fit=compile();
assert.equal(report.signature,freeze().signature);
assert.equal(policy.blend,0);
assert.equal(policy.index,policy.widthIndex);
const screens=r8('screens.json'),{rows}=r6('sets.json');
export const diagnoses=new Map();
const results=[['sample','id','custom','decision','outcome','diagnosis','candidate origins',
  'manual origin rank','widths at manual candle','best acceptable width rank','top width at manual candle',
  'top width overlap','retained width overlap','model picked correct width before margin','all matching widths beyond M5 close limit','top two candle score gap']];
for(const sample of ['later','byMonth']){
  const counts={},errors=[],widths=[];
  for(const r of report[sample].list){
    const {id,month,target,r8:prior,r9:current,why}=r;
    const history=rows.find(v=>v.id===id).h;
    const proposals=choices(screens[id],prior.z,history);
    const ranks=fit(proposals,sample==='later'?'forward':month,policy.index).sort((a,b)=>b.base-a.base);
    const gap=ranks.length>1?ranks[0].base-ranks[1].base:null;
    const i=ranks.findIndex(v=>same(v.options[0].z,target));
    const widthsHere=i>=0?ranks[i].options.sort((a,b)=>b.plain-a.plain):[];
    const best=widthsHere[0]?.z,j=widthsHere.findIndex(o=>matches(o.z,target));
    const outside=j>=0&&widthsHere.filter(o=>matches(o.z,target)).every(o=>asTest(ranks[i].hit,o.band??o.z).outside);
    const cause=current.match?'Matched':
      i<0?'Missing source':
      outside?'Closed beyond matching zone':
      !current.source?(i>0?'Wrong source ranking':'Source override withheld'):
      j<0?'Missing width':
      j>0?'Wrong width ranking':'Width override withheld';
    counts[cause]=(counts[cause]||0)+1;
    if(current.source&&!current.match)errors.push([id,cause,best?.variant]);
    if(i>=0)widths.push(j===0);
    diagnoses.set(sample+'-'+id,{cause,outside,gap,i:i+1,count:ranks.length,j:j+1,options:widthsHere.length,
      top:best?.variant,topOverlap:best?overlap(best,target):null});
    results.push([sample,id,r.custom,why,r.match,cause,ranks.length,i<0?'':i+1,widthsHere.length,
      j<0?'':j+1,best?.variant,best?overlap(best,target):'',current.source?current.iou:'',i>=0?j===0:'',j>=0?outside:'',gap]);
  }
  if(process.argv[1]?.endsWith('diagnose.mjs'))console.log(sample,counts,'width choice given correct origin',widths.filter(Boolean).length,'/',widths.length,errors);
}
const csv=results.map(row=>row.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\n')+'\n';
writeFileSync(new URL('diagnosis.csv',import.meta.url),csv);
