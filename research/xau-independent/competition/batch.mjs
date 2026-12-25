// CLI equivalent of the notebook. The export returns on standard output
// before the disposable Colab runtime is released.
import {readFileSync,writeFileSync} from 'node:fs';
import {get,file} from './io.mjs';
const id=get('manifest.json').digest.slice(0,10);
const cells=get('Tickspire-competition-'+id+'.ipynb').cells;
const code=cells.slice(1,-1).map(c=>c.source.join('')).join('\n\n');
const exportLine='print("COMPETITION_EXPORT",check+"."+base64.b64encode(gzip.compress(dest.read_bytes())).decode(),flush=True)';
writeFileSync(file('training.py'),code+'\n'+exportLine+'\n');
