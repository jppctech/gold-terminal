"""Pack strictly price/time fields for a private XAUUSD research session.
No account identifiers, wallet balances, terminal settings, credentials or order data.
"""
from pathlib import Path
import hashlib,json
import numpy as np

HERE=Path(__file__).resolve().parent
HISTORY=HERE.parent/'xau-retest'/'cache'
CACHE=HERE/'cache'
OUT=HERE/'outputs'
for f in (CACHE,OUT):f.mkdir(exist_ok=True)
DATA=CACHE/'XAUUSD_m1.npz'

def sha(f):
    with Path(f).open('rb') as b:return hashlib.file_digest(b,'sha256').hexdigest()
def package():
    info=json.loads((HISTORY/'data.json').read_text())
    src=HISTORY/'M1.npy'
    assert sha(src)==info['frames']['M1']['sha256']
    data=np.load(src,mmap_mode='r',allow_pickle=False)
    # Prices in integer US cents. Delta coding compresses the market data for one transfer.
    t=data['time']//60
    o,h,l,c=[np.rint(data[k]*100).astype('i4') for k in ['open','high','low','close']]
    payload={'minute':np.diff(t,prepend=0).astype('i4'),'price':np.diff(c,prepend=0).astype('i4'),
        'open':o-c,'high':h-c,'low':l-c,'spread':data['spread'].astype('i4')}
    assert np.all(t*60==data['time']) and np.all(payload['minute']>0)
    for k,x in payload.items():
        if x.min()>=-32768 and x.max()<32768:payload[k]=x.astype('i2')
    np.savez_compressed(DATA,**payload)
    with np.load(DATA,allow_pickle=False) as z:
        assert set(z.keys())==set(payload)
        cc=z['price'].cumsum()
        assert np.array_equal(t,z['minute'].cumsum()) and np.array_equal(cc,c)
        for k,x in [('open',o),('high',h),('low',l)]:assert np.array_equal(z[k]+cc,x)
    ident=dict(symbol='XAUUSD',price_step=.01,bars=len(t),source_bar_sha256=sha(src),sha256=sha(DATA),bytes=DATA.stat().st_size,
        first=info['frames']['M1']['first'],last=info['frames']['M1']['last'],columns=list(payload))
    (OUT/'input.json').write_text(json.dumps(ident,indent=2))
    print(ident)
if __name__=='__main__':package()
