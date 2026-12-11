/**
 * Collision check for a model circuit: at every corner a test car drives slowly along the OUTSIDE edge, steering
 * into the barrier. Each time it touches a collider, the touching corner of the car is compared with the visible
 * barrier face (the shifted wall/fence footprints). Also run along the pit lane edges. Pass: < 10 cm everywhere.
 *   npm run test:collision
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildTrack } from '../../src/tracks/buildTrack';
import { TRACK } from '../../src/data/tracks/marina_bay';
import { BASE_CAR } from '../../src/data/carSpec';
import { carWallContact } from '../../src/tracks/colliders';
import { createCarState } from '../../src/physics/carPhysics';
import { PhysicsWorld, initPhysics } from '../../src/physics/world';

const ROOT = path.resolve(process.argv[2] ?? '.');
const fp = new Float32Array(fs.readFileSync(path.join(ROOT, 'scripts/track-measure/.work/barrier_footprints.bin')).buffer.slice(0));
const t = buildTrack(TRACK);
const c = t.colliders!;
const CELL = 4, grid = new Map<string, number[]>();
for (let s = 0; s < fp.length / 4; s++) {
  const x1 = fp[s * 4], z1 = fp[s * 4 + 1], x2 = fp[s * 4 + 2], z2 = fp[s * 4 + 3];
  for (let gx = Math.floor(Math.min(x1, x2) / CELL); gx <= Math.floor(Math.max(x1, x2) / CELL); gx++)
    for (let gz = Math.floor(Math.min(z1, z2) / CELL); gz <= Math.floor(Math.max(z1, z2) / CELL); gz++) { const k = `${gx},${gz}`; (grid.get(k) ?? grid.set(k, []).get(k)!).push(s); }
}
/** distance from (x, z) to the nearest visible barrier footprint */
function toBarrier(x: number, z: number) {
  let best = Infinity;
  const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const s of grid.get(`${gx + a},${gz + b}`) ?? []) {
    const ax = fp[s * 4], az = fp[s * 4 + 1], ex = fp[s * 4 + 2] - ax, ez = fp[s * 4 + 3] - az;
    const l2 = ex * ex + ez * ez || 1;
    const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2));
    best = Math.min(best, Math.hypot(x - ax - ex * u, z - az - ez * u));
  }
  return best;
}
const tmp: number[] = [];

/**
 * Sweep a car (2.0 × 5.5 m rectangle) outward from the track edge every 0.5 m along a stretch, at three headings
 * (along the track and ±12°), 1 cm at a time, until it touches a collider. The touching corner is compared with
 * the visible barrier face. Stretches with no barrier (open run-off, gaps) are counted as "open".
 */
function sweep(label: string, s0: number, s1: number, side: 1 | -1, startD: (i: number) => number) {
  const L = t.length;
  let worst = 0, contacts = 0, open = 0, unmatched = 0, wx = 0, wz = 0, samples = 0;
  const len = ((s1 - s0) % L + L) % L;
  for (let a = 0; a <= len; a += 0.5) {
    const s = (((s0 + a) % L) + L) % L;
    const f = s / t.spacing, i = Math.floor(f) % t.n, j = (i + 1) % t.n, w = f - Math.floor(f);
    const cx = t.px[i] + (t.px[j] - t.px[i]) * w, cz = t.pz[i] + (t.pz[j] - t.pz[i]) * w;
    const nx = t.nx[i], nz = t.nz[i];
    const heading = Math.atan2(t.tx[i], t.tz[i]);
    for (const dy of [0, 0.21, -0.21]) {
      samples++;
      let found = false;
      for (let d = startD(i); Math.abs(d) < t.hw[i] + 40; d += side * 0.01) {
        const x = cx + nx * d, z = cz + nz * d;
        const now = { x, z, yaw: heading + dy }, prev = { x: x - nx * side * 0.01, z: z - nz * side * 0.01, yaw: heading + dy };
        const hit = carWallContact(c, now, prev, BASE_CAR.width / 2, BASE_CAR.length / 2, tmp);
        if (hit) {
          contacts++; found = true;
          const err = toBarrier(hit.px, hit.pz);
          if (!Number.isFinite(err)) unmatched++;
          else if (err > worst) { worst = err; wx = hit.px; wz = hit.pz; }
          break;
        }
      }
      if (!found) open++;
    }
  }
  return { label, contacts, open, samples, worst, unmatched, wx, wz };
}

const results: ReturnType<typeof sweep>[] = [];
for (const cn of t.corners) {
  const i = Math.floor(cn.s / t.spacing);
  const side = (t.curv[i] > 0 ? -1 : 1) as 1 | -1;          // outside of the corner
  const wall = side > 0 ? t.wallL : t.wallR;
  void wall;
  results.push(sweep(`${cn.label} (${side > 0 ? 'chap' : 'o‘ng'} tashqi)`, cn.s - 60, cn.s + 60, side, (k) => side * (t.hw[k] - 1.0)));
}
// pit lane: outer edge of the lane, and both junctions
const p = t.pit!;
results.push(sweep('Pit-yo‘lak (garaj tomoni)', p.entryS + 20, p.exitS - 20, p.side, (k) => p.side * (p.mode[k] ? p.laneIn[k] + 1.2 : t.hw[k] - 1.0)));
results.push(sweep('Pit-kirish', p.entryS - 80, p.entryS + 80, p.side, (k) => p.side * (t.hw[k] - 1.0)));
results.push(sweep('Pit-chiqish', p.exitS - 80, p.exitS + 80, p.side, (k) => p.side * (t.hw[k] - 1.0)));

/**
 * The same check with the game's collision engine (Rapier): a car body is pushed sideways into the barrier at
 * 4 m/s every 2 m along each stretch; once it has stopped, the gap between the car's outline and the visible barrier
 * must be under 10 cm (and the car must not have gone through it).
 */
function crosses(x0: number, z0: number, x1: number, z1: number) {
  for (let k = 0; k < c.count; k++) {
    const ax = c.ax[k], az = c.az[k], bx = c.bx[k], bz = c.bz[k];
    const d1 = (bx - ax) * (z0 - az) - (bz - az) * (x0 - ax), d2 = (bx - ax) * (z1 - az) - (bz - az) * (x1 - ax);
    const d3 = (x1 - x0) * (az - z0) - (z1 - z0) * (ax - x0), d4 = (x1 - x0) * (bz - z0) - (z1 - z0) * (bx - x0);
    // crossing point along the face; sliding around the END of a barrier (first/last 0.5 m) is not going through it
    const len = Math.hypot(bx - ax, bz - az), u = d3 / (d3 - d4);
    if (len < 1 || u * len < 0.5 || (1 - u) * len < 0.5) continue;
    if (d1 * d2 < 0 && d3 * d4 < 0) { if (process.env.VERBOSE) console.log('  seg', k, ax.toFixed(2), az.toFixed(2), bx.toFixed(2), bz.toFixed(2), 'len', Math.hypot(bx - ax, bz - az).toFixed(2)); return true; }
  }
  return false;
}
await initPhysics();
const world = new PhysicsWorld(t);
function rapierSweep(label: string, s0: number, s1: number, side: 1 | -1, startD: (i: number) => number) {
  const L = t.length;
  let worst = 0, contacts = 0, open = 0, samples = 0, through = 0, wx = 0, wz = 0;
  const len = ((s1 - s0) % L + L) % L;
  for (let a = 0; a <= len; a += 2) {
    const s = (((s0 + a) % L) + L) % L;
    const i = Math.floor(s / t.spacing) % t.n;
    for (const dy of [0, 0.21, -0.21]) {
      samples++;
      const car = createCarState(t, s, startD(i));
      car.yaw += dy;
      const x0 = car.x, z0 = car.z;
      let startGap = Infinity;
      {
        const sy = Math.sin(car.yaw), cy = Math.cos(car.yaw), hw = BASE_CAR.width / 2, hl = BASE_CAR.length / 2;
        for (const [f, l] of [[hl, hw], [hl, -hw], [-hl, hw], [-hl, -hw], [0, hw], [0, -hw]]) startGap = Math.min(startGap, toBarrier(car.x + sy * f + cy * l, car.z + cy * f - sy * l));
      }
      world.addCar(car, BASE_CAR);
      const ev0 = car.hitEvent;
      let lastD = Infinity, still = 0;
      for (let k = 0; k < 60 * 6 && still < 6; k++) {
        car.u = 0; car.v = side * 4; car.r = 0;
        world.step();
        const d = (car.x - t.px[i]) * t.nx[i] + (car.z - t.pz[i]) * t.nz[i];
        if (Math.abs(d - lastD) < 0.002) still++; else still = 0;
        lastD = d;
        if (Math.abs(d) > t.hw[i] + 45) break;
      }
      world.removeCar(car);
      if (still < 6) { open++; continue; }
      void ev0;
      contacts++;
      // gap: outline of the car (every 5 cm) to the nearest visible barrier face
      const sy = Math.sin(car.yaw), cy = Math.cos(car.yaw), hw = BASE_CAR.width / 2, hl = BASE_CAR.length / 2;
      let gap = Infinity, gx = 0, gz = 0;
      const pt = (fx: number, lx: number) => { const x = car.x + sy * fx + cy * lx, z = car.z + cy * fx - sy * lx; const g = toBarrier(x, z); if (g < gap) { gap = g; gx = x; gz = z; } };
      for (let f = -hl; f <= hl; f += 0.05) { pt(f, hw); pt(f, -hw); }
      for (let l = -hw; l <= hw; l += 0.05) { pt(hl, l); pt(-hl, l); }
      // went through: the path of the car centre crosses a collider face
      if (crosses(x0, z0, car.x, car.z)) { through++; if (process.env.VERBOSE) console.log('through', label, s.toFixed(1), dy, x0.toFixed(2), z0.toFixed(2), '->', car.x.toFixed(2), car.z.toFixed(2), 'startGap', startGap.toFixed(2)); }
      if (gap > worst) { worst = gap; wx = gx; wz = gz; }
    }
  }
  return { label: label + ' [Rapier]', contacts, open, samples, worst, unmatched: through, wx, wz, through: true };
}
for (const cn of t.corners) {
  const i = Math.floor(cn.s / t.spacing);
  const side = (t.curv[i] > 0 ? -1 : 1) as 1 | -1;
  results.push(rapierSweep(`${cn.label}`, cn.s - 60, cn.s + 60, side, (k) => side * (t.hw[k] - 1.0)));
}
results.push(rapierSweep('Pit-yo‘lak', p.entryS + 20, p.exitS - 20, p.side, (k) => p.side * (p.mode[k] ? p.laneIn[k] + 1.2 : t.hw[k] - 1.0)));
results.push(rapierSweep('Pit-kirish', p.entryS - 80, p.entryS + 80, p.side, (k) => p.side * (t.hw[k] - 1.0)));
results.push(rapierSweep('Pit-chiqish', p.exitS - 80, p.exitS + 80, p.side, (k) => p.side * (t.hw[k] - 1.0)));

let fails = 0;
for (const r of results) {
  const ok = r.unmatched === 0 && r.worst < 0.10;
  if (!ok) fails++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${r.label.padEnd(26)} hits ${String(r.contacts).padStart(4)}/${r.samples} (open ${r.open})${r.unmatched ? ` (${r.unmatched} ${'through' in r ? 'went through a barrier' : 'not at a barrier'}!)` : ''}  max distance to visible barrier ${(r.worst * 100).toFixed(1)} cm  @(${r.wx.toFixed(1)}, ${r.wz.toFixed(1)})`);
}
console.log(fails ? `${fails} FAILED` : 'all < 10 cm');
