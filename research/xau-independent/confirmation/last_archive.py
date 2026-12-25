"""Build a final isolated 2010 test from the same pinned public feed."""
from pathlib import Path
import json
from concurrent.futures import ThreadPoolExecutor

root = Path(__file__).resolve().parents[1] / 'private' / 'confirmation-5'
# The frozen collector revalidates the preceding archive on import.
assert (root/'second-archive.json').exists()
from reserve import fetch, src

with ThreadPoolExecutor(4) as pool:
    months = list(pool.map(fetch, [(2010, m) for m in range(1, 13)]))
record = dict(source=src['source'], commit=src['commit'], files=months)
dest = root/'last-archive.json'
if dest.exists():
    assert json.loads(dest.read_text()) == record
else:
    with dest.open('x') as f:
        json.dump(record, f, indent=2)
print('2010', len(months), 'months', sum(v[2] for v in months), 'paired quotes')
