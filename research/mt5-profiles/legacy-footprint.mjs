// Frozen copy of the pre-audit estimator for reproducible comparisons only.
/** Volume Footprint: distributes bar volume across price rows into estimated bid/ask buy-sell footprint cells. */
export function toVolumeFootprint(bars, rowsPerBar = 5) {
  return bars.map((b) => {
    const vol = b.tick_volume;
    const range = Math.max(1e-4, b.high - b.low);
    const bodyBias = Math.max(-0.85, Math.min(0.85, (b.close - b.open) / range));
    const step = range / rowsPerBar;
    const levels = [];
    let totalBuy = 0;
    let totalSell = 0;
    for (let r = 0; r < rowsPerBar; r++) {
      const priceMid = b.low + step * (r + 0.5);
      // Bell-curve weighting toward close/body center
      const distClose = Math.abs(priceMid - (b.open + b.close) / 2) / range;
      const weight = Math.max(0.12, 1 - distClose * 0.9);
      const cellVol = (vol / rowsPerBar) * weight;
      const posRatio = (r + 0.5) / rowsPerBar;
      const buyShare = Math.max(0.15, Math.min(0.85, 0.5 + bodyBias * 0.35 + (posRatio - 0.5) * 0.16));
      const buy = Math.round(cellVol * buyShare);
      const sell = Math.max(0, Math.round(cellVol * (1 - buyShare)));
      totalBuy += buy;
      totalSell += sell;
      levels.push({
        low: b.low + step * r,
        high: b.low + step * (r + 1),
        mid: priceMid,
        buy,
        sell,
        imbalance: buy > sell * 1.65 ? 'buy' : sell > buy * 1.65 ? 'sell' : null
      });
    }
    return {
      time: b.time,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: vol,
      delta: totalBuy - totalSell,
      levels
    };
  });
}
