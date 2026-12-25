"""Compare the skill against existing exports without writing to the journal or MT5."""

import argparse
import csv
import io
import json
import re
import runpy
from contextlib import redirect_stdout
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--skill", type=Path, default=HERE / "skills/xauusd-zone-replay")
args = parser.parse_args()
m = runpy.run_path(str(args.skill / "scripts/replay.py"))
stamp, cents, fmt = (m[name] for name in ("stamp", "cents", "fmt"))
trigger, screen = m["trigger"], m["screen"]
signals = quotes = 0


def rows(rel):
    with (HERE / rel).open(encoding="utf-8-sig") as source:
        return list(csv.DictReader(source))


def cli(*args):
    with redirect_stdout(io.StringIO()) as text:
        m["main"](["--root", str(ROOT), *args])
    return json.loads(text.getvalue())


def check_cutoffs():
    args = [
        "--csv",
        str(HERE / "14-27-bars.csv"),
        "--line",
        "3754.58",
        "--setup",
        "2026-12-07 11:20",
        "--side",
        "long",
        "--stop",
        "3752.02",
        "--target",
        "3781.22",
        "--until",
    ]
    early = cli(*args, "2026-12-07 11:33")
    assert early["status"] == "wait" and early["completed_fresh_minutes"] == 8
    late = cli(*args, "2026-12-07 11:35")
    assert (
        late["touch"] and late["through_far_edge"] and late["close_location"] == "above"
    )
    assert late["confirmed"] == "2026-12-07 11:34" and late["minute"] == 9
    assert late["first_missing_M1_after_signal"] == "2026-12-07 11:34"
    assert "quotes" not in late


def check_time(key, setup, direction, count, prev, close, available):
    global signals
    start, end = stamp(setup), stamp(available)
    side = {"long": 1, "buy": 1, "sell": -1, "short": -1}[direction.lower()]
    minutes = m["local_bars"](ROOT, start, end + 60)
    m["five"](minutes, start)
    expected = {
        "status": "signal",
        "minute": int(count),
        "previous": fmt(cents(prev)),
        "close": fmt(cents(close)),
        "confirmed": available,
    }
    actual = trigger(minutes, start, side, end)
    assert actual == expected, (key, actual, expected)
    assert trigger(minutes, start, side, end - 60)["status"] == "wait", key
    signals += 1


def check_quote(key, direction, available, sl, tp, expected):
    global quotes
    signal = stamp(available)
    side = 1 if direction.lower() in ("long", "buy") else -1
    stop = stamp(expected["exit_time"][:16]) + 60
    replay = m["replay_quotes"](ROOT, signal, stop, side, cents(sl), cents(tp))
    for field, value in expected.items():
        assert replay.get(field) == value, (key, field, replay.get(field), value)
    if key in ("23 primary", "34 primary"):
        assert replay["gaps"], key
    quotes += 1
    return replay


def check_early():
    for a in rows("confirmation-timing.csv"):
        ref = stamp(a["date"] + " " + a["reference_1m_open_IST"])
        check_time(
            a["example"],
            m["when"](ref - 300),
            a["direction"],
            a["minute_number"],
            a["previous_extreme"],
            a["trigger_close"],
            a["date"] + " " + a["signal_available_IST"],
        )
    for n, variants, side, entry, exit, sl, tp in [
        (
            12,
            ["line only", "after return"],
            "short",
            "reference bid",
            "original SL",
            3789.99,
            3756.69,
        ),
        (
            13,
            ["rejection", "5m reclaim"],
            "long",
            "first quote",
            "first target quote",
            3755.54,
            3787.67,
        ),
    ]:
        events = {(a["case"], a["event"]): a for a in rows(f"{n}-quote-events.csv")}
        for case in variants:
            before, after = events[case, entry], events[case, exit]
            incoming, outgoing = ("ask", "bid") if side == "long" else ("bid", "ask")
            first = before["timestamp_IST"].replace("T", " ")
            check_quote(
                f"{n} {case}",
                side,
                first[:16],
                sl,
                tp,
                {
                    "quote_time": first,
                    "entry": fmt(cents(before[incoming])),
                    "exit_time": after["timestamp_IST"].replace("T", " "),
                    "first_observed": "TP" if n == 13 else "SL",
                    "exit_quote": fmt(cents(after[outgoing])),
                },
            )


def check_batches():
    for group in ("14-27", "28-36"):
        for a in rows(group + "-replay.csv"):
            key = a["trade"] + " " + a["variant"]
            check_time(
                key,
                a["setup_5m_open_IST"],
                a["side"],
                a["minute_number"],
                a["previous_extreme"],
                a["signal_close"],
                a["signal_available_IST"],
            )
            expected = {
                k: a[k]
                for k in ("entry", "risk_USD_006", "risk_USD_010", "reward_R", "screen")
            }
            expected.update(
                quote_time=a["entry_quote_IST"],
                first_observed=a["first_barrier"],
                exit_time=a["barrier_time_IST"],
                exit_quote=a["barrier_quote"],
            )
            result = check_quote(
                key,
                a["side"],
                a["signal_available_IST"],
                a["stop"],
                a["target"],
                expected,
            )
            assert (result["lots_by_risk_only"] or [""])[-1] == a["max_lot_by_risk"], (
                key
            )


def check_chart_test():
    journal = (HERE / "README.md").read_text(encoding="utf-8")
    ids = [int(n) for n in re.findall(r"^## Trade (\d+) ·", journal, re.MULTILINE)]
    assert ids == list(range(1, len(ids) + 1)) and len(ids) >= 42
    for rel in re.findall(r"\]\(\./([^\)]+)\)", journal):
        assert (HERE / rel).is_file(), rel
    for a in rows("chart-test/levels.csv"):
        key = a["id"]
        available = a["date"] + " " + a["confirmed"]
        setup = a["date"] + " " + a["M5_open"]
        check_time(
            key,
            setup,
            a["direction"],
            a["minute"],
            a["prior_extreme"],
            a["M1_close"],
            available,
        )
        expected = {
            k: a[k]
            for k in (
                "entry",
                "quote_time",
                "risk_USD_006",
                "reward_R",
                "exit_quote",
                "exit_side",
            )
        }
        expected.update(
            first_observed=a["first_level"],
            exit_time=a["first_level_time"],
            entry_side=a["quote_side"],
        )
        result = check_quote(key, a["direction"], available, a["sl"], a["tp"], expected)
        assert (result["screen"] == "fits") == (a["limits"] == "Fits")
        # Recompute every test stop, including the prior overshoot and wick-only cases.
        arguments = [
            "--setup",
            setup,
            "--side",
            a["direction"].lower(),
            "--until",
            available,
            "--target",
            a["tp"],
        ]
        if key in ("05", "06"):
            arguments.extend(["--source", a["origin"]])
        else:
            arguments.extend(["--zone", a["zone_low"], a["zone_high"]])
        if key == "04":
            arguments.extend(["--sweep", "3919.14"])
        plan = cli(*arguments)
        assert plan["sl"] == a["sl"] and plan["zone"] == [
            a["zone_low"],
            a["zone_high"],
        ], key
        assert plan["test_OHLC"][1:] == [a["M5_high"], a["M5_low"], a["M5_close"]], key
        assert plan["touch"] and plan["confirmed"] == available
        start = stamp(setup)
        assert stamp(a["origin"]) < start and stamp(a["tp_source"]) < start
        if key == "02B":
            assert result["screen"] == "risk+reward"
            continue
        num = 36 + int(key)
        row = next(
            line
            for line in journal.splitlines()
            if line.startswith(f"| [{num} · {key}]")
        )
        for field in (
            "zone_low",
            "zone_high",
            "confirmed",
            "entry",
            "sl",
            "tp",
            "reward_R",
            "risk_USD_006",
        ):
            assert a[field] in row, (num, field)
        assert (
            HERE / "chart-test" / (key + "-" + a["direction"].lower() + ".png")
        ).is_file()


def check_edges():
    # Synthetic levels in cents. Equal, wick-only and wrong-color breaks fail.
    b = {
        300: (100, 112, 99, 110),
        360: (110, 114, 108, 112),
        420: (115, 117, 111, 115),
        480: (119, 122, 116, 118),
        540: (118, 125, 117, 124),
    }
    for side in (1, -1):
        p = (
            b
            if side == 1
            else {
                t: (300 - o, 300 - l, 300 - h, 300 - c) for t, (o, h, l, c) in b.items()
            }
        )
        assert trigger(p, 0, side, 540)["status"] == "wait"
        assert trigger(p, 0, side, 600)["minute"] == 5
        assert (
            trigger({t: v for t, v in p.items() if t != 420}, 0, side, 600)["status"]
            == "gap"
        )
    # Unrounded distances decide. A printed 2.00R may still fail.
    assert screen(1, 400000, 399200, 401599)["screen"] == "reward"
    assert screen(-1, 400000, 400833, 398334)["screen"] == "fits"
    assert screen(-1, 400000, 400834, 398332)["screen"] == "risk"
    assert screen(1, 400000, 399200, 401600, taken=4)["screen"] == "daily limit"
    assert m["wick"]((120, 144, 95, 106), 1) == (95, 106)
    assert m["wick"]((120, 144, 95, 106), -1) == (120, 144)


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run with assertions enabled")
    check_edges()
    check_cutoffs()
    check_early()
    check_batches()
    check_chart_test()
    assert (signals, quotes) == (68, 57), (signals, quotes)
    print(
        f"Matched {signals} timing rows and {quotes} quote paths, including comparisons."
    )
    print("Passed boundary, cutoff, gap, daily-count, price, risk and journal checks.")
