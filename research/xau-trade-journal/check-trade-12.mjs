// Run from the project root with node research/xau-trade-journal/check-trade-12.mjs.
import { DatabaseSync } from 'node:sqlite';
import { writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { markets, sessionWindow } from '../../lib/trading-sessions.mjs';
import { goldClockId, goldHistoryClock } from '../../lib/gold-history-clock.mjs';

const db = new DatabaseSync('data-mt5-utc120-local/market.sqlite', { readOnly: true });
const feed = db.prepare('SELECT feed FROM mt5_identity').get().feed;
assert.match(feed, /MetaQuotes-Demo\|XAUUSD\|bid/);
const clock = goldHistoryClock(goldClockId(feed));
const [tokyo,london,ny] = markets;
const day = 86400;
const date = Date.parse('2026-12-09T00:00Z')/1000;
const fmt = t => new Date(t*1000).toISOString().slice(0,10);
const ist = t => new Date((clock.toUtc(t)+19800)*1000).toISOString().slice(11,16);
const read = db.prepare('SELECT time,open,high,low,close,tick_volume,real_volume,spread FROM mt5_bars WHERE frame=? AND time>=? AND time<? ORDER BY time');
const save = (name, rows) => writeFileSync(new URL(name,import.meta.url), rows.map(row=>row.join(',')).join('\n')+'\n');
const avg = a => a.reduce((n,v)=>n+v,0)/a.length;
const median = a => { const x=a.slice().sort((a,b)=>a-b); return (x[Math.floor((x.length-1)/2)]+x[Math.floor(x.length/2)])/2; };
const at = (d,market) => sessionWindow(d,market.zone,market);
const sessions = [];
const first = db.prepare("SELECT min(time) first FROM mt5_bars WHERE frame='5m'").get().first;
// Freeze Tokyo only after it closes. Skip days with missing five-minute bars.
for (let d=Math.floor(first/day)*day;d<date;d+=day) {
  const weekday=new Date(d*1000).getUTCDay();
  if (!weekday || weekday===6) continue;
  const {start,end}=at(d,tokyo);
  const finish=at(d,london).end;
  const a=clock.toStored(start), n=(end-start)/300;
  const bars=read.all('5m',a,clock.toStored(finish));
  if(bars.length!==(finish-start)/300 || bars.some((b,i)=>b.time!==a+300*i))continue;
  const asia=bars.slice(0,n), later=bars.slice(n);
  const high=Math.max(...asia.map(b=>b.high)),low=Math.min(...asia.map(b=>b.low));
  const hi=later.findIndex(b=>b.high>high),lo=later.findIndex(b=>b.low<low);
  const pre=clock.toStored(at(d,ny).start);
  const hiNY=hi>=0 && later[hi].time<pre,loNY=lo>=0 && later[lo].time<pre;
  const rejectHi=hi>=0 && later.slice(hi,hi+2).some(b=>b.close<high);
  const rejectLo=lo>=0 && later.slice(lo,lo+2).some(b=>b.close>low);
  sessions.push({date:fmt(d),high,low,highCross:hi>=0,lowCross:lo>=0,either:hi>=0||lo>=0,
    highBeforeNY:hiNY,eitherBeforeNY:hiNY||loNY,highBack:rejectHi,eitherBack:rejectHi||rejectLo,
    ticks:avg(asia.slice(50,60).map(b=>b.tick_volume))});
}
const count=(s,k)=>s.filter(r=>r[k]).length;
for(const s of [sessions,sessions.filter(r=>r.date>='2026-01-01')]){
  console.log(s[0].date,s.at(-1).date,s.length,Object.fromEntries(Object.keys(s[0]).slice(3,-1).map(k=>[k,count(s,k)])));
}
save('12-london-history.csv',[Object.keys(sessions[0]),...sessions.map(r=>Object.values(r))]);
const mins=read.all('1m',clock.toStored(date),clock.toStored(date+19.5*3600));
const five=read.all('5m',clock.toStored(date),clock.toStored(date+19.5*3600));
assert.equal(mins.length,1170);
assert.equal(five.length*5,mins.length);
for (const [i,b] of five.entries()) {
  const g=mins.slice(5*i,5*i+5);
  assert.deepEqual([b.time,b.open,b.high,b.low,b.close],[g[0].time,g[0].open,Math.max(...g.map(r=>r.high)),Math.min(...g.map(r=>r.low)),g[4].close]);
}
const vol=(start,n=10)=>avg(five.slice(start,start+n).map(b=>b.tick_volume));
const prior=sessions.slice(-20).map(r=>r.ticks);
console.log('Tick averages',vol(40),vol(50),'20 preceding matching windows median',median(prior),'lower',prior.filter(v=>v<vol(50)).length,'real volume',Math.max(...five.map(b=>b.real_volume)));
save('12-tokyo-high.csv',[['date_IST','open_IST','frame','open_bid','high_bid','low_bid','close_bid','ticks','real_volume','spread_points'],
  ...Object.entries({'5m':five,'1m':mins}).flatMap(([frame,rows])=>rows.map(b=>[fmt(clock.toUtc(b.time)+19800),ist(b.time),frame,b.open,b.high,b.low,b.close,b.tick_volume,b.real_volume,b.spread]))]);

// Only compare minutes that started after the setup candle had fully closed.
const checks=[
  ['04 (first 5m touch)',16,'23:35','long'],['05 (first 5m touch)',16,'10:40','short'],
  ['06',15,'18:50','short'],['07',15,'05:05','long'],['08A',14,'12:35','short'],['08B',14,'18:25','short'],
  ['09 (conditional)',11,'19:55','short'],['10',10,'11:00','short'],['11',10,'13:45','long'],
  ['11 later',10,'20:50','long'],['12 line only',9,'15:30','short'],['12 after return',9,'15:40','short'],
  ['13 rejection',8,'19:05','long'],['13 (if 5m reclaim required)',8,'19:10','long'],
  ['13 image 2 (near test only)',4,'18:45','long']
];
const signals=[['example','date','direction','reference_1m_open_IST','minute_number','previous_extreme','trigger_close','signal_available_IST']];
for(const [name,d,time,side] of checks){
  const dayLabel='2026-12-'+String(d).padStart(2,'0');
  const start=clock.toStored(Date.parse(dayLabel+'T'+time+':00+05:30')/1000);
  const bars=read.all('1m',start,start+3600);
  const long=side==='long';
  const i=bars.findIndex((b,j)=>j>0&&(long ? b.close>b.open && b.close>bars[j-1].high : b.close<b.open && b.close<bars[j-1].low));
  assert(i>0 && bars[i].time===start+i*60);
  signals.push([name,dayLabel,side,time,i+1,long?bars[i-1].high:bars[i-1].low,bars[i].close,ist(bars[i].time+60)]);
}
console.log(signals.slice(1).map(r=>r.join(' ')).join('\n'));
save('confirmation-timing.csv',signals);
db.close();
