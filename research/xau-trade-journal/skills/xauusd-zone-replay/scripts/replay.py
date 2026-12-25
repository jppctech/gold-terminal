"""Check a chosen XAUUSD M5 reaction against consecutive bid M1 bars. Read-only."""

import argparse
import csv
import json
import sqlite3
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

IST = timezone(timedelta(hours=5, minutes=30))


def stamp(s):
    d = datetime.fromisoformat(s)
    if d.tzinfo is not None or d.second or d.microsecond or len(s) != 16:
        raise ValueError("Use YYYY-MM-DD HH:MM in IST")
    return int(d.replace(tzinfo=IST).timestamp())


def when(t):
    return datetime.fromtimestamp(int(t), IST).strftime("%Y-%m-%d %H:%M")


def millis(t):
    return (
        datetime.fromtimestamp(int(t) // 1000, IST).strftime("%Y-%m-%d %H:%M:%S")
        + f".{int(t) % 1000:03}"
    )


def cents(p):
    v = Decimal(str(p)) * 100
    if not v.is_finite() or v <= 0 or v != int(v):
        raise ValueError(f"Expected positive price to cents, got {p}")
    return int(v)


def fmt(c):
    return f"{c / 100:.2f}"


def bars(rows):
    data = {}
    for t, *prices in rows:
        o, h, l, c = map(cents, prices)
        if t in data or t % 60 or not (l <= min(o, c) <= max(o, c) <= h):
            raise ValueError("Duplicate, misaligned or malformed minute at " + when(t))
        data[t] = o, h, l, c
    return data


def csv_rows(file, start, end, source=None):
    with Path(file).open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            if row.get("frame", "1m") != "1m":
                continue
            t = row.get("open_IST") or row.get("time_open_IST") or row["time_IST"]
            if len(t) == 5:
                t = row["date_IST"] + " " + t
            t = stamp(t)
            if not (
                start <= t < end or (source is not None and source <= t < source + 300)
            ):
                continue
            yield (
                t,
                *(row[k + "_bid"] for k in ("open", "high", "low", "close")),
            )


def local_bars(root, start, end):
    path = Path(root).resolve() / "data-mt5-utc120-local/market.sqlite"
    db = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)
    try:
        feed = db.execute("SELECT feed FROM mt5_identity").fetchone()[0]
        if not feed.startswith("MetaQuotes-Demo|XAUUSD|bid|offset=7200"):
            raise ValueError("Verify feed, symbol and clock before using this archive")
        return bars(
            db.execute(
                "SELECT time,open,high,low,close FROM mt5_bars "
                "WHERE frame='1m' AND time>=? AND time<? ORDER BY time",
                (start, end),
            )
        )
    finally:
        db.close()


def five(one, t):
    if t % 300:
        raise ValueError("M5 start must be aligned to a five-minute boundary")
    a = [one[t + 60 * i] for i in range(5)]
    return a[0][0], max(b[1] for b in a), min(b[2] for b in a), a[4][3]


def wick(candle, side):
    o, h, l, c = candle
    return (l, min(o, c)) if side == 1 else (max(o, c), h)


def trigger(one, setup, side, cutoff):
    """cutoff is the last known close time. A gap ends this sequence."""
    if setup % 300 or cutoff % 60 or side not in (-1, 1):
        raise ValueError("Invalid side or clock")
    start = setup + 300
    prior = None
    for i, t in enumerate(range(start, cutoff, 60), 1):
        if t not in one:
            return {"status": "gap", "missing": when(t)}
        bar = one[t]
        o, _, _, c = bar
        if prior is not None:
            boundary = prior[1 if side == 1 else 2]
            if side * (c - o) > 0 and side * (c - boundary) > 0:
                return {
                    "status": "signal",
                    "minute": i,
                    "previous": fmt(boundary),
                    "close": fmt(c),
                    "confirmed": when(t + 60),
                }
        prior = bar
    return {"status": "wait", "completed_fresh_minutes": max(0, (cutoff - start) // 60)}


def screen(side, entry, stop, tp, cap=5000, taken=None):
    """Integer cents. Journal mapping of 0.01 lots to $1 per $1 price move."""
    risk, reward = side * (entry - stop), side * (tp - entry)
    if side not in (-1, 1) or min(risk, reward, entry, stop, tp, cap) <= 0:
        raise ValueError("Check direction, first quote, SL and TP order")
    sizes = [fmt(n) for n in range(6, 11) if n * risk <= cap]
    reasons = []
    if not sizes:
        reasons.append("risk")
    if reward < 2 * risk:
        reasons.append("reward")
    if taken is not None and taken >= 4:
        reasons.append("daily limit")
    return {
        "risk_USD_006": fmt(6 * risk),
        "risk_USD_010": fmt(10 * risk),
        "reward_R": f"{reward / risk:.2f}",
        "lots_by_risk_only": sizes,
        "risk_cap_USD": fmt(cap),
        "fits_45_risk": risk * 6 <= 4500,
        "daily_count": taken,
        "screen": "+".join(reasons) or "fits",
    }


def archive(root, start, end):
    """Load UTC+2 broker days only. Caller selects it explicitly after verifying offset."""
    import numpy as np

    shift = 7200
    day = (start + shift) // 86400 * 86400 - shift
    files = Path(root) / "research/xau-retest/cache/quotes"
    while day <= end:
        name = files / (when(day)[:10] + ".npy")
        if not name.exists():
            yield None
            return
        rows = np.load(name, mmap_mode="r", allow_pickle=False)
        first = rows["ms"].searchsorted((start - day) * 1000)
        last = rows["ms"].searchsorted((end - day) * 1000, side="right")
        chunk = rows[first:last]
        if len(chunk):
            ms = chunk["ms"].astype(np.int64) + day * 1000
            if (
                ms[0] < start * 1000
                or ms[-1] > end * 1000
                or np.any(np.diff(ms) < 0)
                or np.any(chunk["ask"] < chunk["bid"])
            ):
                raise ValueError("Invalid quote data")
            yield ms, chunk
        day += 86400


def replay_quotes(root, signal, cutoff, side, stop, tp, cap=5000, taken=None):
    import numpy as np

    incoming, outgoing = ("ask", "bid") if side == 1 else ("bid", "ask")
    result = {"entry_side": incoming, "exit_side": outgoing, "gaps": []}
    prev = None
    for batch in archive(root, signal, cutoff):
        if batch is None:
            result["archive_incomplete"] = True
            break
        times, q = batch
        if prev is None:
            if times[0] - signal * 1000 >= 60000:
                result["delayed_quote"] = millis(times[0])
                break
            entry = int(q[incoming][0])
            result.update(entry=fmt(entry), quote_time=millis(times[0]))
            if min(side * (entry - stop), side * (tp - entry)) <= 0:
                return {**result, "screen": "skip, quote outside plan"}
            result.update(screen(side, entry, stop, tp, cap, taken))
            prev = signal * 1000
        path = q[outgoing].astype(np.int64)
        hits = np.flatnonzero((side * (path - stop) <= 0) | (side * (path - tp) >= 0))
        size = int(hits[0]) + 1 if len(hits) else len(q)
        checks = np.r_[prev, times[:size]]
        for j in np.flatnonzero(np.diff(checks) > 60000):
            result["gaps"].append([millis(checks[j]), millis(checks[j + 1])])
        if len(hits):
            k = size - 1
            return {
                **result,
                "first_observed": "TP" if side * (int(path[k]) - tp) >= 0 else "SL",
                "exit_time": millis(times[k]),
                "exit_quote": fmt(int(path[k])),
            }
        prev = times[-1]
    result["first_observed"] = (
        "unresolved" if "entry" in result else "no verified entry quote"
    )
    return result


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--setup", type=stamp, required=True, help="Reaction open YYYY-MM-DD HH:MM IST"
    )
    parser.add_argument(
        "--until", type=stamp, required=True, help="Last available instant in IST"
    )
    parser.add_argument("--side", choices=["long", "short"], required=True)
    parser.add_argument("--root", type=Path, default=Path.cwd())
    parser.add_argument(
        "--csv", type=Path, help="Alternative M1 bid data for a timing check"
    )
    zone = parser.add_mutually_exclusive_group()
    zone.add_argument("--zone", nargs=2, type=cents, metavar=("LOW", "HIGH"))
    zone.add_argument(
        "--line", type=cents, help="Single reference level for an M5 test"
    )
    zone.add_argument(
        "--source", type=stamp, help="Earlier M5 open for a single-wick zone"
    )
    parser.add_argument("--stop", type=cents)
    parser.add_argument(
        "--sweep", type=cents, help="Additional known extreme for an earlier overshoot"
    )
    parser.add_argument("--target", type=cents)
    parser.add_argument(
        "--cap", type=cents, default=5000, help="Dollar limit, default 50"
    )
    parser.add_argument("--taken", type=int, help="Earlier trades on this trading day")
    parser.add_argument(
        "--utc120", action="store_true", help="Use verified local UTC+2 tick files"
    )
    a = parser.parse_args(argv)
    side = 1 if a.side == "long" else -1
    if a.setup % 300 or (a.source is not None and a.source % 300):
        parser.error("Align setup and wick source to five-minute opens")
    if a.until < a.setup + 300:
        parser.error("Wait for the selected M5 candle to finish")
    if a.source is not None and a.source + 300 > a.setup:
        parser.error("Use a completed source before the return")
    if a.taken is not None and a.taken < 0:
        parser.error("Negative daily count")
    if a.csv and a.utc120:
        parser.error("Do not mix CSV data with the local quote archive")
    if a.stop and a.sweep:
        parser.error("Pass a fixed stop or allow sweep-based calculation")
    one = (
        bars(csv_rows(a.csv, a.setup, a.until, a.source))
        if a.csv
        else local_bars(a.root, a.source or a.setup, a.until)
    )
    report = {
        "side": a.side,
        "setup_IST": when(a.setup),
        "first_reference_IST": when(a.setup + 300),
    }
    bounds = (a.line, a.line) if a.line is not None else a.zone
    try:
        if a.source is not None:
            bounds = wick(five(one, a.source), side)
        candle = five(one, a.setup)
    except KeyError as e:
        parser.error("Missing source or reaction minute at " + when(e.args[0]))
    report["test_OHLC"] = list(map(fmt, candle))
    result = trigger(one, a.setup, side, a.until)
    report.update(result)
    if result["status"] == "signal":
        # Missing post-signal candles do not undo a verified close.
        for t in range(stamp(result["confirmed"]), a.until, 60):
            if t not in one:
                report["first_missing_M1_after_signal"] = when(t)
                break
    stop = a.stop
    if bounds:
        lo, hi = bounds
        if a.line is not None:
            report["line"] = fmt(a.line)
        elif hi <= lo:
            parser.error("Zone needs positive width. Use --line for one price.")
        else:
            report["zone"] = list(map(fmt, bounds))
        _, h, l, c = candle
        touch = l <= hi and h >= lo
        report.update(
            touch=touch,
            close_location="above"
            if c > hi
            else "below"
            if c < lo
            else "equal"
            if lo == hi
            else "inside",
            through_far_edge=(l < lo if side > 0 else h > hi),
        )
        if not touch:
            report["warning"] = (
                "No contact on this candle. Verify the preceding break or mark a near miss."
            )
        if result["status"] == "signal" and not stop:
            # Only prices observed by confirmation contribute to this assumption.
            pick, idx = (min, 2) if side > 0 else (max, 1)
            prices = [
                one[t][idx] for t in range(a.setup, stamp(result["confirmed"]), 60)
            ]
            extreme = pick(prices + list(bounds) + ([a.sweep] if a.sweep else []))
            stop = extreme - side * 200
            report["stop_model"] = "2.00 beyond zone or sweep"
    if stop:
        report["sl"] = fmt(stop)
    if a.target:
        report["tp"] = fmt(a.target)
    if a.utc120:
        if (not stop and not bounds) or not a.target:
            parser.error(
                "For quote replay, provide a target and a fixed stop, line or zone"
            )
        if result["status"] == "signal":
            report["quotes"] = replay_quotes(
                a.root,
                stamp(result["confirmed"]),
                a.until,
                side,
                stop,
                a.target,
                a.cap,
                a.taken,
            )
    report["scope"] = (
        "Timing and arithmetic only. Check the setup, target and daily count separately."
    )
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
