import assert from 'node:assert/strict';
// UTC epoch milliseconds, bid and ask are all float64. No spreads are
// inferred here. Use the last physical update when timestamps are tied.
export function playTicks(data,engine,configure,stress=0,lag=2000){
  const s=engine.createBotState();
  configure(s);
  const trades=[],stats={ticks:0,ties:0,gaps:0,minutes:0,orders:0};
  let bar,last=0,eligible=Infinity;
  const finish=t=>{if(t)trades.push(t)};
  const gap=t=>{
    if(s.pending||s.order||s.position)finish(engine.interruptBot(s,'Quote interruption',t));
    eligible=Infinity;
  };
  assert.equal(data.length%24,0);
  for(let j=0;j<data.length;j+=24){
    const ms=data.readDoubleLE(j),bid=data.readDoubleLE(j+8),ask=data.readDoubleLE(j+16)+stress;
    if(!Number.isSafeInteger(ms)||ms<last||!(bid>0&&ask>=bid&&Number.isFinite(ask)))throw Error('Invalid quote stream');
    stats.ticks++;
    const interrupted=ms-last>30000,time=Math.floor(ms/60000)*60;
    if(interrupted){gap(ms/1000);stats.gaps++}
    if(bar?.time!==time){
      if(bar){
        const live=!interrupted&&bar.time+60===time&&s.lastTime===bar.time-60&&s.fives.length>=5;
        engine.processMinute(s,bar,{live});
        stats.minutes++;
        if(s.order){eligible=Math.max(ms+1,s.order.confirmed*1000+lag);stats.orders++}
      }
      bar={time,open:bid,high:bid,low:bid,close:bid,tick_volume:0};
    }
    bar.high=Math.max(bid,bar.high);bar.low=Math.min(bid,bar.low);bar.close=bid;bar.tick_volume++;
    last=ms;
    if(j+24<data.length&&ms===data.readDoubleLE(j+24)){stats.ties++;continue}
    if(s.position||s.pending?.retry||s.order&&ms>=eligible)
      finish(engine.processQuote(s,{time:ms/1000,bid,ask}));
  }
  gap(last/1000);
  return {trades,stats};
}
export function bids(buf,spread){
  assert.equal(buf.length%40,0);
  const rows=[];
  for(let j=0;j<buf.length;j+=40){
    const [time,open,high,low,close]=Array.from({length:5},(_,i)=>buf.readDoubleLE(j+8*i));
    rows.push({time,ask:open+spread,askLow:low+spread,askHigh:high+spread,askClose:close+spread,
      close,bar:{time,open,high,low,close}});
  }
  return rows;
}
