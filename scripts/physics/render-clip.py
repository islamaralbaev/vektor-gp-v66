"""Top-down clip of a recorded race moment (from racecraft-test REC=1):
python3 scripts/physics/render-clip.py rec.json <car id to follow> <t0> <t1> out.mp4 "title"
Draws the track (asphalt, walls, racing line), all cars as coloured boxes with names, the followed car centred.
"""
import json, math, sys, subprocess, os, tempfile
from PIL import Image, ImageDraw, ImageFont

rec_path, follow, t0, t1, out, title = sys.argv[1], int(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4]), sys.argv[5], sys.argv[6]
R = json.load(open(rec_path))
names = {int(i): (n, c) for i, n, c in R['names']}
px, pz, nx, nz, wl, wr, hw, rx = (R[k] for k in ('px', 'pz', 'nx', 'nz', 'wl', 'wr', 'hw', 'rx'))
n = len(px)
W, H, SC = 960, 540, 5.0   # px per metre
try:
    F = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 15)
    FB = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 20)
except Exception:
    F = FB = ImageFont.load_default()

def colour(c):
    try:
        c = c.lstrip('#'); return tuple(int(c[i:i + 2], 16) for i in (0, 2, 4))
    except Exception:
        return (200, 200, 200)

rows = [r for r in R['rec'] if t0 <= r[0] <= t1]
tmp = tempfile.mkdtemp()
cam = None
for k, row in enumerate(rows):
    cars = [row[1 + 7 * j: 8 + 7 * j] for j in range((len(row) - 1) // 7)]
    me = next(c for c in cars if c[0] == follow)
    # camera: centred on the followed car, rotated so it drives up the screen (smoothed)
    yaw = me[3]
    if cam is None: cam = [me[1], me[2], yaw]
    cam[0] += (me[1] - cam[0]) * 0.5; cam[2] = me[2] if False else cam[2]
    cam = [me[1], me[2], cam[2] + math.atan2(math.sin(yaw - cam[2]), math.cos(yaw - cam[2])) * 0.15]
    ca, sa = math.cos(cam[2]), math.sin(cam[2])
    def P(x, z):
        dx, dz = x - cam[0], z - cam[1]
        # car heading = (sin yaw, cos yaw) in (x, z); screen up = heading
        fwd = dx * sa + dz * ca
        right = -(dx * ca - dz * sa)
        return (W / 2 + right * SC, H * 0.62 - fwd * SC)
    im = Image.new('RGB', (W, H), (46, 82, 46))
    d = ImageDraw.Draw(im)
    # nearby track samples
    near = [i for i in range(n) if abs(px[i] - cam[0]) < 160 and abs(pz[i] - cam[1]) < 160]
    def strip(a, b, fill):
        for i in near:
            j = (i + 1) % n
            q = [P(px[i] + nx[i] * a(i), pz[i] + nz[i] * a(i)), P(px[j] + nx[j] * a(j), pz[j] + nz[j] * a(j)),
                 P(px[j] + nx[j] * b(j), pz[j] + nz[j] * b(j)), P(px[i] + nx[i] * b(i), pz[i] + nz[i] * b(i))]
            d.polygon(q, fill=fill)
    strip(lambda i: wl[i], lambda i: -wr[i], (120, 120, 112))         # run-off
    strip(lambda i: hw[i], lambda i: -hw[i], (58, 58, 62))            # asphalt
    strip(lambda i: hw[i], lambda i: hw[i] - 0.4, (235, 235, 235))    # edge lines
    strip(lambda i: -hw[i] + 0.4, lambda i: -hw[i], (235, 235, 235))
    for i in near:
        j = (i + 1) % n
        d.line([P(px[i] + nx[i] * rx[i], pz[i] + nz[i] * rx[i]), P(px[j] + nx[j] * rx[j], pz[j] + nz[j] * rx[j])], fill=(90, 140, 200), width=1)
        for w in (wl[i], -wr[i]):
            d.line([P(px[i] + nx[i] * w, pz[i] + nz[i] * w), P(px[j] + nx[j] * (wl[j] if w > 0 else -wr[j]), pz[j] + nz[j] * (wl[j] if w > 0 else -wr[j]))], fill=(200, 200, 200), width=3)
    for c in cars:
        cid, x, z, yw, kmh, em, ot = c
        if abs(x - cam[0]) > 120 or abs(z - cam[1]) > 120: continue
        L2, W2 = 2.8, 0.95
        fx, fz, rx_, rz = math.sin(yw), math.cos(yw), math.cos(yw), -math.sin(yw)
        pts = [P(x + fx * a + rx_ * b, z + fz * a + rz * b) for a, b in ((L2, W2), (L2, -W2), (-L2, -W2), (-L2, W2))]
        nm, col = names.get(int(cid), ('?', '#888'))
        d.polygon(pts, fill=colour(col), outline=(255, 255, 255) if cid == follow else (20, 20, 20))
        nose = P(x + fx * L2, z + fz * L2); d.ellipse([nose[0] - 3, nose[1] - 3, nose[0] + 3, nose[1] + 3], fill=(255, 255, 255))
        cx, cy = P(x, z)
        tag = nm.split(' ')[0] + (' ⚠' if em else '') + (' ▲' if ot else '')
        d.text((cx + 14, cy - 8), f'{tag} {int(kmh)}', fill=(255, 255, 120) if cid == follow else (240, 240, 240), font=F)
    d.rectangle([0, 0, W, 34], fill=(0, 0, 0))
    d.text((12, 6), title, fill=(255, 255, 255), font=FB)
    d.text((W - 110, 8), f'{row[0]:.1f} s', fill=(200, 200, 200), font=F)
    d.text((12, H - 24), '▲ = quvib o‘tish rejimi   ⚠ = favqulodda reaksiya   oq ramka = kuzatilayotgan mashina', fill=(230, 230, 230), font=F)
    im.save(f'{tmp}/f{k:05d}.png')
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', '20', '-i', f'{tmp}/f%05d.png', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-crf', '23', out], check=True)
print('wrote', out, len(rows), 'frames')
