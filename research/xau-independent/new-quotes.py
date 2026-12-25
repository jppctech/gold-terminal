"""Read only earlier XAUUSD quotes from the connected MT5 demo archive."""
from pathlib import Path
import sys, json
root=Path(__file__).resolve().parent
sys.path.insert(0,str(root.parent/'xau-retest'))
from history import connect,sec,read,DAY,write_arr,validate,frame,np,ymd,checksum
mt=connect()
try:
    for date in ['2022-09-08','2024-09-10','2025-04-09']:
        day=sec(date)
        try:
            n=len(read(mt,day+10*3600,day+11*3600))
        except ValueError: n=0
        print(date,n,flush=True)
finally:
    mt.shutdown()
