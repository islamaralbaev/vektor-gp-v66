# concrete / painted run-off and pavements (drivable, lower grip) → m_runoff.npy
import numpy as np
from raster import *
from hraster import ftris
im = Image.new('1', (W, H), 0); d = ImageDraw.Draw(im)
for n in ['Object_20', 'Object_21', 'Object_90', 'Object_102', 'Object_103']:
    t = ftris(n); px = (t[:, :, 0] - X0) / RES; pz = (t[:, :, 2] - Z0) / RES
    for k in range(len(t)): d.polygon(list(zip(px[k], pz[k])), fill=1)
np.save('m_runoff.npy', np.packbits(np.array(im), axis=None))
