// The score ranks concurrent reactions. These are explicit cold-start preferences,
// not a fitted win probability. No function here has access to the trading rules.
const prior = Object.freeze({
  bias: -0.25, recovery: 0.5, wick: 0.36, reclaim: 0.28, departure: 0.32,
  sweep: 0.14, session: 0.16, activity: 0.08, expansion: 0.08,
  repeated: -0.12, reversal: -0.08, spread: -0.22, local: 0.36, weak: -0.36
});
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const round = value => Math.round(value * 1e6) / 1e6;

export function newModel() {
  return { version: 1, weights: { ...prior }, samples: 0, wins: 0, losses: 0 };
}

// Context updates even when the entry window is closed. Keep missing tick counts
// out of the activity estimate. Only previously observed data normalizes a test.
export function observeMarket(market, bar) {
  const alpha = 2 / 61;
  function update(key, value) {
    if (!Number.isFinite(value) || value <= 0) return;
    market[key] = market[key] ? market[key] + alpha * (value - market[key]) : value;
  }
  update('range', bar.high - bar.low);
  update('ticks', bar.tick_volume);
}

export function featuresFor(test, baseline) {
  const relative = (value, mean) => mean && value ? clamp(value / mean - 1, -1, 1) : 0;
  return {
    bias: 1, recovery: test.recovery, wick: test.wick, reclaim: Number(test.reclaimed),
    departure: Math.min(test.zone.departure / 4, 1), sweep: Number(test.swept),
    session: Number(Boolean(test.session)), activity: relative(test.bar.tick_volume, baseline.ticks * 5),
    expansion: relative(test.bar.high - test.bar.low, baseline.range * Math.sqrt(5)),
    repeated: Math.min(1, (test.zone.tests - 1) / 3), reversal: Number(test.reversal),
    local: 1 / (1 + (test.bar.time - test.zone.time) / 14400),
    weak: Number(!test.strong), spread: 0
  };
}

export function scoreFor(model, features) {
  const raw = Object.keys(prior).reduce((sum, k) => sum + features[k] * model.weights[k], 0);
  return 100 / (1 + Math.exp(-raw));
}

export function learnOutcome(model, trade) {
  if (!['win', 'loss'].includes(trade.result)) return 'No weight change. Outcome excluded.';
  const before = scoreFor(model, trade.features);
  const error = (trade.result === 'win' ? 1 : 0) - before / 100;
  const rate = 0.12 / Math.sqrt(1 + model.samples / 40);
  const changes = {};
  for (const key of Object.keys(prior)) {
    const old = model.weights[key];
    const step = rate * (error * trade.features[key] - 0.02 * (old - prior[key]));
    // Bound both the effect of an individual example and cumulative drift.
    const next = round(clamp(old + clamp(step, -0.06, 0.06), prior[key] - 0.8, prior[key] + 0.8));
    model.weights[key] = next;
    changes[key] = round(next - old);
  }
  model.samples++;
  if (trade.result === 'win') model.wins++;
  else model.losses++;
  const after = scoreFor(model, trade.features);
  trade.update = { sample: model.samples, changes, before, after };
  const strongest = Object.keys(changes).filter(k => k !== 'bias')
    .sort((a, b) => Math.abs(changes[b]) - Math.abs(changes[a]))[0];
  return `Sample ${model.samples} · ${strongest} ${changes[strongest] > 0 ? '+' : ''}${changes[strongest].toFixed(3)}. Same setup now scores ${after.toFixed(1)} vs ${before.toFixed(1)} at entry.`;
}
