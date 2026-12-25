import subprocess as sp, pathlib,sys,shutil
root=pathlib.Path('/content/r7')
shutil.copyfile('/content/reviews.gz',root/'reviews.gz')
for size in ['4','2']:
    for batch_size in [6,2]:
        print('Starting',size,batch_size,flush=True)
        status=sp.run([sys.executable,'-u','/content/fit.py',size,str(batch_size)],cwd=root)
        if status.returncode==0: break
    else: raise RuntimeError('fit failed '+size)
