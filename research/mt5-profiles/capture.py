"""Read-only XAUUSD study. Run alongside an already signed-in MT5 demo terminal.
Produces anonymous half-dollar by half-hour counts, no account identifiers or raw ticks.
"""
from argparse import ArgumentParser
from datetime import date, datetime, time, timedelta, timezone
import json
from pathlib import Path
import MetaTrader5 as mt5
import numpy as np

ROOT = Path(__file__).resolve().parent
SYMBOL = 'XAUUSD'


def count(mask):
    return int(np.count_nonzero(mask))


def session(day):
    # Work in the timestamp coordinates of the broker's native D1/M1 bars.
    # No workstation time conversion. Confirm the D1 alignment for every day.
    start = datetime.combine(day, time.min, tzinfo=timezone.utc)
    stop = start + timedelta(days=1)
    end = stop - timedelta(milliseconds=1)
    epoch = int(start.timestamp())
    daily = mt5.copy_rates_range(SYMBOL, mt5.TIMEFRAME_D1, start, end)
    if daily is None:
        raise RuntimeError(mt5.last_error())
    if not len(daily):
        return None
    if len(daily) != 1 or daily[0]['time'] != epoch:
        raise ValueError('Unexpected broker session boundary')
    minutes = mt5.copy_rates_range(SYMBOL, mt5.TIMEFRAME_M1, start, end)
    ticks = mt5.copy_ticks_range(SYMBOL, start, end, mt5.COPY_TICKS_ALL)
    trades = mt5.copy_ticks_range(SYMBOL, start, end, mt5.COPY_TICKS_TRADE)
    if any(x is None for x in (minutes, ticks, trades)) or not len(ticks) or not len(minutes):
        raise ValueError(f'{day} has incomplete tick or minute history. {mt5.last_error()}')
    flags = ticks['flags']
    mask = (flags & mt5.TICK_FLAG_BID) != 0
    t = ticks[mask]
    if len(t) == 0 or np.any(np.diff(t['time_msc']) < 0):
        raise ValueError('Missing or unordered bid updates')
    secs = t['time'].astype('int64') - epoch
    if secs[0] < 0 or secs[-1] >= 86400:
        raise ValueError('Out-of-session records')
    if not np.all(np.isfinite(t['bid']) & (t['bid'] > 0)):
        raise ValueError('Invalid bid prices')
    prices = np.rint(t['bid'] * 100).astype('int64')
    if not np.allclose(prices / 100, t['bid'], atol=1e-7, rtol=0):
        raise ValueError('Expected cent prices')
    minute_time, first, sizes = np.unique(secs // 60, return_index=True, return_counts=True)
    if not np.array_equal(epoch + minute_time * 60, minutes['time']):
        raise ValueError('Tick coverage differs from M1 times')
    ohlc = [prices[first], np.maximum.reduceat(prices, first), np.minimum.reduceat(prices, first),
            prices[first + sizes - 1]]
    mismatches = count(sizes != minutes['tick_volume'])
    price_misses = count(np.any(np.stack([a != np.rint(minutes[k] * 100)
        for a, k in zip(ohlc, ['open', 'high', 'low', 'close'])]), axis=0))
    stats = dict(date=str(day), all=len(ticks), bids=len(t), askOnly=count(
        (~mask) & ((flags & mt5.TICK_FLAG_ASK) != 0)), sameMs=len(t)-len(np.unique(t['time_msc'])),
        trades=len(trades), last=count(ticks['last'] > 0),
        size=count((ticks['volume_real'] > 0) | (ticks['volume'] > 0)),
        buy=count(flags & mt5.TICK_FLAG_BUY), sell=count(flags & mt5.TICK_FLAG_SELL),
        minutes=len(minutes), dailyTicks=int(daily[0]['tick_volume']),
        minuteTicks=int(minutes['tick_volume'].sum()), minuteReal=int(minutes['real_volume'].sum()),
        m1CountMismatch=mismatches, m1PriceMismatch=price_misses)
    # Each price change belongs to the destination price and time.
    # The first tick in a session is neutral. Include unchanged bids as activity only.
    direction = np.sign(np.diff(prices, prepend=prices[0]))
    stats.update(up=count(direction > 0), down=count(direction < 0), neutral=count(direction == 0))
    print(stats, flush=True)
    result = []
    block_ids = secs // 1800
    for i in np.unique(block_ids):
        part = block_ids == i
        p = prices[part]
        signs = direction[part]
        half = p // 50
        lo = half.min()
        hist = np.bincount(half - lo)
        delta = np.bincount(half - lo, weights=signs).astype(int)
        # Store only rows visited by at least one bid, for exact observed-price TPO.
        rows = [[int(lo + j), int(hist[j]), int(delta[j])] for j in np.flatnonzero(hist)]
        result.append(dict(block=int(i), o=int(p[0]), h=int(p.max()), l=int(p.min()),
                           c=int(p[-1]), n=len(p), delta=int(signs.sum()), rows=rows))
    stats['bars'] = result
    return stats


def main():
    cli = ArgumentParser()
    cli.add_argument('--end', required=True, type=date.fromisoformat, help='Last completed broker date (inclusive)')
    cli.add_argument('--days', type=int, default=5, choices=range(1, 11))
    args = cli.parse_args()
    if not mt5.initialize(timeout=10000):
        raise SystemExit(mt5.last_error())
    try:
        account = mt5.account_info()
        if not account or account.trade_mode != mt5.ACCOUNT_TRADE_MODE_DEMO:
            raise SystemExit('Run this study from an MT5 demo login')
        info = mt5.symbol_info(SYMBOL)
        if not info or not info.select or info.chart_mode != 0 or info.digits != 2:
            raise SystemExit('This study expects a selected two-decimal XAUUSD bid chart')
        current = mt5.symbol_info_tick(SYMBOL)
        if not current or args.end >= datetime.fromtimestamp(current.time, timezone.utc).date():
            raise SystemExit('Choose a completed broker day before the latest quote')
        days = []
        for back in range(args.days * 3 + 4):
            record = session(args.end - timedelta(days=back))
            if record:
                days.append(record)
            if len(days) == args.days:
                break
        if len(days) != args.days:
            raise RuntimeError('Insufficient session history')
        (ROOT / 'sessions.json').write_text(json.dumps(days[::-1], separators=(',', ':')), encoding='utf8')
    finally:
        mt5.shutdown()


if __name__ == '__main__':
    main()
