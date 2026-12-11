#!/usr/bin/env python3
"""Alp Halqasi: build src/data/tracks/alp_halqasi.ts from data-sources/shpilberg_track.json (see data-sources/README.md)."""
import json, math, os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
d = json.load(open(os.path.join(ROOT, 'data-sources/shpilberg_track.json')))
P = d['points']; n = len(P)
X = [p['x'] for p in P]; Z = [p['z'] for p in P]; Y = [p['y'] for p in P]; WL = [p['wLeft'] for p in P]; WR = [p['wRight'] for p in P]
S = [p['s'] for p in P]

# the climb T1 → T3: the source's estimated profile rises ~3 % all the way; the same heights (T1 ≈ +10 m, T3 ≈ +40 m)
# with the climb concentrated on the run after T1 (≈ 8 %) so it is visibly steep, easing into T3
def ease(u): return 0.5 - 0.5 * math.cos(math.pi * max(0.0, min(1.0, u)))
KEY = [(450, None), (560, 12.0), (1000, 37.0), (1300, 39.4), (1393, None)]
y450 = Y[int(450 / 2)]; y1393 = Y[int(1393 / 2)]
KEY[0] = (450, y450); KEY[-1] = (1393, y1393)
for i in range(n):
    s = S[i]
    if 450 <= s <= 1393:
        for (s0, a), (s1, b) in zip(KEY, KEY[1:]):
            if s0 <= s <= s1: Y[i] = a + (b - a) * ease((s - s0) / (s1 - s0)); break

def circ_smooth(a, sigma):
    r = int(sigma * 3); w = [math.exp(-0.5 * (k / sigma) ** 2) for k in range(-r, r + 1)]; sw = sum(w)
    return [sum(w[k + r] * a[(i + k) % n] for k in range(-r, r + 1)) / sw for i in range(n)]
Ys = circ_smooth(Y, 12)                                   # ≈ 24 m: no bumps
Ws = circ_smooth([a + b for a, b in zip(WL, WR)], 10)
As = circ_smooth([(a - b) / 2 for a, b in zip(WL, WR)], 10)
CX = []; CZ = []
for i in range(n):
    a = (i - 1) % n; b = (i + 1) % n
    tx = X[b] - X[a]; tz = Z[b] - Z[a]; l = math.hypot(tx, tz); tx /= l; tz /= l
    lx, lz = tz, -tx                                      # left of the driving direction (x east, z south, y up)
    CX.append(X[i] + lx * As[i]); CZ.append(Z[i] + lz * As[i])
idx = list(range(0, n, 4))                                # a control point every 8 m
apex = {}
for t in d['turns']:
    apex[min(idx, key=lambda i: abs(S[i] - t['s_apex_m']))] = t
gravel = {1, 3, 4, 9, 10}
lines = []
for i in idx:
    s = '{ x: %.2f, z: %.2f, y: %.2f, w: %.2f' % (CX[i], CZ[i], Ys[i], Ws[i])
    if i in apex:
        t = apex[i]; s += ", label: 'T%d'" % t['n']
        if t['n'] in gravel: s += ", runoff: 'gravel', runoffWidth: 24"
    lines.append(s + ' }')
zones = d['straight_mode_zones']
tpl = open(os.path.join(ROOT, 'scripts/tracks/alp_halqasi.template.ts')).read()
out = tpl.replace('/*WING*/', ', '.join('{ start: %d, end: %d }' % (z['start_s_m'], z['end_s_m']) for z in zones))
out = out.replace('/*POINTS*/', (',\n    ').join(lines))
open(os.path.join(ROOT, 'src/data/tracks/alp_halqasi.ts'), 'w').write(out)
print(len(lines), 'control points')
