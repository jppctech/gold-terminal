from pathlib import Path
import hashlib,sys,json,gzip,zipfile,io
import numpy as np
from centered import load
root=Path(__file__).resolve().parent.parent/'private/vision-7'
archive=(root/'rehearsal.zip').read_bytes()
assert hashlib.sha256(archive).hexdigest()==sys.argv[1]
report={}
labels=np.array([y for _,y in json.loads(gzip.decompress((root/'two.gz').read_bytes()))])
assert len(labels)==8 and labels.min()==0 and labels.max()==3
with zipfile.ZipFile(io.BytesIO(archive)) as f:
    for size in ['4','2']:
        n=size+'-rehearsal.npz'
        data=f.read(n)
        archive=np.load(io.BytesIO(data),allow_pickle=False)
        h,w,y,sha=load(root,size)
        inputs=np.vstack([h[y>=0].numpy(),archive['fresh']]).astype(float)
        scores=inputs@(w.numpy()+archive['delta'].astype(float)).T+archive['bias']
        err=float(np.max(abs(scores-archive['scores'])))
        assert len(scores)==376 and err<.0001
        assert (scores.argmax(1)==archive['scores'].argmax(1)).all()
        counts=(scores[-8:].argmax(1)==labels).reshape(2,4).sum(1).tolist()
        report[size]={'rows':len(scores),'verified':True,'maxError':err,'rehearsal43':counts[0],'rehearsal44':counts[1]}
        (root/n).write_bytes(data)
(root/'check-extra.json').write_text(json.dumps(report))
print(report)
