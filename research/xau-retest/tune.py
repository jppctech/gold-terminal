"""One-at-a-time perturbations. Scores are from development only."""
from families import *
from dataclasses import replace
FOCUS=['Swing control','Bidirectional range','Trend and supply','Three sources']
def neighbors(ref):
    yield 'reference',ref
    for k,vals in {'min_atr':[300,350,450,500,600],'max_atr':[750,1000,1200],
        'max_age':[240,480],'min_wait':[2,3],'near':[100,150,200,250],
        'max_spread':[25,35,45],'first':[2,6,10,12,14],'finish':[17,18,20],
        'delay':[1,2],'cap':[1,3],'cool':[15,60]}.items():
        for v in vals:
            if getattr(ref,k)!=v:yield k+'='+str(v),replace(ref,**{k:v})
    for k,vals in {'stop':[250,275,315,350,400],'max_hold':[60,90,150,180],
        'mode':['Adaptive','Structure'],'target':[1100,1200,1350]}.items():
        for v in vals:
            if getattr(ref.stop,k)!=v:
                yield 'plan.'+k+'='+str(v),replace(ref,stop=replace(ref.stop,**{k:v}))
    for k,vals in {'departure':[.8,1.2,1.4],'band':[.08,.16,.20],'confirm':[6,9,15,20],
        'life_factor':[.5,1.5,2.0],'shift':[2,4,5],'max_breach':[.30,.8]}.items():
        for v in vals:
            if getattr(ref.detector,k)!=v:
                yield 'zone.'+k+'='+str(v),replace(ref,detector=replace(ref.detector,**{k:v}))
def digest(t,e):
    return hashlib.sha256(b''.join(a[['when','d','sl','tp','out','net']].to_numpy(dtype='i8').tobytes() for a in [t,e])).hexdigest()[:20]
def main():
    m=Market(until=TUNE)
    s=prep_dev()
    tab=[]
    settings=[list(neighbors(Params(family=f,first=8))) for f in FOCUS]
    previous=Detector()
    for group in zip(*settings):
        detector=group[0][1].detector
        if detector!=previous:
            print('recompute',group[0][0],flush=True)
            s=signals_for(m,detector)
            previous=detector
        for key,p in group:
            t,e=interpret(m,s,p)
            score=summary(t,e)
            row=dict(family=p.family,test=key,case=digest(t,e),**score)
            tab.append(row)
    df=pd.DataFrame(tab)
    df['distinct']=~df[['family','case']].duplicated()
    df.to_csv(OUT/'sensitivity_dev.csv',index=False)
    x=df[df.distinct]
    for group,y in x.groupby('family'):
        print(group,len(y),'dev+',int((y.all_net>0).sum()),'stress+',int((y.all_stressnet>0).sum()),'late+',int((y.late_net>0).sum()),'late stressed+',int((y.late_stressnet>0).sum()))
        print(y[['test','all_n','all_expect','all_stressexpect','late_n','late_expect','late_stressexpect']].sort_values('all_stressexpect',ascending=False).head(4).round(2).to_string(index=False))
if __name__=='__main__':main()
