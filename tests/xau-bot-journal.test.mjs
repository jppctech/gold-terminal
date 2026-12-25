import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { confirmsEntry } from '../lib/xau-zone-bot.mjs';

const journal = new URL('../research/xau-trade-journal/', import.meta.url);
const utc = local => Date.parse(local.replace(' ', 'T') + ':00+05:30') / 1000;
function records(path) {
  const [header, ...lines] = readFileSync(new URL(path, journal), 'utf8').trim().split(/\r?\n/);
  const keys = header.split(',');
  return lines.map(line => {
    const cells = line.split(',');
    return Object.fromEntries(keys.map((key, i) => [key, cells[i]]));
  });
}

for (const batch of ['14-27', '28-36']) {
  test('M1 timing matches both recorded reaction choices in ' + batch, () => {
    const minutes = new Map(records(batch + '-bars.csv').filter(b => b.frame === '1m').map(b => {
      const time = utc(b.open_IST);
      return [time, { time, open: +b.open_bid, high: +b.high_bid, low: +b.low_bid, close: +b.close_bid }];
    }));
    const replay = records(batch + '-replay.csv');
    assert.equal(replay.length, batch === '14-27' ? 28 : 18);
    for (const example of replay) {
      const side = example.side === 'buy' ? 'long' : 'short';
      const start = utc(example.setup_5m_open_IST) + 300;
      assert.equal(utc(example.reference_1m_open_IST), start);
      let previous = minutes.get(start);
      assert.ok(previous);
      for (let n = 2; n <= +example.minute_number; n++) {
        const bar = minutes.get(start + (n - 1) * 60);
        const id = example.trade + ' ' + example.variant + ' minute ' + n;
        assert.ok(bar, id);
        const confirmed = confirmsEntry(side, previous, bar);
        assert.equal(confirmed, n === +example.minute_number, id);
        if (confirmed) {
          assert.equal(bar.time + 60, utc(example.signal_available_IST), id);
          assert.equal(bar.close, +example.signal_close, id);
          assert.equal(side === 'long' ? previous.high : previous.low, +example.previous_extreme, id);
        }
        previous = bar;
      }
    }
  });
}
