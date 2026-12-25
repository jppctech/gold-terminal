// Verify both sides of the Colab handoff before installing any reference data.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { compileCoach } from '../../lib/xau-coach-model.mjs';

const file = name => new URL(name, import.meta.url);
const read = name => JSON.parse(readFileSync(file(name)));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const dataset = readFileSync(file('features.json.gz'));
const bundle = JSON.parse(gunzipSync(dataset));
const training = read('training-set.json');
const library = read('library.json');
const cases = read('case-index.json');
const modelFile = '../../lib/xau-coach-reviewed.json';
const libraryFile = '../../lib/xau-coach-cases.json';
const candidate = process.argv[2];
const weights = readFileSync(candidate ? candidate : file(modelFile));
const model = JSON.parse(weights);
assert.equal(model.digest, digest(dataset));
assert.equal(model.digest, training.digest);
const coach = compileCoach(model, {library});
const notebook = read('XAU-zone-coach-reviewed.ipynb');
const cell = notebook.cells[1].source.join('');
const encoded = cell.split('b64decode(')[1].split(')')[0].replace(/[\s']/g,'');
assert.equal(digest(Buffer.from(encoded, 'base64')), model.digest);
assert.equal(notebook.cells[3].source.join(''), readFileSync(file('train.py'),'utf8'));
const deltas = {};
for (const name of ['zone', 'entry']) {
  const head = model.heads[name];
  const rows = bundle[name].validation;
  assert.equal(head.probes.length, 8);
  assert.ok(head.validation > 0 && head.constant > 0);
  const errors = head.probes.map((p,i)=>Math.abs(coach[name].score(rows[i].slice(2))-p));
  deltas[name] = Math.max(...errors);
  assert.ok(deltas[name]<1e-6);
}
assert.equal(library.training.entries, bundle.entry.fit.length);
assert.equal(library.training.zones, bundle.zone.fit.length);
assert.equal(library.training.reviewZones, bundle.zone.review.length);
assert.equal(library.training.reviewEntries, bundle.entry.review.length);
assert.equal(library.examples.length,7);
assert.equal(library.examples.filter(row=>row.kept).length, bundle.entry.review.length);
assert.ok(library.examples.every(row=>[row.quote,row.stop,row.target,row.close,row.prior].every(Number.isFinite)));
const example = id => cases.find(row=>row.id===id);
assert.equal(example('36 near miss').hit, false);
assert.equal(example('36 near miss').zoneLabel, 0);
assert.equal(example('36 comparison').zoneLabel, null);
assert.ok(cases.filter(row=>row.zoneLabel===1).every(row=>row.hit));
for (const row of cases) {
  if (row.image?.sha256) {
    assert.equal(digest(readFileSync(file('../xau-trade-journal/'+row.image.name))), row.image.sha256);
  }
}
if (candidate) {
  assert.equal(process.argv[3],'--install','Use --install explicitly to replace the local review.');
  writeFileSync(file(modelFile), weights);
  writeFileSync(file(libraryFile), readFileSync(file('library.json')));
}
assert.deepEqual(read(libraryFile),library);
console.log({id:coach.id, mode:coach.mode, device:model.hardware, maximumError:deltas, labels:library.training});
