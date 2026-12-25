// Rows are integer cents, lower edge included, upper edge excluded.
export function area(rows, key) {
  const total = rows.reduce((sum,row) => sum + row[key], 0);
  const center = (rows.length - 1) / 2;
  let peak = 0;
  rows.forEach((r,i) => {
    const tie = r[key] === rows[peak][key] && Math.abs(i-center) < Math.abs(peak-center);
    if (r[key] > rows[peak][key] || tie) peak = i;
  });
  let bottom = peak, top = peak, n = rows[peak][key];
  while (n < total * 0.70 && (bottom > 0 || top < rows.length - 1)) {
    const lower = rows[bottom-1]?.[key] ?? -1, upper = rows[top+1]?.[key] ?? -1;
    if (lower > upper || (lower === upper && peak-bottom <= top-peak)) n += rows[--bottom][key];
    else n += rows[++top][key];
  }
  return {peak, bottom, top, low: rows[bottom].low, high: rows[top].high, share:n/total};
}

export function profile(day, step) {
  if (![50,100,200].includes(step)) throw Error('Row width must be 50, 100 or 200 cents');
  const base = Math.floor(Math.min(...day.bars.map(b=>b.l))/step)*step;
  const end = Math.floor(Math.max(...day.bars.map(b=>b.h))/step)*step;
  const rows = Array.from({length:(end-base)/step+1}, (_,i)=>({
    low:base+i*step, high:base+(i+1)*step, ticks:0, tpo:0, delta:0, blocks:[]
  }));
  day.bars.forEach((b,k)=>{
    for (const [half,n,d] of b.rows) {
      const r=rows[Math.floor((half*50-base)/step)];
      r.ticks+=n;
      r.delta+=d;
      if (r.blocks.at(-1)!==k) {
        r.blocks.push(k);
        r.tpo++;
      }
    }
  });
  return {rows, volume:area(rows,'ticks'), time:area(rows,'tpo')};
}

// Retrospective examples only. Levels come from the PREVIOUS completed session.
export function reactions(day, previous) {
  if (!previous) return [];
  const {low,high}=previous.volume;
  const events=[];
  day.bars.forEach((b,i)=>{
    if (b.o<low || b.o>=high || b.c<low || b.c>=high) return;
    const next=day.bars[i+1];
    if (b.l<low) events.push({i,side:'lower',level:low,follow:next ? next.c>b.h : null});
    if (b.h>=high) events.push({i,side:'upper',level:high,follow:next ? next.c<b.l : null});
  });
  return events;
}
