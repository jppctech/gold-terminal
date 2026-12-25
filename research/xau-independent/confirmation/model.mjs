// Version 5 stays an opt-in research policy. The feature names in the
// export select a specific causal measurement at M5 close or next quote.
export function compile(raw){
  if(raw?.schema!==5||!/^[a-f0-9]{64}$/.test(raw.digest))throw Error('Invalid confirmation artifact');
  const out={id:raw.digest.slice(0,12)};
  for(const k of ['reaction','breakout','confidence']){
    const h=raw.heads[k],{names,mean,sd,beta,slope,offset,cut}=h;
    if(!names.length||new Set(names).size!==names.length||mean.length!==names.length||sd.length!==mean.length||
      beta.length!==mean.length+1||![...mean,...sd,...beta,slope,offset,cut].every(Number.isFinite)||
      sd.some(x=>x<=0)||slope<0||slope>1||cut<=0||cut>=1)throw Error('Invalid '+k+' model');
    function predict(five,one){
      const value=(key,i)=>{
        const x=k==='reaction'?five[key]:key.startsWith('M5.')?five[key.slice(3)]:
          key.startsWith('M1.')?one[key.slice(3)]:NaN;
        if(!Number.isFinite(x))throw Error('Missing feature '+key);
        const standardized=(Math.round(x*1000)/1000-mean[i])/sd[i];
        return Math.max(-4,Math.min(4,standardized))*beta[i+1];
      };
      const contributions=names.map(value);
      const logit=contributions.reduce((s,v)=>s+v,beta[0])*slope+offset;
      const score=1/(1+Math.exp(-logit));
      const weakest=contributions.indexOf(Math.min(...contributions));
      return {score,cut,pass:!slope||score>=cut-1e-10,weakest:slope&&contributions[weakest]<0?names[weakest]:null};
    }
    out[k]=predict;
  }
  return Object.freeze(out);
}
