/**
 * Generates src/data/tracks/marina_bay.colliders.ts — wall colliders exactly on the track-facing faces of the
 * model's barriers (category wall + fence), AFTER the 0.5 m widening shift (same function as the scene).
 *   npm run measure:colliders   (bundled with esbuild, run with node)
 * Method: rays from the centre line every 0.25 m to both sides against the barrier footprints (vertical triangles
 * that reach road level), hits joined into polylines (break at gaps), simplified to ≤ 2 cm.
 */
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { buildTrack } from '../../src/tracks/buildTrack';
import { TRACK } from '../../src/data/tracks/marina_bay';
import { shiftIndex, wallShiftAt } from '../../src/tracks/model/wallShift';

const ROOT = path.resolve(process.argv[2] ?? '.');
const GLB = path.join(ROOT, 'public/models/tracks/marina_bay_named.glb');
const OUT = path.join(ROOT, 'src/data/tracks/marina_bay.colliders.ts');
const Y_OFF = TRACK.model?.yOffset ?? 0;

const t = buildTrack({ ...TRACK, colliders: undefined });
const ix = shiftIndex(t);

// ---- barrier footprints (2D segments) after the shift ----
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(GLB);
const segs: number[] = [];
let tris = 0, kept = 0;
const nearestSample = (x: number, z: number) => {
  let best = 0, bd = Infinity;
  for (let i = 0; i < t.n; i += 1) { const d = (t.px[i] - x) ** 2 + (t.pz[i] - z) ** 2; if (d < bd) { bd = d; best = i; } }
  return best;
};
for (const node of doc.getRoot().listNodes()) {
  const cat = (node.getExtras() as { category?: string }).category;
  if (cat !== 'wall' && cat !== 'fence') continue;
  const mesh = node.getMesh(); if (!mesh) continue;
  const w = node.getWorldMatrix();
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION')!, idx = prim.getIndices();
    const cnt = idx ? idx.getCount() : pos.getCount();
    const v = [0, 0, 0];
    const world = (k: number) => {
      pos.getElement(idx ? idx.getScalar(k) : k, v);
      const x = w[0] * v[0] + w[4] * v[1] + w[8] * v[2] + w[12], y = w[1] * v[0] + w[5] * v[1] + w[9] * v[2] + w[13], z = w[2] * v[0] + w[6] * v[1] + w[10] * v[2] + w[14];
      const sh = wallShiftAt(ix, x, z);
      return sh ? [x + sh[0], y + Y_OFF, z + sh[1]] : [x, y + Y_OFF, z];
    };
    for (let k = 0; k < cnt; k += 3) {
      tris++;
      const P = [world(k), world(k + 1), world(k + 2)];
      const ys = P.map((p) => p[1]);
      const minY = Math.min(...ys), maxY = Math.max(...ys);
      if (maxY - minY < 0.25) continue;                         // flat: tops of barriers, ground parts
      const cx = (P[0][0] + P[1][0] + P[2][0]) / 3, cz = (P[0][2] + P[1][2] + P[2][2]) / 3;
      const road = t.py[nearestSampleFast(cx, cz)];
      if (minY > road + 1.2 || maxY < road + 0.15) continue;   // only what a car can touch
      kept++;
      for (let e = 0; e < 3; e++) {
        const a = P[e], b = P[(e + 1) % 3];
        if (Math.hypot(b[0] - a[0], b[2] - a[2]) < 0.02) continue;
        segs.push(a[0], a[2], b[0], b[2]);
      }
    }
  }
}
function nearestSampleFast(x: number, z: number) {
  const G = ix.G;
  let best = -1, bd = Infinity;
  const gx = Math.floor(x / G), gz = Math.floor(z / G);
  for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const i of ix.grid.get(`${gx + a},${gz + b}`) ?? []) {
    const d = (t.px[i] - x) ** 2 + (t.pz[i] - z) ** 2; if (d < bd) { bd = d; best = i; }
  }
  return best < 0 ? nearestSample(x, z) : best;
}
console.log(`barrier triangles ${tris}, touchable ${kept}, footprint segments ${segs.length / 4}`);
// the raw (shifted) barrier footprints, for the collision tests and debug renders
fs.mkdirSync(path.join(ROOT, 'scripts/track-measure/.work'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'scripts/track-measure/.work/barrier_footprints.bin'), Buffer.from(new Float32Array(segs).buffer));

// ---- grid over the footprint segments ----
const CELL = 4;
const grid = new Map<string, number[]>();
for (let s = 0; s < segs.length / 4; s++) {
  const x1 = segs[s * 4], z1 = segs[s * 4 + 1], x2 = segs[s * 4 + 2], z2 = segs[s * 4 + 3];
  const gx0 = Math.floor(Math.min(x1, x2) / CELL), gx1 = Math.floor(Math.max(x1, x2) / CELL);
  const gz0 = Math.floor(Math.min(z1, z2) / CELL), gz1 = Math.floor(Math.max(z1, z2) / CELL);
  for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) { const k = `${gx},${gz}`; (grid.get(k) ?? grid.set(k, []).get(k)!).push(s); }
}
let lastSeg = -1;
function ray(ox: number, oz: number, dx: number, dz: number, maxT: number) {
  let best = Infinity;
  lastSeg = -1;
  for (let t0 = 0; t0 <= maxT; t0 += CELL * 0.5) {
    const gx = Math.floor((ox + dx * t0) / CELL), gz = Math.floor((oz + dz * t0) / CELL);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const s of grid.get(`${gx + a},${gz + b}`) ?? []) {
      const ax = segs[s * 4], az = segs[s * 4 + 1], ex = segs[s * 4 + 2] - ax, ez = segs[s * 4 + 3] - az;
      const den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-12) continue;
      const qx = ax - ox, qz = az - oz;
      const tt = (qx * ez - qz * ex) / den, u = (qx * dz - qz * dx) / den;
      if (tt > 0.5 && tt < best && u >= 0 && u <= 1) { best = tt; lastSeg = s; }
    }
    if (best < t0) break;
  }
  return best <= maxT ? best : Infinity;
}

// ---- rays every metre, both sides ----
const STEP = 0.25;
const hitSegs = new Set<number>();
const lines: number[][] = [];
const stats = { L: 0, R: 0, samples: 0 };
for (const side of [1, -1]) {
  let cur: number[] = [], prevT = 0;
  const flush = () => { if (cur.length >= 4) lines.push(simplify(cur, 0.02)); cur = []; };
  const total = Math.floor(t.length / STEP);
  for (let q = 0; q <= total; q++) {
    const s = (q * STEP) % t.length;
    const f = s / t.spacing, i = Math.floor(f) % t.n, j = (i + 1) % t.n, a = f - Math.floor(f);
    const cx = t.px[i] + (t.px[j] - t.px[i]) * a, cz = t.pz[i] + (t.pz[j] - t.pz[i]) * a;
    let nx = t.nx[i] + (t.nx[j] - t.nx[i]) * a, nz = t.nz[i] + (t.nz[j] - t.nz[i]) * a;
    const l = Math.hypot(nx, nz); nx /= l; nz /= l;
    const hit = ray(cx, cz, nx * side, nz * side, 60);
    if (side > 0) stats.samples++;
    if (!Number.isFinite(hit)) { flush(); continue; }
    if (side > 0) stats.L++; else stats.R++;
    hitSegs.add(lastSeg);
    const hx = cx + nx * side * hit, hz = cz + nz * side * hit;
    if (cur.length) {
      const px = cur[cur.length - 2], pz = cur[cur.length - 1];
      if (Math.hypot(hx - px, hz - pz) > 0.8 || Math.abs(hit - prevT) > 0.5) flush();
    }
    cur.push(hx, hz); prevT = hit;
  }
  flush();
}

/** Douglas–Peucker on a flat [x, z, …] polyline. */
function simplify(p: number[], tol: number): number[] {
  const n = p.length / 2;
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let md = 0, mi = -1;
    const ax = p[a * 2], az = p[a * 2 + 1], ex = p[b * 2] - ax, ez = p[b * 2 + 1] - az, el = Math.hypot(ex, ez) || 1;
    for (let k = a + 1; k < b; k++) { const d = Math.abs((p[k * 2] - ax) * ez - (p[k * 2 + 1] - az) * ex) / el; if (d > md) { md = d; mi = k; } }
    if (md > tol && mi > 0) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  const out: number[] = [];
  for (let k = 0; k < n; k++) if (keep[k]) out.push(+p[k * 2].toFixed(3), +p[k * 2 + 1].toFixed(3));
  return out;
}

// ---- colliders = the exact barrier edges the rays hit (no chords, no smoothing), chained where they touch ----
const exact: number[][] = [];
{
  const k = (x: number, z: number) => `${x.toFixed(3)},${z.toFixed(3)}`;
  const list: [number, number, number, number][] = [];
  const seen = new Set<string>();
  for (const s of hitSegs) {
    const q: [number, number, number, number] = [segs[s * 4], segs[s * 4 + 1], segs[s * 4 + 2], segs[s * 4 + 3]];
    const id = [k(q[0], q[1]), k(q[2], q[3])].sort().join('|');
    if (seen.has(id)) continue;
    seen.add(id); list.push(q);
  }
  // chain: endpoint → segments
  const ends = new Map<string, number[]>();
  list.forEach((q, i) => { for (const e of [k(q[0], q[1]), k(q[2], q[3])]) (ends.get(e) ?? ends.set(e, []).get(e)!).push(i); });
  const used = new Uint8Array(list.length);
  for (let i = 0; i < list.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const pts: number[] = [list[i][0], list[i][1], list[i][2], list[i][3]];
    for (const dir of [1, 0]) {               // grow at the tail, then at the head
      for (;;) {
        const x = dir ? pts[pts.length - 2] : pts[0], z = dir ? pts[pts.length - 1] : pts[1];
        const next = (ends.get(k(x, z)) ?? []).find((j) => !used[j]);
        if (next === undefined) break;
        used[next] = 1;
        const q = list[next];
        const other = k(q[0], q[1]) === k(x, z) ? [q[2], q[3]] : [q[0], q[1]];
        if (dir) pts.push(other[0], other[1]); else pts.unshift(other[0], other[1]);
      }
    }
    exact.push(simplify(pts, 0.005).map((v) => +v.toFixed(3)));
  }
}
lines.length = 0;
lines.push(...exact);
const segCount = lines.reduce((a, l) => a + l.length / 2 - 1, 0);
console.log(`rays: ${stats.samples} per side, hits L ${(100 * stats.L / stats.samples).toFixed(1)}% R ${(100 * stats.R / stats.samples).toFixed(1)}%; ${lines.length} polylines, ${segCount} collider segments (exact barrier edges)`);
const body = lines.map((l) => '    [' + l.join(',') + ']').join(',\n');
fs.writeFileSync(OUT, `/**
 * GENERATED by scripts/track-measure/colliders-entry.ts (npm run measure:colliders) — do not edit.
 * Wall colliders = the track-facing edges of the model's barriers (category wall + fence: 023, 076–081, 008, 010)
 * after the 0.5 m widening shift, found by rays from the centre line every 0.25 m. Exact geometry, no smoothing:
 * ${lines.length} polylines, ${segCount} segments.
 */
export const MARINA_COLLIDERS = {
  height: 1.5,
  lines: [
${body},
  ],
};
`);
console.log('wrote', path.relative(ROOT, OUT), (fs.statSync(OUT).size / 1024).toFixed(0), 'KB');
