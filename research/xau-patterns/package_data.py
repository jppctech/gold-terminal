from prepare import CACHE, HERE, DATA, sha
from zipfile import ZipFile,ZIP_STORED,ZipInfo
target=CACHE/'XAUUSD_input.zip'
with ZipFile(target,'w',compression=ZIP_STORED) as z:
    for f in [HERE/'xau_shapes.py',DATA]:
        z.writestr(ZipInfo(f.name,(2026,12,17,0,0,0)),f.read_bytes())
with ZipFile(target,'r') as z:
    assert not z.testzip()
    print(z.namelist())
print(target,target.stat().st_size,sha(target))
