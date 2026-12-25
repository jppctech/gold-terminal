"""Ask MT5 to sync the tick history needed to audit the final test."""
from capture import *
try:
    connect()
    for y in [2026,2025]:
        for m in range(12,0,-1):
            start=int(datetime(y,m,1,tzinfo=timezone.utc).timestamp())
            for retry in range(2):
                q=mt.copy_ticks_range(SYMBOL,stamp(start),stamp(start+4*86400),mt.COPY_TICKS_ALL)
                print(iso(start),len(q) if q is not None else None,mt.last_error(),flush=True)
                if q is not None and len(q):break
finally:mt.shutdown()
