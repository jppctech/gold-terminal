"""Record progress if restarting after an interrupted command. Reuse valid exports."""
from pathlib import Path
from subprocess import Popen,STDOUT,check_output
from time import sleep,time
import hashlib,sys,shutil,os

root=Path('/content/r7')
def running():
    commands=check_output(['ps','-eo','args'],text=True).splitlines()
    return any('/content/fit.py ' in s and 'python' in s.split(' ')[0] for s in commands)
def report():
    for size in ['4','2']:
        out=root/(size+'-out.zip')
        if out.exists():
            print(size,out.stat().st_size,hashlib.sha256(out.read_bytes()).hexdigest(),flush=True)
    print(check_output(['nvidia-smi','--query-gpu=memory.used,utilization.gpu','--format=csv,noheader'],text=True),flush=True)
report()
if running():print('Existing training in progress',flush=True)
elif not (root/'2-out.zip').exists():
    for size in ['4','2']:
        if (root/(size+'-out.zip')).exists():continue
        logfile=root/(size+'-fit.log')
        print('Resuming',size,flush=True)
        with logfile.open('w') as out:
            proc=Popen([sys.executable,'-u','/content/fit.py',size,'8'],cwd=root,stdout=out,stderr=STDOUT)
            while proc.poll() is None:
                sleep(20)
                print(logfile.read_text()[-320:],flush=True)
        if proc.returncode:
            print(logfile.read_text()[-1600:])
            raise RuntimeError('Training interrupted')
        report()
