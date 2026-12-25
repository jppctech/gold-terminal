"""Read-only MT5 profiles. Use the native broker clock for session boundaries.
Keep quotes inside this worker, send only aggregated activity to the chart.
"""
from collections import OrderedDict
from datetime import datetime, timezone
import math
import time

import numpy as np

from mt5_bridge import mt5, to_broker_dt, to_utc_sec

DAY = 86400
BLOCK = 1800
MAX_EVENTS = 2400000
_cache = OrderedDict()
_repair_at = {}
_fields = np.dtype([('sec', 'i8'), ('bid', 'f8')])


def stamp(seconds):
    return datetime.fromtimestamp(int(seconds), timezone.utc)


def utc_array(seconds):
    # Convert a small set of bar times only, never iterate over individual ticks.
    return [to_utc_sec(int(v)) for v in seconds]


def read_day(feed, symbol, day, end):
    """Cache completed data by feed. Replace the open minute, including ties in time_msc."""
    key = (feed, day)
    hit = _cache.pop(key, None)
    if hit and hit[0] >= end:
        _cache[key] = hit
        return hit[1][:np.searchsorted(hit[1]['sec'], end)]
    since = max(day, (hit[0] // 60 - 1) * 60) if hit else day
    parts = [hit[1][:np.searchsorted(hit[1]['sec'], since)]] if hit else []
    # Bounded terminal requests and half-open slices prevent double counting at seams.
    while since < end:
        until = min(end, since + 4 * 3600)
        raw = mt5.copy_ticks_range(symbol, stamp(since), stamp(until), mt5.COPY_TICKS_ALL)
        if raw is None:
            # A broker may supply candles without a downloadable tick archive.
            # Discard this entire read so no raw counts enter the M1 estimate.
            return None
        take = ((raw['flags'] & mt5.TICK_FLAG_BID) != 0) & (raw['time'] >= since) & (raw['time'] < until)
        take &= (raw['bid'] > 0) & np.isfinite(raw['bid'])
        part = np.empty(int(take.sum()), dtype=_fields)
        part['sec'], part['bid'] = raw['time'][take], raw['bid'][take]
        parts.append(part)
        since = until
    data = np.concatenate(parts)
    if len(data) > MAX_EVENTS:
        raise ValueError('This feed is too dense. Select a shorter range.')
    if len(data) and not np.any(np.diff(data['sec']) < 0):
        _cache[key] = (end, data)
        while sum(len(v[1]) for v in _cache.values()) > MAX_EVENTS or len(_cache) > 12:
            _cache.popitem(last=False)
    elif len(data):
        raise ValueError('MT5 returned unordered ticks. Retry after history finishes loading.')
    return data


def row_width(info, request, low, high):
    tick = float(info.trade_tick_size or info.point or 10 ** -info.digits)
    desired = float(request or 0)
    if not desired:
        desired = 1 if info.name.upper().startswith('XAUUSD') else max(tick, (high-low)/60)
        unit = 10 ** math.floor(math.log10(desired))
        desired = next(x*unit for x in (1, 2, 5, 10) if x*unit >= desired)
    minimum = max(tick, (high-low)/300)
    return round(math.ceil(max(desired, minimum)/tick - 1e-8)*tick, info.digits)


def validate_minutes(data, rates, start, end):
    """Compare completed, fully requested minutes against broker M1."""
    begin, stop = (start+59)//60, end//60
    if stop <= begin:
        return 0, []
    subset = rates[(rates['time'] >= begin*60) & (rates['time'] < stop*60)]
    minute = data['sec']//60
    v = data[(minute >= begin) & (minute < stop)]
    ids, first, sizes = np.unique(v['sec']//60, return_index=True, return_counts=True)
    idx = np.searchsorted(ids, subset['time']//60)
    match = (idx < len(ids))
    if len(ids):
        clipped = np.minimum(idx, len(ids)-1)
        match &= ids[clipped] == subset['time']//60
        match &= sizes[clipped] == subset['tick_volume']
        p = v['bid']
        for key, values in [('open', p[first]), ('close', p[first+sizes-1]),
                            ('high', np.maximum.reduceat(p, first)), ('low', np.minimum.reduceat(p, first))]:
            match &= values[clipped] == subset[key]
    extra = np.setdiff1d(ids, subset['time']//60)
    gaps = np.union1d(subset['time'][~match], extra*60)
    return len(subset), gaps.tolist()


def aggregate(data, width, gaps=()):
    """Price rows use integer indices. Every signed change belongs to its destination."""
    p, seconds = data['bid'], data['sec']
    # The direction of the opening quote is unknown. Reset across broker days.
    signs = np.sign(np.diff(p, prepend=p[0])).astype('int64')
    signs[1:][np.diff(seconds//DAY) != 0] = 0
    for gap in gaps:
        j = np.searchsorted(seconds, gap+60)
        if j < len(signs):
            signs[j] = 0
    rows = np.floor(p/width + 1e-7).astype('int64')
    base = int(rows.min())
    span = int(rows.max())-base+1
    if span>512:
        raise ValueError('MT5 price range changed. Increase the price per row.')
    blocks, first, counts = np.unique(seconds//BLOCK, return_index=True, return_counts=True)
    ids = (seconds//BLOCK - blocks[0])*span + rows-base
    total = np.bincount(ids)
    net = np.bincount(ids, weights=signs).astype('int64')
    highs, lows = np.maximum.reduceat(p, first), np.minimum.reduceat(p, first)
    delta = np.add.reduceat(signs, first)
    bars = []
    for i, block in enumerate(blocks):
        offset = int(block-blocks[0])*span
        used = np.flatnonzero(total[offset:offset+span])
        cells = np.column_stack((base+used, total[offset+used], net[offset+used])).tolist()
        bars.append(dict(time=to_utc_sec(int(block)*BLOCK), open=float(p[first[i]]),
                         high=float(highs[i]), low=float(lows[i]), close=float(p[first[i]+counts[i]-1]),
                         delta=int(delta[i]), rows=cells))
    bins, indices = np.unique(seconds//30, return_index=True)
    return bars, list(zip(utc_array(bins*30), np.add.reduceat(signs, indices).tolist()))


def from_minutes(rates, width, real):
    """Explicit fallback. No inferred buy/sell, no invented volume or delta."""
    group = {}
    for m in rates:
        key = int(m['time'])//BLOCK*BLOCK
        bar = group.setdefault(key, dict(time=to_utc_sec(key), open=float(m['open']),
                               high=float(m['high']), low=float(m['low']), rows={}))
        bar['high'] = max(bar['high'], float(m['high']))
        bar['low'] = min(bar['low'], float(m['low']))
        bar['close'] = float(m['close'])
        a, b = [math.floor(float(m[k])/width+1e-7) for k in ('low', 'high')]
        weight = int(m['real_volume' if real else 'tick_volume'])/(b-a+1)
        for j in range(a, b+1):
            bar['rows'][j] = bar['rows'].get(j, 0)+weight
    for bar in group.values():
        bar['rows'] = [[j, volume, None] for j, volume in sorted(bar['rows'].items())]
    return list(group.values()), []


def capture(info, request):
    symbol, feed = info.name, request['feed']
    now = int(to_broker_dt(time.time()).timestamp())+1
    end = min(now, int(to_broker_dt(request['end']).timestamp()))
    mode = request['mode']
    daily = mt5.copy_rates_from(symbol, mt5.TIMEFRAME_D1, stamp(end-1), 4)
    if daily is None or not len(daily):
        raise ValueError('Waiting for MT5 daily history.')
    opens = [int(t) for t in daily['time'] if t < end]
    if mode == 'previous':
        if len(opens) < 2:
            raise ValueError('No previous MT5 session is available.')
        end = opens.pop()
    if not opens:
        raise ValueError('No broker session is available for this time.')
    anchor = opens[-1]
    prior = opens[-2] if len(opens)>1 and request['zones'] else None
    start = anchor if mode in ('session', 'previous') else int(to_broker_dt(request['start']).timestamp())
    if start >= end or end-start > 7*DAY+3600:
        raise ValueError('Choose a range of up to seven days.')
    end = min(end, anchor+DAY)
    if start >= end:
        raise ValueError('No session in this range.')
    # The prior session is an independent reference, even when the visible window overlaps it.
    periods = [(start, end)]
    if prior is not None:
        periods.append((prior, min(anchor, prior+DAY)))
    chunks = []
    for left, right in periods:
        minutes = mt5.copy_rates_range(symbol, mt5.TIMEFRAME_M1, stamp(left//60*60), stamp(right-1))
        if minutes is None or not len(minutes):
            if chunks:
                break
            raise ValueError('No MT5 minute history for this range. Try a recent session.')
        chunks.append((left, right, minutes))
    # A replay boundary can split an M1 bar. Never size rows from its future high or low.
    completed = [m[(m['time']>=a)&(m['time']+60<=b)] for a,b,m in chunks]
    bounds = [(float(m['low'].min()),float(m['high'].max())) for m in completed if len(m)]
    width = row_width(info, request['width'], min((v[0] for v in bounds),default=0),
                      max((v[1] for v in bounds),default=0))
    results = []
    for left, right, minutes in chunks:
        data = None
        checked = 0
        gaps = []
        if info.chart_mode == 0:
            parts = []
            for day in range(left//DAY*DAY, right, DAY):
                day_data = read_day(feed, symbol, day, min(right,day+DAY))
                if day_data is None:
                    parts.clear()
                    break
                part = day_data[np.searchsorted(day_data['sec'], left):]
                parts.append(part)
                if sum(map(len,parts)) > MAX_EVENTS:
                    raise ValueError('Too many updates. Shorten the profile range.')
            data = np.concatenate(parts) if parts else np.empty(0, dtype=_fields)
            checked, gaps = validate_minutes(data, minutes, left, min(right, now-1))
            if gaps:
                # Exclude unverified minutes and restart direction after each hole.
                # Never fabricate changes across gaps, or mix M1 weights into raw counts.
                data = data[~np.isin(data['sec']//60*60, gaps)]
                for day in range(left//DAY*DAY, right, DAY):
                    key = (feed,day)
                    if time.monotonic() >= _repair_at.get(key,0):
                        _cache.pop(key,None)
                        _repair_at[key] = time.monotonic()+60
                        if len(_repair_at)>64:
                            _repair_at.pop(next(iter(_repair_at)))
        if data is not None and len(data) and len(gaps) <= checked*.05:
            bars, delta = aggregate(data, width, gaps)
            basis = 'bid'
        else:
            # A partial minute from replay must never leak later activity.
            full = minutes[(minutes['time'] >= left) & (minutes['time']+60 <= right)]
            if not len(full):
                if results:
                    break
                raise ValueError('Waiting for complete MT5 minutes.')
            real = info.chart_mode == 1 and bool(np.all(full['real_volume'] > 0))
            bars, delta = from_minutes(full, width, real)
            basis = 'real-m1' if real else 'tick-m1'
        results.append(dict(start=to_utc_sec(left), end=to_utc_sec(right), basis=basis,
                            bars=bars, delta=delta, checked=checked, gaps=utc_array(gaps),
                            starts=utc_array(range(left//DAY*DAY, right, DAY))))
    result = results[0]
    result.update(width=width, digits=info.digits, session=to_utc_sec(anchor),
                  reference=results[1] if len(results)>1 else None)
    return result
