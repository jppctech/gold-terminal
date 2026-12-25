"""Create a compact read-only input for repeat runs of this exact strategy."""
import io,zipfile,json
import numpy as np,pandas as pd
from strategy import ROOT,OUT,CACHE,PACK,digest
from replay import START_QUOTES,daily,status

def pack():
    dest=ROOT/'NY-open-data.zip'
    ev=pd.read_csv(CACHE/'events.csv')
    eligible=ev[(ev.date>=START_QUOTES)&(ev.aim>0)]
    days=eligible.groupby('date')[['when','end']].min()
    n=0
    with zipfile.ZipFile(dest,'w',compression=zipfile.ZIP_STORED) as z:
        def add(name,data):
            z.writestr(zipfile.ZipInfo(name,(2026,12,17,0,0,0)),data)
        for f in [PACK,ROOT/'sessions.csv']:
            add(f.name,f.read_bytes())
        add('quote_status.json',json.dumps({k:dict(bad=v['bad']) for k,v in status().items() if k>=START_QUOTES}).encode())
        for key,a in days.iterrows():
            q=daily(key)
            i,j=q['ms'].searchsorted(np.array([a.when%1440,a.end-a.when+a.when%1440])*60000)
            assert i<j<len(q),key
            raw=q[i:j+1]
            n+=len(raw)
            # Full path from the first confirmed candidate to cash cutoff, including all intervening ticks.
            buf=io.BytesIO()
            vals={}
            for k in ('ms','bid','ask'):
                dif=np.diff(raw[k])
                vals[k]=dif.astype('i2' if dif.min()>=-32768 and dif.max()<=32767 else 'i4')
            vals['start']=np.array([raw[k][0] for k in ('ms','bid','ask')],dtype='i4')
            np.savez_compressed(buf,**vals)
            check=unpack_day(io.BytesIO(buf.getvalue()))
            assert all(np.array_equal(check[k],raw[k]) for k in ('ms','bid','ask'))
            add('tape/'+key+'.npz',buf.getvalue())
    print(len(days),n,dest.stat().st_size,digest(dest))
    (OUT/'portable.json').write_text(json.dumps({'sessions':len(days),'quotes':n,'sha256':digest(dest),'bytes':dest.stat().st_size},indent=2))
def unpack_day(f):
    with np.load(f,allow_pickle=False) as z:
        out=np.empty(len(z['ms'])+1,dtype=[('ms','i4'),('bid','i4'),('ask','i4')])
        for k,x in zip(out.dtype.names,z['start']):
            out[k][0]=x
            out[k][1:]=np.cumsum(z[k],dtype='i4')+x
        return out
if __name__=='__main__':pack()
