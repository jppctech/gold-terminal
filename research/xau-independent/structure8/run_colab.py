import subprocess
print(subprocess.check_output(['python','/content/fit.py','/content/training.gz','/content/gpu.json','cuda'],text=True))
