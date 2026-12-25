"""Read-only MT5 quote replay. Requires the local XAUUSD archive and numpy."""
import csv
from datetime import datetime, timedelta
from pathlib import Path
import numpy as np

here = Path(__file__).resolve().parent
q = np.load(here.parent / "xau-retest/cache/quotes/2026-12-09.npy", allow_pickle=False)
# Archived day labels use the broker's winter UTC+2 clock. Display Asia/Kolkata.
origin = datetime(2026, 12, 9, 3, 30)
ms, bid, ask = q["ms"], q["bid"], q["ask"]
assert (np.diff(ms) >= 0).all() and (ask >= bid).all()


def idx(hm):
    dt = datetime.fromisoformat("2026-12-09T" + hm)
    return int(ms.searchsorted((dt - origin).total_seconds() * 1000))


def first(start, condition):
    return int(start + np.flatnonzero(condition[start:])[0])


events = [["case", "event", "timestamp_IST", "bid", "ask"]]


def record(case, event, i):
    dt = origin + timedelta(milliseconds=int(ms[i]))
    events.append([case, event, dt.isoformat(timespec="milliseconds"), bid[i]/100, ask[i]/100])


# Cross-check the time alignment and all bid OHLC in the trade and later target window.
with (here / "12-tokyo-high.csv").open() as source:
    count = 0
    for row in csv.DictReader(source):
        if row["frame"] != "1m":
            continue
        stamp = datetime.fromisoformat(row["date_IST"] + "T" + row["open_IST"])
        if stamp < datetime(2026, 12, 9, 15, 25):
            continue
        offset = int((stamp-origin).total_seconds() * 1000)
        left, right = ms.searchsorted([offset, offset+60000])
        prices = bid[left:right][q["isbid"][left:right]]
        expected = [round(float(row[k+"_bid"]) * 100) for k in ("open","high","low","close")]
        assert [prices[0], max(prices), min(prices), prices[-1]] == expected
        count += 1

sl, tp = 378999, 375669
drawn = first(idx("15:35"), bid <= 378413)
assert bid[drawn] == 378413
for name, start in [("line only", idx("15:32")), ("drawing", drawn), ("after return", idx("15:43"))]:
    entry = int(bid[start])
    risk = sl - entry
    stop = first(start, ask >= sl)
    target = first(start, ask <= tp)
    best = int(start + np.argmin(ask[start:stop]))
    assert stop < target
    record(name, "reference bid", start)
    for multiple in [1, 2]:
        hits = np.flatnonzero(ask[start:stop] <= entry-multiple*risk)
        if hits.size:
            at = int(start+hits[0])
            record(name, f"{multiple}R", at)
            record(name, f"entry price stop after {multiple}R", first(at, ask >= entry))
    record(name, "best ask before SL", best)
    record(name, "original SL", stop)
    record(name, "TP level after stop", target)
    print(name, "max R", round((entry-int(ask[best])) / risk, 2))

assert count == 575
with (here / "12-quote-events.csv").open("w", newline="") as out:
    csv.writer(out).writerows(events)
