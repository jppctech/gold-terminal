"""Study B, predefined mechanical checks. Candidate wicks require actual stop clearance."""
from reclaim import *
import hashlib
from dataclasses import asdict
FOLDS_B={'train':(FIRST,sec('2021-01-01')),'check':(sec('2021-01-01'),TUNE),'overall':(FIRST,TUNE)}
LOOKBACKS=[15,30,60,120]
@dataclass(frozen=True)
class Rule:
    n:int=30
    band:str='Midpoint'
    regime:str='Open'
    first:int=2
    atr:int=400
    finish:int=19
    side:int=0
    max_age:int=40
    stop:Bracket=Bracket(room='Wick')
    spread:int=50
    shift:float=.30
    close:float=.35
    touch:int=12
    strict:bool=False
    @classmethod
    def parse(cls,o):
        x=o.copy();x['stop']=Bracket(**o['stop'])
        return cls(**x)
    def sequence(self):
        return Sequence(lookback=self.n,shift_size=self.shift,close_fraction=self.close,touch_window=self.touch)
def rules_mask(s,rule):
    if rule.regime=='M15':
        align=(s.M15_trend>0)&(s.M15_bias>0)
    elif rule.regime=='Reversal':
        align=(s.H1_range<=-.15)&(s.M15_range<=0)
    elif rule.regime=='Dual':
        align=(s.H4_bias>0)&(s.H1_slope>0)
    else:
        align=trend_mask(s,rule.regime)
    guard=base_mask(s,rule.first,rule.atr,rule.finish)&(s.spread<=rule.spread)&(s.sweep_recent<=rule.max_age)
    if rule.side:guard&=(s.d==rule.side)
    if rule.strict:guard&=(s.shift_body>=.75)&(s.wait<=6)
    return guard&align&(s.source==rule.band)
def study(m,s,rule,costs=NORMAL):
    sub=s[rules_mask(s,rule)]
    return schedule(bar_orders(m,sub,rule.stop,costs))
def metrics2(t,u,folds=FOLDS_B):
    row={}
    for period,(start,stop) in folds.items():
        norm=split(t,start,stop);bad=split(u,start,stop)
        v=basic_metrics(norm);b=basic_metrics(bad)
        row.update({period+'_'+k:v[k] for k in ['n','active','win','hit','net','expect','pf','z','dd','streak','daily','best','breach']})
        row.update({period+'_high_'+k:b[k] for k in ['n','net','expect','pf','z']})
    return row
def robust_rank(df):
    df['sample']=(df.train_n>=100)&(df.train_active>=75)&(df.check_n>=40)&(df.check_active>=30)
    df['positive']=(df.train_net>0)&(df.check_net>0)&(df.overall_high_net>0)
    df['score']=.25*(df.train_z+df.train_high_z+df.check_z+df.check_high_z)
    return df.sort_values(['sample','positive','score'],ascending=False,kind='stable')
def mechanical():
    m=Market(until=TUNE)
    rows=[]
    for n in LOOKBACKS:
        s=pd.read_parquet(CACHE/f'second_{n}.parquet')
        assert (s.when<TUNE).all()
        s=s[base_mask(s)].reset_index(drop=True)
        for method in ['Fixed','Adaptive']:
            stop=Bracket(mode=method,room='Wick')
            a=bar_orders(m,s,stop,NORMAL)
            b=bar_orders(m,s,stop,ADVERSE)
            for band,regime,f in product(BANDS,['Open','H1','H4','Reversal'],[2,14]):
                rule=Rule(n,band,regime,f,stop=stop)
                gate=rules_mask(s,rule)
                tab,u=schedule(a[gate]),schedule(b[gate])
                rows.append(dict(n=n,band=band,regime=regime,first=f,mode=method,**metrics2(tab,u)))
        print(n,len(s),flush=True)
    df=robust_rank(pd.DataFrame(rows))
    df.to_csv(OUT/'failed_break_screen.csv',index=False)
    print(len(df),int(df['sample'].sum()),int((df['sample']&df.positive).sum()))
    print(df['n band regime first mode overall_n overall_win overall_hit train_expect check_expect check_high_expect overall_high_net score'.split()].head(12).round(3).to_string(index=False))
if __name__=='__main__':mechanical()
