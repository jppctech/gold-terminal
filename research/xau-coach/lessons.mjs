import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { epoch, stamp, clock } from './tape.mjs';
import { confirmsEntry, canEnter } from '../../lib/xau-zone-bot.mjs';
import { sourceShape, zoneVector } from '../../lib/xau-coach.mjs';

const journal = new URL('../xau-trade-journal/',import.meta.url);
const read = name => readFileSync(new URL(name,journal));
function csv(name) {
  const [header,...lines]=read(name+'.csv').toString().trim().split(/\r?\n/);
  return lines.map(line=>{
    const cells=line.split(',').map(v=>v.replace(/^"|"$/g,''));
    return Object.fromEntries(header.split(',').map((k,i)=>[k,cells[i]]));
  });
}
const cases=read('skills/xauusd-zone-replay/references/cases.md').toString().split(/\r?\n/);
const caseText=n=>cases.find(x=>x.startsWith('| '+String(n).padStart(2,'0')+' |')).split('|')[2].trim();
// Source anchors transcribed from the individual chart reviews. For marks
// originally drawn as a line, reconstruct the defended wick from the source.
const origins={
  4:['22:05',3613.58,3617.52],5:['09:55',3690.60,3694.04],6:['13:15'],7:['2026-12-14 22:45'],
  8:['10:45'],9:['19:05',3725.77,3732.83],10:['10:20'],11:['07:15',3753.96,3757.56],
  12:['10:00'],13:['06:25'],14:['09:20'],15:['00:50',3760.09,3762.45],16:['07:20'],
  17:['15:45'],18:['13:30'],19:['05:40',3637.32,3642.10],20:['11:30',3645.29,3651.98],
  21:['20:55',3637.03,3641.43],22:['07:40'],23:['21:45'],24:['17:10'],25:['04:55'],
  26:['08:10',3603.56,3607.06],27:['06:30',3551.07,3557.44]
};
// Support for an annotated band must exist in the actual source image.
// Check the purple pixels in a horizontal slice through that particular
// box. Exact prices come from the journal's scale reading, never the P&L.
const stripes={4:665,5:263,9:170,11:730,15:680,19:790,20:690,21:715,26:112,27:735,
  28:688,30:70,31:100,34:750,35:220,36:667};
const sources=readdirSync(journal).filter(f=>f.endsWith('.png'));
const sourceIndex={17:16,20:19,27:26,31:30,36:35,41:40};
async function picture(n,view) {
  const index=sourceIndex[n]??n;
  const name=view??(n>=37?'chart-test/'+(index===40?'40-41':index)+'-source.png':
    n===30?'30-lower-supply.png':sources.find(f=>parseInt(f)===index));
  const raw=read(name);
  const {width,height}=await sharp(raw).metadata();
  const y=view?undefined:stripes[n];
  let purple;
  if (y) {
    const row=await sharp(raw).extract({left:0,top:y,width,height:1}).removeAlpha().raw().toBuffer();
    purple=0;
    for(let i=0;i<row.length;i+=3) if(row[i]-row[i+1]>24 && row[i+2]-row[i+1]>40 && row[i+2]>row[i]) purple++;
    assert.ok(purple>120,'Recheck box '+n);
  }
  return {name,width,height,y,purple,sha256:createHash('sha256').update(raw).digest('hex')};
}

export async function lessons() {
  const db=new DatabaseSync('data-mt5-utc120-local/market.sqlite',{readOnly:true});
  assert.equal(db.prepare('SELECT feed FROM mt5_identity').get().feed,'MetaQuotes-Demo|XAUUSD|bid|offset=7200');
  const query=db.prepare('SELECT time,open,high,low,close,tick_volume FROM mt5_bars WHERE frame=? AND time BETWEEN ? AND ? ORDER BY time');
  const bars=(from,to,frame='5m')=>query.all(frame,clock.toStored(from),clock.toStored(to)).map(b=>({...b,time:clock.toUtc(b.time)}));
  const manifest=[], train=[], library=[];
  const images=await Promise.all(Array.from({length:42},(_,i)=>picture(i+1)));
  const secondM=await picture(8,'08b-m-pattern-retest.png');
  for(const n of [1,2,3]) manifest.push({id:String(n),image:images[n-1],lesson:caseText(n),use:'Context only. Different confirmation or no verified trigger.'});
  function add(id,side,anchor,origin,low,high,y,weight,signal,details={}) {
    const n=parseInt(id);
    const before=bars(origin-19*300,origin);
    const src=before.pop();
    assert.equal(src?.time,origin,id);
    assert.ok(origin<anchor);
    const long=side==='long';
    const z={side,time:origin,low:low??(long?src.low:Math.max(src.open,src.close)),
      high:high??(long?Math.min(src.open,src.close):src.high),sourceShape:sourceShape(side,src,before.slice(-17))};
    const hist=bars(anchor-19*300,anchor);
    const bar=hist.at(-1);
    assert.equal(bar?.time,anchor,id);
    const x=zoneVector(z,bar,hist);
    const hit=bar.low<=z.high && bar.high>=z.low;
    const event={id,side,origin:stamp(origin),low:z.low,high:z.high,anchor:stamp(anchor),hit,
      sweep:long?bar.low<z.low:bar.high>z.high,zoneLabel:y,weight,...details};
    if(n) Object.assign(event,{image:id==='08B'?secondM:images[n-1],lesson:caseText(n)});
    if(signal) {
      const rows=bars(anchor+300,anchor+300+60*(signal.minute-1),'1m');
      assert.equal(rows.length,signal.minute,id);
      assert.ok(rows.every((r,i)=>r.time===anchor+300+i*60),id+' has a missing fresh minute');
      const k=rows.findIndex((r,i)=>i>0 && confirmsEntry(side,rows[i-1],r));
      assert.equal(k+1,signal.minute,id);
      assert.equal(rows[k].close,signal.close,id);
      assert.equal(long?rows[k-1].high:rows[k-1].low,signal.prior,id);
      Object.assign(event,{minute:k+1,confirmed:stamp(rows[k].time+60),inHours:canEnter(rows[k].time+60)});
    }
    if (y===1 && !hit) {
      event.zoneLabel=null;
      event.use='Near miss under the reconstructed wick definition. Review only.';
    }
    if(event.zoneLabel!==null) train.push({x,y,weight});
    if(event.zoneLabel!==null || id.startsWith('audit-')) library.push({
      id, note:event.lesson, x:x.map(v=>+v.toFixed(4))
    });
    manifest.push(event);
  }
  const fromCsv=r=>({minute:+r.minute_number,prior:+r.previous_extreme,close:+(r.signal_close||r.trigger_close)});
  for(const r of csv('confirmation-timing')) {
    const n=parseInt(r.example);
    if(r.example.includes('image 2')) continue; // same event as 18
    const [tm,lo,hi]=origins[n];
    const origin=epoch(tm.includes(' ')?tm:r.date+' '+tm);
    const y=r.example==='12 line only'?0:(n===12 || r.example==='11 later')?null:1;
    add(r.example,r.direction,epoch(r.date+' '+r.reference_1m_open_IST)-300,origin,lo,hi,y,n===13?0.5:1,fromCsv(r));
  }
  for(const batch of ['14-27','28-36']) {
    const levels=csv(batch+'-levels');
    for(const r of csv(batch+'-replay')) {
      const n=+r.trade,l=levels.find(x=>x.trade===r.trade);
      const [t,lo,hi]=origins[n]??[l.source_bar_IST,+l.zone_low,+l.zone_high];
      const contrast=r.variant!=='primary';
      // Most secondary clocks are ambiguous, not failed patterns.
      const y=contrast?([15,22,23].includes(n)?0:null):1;
      // The 00:10 candle never reached the band. The 00:40 comparison
      // touched it and is a separate clock, not a negative observation.
      if(n===36 && !contrast) {
        add('36 near miss','long',epoch(l.day_IST+' '+l.drawing_open_IST),epoch(t),lo,hi,0,1,null,
          {use:'No entry clock. The drawn candle ended above the demand band.'});
        assert.equal(manifest.at(-1).hit,false);
      }
      add(r.trade+(contrast?' comparison':''),r.side==='buy'?'long':'short',epoch(r.setup_5m_open_IST),
        epoch(t.includes(' ')?t:l.day_IST+' '+t),lo,hi,y,1,fromCsv(r),{screen:r.screen,originalTarget:r.target});
    }
  }
  for(const r of csv('chart-test/levels')) {
    const n=36+parseInt(r.id);
    add(String(n)+(r.id==='02B'?' Monday':''),r.direction.toLowerCase(),epoch(r.date+' '+r.M5_open),epoch(r.origin),
      +r.zone_low,+r.zone_high,r.id==='02B'?null:1,1,{minute:+r.minute,prior:+r.prior_extreme,close:+r.M1_close},
      {screen:r.limits,nearerBelow2R:[39,41,42].includes(n),originalTarget:r.tp});
  }
  // Distinguish an incorrect read from a valid losing decision. The local
  // archive gives exact bid/ask and M1 sequence for all seven observations.
  const corrections=[
    'Only 23% recovery from the high. Wait for price to leave supply and make a fresh rejection.',
    'Demand at 4170.57–4171.90 was already confirmed at 08:35. The closer target offered only 1.67R. Skip.',
    'The minute reclaimed 4188.11 but the bid bounced back to 4188.18. Cancel before the fill.',
    'The strong sweep qualified. Earlier highs at 4126.25 and 4126.85 limited the bounce. Keep the loss in the sample.',
    'The return stayed below the Tokyo high of 4129.39. This was a valid retest. Record the loss separately from sweeps.',
    'A different supply band faced the same rising move. With only 41% recovery, a minute break was insufficient.',
    'Demand held after a sweep to 4124.29. Count fresh minutes after the 5m close. Minute 11 qualified and the stop cleared the sweep.'
  ];
  for(const r of csv('october-audit/trades')) {
    const i=+r.number;
    add('audit-'+i,r.side,epoch(r.anchorIST),epoch(r.originIST),+r.zoneLow,+r.zoneHigh,
      i===7?1:[1,6].includes(i)?0:null,1,fromCsv({...r,minute_number:r.minute,previous_extreme:r.prior,signal_close:r.signal}),
      {lesson:corrections[i-1],image:'october-audit/trade-0'+i+'.png',outcome:r.result,
        // Account for the whole visit. The first excursion can precede
        // the particular candle that supplied the reaction clock.
        visitSweep:r.sweep==='1',postBreak:r.reversal==='1',recovery:+r.recovery,
        quote:+r.entry,stop:+r.sl,target:+r.tp,prior:+r.prior,close:+r.signal});
  }
  assert.equal(manifest.find(x=>x.id==='36 comparison').hit,true);
  assert.equal(manifest.find(x=>x.id==='36 comparison').zoneLabel,null);
  db.close();
  return {manifest,train,library};
}
