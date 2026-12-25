from pathlib import Path
import numpy as np,json,hashlib,sys
root=Path(__file__).resolve().parent.parent/'private'/'decision-9'
def read(n):return json.loads((root/n).read_bytes())
a,b=read('cpu.json'),read('gpu.json')
assert b['device']!='cpu' and a['device']=='cpu'
assert a['penalties']==b['penalties'] and a['sha']==b['sha']==hashlib.sha256((root/'training.gz').read_bytes()).hexdigest()
assert hashlib.sha256((root/'gpu.json').read_bytes()).hexdigest()==sys.argv[1]
report={'device':b['device'],'sha':sys.argv[1]}
for k in ('source','compete','shape','width'):
    v=np.array(b[k])
    assert v.shape==np.array(a[k]).shape and np.isfinite(v).all()
    err=abs(v-np.array(a[k])).max()
    assert err<1e-6
    report[k]={'maxError':float(err),'count':v.size}
print(report)
(root/'verified.json').write_text(json.dumps(report))
