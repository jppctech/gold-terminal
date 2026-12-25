"""Resumable official 2B snapshot for CPU validation. Pin both large objects."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import hashlib, time
import requests

BASE='https://huggingface.co/Qwen/Qwen3.5-2B/resolve/15852e8c16360a2fea060d615a32b45270f8a8fc/'
OUT=Path(__file__).resolve().parent.parent/'private/vision-7/2b'
def download(name,total,sha):
    if (OUT/name).exists() and (OUT/name).stat().st_size==total:
        assert hashlib.file_digest((OUT/name).open('rb'),'sha256').hexdigest()==sha
        return
    step=8*1024**2
    folder=OUT/'parts'/name
    folder.mkdir(exist_ok=True,parents=True)
    def get(i):
        start=i*step
        end=min(start+step,total)-1
        path=folder/str(i)
        if path.exists() and path.stat().st_size==end-start+1:return path
        for attempt in range(5):
            try:
                with requests.get(BASE+name+'?download=true',headers={'Range':f'bytes={start}-{end}'},timeout=(15,50)) as r:
                    if r.status_code!=206 or r.headers.get('Content-Range')!=f'bytes {start}-{end}/{total}' or len(r.content)!=end-start+1:
                        raise OSError(f'HTTP {r.status_code} unexpected data')
                    path.write_bytes(r.content)
                    return path
            except (requests.RequestException,OSError):
                if attempt==4:raise RuntimeError(f'part {i} failed') from None
                time.sleep(2**attempt)
    with ThreadPoolExecutor(max_workers=10) as exe:
        parts=list(exe.map(get,range((total+step-1)//step)))
    stage=OUT/(name+'.tmp')
    with stage.open('wb') as f:
        for p in parts:f.write(p.read_bytes())
    with stage.open('rb') as f:assert hashlib.file_digest(f,'sha256').hexdigest()==sha
    stage.replace(OUT/name)
    print('Verified',name,flush=True)
if __name__=='__main__':
    download('tokenizer.json',12807982,'5f9e4d4901a92b997e463c1f46055088b6cca5ca61a6522d1b9f64c4bb81cb42')
    download('model.safetensors-00001-of-00001.safetensors',4548221488,'aa33250c4fc64891ddfaba3a314fd9542ea371843c387178b425fbcc5ed680b1')
