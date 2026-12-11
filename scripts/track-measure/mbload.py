import numpy as np, json, os
D = os.environ.get('MB_DIR', 'mb')   # world-space triangle dumps from dump.mjs
def tris(name):
    a = np.fromfile(f'{D}/{name}.bin', dtype=np.float32).reshape(-1,3,3)
    return a
