"""Draw only the closed, normalized prefix used at the decision."""
from PIL import Image,ImageDraw

def chart(row):
    prices,candidates=row
    colors=['#703aba','#2479d1','#db8410','#cb3185']
    w,h=384,192
    lo=min([c[2] for c in prices]+[v[2] for v in candidates])
    hi=max([c[1] for c in prices]+[v[3] for v in candidates])
    def y(z):return round(5+(hi-z)*(h-10)/max(hi-lo,1))
    def x(i):return w-4-3*(len(prices)-1-i)
    img=Image.new('RGB',(w,h),'white')
    g=ImageDraw.Draw(img,'RGBA')
    for j in range(0,192,24):g.line((0,j,w,j),'#eaeef2')
    lines=[]
    for i,(side,age,low,high) in enumerate(candidates):
        color=colors[i]
        a=x(max(0,len(prices)-1-age))
        tag=chr(65+i)
        top,bottom=y(high),y(low)
        g.rectangle((a,top,w-1,bottom),fill=color+'1f',outline=color+'ab')
        g.text((3+i*13,min(178,max(0,top-5))),tag,fill=color)
        if age<len(prices):g.ellipse((a-3,top-3,a+3,top+3),fill=color)
        lines.append(f"{tag} {'demand' if side>0 else 'supply'} {age} {low} {high}")
    for j,(o,high,low,c) in enumerate(prices):
        a=x(j)
        color='#007963' if c>=o else '#da354b'
        g.line((a,y(high),a,y(low)),color)
        g.rectangle((a-1,min(y(o),y(c)),a,max(y(o),y(c))),fill=color)
    prompt=("XAUUSD M5. Which earlier defended launch owns the last test? "
            "Use departure, intervening swing and retest. Lines give side, age in bars, low and high relative to last close. "
            "Typical range 100. Choose one listed letter or N for none.\n"+'\n'.join(lines))
    return img,prompt

def batch(processor,rows):
    images,texts=[],[]
    for r in rows:
        im,question=chart(r)
        messages=[{'role':'user','content':[{'type':'image'},{'type':'text','text':question}]}]
        texts.append(processor.apply_chat_template(messages,tokenize=False,add_generation_prompt=True,enable_thinking=False))
        images.append(im)
    processor.tokenizer.padding_side='left'
    return processor(text=texts,images=images,padding=True,return_tensors='pt')
