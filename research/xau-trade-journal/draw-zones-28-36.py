"""Build the 5m source and retest diagrams from the exported MT5 bid candles."""
import argparse
import csv
from datetime import datetime, timedelta
from pathlib import Path
from xml.etree import ElementTree

HERE = Path(__file__).resolve().parent
FIVE = timedelta(minutes=5)
LINES = {"29": 3517.45, "32": 3886.54, "33": 3905.74}


def rows(name):
    with (HERE / f"28-36-{name}.csv").open(encoding="utf-8") as f:
        return list(csv.DictReader(f))


def chart(case, bars):
    n = case["trade"]
    source = datetime.fromisoformat(case["source_bar_IST"])
    test = datetime.fromisoformat(case["day_IST"] + " " + case["setup_open_IST"])
    area = "Demand" if case["side"] == "buy" else "Supply"
    kind = "Reconstructed" if case["zone_source"] == "inferred" else "Drawn"
    low, high = float(case["zone_low"]), float(case["zone_high"])
    assert low < high and source+4*FIVE < test
    windows = [[source+i*FIVE for i in range(-4, 5)], [test+i*FIVE for i in range(-8, 1)]]
    points = [bars[t] for window in windows for t in window]
    top = max(high, max(r[1] for r in points))
    bottom = min(low, min(r[2] for r in points))

    def y(price):
        return 93 + 182 * (top-price)/(top-bottom)

    title = f"#{n}  ·  {area}   {low:,.2f} – {high:,.2f}"
    desc = (f"{kind} band. Source {source:%d %b %H:%M}, test {test:%d %b %H:%M} IST. "
            f"Price runs from {bottom:,.2f} to {top:,.2f} on both panels.")
    svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="900" height="326" viewBox="0 0 900 326" role="img">',
           f'<title>{title}</title><desc>{desc}</desc>',
           '<style>text{font:14px system-ui,sans-serif;fill:#364861;font-variant-numeric:tabular-nums}'
           '.title{font-size:19px;font-weight:650;fill:#172c46}.label{font-weight:600;fill:#6235a3}'
           '.time{font-size:13px}.mark{fill:#1559b8}</style>',
           '<rect width="900" height="326" rx="12" fill="#fafbfd"/>',
           f'<text x="20" y="30" class="title">{title}</text>',
           f'<text x="877" y="29" text-anchor="end">{kind} zone · 5m · IST</text>']
    if n in LINES:
        svg.append(f'<text x="490" y="29" text-anchor="middle" class="mark">Blue line  {LINES[n]:,.2f}</text>')
    for k, window in enumerate(windows):
        start = 18 + 386*k
        at = source if k == 0 else test
        label = "Origin" if k == 0 else "Retest"
        svg.append(f'<text x="{start}" y="63" class="label">{label}  ·  {at:%d %b, %H:%M}</text>')
        svg.append(f'<rect x="{start}" y="79" width="370" height="210" rx="4" fill="#fff"/>')
        for fraction in (0, 0.5, 1):
            yy = 93+182*fraction
            svg.append(f'<path d="M{start} {yy}h370" stroke="#e7ecf3"/>')
        svg.append(f'<rect x="{start}" y="{y(high):.2f}" width="370" height="{y(low)-y(high):.2f}" fill="#ecdafa"/>')
        for edge in (low, high):
            svg.append(f'<path d="M{start} {y(edge):.2f}h370" stroke="#9661c9" stroke-width="1.4"/>')
        for i, t in enumerate(window):
            o,h,l,c = bars[t]
            x = start + 25 + i*40
            ink = "#008677" if c >= o else "#d54455"
            svg.append(f'<g><title>{t:%H:%M} · O {o:.2f} H {h:.2f} L {l:.2f} C {c:.2f}</title>'
                       f'<path d="M{x} {y(h):.2f}V{y(l):.2f}" stroke="{ink}" stroke-width="1.6"/>'
                       f'<rect x="{x-9}" y="{y(max(o,c)):.2f}" width="18" height="{max(1,abs(y(o)-y(c))):.2f}" fill="{ink}"/></g>')
            if i in (0,4,8):
                css = "label" if t == at else "time"
                svg.append(f'<text x="{x}" y="311" text-anchor="middle" class="{css}">{t:%H:%M}</text>')
            if t == at:
                svg.append(f'<path d="M{x-5} 290l5 -6 5 6z" fill="#6235a3"/>')
        if n in LINES:
            svg.append(f'<path d="M{start} {y(LINES[n]):.2f}h370" stroke="#1559b8" stroke-width="1.6" stroke-dasharray="6 4"/>')
    # Offset the edge labels on very narrow zones without enlarging the band.
    mid = (y(high)+y(low))/2
    for value, yy in [(high, min(y(high), mid-12)), (low, max(y(low), mid+12))]:
        svg.append(f'<path d="M774 {y(value):.2f}L790 {yy:.2f}h8" fill="none" stroke="#9661c9"/>'
                   f'<text class="label" x="805" y="{yy+5:.2f}">{value:,.2f}</text>')
    svg.append('</svg>')
    return "\n".join(svg) + "\n"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    options = parser.parse_args()
    candles = {datetime.fromisoformat(r["open_IST"]): [float(r[k+"_bid"]) for k in ("open","high","low","close")]
               for r in rows("bars") if r["frame"] == "5m"}
    for setup in rows("levels"):
        output = HERE / (setup["trade"]+"-zone.svg")
        graphic = chart(setup, candles)
        ElementTree.fromstring(graphic)
        if options.check:
            assert output.read_text(encoding="utf-8") == graphic
        else:
            output.write_bytes(graphic.encode())
        print(output.name, setup["zone_source"])
