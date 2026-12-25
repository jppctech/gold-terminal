"""Reconstruct the annotated XAUUSD examples from local winter 2026 archives.

Run with the project's Python environment. --check compares existing outputs
without writing. --drawings also verifies the saved chart objects if still present.
Use --batch 28-36 for the zone study. The default remains 14-27.
"""
import argparse
import csv
import io
import json
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
IST = timezone(timedelta(hours=5, minutes=30))
QUOTE_DIR = HERE.parent / "xau-retest/cache/quotes"
DB = HERE.parents[1] / "data-mt5-utc120-local/market.sqlite"


def stamp(day, hm):
    return int(datetime.fromisoformat(day + "T" + hm).replace(tzinfo=IST).timestamp())


def clock(seconds):
    return datetime.fromtimestamp(seconds, IST).strftime("%Y-%m-%d %H:%M")


def price(cents):
    return f"{cents / 100:.2f}"


def cents(x):
    return round(float(x) * 100)


def bars(db, frame, start):
    rows = db.execute(
        "SELECT time,open,high,low,close,tick_volume FROM mt5_bars "
        "WHERE frame=? AND time>=? AND time<? ORDER BY time", (frame, start, start+86400))
    return {t: tuple(map(cents, (o, h, l, c))) + (v,) for t, o, h, l, c, v in rows}


def load_day(db, day):
    # The broker's day starts at 03:30 IST for these archived UTC+2 dates only.
    start = stamp(day, "03:30")
    q = np.load(QUOTE_DIR / (day + ".npy"), allow_pickle=False)
    ms = q["ms"].astype(np.int64) + start * 1000
    assert np.all(np.diff(ms) >= 0) and np.all(q["bid"] <= q["ask"])
    one, five = bars(db, "1m", start), bars(db, "5m", start)
    # Rebuild each bid candle from actual bid updates, excluding ask-only ticks.
    b = q["bid"][q["isbid"]]
    times, first = np.unique(ms[q["isbid"]] // 60000 * 60, return_index=True)
    last = np.r_[first[1:]-1, len(b)-1]
    values = zip(b[first], np.maximum.reduceat(b, first), np.minimum.reduceat(b, first), b[last])
    assert dict(zip(times, values)) == {t: r[:4] for t, r in one.items()}, day
    assert len(five)*5 == len(one)
    for t, row in five.items():
        m = [one[t+i*60] for i in range(5)]
        assert row[:4] == (m[0][0], max(r[1] for r in m), min(r[2] for r in m), m[4][3]), clock(t)
    return one, five, ms, q


def check_drawing(drawings, case):
    t = stamp(case["day_IST"], case["drawing_open_IST"])
    side = 1 if case["side"] == "buy" else -1
    kind = "long-position" if side == 1 else "short-position"
    expected = tuple(cents(case[k]) for k in ("drawn_entry", "stop", "target"))
    for d in drawings:
        if d["kind"] != kind or d["points"][0]["time"] != t:
            continue
        p = d["points"][0]["price"]
        levels = (p, p-side*d["style"]["stopLevel"], p+side*d["style"]["profitLevel"])
        if tuple(map(cents, levels)) == expected:
            return
    raise ValueError("Original drawing missing or changed for #" + case["trade"])


def confirm(one, setup, sign):
    # No minute inside the 5m candle may act as the reference. A missing
    # minute raises an error instead of comparing two nonadjacent candles.
    ref = setup + 300
    t = ref + 60
    while True:
        o, _, _, close, _ = one[t]
        prev = one[t-60][1 if sign == 1 else 2]
        if sign*(close-o) > 0 and sign*(close-prev) > 0:
            return t+60, (t-ref)//60 + 1, prev, close
        t += 60


def replay(case, variant, setup, one, ms, quotes, events):
    trade = case["trade"]
    sign = 1 if case["side"] == "buy" else -1
    drawn, sl, tp = (cents(case[k]) for k in ("drawn_entry", "stop", "target"))
    signal, count, prev, close = confirm(one, setup, sign)
    start = int(ms.searchsorted(signal*1000))
    assert start > 0 and ms[start-1] < signal*1000 <= ms[start] < (signal+60)*1000
    incoming, outgoing = ("ask", "bid") if sign == 1 else ("bid", "ask")
    entry = int(quotes[incoming][start])
    risk, reward = sign*(entry-sl), sign*(tp-entry)
    assert risk > 0 and reward > 0
    # Stop and target are unchanged. Bound the scan to the next broker day
    # to include the overnight reopening on trade 23.
    limit = int(ms.searchsorted((signal+86400)*1000))
    path = quotes[outgoing][start:limit]
    hits = np.flatnonzero((sign*(path-sl) <= 0) | (sign*(path-tp) >= 0))
    assert hits.size, trade
    end = start + int(hits[0])
    result = "TP" if sign*(int(quotes[outgoing][end])-tp) >= 0 else "SL"
    before = sign*(path[:end-start]-entry)
    best, worst = start+int(before.argmax()), start+int(before.argmin())

    def event(label, j):
        s, milli = divmod(int(ms[j]), 1000)
        time = datetime.fromtimestamp(s, IST).strftime("%Y-%m-%d %H:%M:%S") + f".{milli:03}"
        events.append([trade, variant, label, time, price(quotes["bid"][j]), price(quotes["ask"][j])])
        return time

    entry_time = event("first quote", start)
    event("best exit quote before barrier", best)
    event("worst exit quote before barrier", worst)
    for r in (1, 2, 3):
        reach = np.flatnonzero(before >= r*risk)
        if reach.size:
            event(f"{r}R", start+int(reach[0]))
    # A price revisit is descriptive only. Never fill the primary replay at it.
    returns = np.flatnonzero(sign*(quotes[incoming][start:end]-drawn) <= 0)
    revisit = event("drawn entry or better", start+int(returns[0])) if returns.size else ""
    if "zone_source" in case:
        # Observation only. A return inside the premarked band is distinct
        # from a return to the exact value on the position drawing.
        low, high = cents(case["zone_low"]), cents(case["zone_high"])
        offers = quotes[incoming][start:end]
        in_zone = (offers >= low) & (offers <= high)
        distances = sign*(offers-sl)
        valid = (distances > 0) & (6*distances <= 5000) & (sign*(tp-offers) >= 2*distances)
        for name, mask in (("first quote in zone", in_zone),
                           ("first quote in zone within limits", in_zone & valid)):
            matches = np.flatnonzero(mask)
            if matches.size:
                event(name, start+int(matches[0]))
    for j in np.flatnonzero(np.diff(ms[start:end+1]) > 60000):
        event("last before gap", start+j)
        event("first after gap", start+j+1)
    exit_time = event(result, end)
    # Money is in cents. Each 0.01 lot moves $1 per $1 move in this journal.
    sizes = [n for n in range(6, 11) if risk*n <= 5000]
    reason = []
    if not sizes:
        reason.append("risk")
    if reward < 2*risk:
        reason.append("reward")
    return [trade, variant, case["side"], clock(setup), clock(setup+300), count, price(prev),
            price(close), clock(signal), entry_time, price(entry), price(sl), price(tp),
            f"{reward/risk:.2f}", price(risk*6), price(risk*10),
            price(max(sizes)) if sizes else "", "+".join(reason) or "fits", result,
            exit_time, price(quotes[outgoing][end]), price(int(quotes[outgoing][worst])),
            price(int(quotes[outgoing][best])), revisit], signal


def check_zone(case, five, drawings):
    source = stamp(*case["source_bar_IST"].split())
    setup = stamp(case["day_IST"], case["setup_open_IST"])
    compare = stamp(case["day_IST"], case["comparison_open_IST"])
    assert source + 300 < min(setup, compare)
    o, h, l, c, _ = five[source]
    bounds = (cents(case["zone_low"]), cents(case["zone_high"]))
    assert bounds[0] < bounds[1] and l <= bounds[1] and h >= bounds[0]
    if case["zone_source"] == "inferred":
        # Use only the wick of the earlier source bar, never the later sweep.
        wick = (l, min(o, c)) if case["side"] == "buy" else (max(o, c), h)
        assert bounds == wick, case["trade"]
    elif drawings is not None:
        assert any(d["kind"] == "rectangle"
                   and d["points"][0]["time"] <= source <= d["points"][1]["time"]
                   and tuple(sorted(cents(p["price"]) for p in d["points"])) == bounds
                   for d in drawings), case["trade"]


def save(batch, suffix, rows, check):
    path = HERE / f"{batch}-{suffix}.csv"
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\n")
    writer.writerows(rows)
    if check:
        assert path.read_text(encoding="utf-8") == buf.getvalue(), path
    else:
        path.write_bytes(buf.getvalue().encode())


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--check", action="store_true")
    args.add_argument("--drawings", action="store_true")
    args.add_argument("--batch", choices=("14-27", "28-36"), default="14-27")
    opts = args.parse_args()
    with (HERE / f"{opts.batch}-levels.csv").open(encoding="utf-8") as source:
        cases = list(csv.DictReader(source))
    first, last = map(int, opts.batch.split("-"))
    assert [int(c["trade"]) for c in cases] == list(range(first, last + 1))
    db = sqlite3.connect(DB.as_uri() + "?mode=ro", uri=True)
    feed = db.execute("SELECT feed FROM mt5_identity").fetchone()[0]
    assert feed.startswith("MetaQuotes-Demo|XAUUSD|bid|offset=7200")
    drawings = None
    if opts.drawings:
        drawings = json.loads(db.execute("SELECT data FROM workspaces WHERE key='mt5'").fetchone()[0])["drawings"]
        for case in cases:
            check_drawing(drawings, case)
    # Reference low for #25 and post-break quotes for #34.
    extra_day = "2026-11-27" if opts.batch == "14-27" else "2026-11-11"
    days = sorted({c["day_IST"] for c in cases} | {extra_day})
    data = [load_day(db, d) for d in days]
    db.close()
    one = {t: row for minutes, *_ in data for t, row in minutes.items()}
    five = {t: row for _, bars5, *_ in data for t, row in bars5.items()}
    ms = np.concatenate([r[2] for r in data])
    quotes = np.concatenate([r[3] for r in data])
    assert np.all(np.diff(ms) >= 0)
    events = [["trade", "variant", "event", "time_IST", "bid", "ask"]]
    results = [("trade,variant,side,setup_5m_open_IST,reference_1m_open_IST,minute_number,"
                "previous_extreme,signal_close,signal_available_IST,entry_quote_IST,entry,stop,"
                "target,reward_R,risk_USD_006,risk_USD_010,max_lot_by_risk,screen,"
                "first_barrier,barrier_time_IST,barrier_quote,worst_before,best_before,"
                "drawn_or_better_before_barrier_IST").split(",")]
    # Include the rapid 19:00 expansion discussed in #18 alongside the trigger windows.
    minutes = {stamp("2026-12-04", "19:00")} if opts.batch == "14-27" else set()
    for case in cases:
        if "zone_source" in case:
            check_zone(case, five, drawings)
        for label, key in (("primary", "setup_open_IST"), ("comparison", "comparison_open_IST")):
            start = stamp(case["day_IST"], case[key])
            assert start in five
            row, signal = replay(case, label, start, one, ms, quotes, events)
            minutes.update(range(start, signal, 60))
            results.append(row)
            if label == "primary":
                print(row[0], row[8], row[10], row[13:19], row[19:24])
    samples = [["open_IST", "frame", "open_bid", "high_bid", "low_bid", "close_bid", "ticks"]]
    for frame, times, rows in [("5m", five, five), ("1m", minutes, one)]:
        for t in sorted(times):
            samples.append([clock(t), frame, *map(price, rows[t][:4]), rows[t][4]])
    save(opts.batch, "bars", samples, opts.check)
    save(opts.batch, "replay", results, opts.check)
    ordered = sorted(events[1:], key=lambda r: (r[0], r[1] != "primary", r[3]))
    save(opts.batch, "events", [events[0], *ordered], opts.check)
    print(f"Verified {len(one)} M1 and {len(five)} M5 bars. Replayed {len(cases)} drawings twice.")


if __name__ == "__main__":
    main()
