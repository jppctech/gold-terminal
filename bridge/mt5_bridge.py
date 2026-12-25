"""Read-only MT5 desktop bridge. stdout is newline-delimited JSON; no trading calls."""
import os, sys, json, time, math, queue, threading
from datetime import datetime, timezone, timedelta, tzinfo
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
import MetaTrader5 as mt5


def _watch_desktop_server():
    # python.exe may be behind the venv launcher. Watch Node's process handle
    # directly so a crashed desktop also stops an idle or disconnected bridge.
    parent = os.environ.pop('TICKSPIRE_PARENT_PID', None)
    if os.name != 'nt' or not parent:
        return
    import ctypes
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.OpenProcess.restype = ctypes.c_void_p
    handle = kernel.OpenProcess(0x00100000, False, int(parent))  # SYNCHRONIZE
    if not handle:
        raise SystemExit(0)

    def wait_for_exit():
        kernel.WaitForSingleObject(ctypes.c_void_p(handle), 0xffffffff)
        kernel.CloseHandle(ctypes.c_void_p(handle))
        os._exit(0)

    threading.Thread(target=wait_for_exit, daemon=True).start()


_watch_desktop_server()


def _last_sunday(year, month):
    if month == 12:
        dt = datetime(year, 12, 31, tzinfo=timezone.utc)
    else:
        dt = datetime(year, month + 1, 1, tzinfo=timezone.utc) - timedelta(days=1)
    return dt - timedelta(days=(dt.weekday() + 1) % 7)


class _EETFallback(tzinfo):
    """Built-in EU/MetaQuotes broker DST fallback (UTC+2 winter, UTC+3 summer)."""
    def utcoffset(self, dt):
        return timedelta(hours=3 if self.dst(dt) else 2)

    def dst(self, dt):
        if dt is None:
            return timedelta(0)
        naive_utc = dt.replace(tzinfo=None)
        # Approximate EU transition: last Sunday March 01:00 UTC to last Sunday October 01:00 UTC.
        start = _last_sunday(dt.year, 3).replace(tzinfo=None, hour=1)
        end = _last_sunday(dt.year, 10).replace(tzinfo=None, hour=1)
        return timedelta(hours=1) if start <= naive_utc < end else timedelta(0)

    def tzname(self, dt):
        return 'EEST' if self.dst(dt) else 'EET'


def load_broker_tz(name):
    if not name:
        return None
    try:
        return ZoneInfo(name)
    except ZoneInfoNotFoundError:
        if name.upper() in ('EET', 'EEST', 'EUROPE/ATHENS', 'EUROPE/NICOSIA', 'EUROPE/BUCHAREST', 'EUROPE/HELSINKI'):
            return _EETFallback()
        raise RuntimeError(f"Unknown MT5_BROKER_TZ '{name}'; install tzdata in .venv or use MT5_TIME_OFFSET_MINUTES")

FRAMES = {
    '1m': 'M1', '5m': 'M5', '15m': 'M15', '30m': 'M30', '1h': 'H1', '4h': 'H4', '1D': 'D1',
    '2m': 'M2', '3m': 'M3', '10m': 'M10', '2h': 'H2', '3h': 'H3', '6h': 'H6', '8h': 'H8',
    '12h': 'H12', '1W': 'W1', '1M': 'MN1'
}
FRAME_SECONDS = {
    '1m': 60, '2m': 120, '3m': 180, '5m': 300, '10m': 600, '15m': 900, '30m': 1800,
    '1h': 3600, '2h': 7200, '3h': 10800, '4h': 14400, '6h': 21600, '8h': 28800,
    '12h': 43200, '1D': 86400, '1W': 604800, '1M': 2592000
}

OFFSET = int(os.environ.get('MT5_TIME_OFFSET_MINUTES', '0')) * 60
BROKER_TZ_NAME = os.environ.get('MT5_BROKER_TZ', '').strip()
BROKER_TZ = load_broker_tz(BROKER_TZ_NAME)
QUICK_BARS = max(100, min(5000, int(os.environ.get('MT5_QUICK_BARS', '2000'))))
BATCH_BARS = max(200, min(10000, int(os.environ.get('MT5_HISTORY_BARS', '5000'))))
MAX_HISTORY = max(0, int(os.environ.get('MT5_MAX_HISTORY_BARS', '250000')))
POLL = max(.05, min(2, float(os.environ.get('MT5_POLL_MS', '100')) / 1000))
TICK_HOURS = max(0, min(24, int(os.environ.get('MT5_TICK_HISTORY_HOURS', '2'))))
TICK_CATCHUP_HOURS = max(TICK_HOURS, min(720, int(os.environ.get('MT5_TICK_BACKFILL_HOURS', '168'))))


def emit(kind, **kw):
    print(json.dumps(dict(type=kind, **kw), allow_nan=False, separators=(',', ':')), flush=True)


def to_utc_sec(broker_sec):
    if BROKER_TZ is not None:
        return int(datetime.fromtimestamp(int(broker_sec), timezone.utc).replace(tzinfo=BROKER_TZ).astimezone(timezone.utc).timestamp())
    return int(broker_sec) - OFFSET


def to_utc_msc(broker_msc):
    if BROKER_TZ is not None:
        sec, ms = divmod(int(broker_msc), 1000)
        return to_utc_sec(sec) * 1000 + ms
    return int(broker_msc) - OFFSET * 1000


def to_broker_dt(utc_sec):
    if BROKER_TZ is not None:
        return datetime.fromtimestamp(int(utc_sec), timezone.utc).astimezone(BROKER_TZ).replace(tzinfo=timezone.utc)
    return datetime.fromtimestamp(int(utc_sec) + OFFSET, timezone.utc)


def start_command_reader():
    """Read newline-delimited JSON commands from stdin without blocking MT5 IPC."""
    q = queue.Queue()
    def reader():
        try:
            for line in sys.stdin:
                line = line.strip()
                if not line:
                    continue
                try:
                    q.put(json.loads(line))
                except Exception:
                    pass
        except Exception:
            pass
    t = threading.Thread(target=reader, daemon=True)
    t.start()
    return q


def select_symbol():
    configured = os.environ.get('MT5_SYMBOL', '').strip()
    if configured:
        candidates = [configured]
    else:
        symbols = mt5.symbols_get() or []
        candidates = [s.name for s in symbols if s.name.upper() in ('XAUUSD', 'GOLD') or s.name.upper().startswith('XAUUSD')]
        candidates.sort(key=lambda n: (n.upper() != 'XAUUSD', n.upper() != 'GOLD', len(n), n))
        # If ambiguous, prefer the canonical exact name, otherwise require configuration.
        if len(candidates) > 1 and candidates[0].upper() != 'XAUUSD':
            raise RuntimeError('Multiple gold symbols; set MT5_SYMBOL: ' + ', '.join(candidates[:20]))
    for name in candidates:
        if mt5.symbol_select(name, True):
            return name
    raise RuntimeError('No XAU/USD symbol found; set MT5_SYMBOL to the exact Market Watch name')


def format_rates(data):
    if data is None or not len(data):
        return []
    return [
        dict(
            time=to_utc_sec(r['time']),
            open=float(r['open']),
            high=float(r['high']),
            low=float(r['low']),
            close=float(r['close']),
            tick_volume=int(r['tick_volume']),
            spread=int(r['spread']),
            real_volume=float(r['real_volume'])
        )
        for r in data
        if float(r['low']) > 0
    ]


def rates(symbol, frame, count):
    data = mt5.copy_rates_from_pos(symbol, getattr(mt5, 'TIMEFRAME_' + FRAMES[frame]), 0, count)
    err = None if (data is not None and len(data)) else mt5.last_error()
    return format_rates(data), err


def rates_before(symbol, frame, before_utc, count):
    tf = getattr(mt5, 'TIMEFRAME_' + FRAMES[frame])
    step = FRAME_SECONDS.get(frame, 60)
    data = mt5.copy_rates_from(symbol, tf, to_broker_dt(before_utc), count)
    err = None if (data is not None and len(data)) else mt5.last_error()
    rows = [r for r in format_rates(data) if r['time'] < before_utc]
    # Fallback 1: step back by one bar in case before_utc lands exactly on a session/bar boundary.
    if not rows and before_utc > step:
        data2 = mt5.copy_rates_from(symbol, tf, to_broker_dt(before_utc - step), count)
        if data2 is not None and len(data2):
            rows = [r for r in format_rates(data2) if r['time'] < before_utc]
            if rows:
                err = None
    # Fallback 2: explicit range query stepping back across weekend/holiday closures.
    if not rows:
        lookback = max(count * step, 7 * 86400)
        start_utc = max(0, before_utc - lookback)
        data3 = mt5.copy_rates_range(symbol, tf, to_broker_dt(start_utc), to_broker_dt(max(0, before_utc - 1)))
        if data3 is not None and len(data3):
            rows = [r for r in format_rates(data3) if r['time'] < before_utc][-count:]
            if rows:
                err = None
    return rows, err


def tick_bars(symbol, start_utc, end_utc_exclusive, basis):
    data = mt5.copy_ticks_range(symbol, to_broker_dt(start_utc), to_broker_dt(end_utc_exclusive), mt5.COPY_TICKS_ALL)
    if data is None:
        return None, mt5.last_error()
    bars = {}
    start_msc = start_utc * 1000
    end_msc = end_utc_exclusive * 1000
    for r in data:
        # Native bid charts count bid events, including repeated prices. An
        # ask-only quote can carry the previous bid and must not add activity.
        if basis == 'bid' and not (int(r['flags']) & mt5.TICK_FLAG_BID):
            continue
        if basis == 'last' and not (int(r['flags']) & (mt5.TICK_FLAG_LAST | mt5.TICK_FLAG_VOLUME)):
            continue
        price = float(r[basis])
        t_msc = to_utc_msc(r['time_msc'])
        if not math.isfinite(price) or price <= 0 or t_msc < start_msc or t_msc >= end_msc:
            continue
        b = (t_msc // 1000) // 30 * 30
        if b not in bars:
            bars[b] = dict(time=b, open=price, high=price, low=price, close=price, tick_volume=0)
        v = bars[b]
        v['high'] = max(v['high'], price)
        v['low'] = min(v['low'], price)
        v['close'] = price
        v['tick_volume'] += 1
    return list(bars.values()), None


def is_transient_error(err):
    if not err or not isinstance(err, tuple):
        return False
    code = err[0]
    return code not in (mt5.RES_S_OK, 1)


def run(role, cmd_queue):
    path = os.environ.get('MT5_TERMINAL_PATH', '').strip()
    if not (mt5.initialize(path, timeout=15000) if path else mt5.initialize(timeout=15000)):
        raise RuntimeError('MT5 initialize: ' + str(mt5.last_error()))
    try:
        term = mt5.terminal_info()
        account = mt5.account_info()
        if not term or not term.connected or not account:
            raise RuntimeError('Log into a connected MT5 broker account')
        symbol = select_symbol()
        info = mt5.symbol_info(symbol)
        if not info:
            raise RuntimeError('Symbol info unavailable')
        basis = 'last' if info.chart_mode == 1 else 'bid'
        tz_part = f'|tz={BROKER_TZ_NAME}' if BROKER_TZ_NAME else f'|offset={OFFSET}'
        feed = f'{account.server}|{symbol}|{basis}{tz_part}'
        current_offset_min = int((datetime.now(BROKER_TZ).utcoffset().total_seconds() // 60)) if BROKER_TZ is not None else OFFSET // 60
        emit(
            'hello',
            feed=feed,
            symbol=symbol,
            broker=account.server,
            basis=basis,
            contractSize=float(info.trade_contract_size),
            point=float(info.point),
            tickSize=float(getattr(info, 'trade_tick_size', None) or info.point),
            profitCurrency=getattr(info, 'currency_profit', None),
            digits=int(info.digits),
            volumeMin=float(info.volume_min),
            volumeStep=float(info.volume_step),
            maxBars=int(term.maxbars),
            role=role,
            offsetMinutes=current_offset_min,
            tz=BROKER_TZ_NAME or None
        )

        last = None
        last_check = 0
        last_heartbeat = 0
        # Quick initial 600-bar pass across frames; coverage message adjusts catch-up & deep paging.
        jobs = [('quick', f, min(QUICK_BARS, BATCH_BARS)) for f in FRAMES]
        deep_queue = []
        retry = {}
        snapshots = {}
        due = {f: 0 for f in FRAMES}
        coverage = {}
        exhausted = set()
        tick_seed = None
        tick_retry = {}
        last_tickbars = 0
        coverage_seen = False
        started_at = time.monotonic()

        def apply_coverage(frames_cov):
            nonlocal tick_seed, coverage_seen
            coverage_seen = True
            now_sec = int(time.time())
            for item in frames_cov:
                f = item.get('frame')
                if f:
                    coverage[f] = item
            if '30s' in coverage and coverage['30s'].get('last'):
                last_30 = int(coverage['30s']['last'])
                tick_seed = max(0, last_30 - 300, now_sec // 30 * 30 - TICK_CATCHUP_HOURS * 3600)
            # Queue catch-up or deep backward paging after quick pass.
            new_jobs = []
            for f in FRAMES:
                cov = coverage.get(f)
                step = FRAME_SECONDS[f]
                if cov and cov.get('last'):
                    gap_bars = max(200, min(BATCH_BARS, (now_sec - int(cov['last'])) // step + 100))
                    new_jobs.append(('quick', f, gap_bars))
                else:
                    new_jobs.append(('quick', f, min(QUICK_BARS, BATCH_BARS)))
            # Replace pending initial quick jobs with coverage-aware sizes, keeping any priority on-demand jobs.
            jobs[:] = [j for j in jobs if j[0] in ('older', 'older_30s')] + new_jobs
            deep_queue[:] = []
            for f in FRAMES:
                cov = coverage.get(f)
                count = int(cov.get('n', 0)) if cov else 0
                if (MAX_HISTORY == 0 or count < MAX_HISTORY) and f not in exhausted:
                    cursor = int(cov['first']) if cov and cov.get('first') else now_sec + 60
                    deep_queue.append((f, cursor, count))

        while True:
            now = time.monotonic()
            if now - last_check >= 3:
                term = mt5.terminal_info()
                current_account = mt5.account_info()
                if not term or not term.connected or not current_account:
                    raise RuntimeError('MT5 disconnected')
                if current_account.server != account.server:
                    raise RuntimeError('Broker changed; reconnecting')
                last_check = now

            if role == 'live':
                tick = mt5.symbol_info_tick(symbol)
                if tick is not None:
                    key = (tick.time_msc, tick.bid, tick.ask, tick.last, tick.flags)
                    if key != last and getattr(tick, basis) > 0 and tick.bid > 0 and tick.ask >= tick.bid:
                        last = key
                        ts = to_utc_msc(tick.time_msc)
                        received = int(time.time() * 1000)
                        emit(
                            'quote',
                            quote=dict(
                                time=ts // 1000,
                                time_msc=ts,
                                price=float(getattr(tick, basis)),
                                bid=float(tick.bid),
                                ask=float(tick.ask),
                                spread=float(tick.ask - tick.bid),
                                receivedAt=received,
                                source='mt5',
                                raw=dict(
                                    symbol=symbol,
                                    broker=account.server,
                                    priceBasis=basis,
                                    bid=float(tick.bid),
                                    ask=float(tick.ask),
                                    spread=float(tick.ask - tick.bid),
                                    last=float(tick.last),
                                    rawTimeMsc=int(tick.time_msc),
                                    clockDeltaMs=ts - received
                                )
                            )
                        )
                if now - last_heartbeat >= 2:
                    emit('health', connected=True, role=role)
                    last_heartbeat = now
                time.sleep(POLL)
                continue

            # Process stdin commands on the history worker.
            while True:
                try:
                    cmd = cmd_queue.get_nowait()
                except queue.Empty:
                    break
                ctype = cmd.get('type')
                if ctype == 'coverage':
                    apply_coverage(cmd.get('frames') or [])
                elif ctype == 'backfill':
                    f = cmd.get('frame')
                    before = int(cmd.get('before') or 0)
                    cnt = max(200, min(BATCH_BARS, int(cmd.get('count') or 3000)))
                    if cmd.get('force') and f:
                        exhausted.discard(f)
                    if f == '30s' and before > 0 and '30s' not in exhausted:
                        jobs.insert(0, ('older_30s', before, cnt))
                    elif f in FRAMES and before > 0 and f not in exhausted:
                        jobs.insert(0, ('older', f, before, cnt))

            # If launched standalone without stdin coverage, fallback to standard deep queue after 0.5s.
            if not coverage_seen and now - started_at > 0.5:
                apply_coverage([])

            busy = bool(jobs or deep_queue or retry or tick_retry)
            if now - last_heartbeat >= 2:
                pending_frames = list(
                    dict.fromkeys(
                        [j[1] for j in jobs if len(j) > 1 and j[1] in FRAMES]
                        + [f for f, _, _ in deep_queue]
                        + [k[1] for k in retry]
                    )
                )
                emit('health', connected=True, role=role, loading=busy, pendingFrames=pending_frames)
                last_heartbeat = now

            # A sleeping retry must not block another frame's history or the forming candles.
            ready_key = next((k for k, v in retry.items() if now >= v[0]), None)
            if jobs:
                job = jobs.pop(0)
                kind = job[0]
                if kind == 'quick':
                    _, frame, count = job
                    emit('progress', role=role, frame=frame, count=count)
                    rows, err = rates(symbol, frame, count)
                    if rows:
                        emit('bars', frame=frame, rows=rows, bulk=len(rows) > 10)
                        cov = coverage.setdefault(frame, {'frame': frame, 'n': 0, 'first': rows[0]['time'], 'last': rows[-1]['time']})
                        cov['first'] = min(int(cov.get('first') or rows[0]['time']), rows[0]['time'])
                        cov['last'] = max(int(cov.get('last') or rows[-1]['time']), rows[-1]['time'])
                        cov['n'] = max(int(cov.get('n') or 0), len(rows))
                    if (not rows and retry.get(('quick', frame), (0, 0))[1] < 4) or (0 < len(rows) < count and retry.get(('quick', frame), (0, 0))[1] < 1 and is_transient_error(err)):
                        tries = retry.get(('quick', frame), (0, 0))[1] + 1
                        retry[('quick', frame)] = (time.monotonic() + 20 * tries, tries, count, len(rows))
                    due[frame] = time.monotonic() + 2
                elif kind == 'older':
                    _, frame, before_utc, count = job
                    if frame not in exhausted:
                        emit('progress', role=role, frame=frame, count=count)
                        rows, err = rates_before(symbol, frame, before_utc, count)
                        if rows:
                            emit('bars', frame=frame, rows=rows, bulk=True)
                            cov = coverage.setdefault(frame, {'frame': frame, 'n': 0, 'first': rows[0]['time'], 'last': rows[-1]['time']})
                            cov['first'] = min(int(cov.get('first') or rows[0]['time']), rows[0]['time'])
                            cov['n'] = int(cov.get('n') or 0) + len(rows)
                        elif retry.get(('older', frame, before_utc), (0, 0))[1] < 4:
                            # MT5 downloads older broker history asynchronously even when last_error() is (1, 'Success').
                            # Retry with short backoff so newly synced broker bars are picked up instead of locking exhausted.
                            tries = retry.get(('older', frame, before_utc), (0, 0))[1] + 1
                            delay = (3, 6, 10, 15)[min(tries - 1, 3)] if not is_transient_error(err) else 15 * tries
                            retry[('older', frame, before_utc)] = (time.monotonic() + delay, tries, count, 0)
                        else:
                            exhausted.add(frame)
                            emit('exhausted', frame=frame)
                elif kind == 'older_30s':
                    _, before_utc, _ = job
                    cursor_end = before_utc
                    found = False
                    # Step backward across up to 48 hours of potential weekend/session closures before giving up.
                    for step_idx in range(12):
                        start_w = max(0, cursor_end - 14400)
                        rows, err = tick_bars(symbol, start_w, cursor_end, basis)
                        if rows is None:
                            if is_transient_error(err):
                                tick_retry[(start_w, cursor_end)] = (time.monotonic() + 15, 1)
                            found = True
                            break
                        if rows:
                            emit('bars', frame='30s', rows=rows, bulk=True)
                            found = True
                            break
                        if start_w == 0:
                            break
                        cursor_end = start_w
                    if not found:
                        exhausted.add('30s')
                        emit('exhausted', frame='30s')
            elif ready_key:
                _, tries, count, prev_len = retry.pop(ready_key)
                if ready_key[0] == 'quick':
                    frame = ready_key[1]
                    rows, err = rates(symbol, frame, count)
                    if rows:
                        emit('bars', frame=frame, rows=rows, bulk=len(rows) > 10)
                    if not rows and tries < 4:
                        retry[ready_key] = (time.monotonic() + 30 * (tries + 1), tries + 1, count, len(rows))
                    elif 0 < len(rows) < count and len(rows) > prev_len and tries < 3:
                        retry[ready_key] = (time.monotonic() + 20, tries + 1, count, len(rows))
                elif ready_key[0] == 'older':
                    _, frame, before_utc = ready_key
                    rows, err = rates_before(symbol, frame, before_utc, count)
                    if rows:
                        emit('bars', frame=frame, rows=rows, bulk=True)
                        cov = coverage.setdefault(frame, {'frame': frame, 'n': 0, 'first': rows[0]['time'], 'last': rows[-1]['time']})
                        cov['first'] = min(int(cov.get('first') or rows[0]['time']), rows[0]['time'])
                        cov['n'] = int(cov.get('n') or 0) + len(rows)
                        # Resume deep queue if history continues further back.
                        oldest = rows[0]['time']
                        if oldest < before_utc and (MAX_HISTORY == 0 or cov['n'] < MAX_HISTORY):
                            deep_queue.append((frame, oldest, cov['n']))
                    elif tries < 4:
                        delay = (3, 6, 10, 15)[min(tries, 3)] if not is_transient_error(err) else 20 * (tries + 1)
                        retry[ready_key] = (time.monotonic() + delay, tries + 1, count, 0)
                    else:
                        exhausted.add(frame)
                        emit('exhausted', frame=frame)
            elif deep_queue:
                frame, cursor_utc, stored_n = deep_queue.pop(0)
                if frame not in exhausted and (MAX_HISTORY == 0 or stored_n < MAX_HISTORY):
                    step_count = BATCH_BARS if MAX_HISTORY == 0 else min(BATCH_BARS, max(1, MAX_HISTORY - stored_n))
                    emit('progress', role=role, frame=frame, count=step_count)
                    rows, err = rates_before(symbol, frame, cursor_utc, step_count)
                    if rows:
                        emit('bars', frame=frame, rows=rows, bulk=True)
                        oldest = rows[0]['time']
                        if oldest < cursor_utc:
                            new_total = stored_n + len(rows)
                            if MAX_HISTORY == 0 or new_total < MAX_HISTORY:
                                deep_queue.append((frame, oldest, new_total))
                        else:
                            exhausted.add(frame)
                            emit('exhausted', frame=frame)
                    elif retry.get(('older', frame, cursor_utc), (0, 0))[1] < 4:
                        tries = retry.get(('older', frame, cursor_utc), (0, 0))[1] + 1
                        delay = (3, 6, 10, 15)[min(tries - 1, 3)] if not is_transient_error(err) else 20 * tries
                        retry[('older', frame, cursor_utc)] = (time.monotonic() + delay, tries, step_count, 0)
                    else:
                        exhausted.add(frame)
                        emit('exhausted', frame=frame)
            # Keep refreshing the latest bars even when a long backfill is in progress.
            if not jobs:
                frame = min(due, key=due.get)
                if due[frame] <= now:
                    rows, _ = rates(symbol, frame, 5)
                    if rows and snapshots.get(frame) != rows:
                        snapshots[frame] = rows
                        emit('bars', frame=frame, rows=rows, bulk=False)
                    due[frame] = time.monotonic() + (2 if frame in ('1m', '5m', '15m') else 8)

                ready_tick = next((k for k, v in tick_retry.items() if now >= v[0]), None)
                if ready_tick:
                    _, tries = tick_retry.pop(ready_tick)
                    rows, err = tick_bars(symbol, ready_tick[0], ready_tick[1], basis)
                    if rows is None and tries < 3:
                        tick_retry[ready_tick] = (time.monotonic() + 15 * (tries + 1), tries + 1)
                    elif rows:
                        emit('bars', frame='30s', rows=rows, bulk=len(rows) > 10)
                elif now - last_tickbars >= 5:
                    tick = mt5.symbol_info_tick(symbol)
                    if tick is not None and tick.time:
                        end_sec = to_utc_sec(int(tick.time))
                        tail_start = end_sec // 30 * 30 - 90
                        if tick_seed is None:
                            tick_seed = max(0, end_sec // 30 * 30 - TICK_HOURS * 3600)
                        if (TICK_HOURS or TICK_CATCHUP_HOURS) and tick_seed < tail_start:
                            stop = min(tick_seed + 900, tail_start)
                            rows, err = tick_bars(symbol, tick_seed, stop, basis)
                            if rows is None:
                                tick_retry[(tick_seed, stop)] = (time.monotonic() + 15, 1)
                            elif rows:
                                emit('bars', frame='30s', rows=rows, bulk=True)
                            tick_seed = stop
                        else:
                            rows, _ = tick_bars(symbol, tail_start, end_sec + 1, basis)
                            if rows:
                                emit('bars', frame='30s', rows=rows, bulk=False)
                    last_tickbars = time.monotonic()

            time.sleep(.04 if (jobs or deep_queue) else .2)
    finally:
        mt5.shutdown()


if __name__ == '__main__':
    role = sys.argv[1] if len(sys.argv) > 1 else 'live'
    if role not in ('live', 'history'):
        raise SystemExit('Invalid role')
    cmd_q = start_command_reader() if role == 'history' else None
    while True:
        try:
            run(role, cmd_q)
        except KeyboardInterrupt:
            break
        except Exception as exc:
            emit('health', role=role, connected=False, error=str(exc))
            time.sleep(3)
