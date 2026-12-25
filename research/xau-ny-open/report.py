"""Build a local, self-contained chart review with no network dependencies."""
import json
import pandas as pd
from strategy import ROOT,OUT,hm,epoch,market,calendar
def build():
    t,x=market()
    entries=pd.read_csv(OUT/'quotes_base_recent.csv')
    days=calendar().set_index('date')
    data=[]
    for r in entries.to_dict(orient='records'):
        date=r['date']
        begin=int(days.loc[date,'start'])
        end=int(days.loc[date,'deadline'])
        i,j=t.searchsorted([begin,end+1])
        r['m']=[[int(u-begin+570)]+list(map(int,x[k,:4])) for k,u in enumerate(t[i:j],start=i)]
        data.append(r)
    performance=pd.read_csv(OUT/'performance.csv')
    base=performance[(performance['source']=='quotes')&(performance.screen=='rule')&(performance.side=='Both')&(performance.cost=='base')].iloc[0]
    assert len(data)==base.n==134 and abs(entries.net_usd.sum()-base.net)<.01 and base.targets==9
    assert ((entries.result=='Stop')&(entries.best_mark_usd>=98.8)).sum()==20
    out=(ROOT/'viewer.html.in').read_text(encoding='utf8')
    out=out.replace('@@TAPE@@',json.dumps(data,separators=(',',':'),allow_nan=False))
    out=out.replace('@@APP@@',(ROOT/'viewer.js').read_text(encoding='utf8'))
    out=out.replace('@@CSS@@',(ROOT/'viewer.css').read_text(encoding='utf8'))
    dest=ROOT/'NY-open-review.html'
    dest.write_text(out,encoding='utf8')
    print(len(data),'replays',dest.stat().st_size,'bytes')
if __name__=='__main__':build()
