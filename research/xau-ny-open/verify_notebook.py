"""Execute the same notebook with a temporary, isolated copy of its packaged inputs."""
from pathlib import Path
import json,sys
import matplotlib
matplotlib.use('Agg')
import numpy as np
import pandas as pd
source=next(Path('.').glob('XAUUSD NY*.ipynb'))
cells=json.loads(source.read_text(encoding='utf-8'))['cells']
state={'display':lambda *args:None,'__name__':'__main__'}
for cell in cells:
    if cell['cell_type']=='code':
        program=compile(''.join(cell['source']),cell['id'],'exec')
        exec(program,state)
work=state['work']
for f in Path('results').glob('*.csv'):
    copy=work/'results'/f.name
    if copy.is_file():
        assert f.read_bytes()==copy.read_bytes(),f
print('Identical tables from packaged market data')
