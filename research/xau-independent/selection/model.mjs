import {sourceFields} from './origins.mjs';
import {obstacleFields,resultFields} from './obstacle.mjs';
export function compile(raw,fold='all',validation='all'){
  const fields={source:sourceFields,obstacle:obstacleFields,result:resultFields};
  if(raw.version!==4||JSON.stringify(raw.fields)!==JSON.stringify(fields)||!/^[0-9a-f]{64}$/.test(raw.digest))
    throw Error('Invalid scanner model');
  const out={id:raw.digest.slice(0,10)+'-'+fold};
  for(const [head,cols] of Object.entries(fields)){
    const w=raw.folds[head==='source'?fold:validation]?.[head]?.slice();
    if(!w||w.length!==cols.length||!w.every(v=>Number.isFinite(v)&&Math.abs(v)<100))throw Error('Invalid '+head);
    out[head]=x=>{
      const v=x.reduce((s,n,i)=>s+n*w[i],0);
      if(!Number.isFinite(v)||x.length!==cols.length)throw Error('Invalid '+head+' inputs');
      return v;
    };
  }
  return Object.freeze(out);
}
