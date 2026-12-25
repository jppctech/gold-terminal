"""Reconstruct the test charts from the journal's local MT5 history. All times IST."""
from pathlib import Path
import csv
import json
import runpy
import sqlite3
import subprocess
import zipfile

import numpy as np

HERE = Path(__file__).resolve().parent
journal = runpy.run_path(str(HERE.parent / "replay-trades-14-27.py"))
stamp, clock, price = [journal[k] for k in ("stamp", "clock", "price")]
days = {n: f"2026-{'10' if n == 29 else '11'}-{n:02}" for n in (29, 2, 3, 6, 7, 9)}

# Windows, wick/body endpoints, reaction bar and opposing swing chosen on M5.
# Endpoint references use day, time, and O/H/L/C. No post-signal price defines a level.
cases = [
    ("01", "Tokyo supply retest", -1, "9 07:10", "9 12:00",
     "9 07:40 C", "9 07:35 H", "9 10:00", "9 09:25 L", "9 09:25 C",
     "The 10:00 rally entered supply and closed below the band.",
     "The 5m candle was green. The target is the 09:25 low."),
    ("02", "New York double bottom", 1, "6 21:05", "7 00:40",
     "6 21:25 L", "6 21:30 O", "6 23:10", "6 14:35 L", "6 14:50 H",
     "The second low held just 0.02 above the 21:25 low.",
     "The target is the 14:35 low in the London high cluster."),
    ("03", "London demand sweep", 1, "3 11:55", "3 18:20",
     "3 16:05 L", "3 16:00 O", "3 17:35", "3 12:05 O", "3 12:05 H",
     "The red candle swept the 16:05 low and closed back in demand.",
     "The target is the 12:05 swing. Price must clear 3910.43 first."),
    ("04", "Tokyo high sweep", -1, "2 06:30", "2 13:50",
     "2 07:00 C", "2 06:45 H", "2 11:15", "2 08:25 C", "2 08:25 L",
     "The 11:10 candle broke above supply. The next closed inside.",
     "The stop clears the spike. The target is the 08:25 body low."),
    ("05", "New York low sweep", 1, "2 16:40", "2 19:05",
     "2 17:35 L", "2 17:35 O", "2 18:30", "2 11:10 C", "2 11:10 H",
     "At 18:30 gold swept the 17:35 low and closed above demand.",
     "The target is the 11:10 body high, beyond the 3907.00 swing."),
    ("06", "New York supply retest", -1, "29 14:10", "29 21:40",
     "29 19:05 O", "29 19:05 H", "29 20:10", "29 14:20 L", "29 14:20 C",
     "The green retest closed inside the wide 19:05 upper wick.",
     "The target is the Tokyo low, below the 19:40 bounce at 4016.83."),
    ("02B", "Monday retest", 1, "6 23:00", "9 06:00",
     "6 21:25 L", "6 21:30 O", "9 05:25", "7 00:25 C", "7 00:30 H",
     "The same Friday base held again, but confirmation came late.",
     "The previous New York high left less than 2R."),
]

# Wider views use a similar vertical crop to the supplied charts. The focused
# views always show the complete prices of the plotted bars.
views = {
    "01": ("9 04:30", "9 19:20", 4081, 4136.8),
    "02": ("6 13:20", "9 06:35", 4039, 4101.5),
    "03": ("3 06:30", "4 00:00", 3889, 3937.5),
    "04": ("2 04:30", "2 23:45", 3870.5, 3940.5),
    "06": ("29 04:30", "30 02:05", 3995.5, 4065.5),
}
views["05"] = views["04"]
views["02B"] = views["02"]
days.update({4: "2026-11-04", 30: "2026-10-30"})

def at(spec):
    day, time, *_ = spec.split()
    return stamp(days[int(day)], time)


def make(case, one, five, ms, quotes):
    ident, title, side, start, stop, base, top, reaction, objective, other, note, rationale = case
    setup = at(reaction)
    def value(ref):
        assert at(ref) + 300 <= setup
        return five[at(ref)]["OHLC".index(ref.split()[2])]

    lo, hi, tp, alt = map(value, (base, top, objective, other))
    anchor = at(base if side > 0 else top)
    assert lo < hi and at(start) <= setup <= at(stop)
    o, h, l, c, v = five[setup]
    assert l <= hi and h >= lo
    assert (c >= lo if side > 0 else c <= hi)
    signal, count, prev, confirm = journal["confirm"](one, setup, side)
    assert signal == setup + 300 + count * 60 and count >= 2
    assert side * (confirm - prev) > 0
    # Include any sweep between leaving the area and confirming the retest.
    leg = [one[t] for t in range(setup, signal, 60)]
    if ident == "04":  # the previous 5m candle made the overshoot
        leg.append(five[setup - 300])
    sl = min(lo, *(a[2] for a in leg)) - 200 if side > 0 else max(hi, *(a[1] for a in leg)) + 200
    i = int(ms.searchsorted(signal * 1000))
    assert ms[i-1] < signal*1000 <= ms[i] < (signal+60)*1000
    incoming, outgoing = ("ask", "bid") if side == 1 else ("bid", "ask")
    entry = int(quotes[incoming][i])
    risk = side * (entry-sl)
    reward = side * (tp-entry)
    assert min(risk, reward) > 0
    allowed = (6*risk <= 5000 and reward >= 2*risk)
    until = int(ms.searchsorted((at(stop)+300)*1000))
    path = quotes[outgoing][i:until].astype(np.int64)
    hits = np.flatnonzero((side*(path-sl) <= 0) | (side*(path-tp) >= 0))
    assert hits.size
    j = i + int(hits[0])
    assert np.diff(ms[i:j+1]).max() < 60000
    result = "TP" if side*(int(quotes[outgoing][j])-tp) >= 0 else "SL"
    end_time = int(ms[j]) / 1000
    def event(k):
        return clock(int(ms[k])//1000) + f":{int(ms[k] // 1000 % 60):02}.{int(ms[k] % 1000):03}"
    def hm(t):
        return clock(t)[-5:]
    def candles(data, a, b):
        return [[t, hm(t), *[k/100 for k in data[t][:4]]] for t in sorted(data) if a <= t <= b]
    detail = dict(id=ident, direction="LONG" if side > 0 else "SHORT", date=clock(setup)[:10],
                  origin=clock(anchor), zone_low=price(lo), zone_high=price(hi),
                  M5_open=hm(setup), M5_finished=hm(setup+300), M5_high=price(h), M5_low=price(l),
                  M5_close=price(c), minute=count, prior_extreme=price(prev), M1_close=price(confirm),
                  confirmed=hm(signal), quote_time=event(i), quote_side=incoming, entry=price(entry),
                  sl=price(sl), tp=price(tp), tp_source=clock(at(objective)), risk_USD_006=price(6*risk),
                  reward_R=f"{reward/risk:.2f}", limits="Fits" if allowed else "Skip",
                  first_level=result, first_level_time=event(j), exit_side=outgoing,
                  exit_quote=price(quotes[outgoing][j]))
    left, right, floor, ceiling = views[ident]
    return dict(**detail, side=side, title=title, anchor=anchor, source=hm(anchor), setup=setup,
                wide=candles(five,at(left),at(right)), floor=floor, ceiling=ceiling,
                signal=signal, finish=end_time, result_time=hm(end_time), note=note, rationale=rationale,
                targetFrom=at(objective), targetEdge=alt/100, chart=candles(five,at(start),at(stop)),
                micro=candles(one, setup+300, signal-60)), detail


def main():
    with sqlite3.connect(journal["DB"].as_uri()+"?mode=ro", uri=True) as db:
        data = [journal["load_day"](db,days[n]) for n in (29, 2, 3, 6, 9)]
    one, five = [{t: v for day in data for t,v in day[b].items()} for b in (0,1)]
    ms, q = [np.concatenate([day[b] for day in data]) for b in (2,3)]
    assert np.all(np.diff(ms) >= 0)
    plots, details = zip(*(make(c,one,five,ms,q) for c in cases))
    with (HERE/"levels.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f,fieldnames=list(details[0]))
        writer.writeheader()
        writer.writerows(details)
    print(f"Verified {len(one)} M1 and {len(five)} M5 bars.")
    for row in details:
        print(*(row[k] for k in ("id","confirmed","entry","sl","tp","reward_R","risk_USD_006","limits","first_level_time")))
    if (HERE/"render.cjs").exists():
        subprocess.run(["node", "render.cjs"], cwd=HERE, input=json.dumps(plots).encode(), check=True)
        with zipfile.ZipFile(HERE/"XAUUSD-charts.zip", "w", zipfile.ZIP_DEFLATED) as z:
            for name in ["setups.png", "context.png", *[p["id"] + "-" + p["direction"].lower() + ".png" for p in plots],
                         "levels.csv", "README.md"]:
                if (HERE/name).is_file():
                    z.write(HERE/name, name)


if __name__ == "__main__":
    main()
