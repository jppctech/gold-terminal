"""Fetch broker candles into a local staging database before updating Tickspire."""
import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import sqlite3
import time

import MetaTrader5 as mt5
import numpy as np

FRAMES = {'1m': mt5.TIMEFRAME_M1, '5m': mt5.TIMEFRAME_M5, '15m': mt5.TIMEFRAME_M15,
          '1h': mt5.TIMEFRAME_H1, '4h': mt5.TIMEFRAME_H4, '1D': mt5.TIMEFRAME_D1}
PAGE_SIZE = 150_000
SCHEMA = '''CREATE TABLE mt5_bars (
    frame TEXT NOT NULL, time INTEGER NOT NULL, open REAL NOT NULL, high REAL NOT NULL,
    low REAL NOT NULL, close REAL NOT NULL, tick_volume INTEGER, spread INTEGER, real_volume REAL,
    PRIMARY KEY(frame,time)
) WITHOUT ROWID;
CREATE TABLE manifest (key TEXT PRIMARY KEY, value TEXT NOT NULL);'''


def broker_label(value):
    return datetime.fromtimestamp(value, timezone.utc).strftime('%Y-%m-%d %H:%M')


def read_identity(path):
    with sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True) as db:
        row = db.execute('SELECT feed FROM mt5_identity WHERE id=1').fetchone()
    if not row:
        raise ValueError('Tickspire has no stored MT5 feed identity.')
    broker, symbol, basis, clock = row[0].split('|')
    if symbol.upper() != 'XAUUSD' or not clock.startswith('offset='):
        raise ValueError('This import expects Tickspire’s existing XAUUSD feed with a fixed storage offset.')
    return row[0], broker, symbol, basis, int(clock.removeprefix('offset='))


def require_valid(rows, before):
    times = rows['time']
    if times[-1] > before or np.any(np.diff(times) <= 0):
        raise ValueError('MT5 returned duplicate, unordered, or out-of-range candles.')
    for field in ('open', 'high', 'low', 'close'):
        if not np.all(np.isfinite(rows[field])):
            raise ValueError('MT5 returned a non-finite price.')
    if np.any((rows['low'] <= 0) | (rows['low'] > np.minimum(rows['open'], rows['close'])) |
              (rows['high'] < np.maximum(rows['open'], rows['close']))):
        raise ValueError('MT5 returned invalid OHLC prices.')
    if np.any(rows['tick_volume'] < 0) or np.any(rows['spread'] < 0):
        raise ValueError('MT5 returned invalid tick counts or spreads.')


def download_frame(db, symbol, frame, offset, terminal_limit):
    tf = FRAMES[frame]
    first, last, count = db.execute(
        'SELECT min(time),max(time),count(*) FROM mt5_bars WHERE frame=?', (frame,)
    ).fetchone()
    if count:
        before, newest = first + offset - 1, last + offset
        print(f'{frame}: resuming after {count:,} staged candles', flush=True)
    else:
        latest = mt5.copy_rates_from_pos(symbol, tf, 0, 1)
        if latest is None or len(latest) != 1:
            raise RuntimeError(f'{frame} latest bar unavailable: {mt5.last_error()}')
        before = newest = int(latest[0]['time'])
    insert = 'INSERT INTO mt5_bars VALUES(?,?,?,?,?,?,?,?,?)'
    while count < terminal_limit:
        limit = min(PAGE_SIZE, terminal_limit - count)
        query = datetime.fromtimestamp(before, timezone.utc)
        for _ in range(3):
            rows = mt5.copy_rates_from(symbol, tf, query, limit)
            failure = mt5.last_error()
            if (rows is not None and len(rows)) or failure[0] == mt5.RES_E_NOT_FOUND:
                break
            time.sleep(0.35)
        if rows is None or not len(rows):
            if count and failure[0] in (mt5.RES_E_NOT_FOUND, mt5.RES_S_OK):
                break
            raise RuntimeError(f'{frame} history request failed: {failure}')
        # Some MT5 builds return the earliest available candle when asked for
        # a date before the start of the archive. Verify it is the one we saved.
        if count and len(rows) == 1 and rows[0]['time'] == before + 1:
            boundary = db.execute(
                'SELECT time,open,high,low,close,tick_volume,spread,real_volume FROM mt5_bars WHERE frame=? AND time=?',
                (frame, before + 1 - offset)
            ).fetchone()
            if boundary and (boundary[0] + offset, *boundary[1:]) == rows[0].tolist():
                break
        require_valid(rows, before)
        # The existing DB uses broker epoch minus its configured offset as a
        # stable key. The tester applies the broker's seasonal clock separately.
        with db:
            db.executemany(insert, (
                (frame, native - offset, open_, high, low, close, ticks, spread, real)
                for native, open_, high, low, close, ticks, spread, real in rows.tolist()
            ))
        count += len(rows)
        before = int(rows[0]['time']) - 1
        if count % (PAGE_SIZE * 5) == 0:
            print(f'{frame}: {count:,} staged, through {broker_label(before + 1)} broker time', flush=True)
    if not count:
        raise RuntimeError(f'{frame} returned no candles.')
    outcome = {'bars': count, 'firstBrokerTime': broker_label(before + 1), 'lastBrokerTime': broker_label(newest),
               'terminalCapReached': count >= terminal_limit}
    print(f'{frame} {outcome}', flush=True)
    return outcome


def download(source, stage, terminal, resume):
    identity, broker, symbol, basis, offset = read_identity(source)
    existing = stage.exists()
    if existing != resume:
        raise ValueError('Choose a new staging filename, or use --resume with an existing archive.')
    if not mt5.initialize(str(terminal), timeout=15000):
        raise RuntimeError(f'MT5 connection failed: {mt5.last_error()}')
    try:
        account, info, term = mt5.account_info(), mt5.symbol_info(symbol), mt5.terminal_info()
        if not account or not info or not term or not term.connected:
            raise RuntimeError('MT5 is not connected to a broker.')
        if account.server != broker or ('last' if info.chart_mode == 1 else 'bid') != basis:
            raise ValueError('The connected broker feed differs from the Tickspire database.')
        with sqlite3.connect(stage, timeout=20) as db:
            if not existing:
                db.executescript(SCHEMA)
                with db:
                    db.execute('INSERT INTO manifest VALUES(?,?)', ('feed', identity))
            manifest = dict(db.execute('SELECT key,value FROM manifest'))
            if manifest.get('feed') != identity:
                raise ValueError('This archive belongs to a different broker feed.')
            if manifest.get('verified') == '1':
                print(f'Staging database already verified: {stage}', flush=True)
                return
            for frame in FRAMES:
                if frame in manifest:
                    continue
                result = download_frame(db, symbol, frame, offset, term.maxbars)
                with db:
                    db.execute('INSERT INTO manifest VALUES(?,?)', (frame, json.dumps(result)))
            check = db.execute('PRAGMA quick_check').fetchone()[0]
            if check != 'ok':
                raise ValueError('Staging database failed SQLite quick_check.')
            with db:
                db.execute("INSERT INTO manifest VALUES('verified','1')")
        print(f'Verified staging database: {stage}', flush=True)
    finally:
        mt5.shutdown()


def merge(source, stage):
    identity, broker, symbol, _, _ = read_identity(source)
    with sqlite3.connect(source.resolve().as_uri() + '?mode=rw', uri=True, timeout=20) as db:
        db.execute('ATTACH DATABASE ? AS staged', (stage.resolve().as_uri() + '?mode=ro',))
        manifest = dict(db.execute('SELECT key,value FROM staged.manifest'))
        if manifest.get('verified') != '1' or manifest.get('feed') != identity or any(frame not in manifest for frame in FRAMES):
            raise ValueError('This archive is incomplete or belongs to a different broker feed.')
        db.execute('PRAGMA busy_timeout=20000')
        for frame in FRAMES:
            bounds = db.execute('SELECT min(time),max(time),count(*) FROM staged.mt5_bars WHERE frame=?', (frame,)).fetchone()
            if bounds[2] != json.loads(manifest[frame])['bars']:
                raise ValueError(f'Staging count mismatch for {frame}.')
            old_count = db.execute('SELECT count(*) FROM main.mt5_bars WHERE frame=?', (frame,)).fetchone()[0]
            # Bound write locks while the chart and feed remain open.
            low = bounds[0]
            while low <= bounds[1]:
                high = low + 90 * 86400
                with db:
                    db.execute('''
                        INSERT INTO main.mt5_bars SELECT * FROM staged.mt5_bars
                        WHERE frame=? AND time>=? AND time<? AND time<?
                        ON CONFLICT(frame,time) DO UPDATE SET open=excluded.open, high=excluded.high, low=excluded.low,
                            close=excluded.close, tick_volume=excluded.tick_volume, spread=excluded.spread,
                            real_volume=excluded.real_volume
                        WHERE mt5_bars.open IS NOT excluded.open OR mt5_bars.high IS NOT excluded.high OR
                              mt5_bars.low IS NOT excluded.low OR mt5_bars.close IS NOT excluded.close OR
                              mt5_bars.tick_volume IS NOT excluded.tick_volume OR mt5_bars.spread IS NOT excluded.spread OR
                              mt5_bars.real_volume IS NOT excluded.real_volume
                    ''', (frame, low, high, bounds[1]))
                low = high
            after = db.execute('SELECT count(*) FROM main.mt5_bars WHERE frame=?', (frame,)).fetchone()[0]
            print(f'{broker} {symbol} {frame}: {old_count:,} -> {after:,} candles', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=('download', 'merge'))
    parser.add_argument('--db', type=Path, required=True)
    parser.add_argument('--stage', type=Path, required=True)
    parser.add_argument('--terminal', type=Path, default=Path(r'C:\Program Files\MetaTrader 5\terminal64.exe'))
    parser.add_argument('--resume', action='store_true')
    args = parser.parse_args()
    if args.action == 'download':
        download(args.db, args.stage, args.terminal, args.resume)
    else:
        merge(args.db, args.stage)
