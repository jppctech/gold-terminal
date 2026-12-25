"""Resume slow public downloads with individually checked pieces and full LFS verification."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import requests,hashlib,time
out=Path(__file__).resolve().parent.parent/'private'/'decision-9'
out.mkdir(parents=True,exist_ok=True)
def fetch(path):
    repo,rev,group=path
    files=requests.get(f'https://huggingface.co/api/datasets/{repo}/tree/{rev}/{group}',timeout=40).json()
    for f in files:
        if not f['path'].endswith(('.parquet','M1_2009.csv')):continue
        dest=out/Path(f['path']).name
        size=f['size']
        checksum=f['lfs']['oid']
        if dest.exists():
            assert hashlib.sha256(dest.read_bytes()).hexdigest()==checksum
            continue
        # Verify the complete object against the pinned revision before use.
        def part(i):
            end=min(size,i+1048576)-1
            piece=out/(dest.name+str(i)+'.piece')
            if piece.exists() and piece.stat().st_size==end-i+1:return piece.read_bytes()
            for tries in range(3):
                if dest.exists():return None
                try:
                    with requests.get(f"https://huggingface.co/datasets/{repo}/resolve/main/{f['path']}",
                        headers={'Range':f'bytes={i}-{end}'},timeout=25,stream=True) as r:
                        if r.status_code!=206 or r.headers.get('Content-Range')!=f'bytes {i}-{end}/{size}':
                            raise ValueError('Invalid range')
                        v=bytearray()
                        start=time.monotonic()
                        for chunk in r.iter_content(65536):
                            v.extend(chunk)
                            if time.monotonic()-start>35:raise TimeoutError('Slow part')
                        assert len(v)==end-i+1
                        piece.write_bytes(v)
                        return v
                except (requests.RequestException,TimeoutError,ValueError):
                    if tries==2:raise
                    time.sleep(2)
        with ThreadPoolExecutor(4) as pool:
            parts=list(pool.map(part,range(0,size,1048576)))
        if dest.exists():continue
        b=b''.join(parts)
        assert len(b)==size and hashlib.sha256(b).hexdigest()==checksum
        tmp=out/(dest.name+'.new')
        tmp.write_bytes(b)
        tmp.replace(dest)
        print(dest.name,len(b),flush=True)
if __name__=='__main__':
    fetch(('Adhitiad/xauusd-2009-2026','ee8d4dcfb4190903b253fa69ce7d5707ac9b6a0b',''))
    for m in (10,11,12):
        fetch(('Arpanbh/xauusd-ticks','de2b2a3f76b7e715e28a9074c2aa91247624a4a5',f'year=2024/month={m}'))
