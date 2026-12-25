export const base = Date.parse('2026-11-09T08:00:00+05:30') / 1000;
export const candle = (time, open, high, low, close) => ({ time, open, high, low, close, tick_volume: 50 });
export function fixture(short = false, start = base) {
  const bars = [];
  const structure = [
    [125,127,120,123], [123,128,121,126], [126,131,125,127], [127,128,115,116],
    [116,117,105,107], [107,108,100,102], [102,109,101,108], [108,124,107,123],
    [123,123,107,108], [108,109,104,105], [105,106,99,104]
  ];
  for (const [open, high, low, close] of structure) {
    const time = start + bars.length * 60;
    bars.push(candle(time, open, high, low, close));
    for (let i = 1; i <= 4; i++) bars.push(candle(time + 60 * i, close, close, close, close));
  }
  const time = start + 55 * 60;
  bars.push(candle(time, 104, 104.4, 103.7, 104.1), candle(time + 60, 104.1, 104.8, 104, 104.6));
  return short ? bars.map(b => candle(b.time, 300 - b.open, 300 - b.low, 300 - b.high, 300 - b.close)) : bars;
}
