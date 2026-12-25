"""Keep this held-out period separate from the earlier paired-minute benchmark."""
from pathlib import Path
import sys
import json
import hashlib
sys.path.insert(0,str(Path(__file__).parent.parent))
from external import get_pair, source
folder=Path(__file__).parent.parent/'private'/'refinement-1'
files=[]
for m in (7,8,9):
    file=folder/f'paired-2021-{m:02}.bin'
    if not file.exists():
        bars=get_pair(2021,m)
        with file.open('xb') as out:
            bars.tofile(out)
    bits=file.read_bytes()
    files.append([file.name,hashlib.sha256(bits).hexdigest(),len(bits)//72])
    print(file.name,len(bits)//72,flush=True)
manifest=json.dumps({'source':source['url'],'commit':source['commit'],'files':files},indent=2)
lock=folder/'reserve.json'
if lock.exists():
    assert lock.read_text()==manifest
else:
    with lock.open('x') as out:
        out.write(manifest)
