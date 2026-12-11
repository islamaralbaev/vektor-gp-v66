# footprints of buildings, grandstands and pit buildings (walls may not be pushed into them) → m_bld.npy
# and of the pit garages (087) → m_garage.npy
import json
from raster import *
meta = json.load(open(os.path.join(os.environ.get('MB_DIR', 'mb'), 'meta.json')))
def edges(names):
    im = Image.new('1', (W, H), 0); d = ImageDraw.Draw(im)
    for n in names:
        t = tris(n); px = (t[:, :, 0] - X0) / RES; pz = (t[:, :, 2] - Z0) / RES
        for k in range(len(t)):
            pts = list(zip(px[k], pz[k])); d.line(pts + [pts[0]], fill=1, width=2)
    return np.array(im)
bld = [m['name'] for m in meta if m.get('category') in ('building', 'grandstand', 'pit')]
np.save('m_bld.npy', np.packbits(edges(bld), axis=None))
np.save('m_garage.npy', np.packbits(edges(['Object_87']), axis=None))
print('buildings', len(bld))
