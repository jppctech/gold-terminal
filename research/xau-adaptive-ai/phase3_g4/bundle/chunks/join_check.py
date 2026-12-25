
import hashlib, glob
parts = sorted(glob.glob('/content/g4_*.bin'))
buf = b''.join(open(p, 'rb').read() for p in parts)
open('/content/g4_dataset.npz', 'wb').write(buf)
h = hashlib.sha256(buf).hexdigest()
print('REMOTE bytes:', len(buf), 'sha256 match:', h == 'bf6870d381f6da4d328404c242ef4b267796878360983200fd8abec70b1a35e9', h)
import torch; print('GPU:', torch.cuda.get_device_name(0), 'VRAM GB:', round(torch.cuda.get_device_properties(0).total_memory/1e9, 1))
