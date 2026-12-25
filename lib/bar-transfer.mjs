// Transfer independent data to/from workers instead of cloning 100,000 JS objects.
// Pine consumes the first eight fields. Chart history also retains broker metadata.
export function packBars(bars, withMetadata = false) {
  const stride = withMetadata ? 11 : 8;
  const values = new Float64Array(stride * bars.length);
  const sources = new Map();
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i], j = stride * i;
    values[j] = b.time;
    values[j + 1] = b.open;
    values[j + 2] = b.high;
    values[j + 3] = b.low;
    values[j + 4] = b.close;
    values[j + 5] = b.tick_volume ?? NaN;
    values[j + 6] = b.samples ?? NaN;
    values[j + 7] = b.time_close ?? NaN;
    if (withMetadata) {
      if (!sources.has(b.source)) sources.set(b.source, sources.size);
      values[j + 8] = sources.get(b.source);
      values[j + 9] = b.spread ?? NaN;
      values[j + 10] = b.real_volume ?? NaN;
    }
  }
  return { values, stride, sources: [...sources.keys()] };
}

const optional = (value) => Number.isNaN(value) ? undefined : value;

export function unpackBars({ values, stride, sources }, frame) {
  const bars = new Array(values.length / stride);
  for (let i = 0; i < bars.length; i++) {
    const j = stride * i;
    const b = {
      time: values[j], open: values[j + 1], high: values[j + 2], low: values[j + 3], close: values[j + 4],
      tick_volume: optional(values[j + 5]), samples: optional(values[j + 6]), time_close: optional(values[j + 7])
    };
    if (stride === 11) {
      b.source = sources[values[j + 8]];
      b.spread = optional(values[j + 9]);
      b.real_volume = optional(values[j + 10]);
      b.frame = frame;
    }
    bars[i] = b;
  }
  return bars;
}
