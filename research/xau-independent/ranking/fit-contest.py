"""Small local residual on top of the frozen structural source selector."""
from fit import fit, Path, torch, json
torch.set_num_threads(2)
root=Path(__file__).parent.parent/'private'/'ranking-3'
artifact=fit((root/'events.gz').read_bytes(),'cpu')
artifact['version']=1
artifact['device']='cpu'
assert artifact['digest']==json.loads((root/'events.json').read_text())['digest']
(root/'contest.json').write_text(json.dumps(artifact,allow_nan=False))
print(artifact['digest'])
