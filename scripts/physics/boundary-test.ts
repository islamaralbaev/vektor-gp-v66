/**
 * Boundary test (npm run test:boundary [trackId]): a test car drives slowly along the left and the right edge of
 * the whole lap and along both sides of the pit lane, always steering OUTWARD into the barrier, with the real
 * vehicle model and the Rapier wall colliders. Every place where it leaves the drivable area without hitting a
 * wall ("escape"), gets stuck, or is launched (sudden big velocity change) is recorded.
 *
 * Writes scripts/physics/.work/boundary-<id>.json (problems) and boundary-<id>.svg (top-down map, numbered).
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { BASE_CAR } from '../../src/data/carSpec';
import { buildTrack, drivableLimit, type BuiltTrack } from '../../src/tracks/buildTrack';
import { inGarageRow } from '../../src/tracks/garages';
import { createCarState, stepCar, maxSteerAt, DEFAULT_MODS, type CarInput, type CarState } from '../../src/physics/carPhysics';
import { PhysicsWorld, initPhysics } from '../../src/physics/world';
import { buildTrackGeometry } from '../../src/tracks/trackGeometry';
import * as THREE from 'three';
import { TRACK as chorsu } from '../../src/data/tracks/chorsu';
import { TRACK as neonbay } from '../../src/data/tracks/neonbay';
import { TRACK as lazurit } from '../../src/data/tracks/lazurit';
const TRACKS = [chorsu, lazurit, neonbay];

const id = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'chorsu';
const data = TRACKS.find((d) => d.id === id);
if (!data) throw new Error(`no track ${id}`);
// --before: the circuit as it was (no closed barriers), to map the old problems
const before = process.argv.includes('--before');
const t = buildTrack(before ? { ...data, closedBarriers: false } : data);
const tag = before ? `${id}-before` : id;
await initPhysics();

export interface Problem { k: number; kind: 'escape' | 'stuck' | 'launch'; run: string; s: number; side: string; x: number; z: number; d: number; note: string }
const problems: Problem[] = [];
const DT = 1 / 60;
let V = 12;
const wrap = (i: number) => ((i % t.n) + t.n) % t.n;
const pit = t.pit;

/** Outer edge of the drivable area on one side at sample i (the barrier, the pit lane's outer wall, a garage). */
const allowed = (i: number, side: 1 | -1) => drivableLimit(t, i, side);
/** where the test car aims along an edge: the garages are dead-end rooms, so along them it follows the lane edge */
const edge = (i: number, side: 1 | -1) => (t.pit && t.pit.side === side && t.pit.mode[i] === 2 ? (inGarageRow(t, i * t.spacing, 4) ? t.pit.outer[i] - 2.4 : Math.min(allowed(i, side), t.pit.outer[i])) : allowed(i, side));

type Target = (i: number) => number;
function drive(run: string, startS: number, endS: number, target: Target, sideLabel: string, sideSign: 1 | -1) {
  const world = new PhysicsWorld(t);
  let car: CarState = createCarState(t, startS, target(wrap(Math.round(startS / t.spacing))) * 0.4);
  world.addCar(car, BASE_CAR);
  const input: CarInput = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
  const assists = { steering: true, braking: true, traction: true, autoGear: true };
  let travelled = 0, lastS = car.s, slow = 0, lastEsc = -1e9, recover = 0, tries = 0, stuckAt = -1e9;
  const total = ((endS - startS) % t.length + t.length) % t.length || t.length;
  const reset = (s: number) => {
    world.removeCar(car);
    const i = wrap(Math.round(s / t.spacing));
    car = createCarState(t, s, Math.sign(target(i)) * Math.max(0, t.hw[i] - 2));
    world.addCar(car, BASE_CAR);
  };
  let guard = 0;
  while (travelled < total && guard++ < 400000) {
    const i = car.trackIdx;
    const ld = 9, k = wrap(i + Math.round(ld / t.spacing));
    const dk = recover > 0 ? target(k) * 0.3 : target(k);
    if (recover > 0) recover -= DT;
    const tx = t.px[k] + t.nx[k] * dk, tz = t.pz[k] + t.nz[k] * dk;
    const sy = Math.sin(car.yaw), cy = Math.cos(car.yaw);
    const dx = tx - car.x, dz = tz - car.z;
    const fwd = dx * sy + dz * cy, left = dx * cy - dz * sy;
    const alpha = Math.atan2(left, Math.max(fwd, 0.5));
    const delta = Math.atan((2 * Math.sin(alpha) / Math.max(1, Math.hypot(dx, dz))) * BASE_CAR.wheelbase);
    input.steer = Math.max(-1, Math.min(1, delta / maxSteerAt(BASE_CAR, Math.max(car.u, 1))));
    const v = car.u;
    input.throttle = v < V ? Math.min(1, (V - v) * 0.4) : 0;
    input.brake = v > V + 3 ? 0.3 : 0;
    const before = Math.hypot(car.u, car.v);
    stepCar(car, input, DT, t, BASE_CAR, assists, DEFAULT_MODS, world);
    const after = Math.hypot(car.u, car.v);
    let ds = car.s - lastS;
    if (ds < -t.length / 2) ds += t.length;
    if (ds > t.length / 2) ds -= t.length;
    if (Math.abs(ds) < 30) travelled += Math.max(0, ds);
    lastS = car.s;
    const j = car.trackIdx;
    const side: 1 | -1 = car.d >= 0 ? 1 : -1;
    const lim = allowed(j, side);
    if (Math.abs(car.d) > lim + 0.3 || Math.abs(ds) >= 30) {
      if (car.s - lastEsc > 25 || car.s < lastEsc) {
        problems.push({ k: 0, kind: 'escape', run, s: Math.round(car.s), side: side > 0 ? 'L' : 'R', x: +car.x.toFixed(1), z: +car.z.toFixed(1), d: +car.d.toFixed(2), note: `|d| ${Math.abs(car.d).toFixed(1)} > wall ${lim.toFixed(1)}${t.wallGapL[j] || t.wallGapR[j] ? ' (wall gap)' : ''}` });
        lastEsc = car.s;
      }
      reset(car.s + 20); lastS = car.s; travelled += 20; continue;
    }
    if (after - before > 6) problems.push({ k: 0, kind: 'launch', run, s: Math.round(car.s), side: sideLabel, x: +car.x.toFixed(1), z: +car.z.toFixed(1), d: +car.d.toFixed(2), note: `Δv +${(after - before).toFixed(1)} m/s` });
    slow = v < 1.5 ? slow + DT : 0;
    if (slow > 3 && tries < 2) { recover = 2.5; tries++; slow = 0; input.steer = 0; }
    if (recover <= 0 && Math.abs(car.s - stuckAt) > 30 && v > 4) { tries = 0; stuckAt = car.s; }
    if (slow > 3 && tries >= 2) {
      tries = 0;
      problems.push({ k: 0, kind: 'stuck', run, s: Math.round(car.s), side: sideLabel, x: +car.x.toFixed(1), z: +car.z.toFixed(1), d: +car.d.toFixed(2), note: 'cannot move on (also after backing off twice)' });
      reset(car.s + 15); lastS = car.s; travelled += 15; slow = 0;
    }
  }
  world.free();
  void sideSign;
}

// main lap: left edge, right edge (aim beyond the drivable boundary → the car always presses on it),
// slowly (12 m/s) and again at 30 m/s (hard glancing hits: launches, tunnelling through a barrier)
for (const v of [12, 30]) {
  V = v;
  drive(`left edge ${v}`, 5, 5, (i) => edge(i, 1) + 1.2, 'L', 1);
  drive(`right edge ${v}`, 5, 5, (i) => -(edge(i, -1) + 1.2), 'R', -1);
}
V = 12;
// pit lane: outer wall side, and the pit wall side (from inside the lane)
if (pit) {
  const sd = pit.side;
  const lane = (i: number, f: (i: number) => number) => (pit.mode[i] ? f(i) : 0);
  drive('pit lane outer', pit.entryS + 2, pit.exitS + 40, (i) => sd * lane(i, (j) => (inGarageRow(t, j * t.spacing, 4) ? pit.outer[j] - 1.2 : pit.outer[j] + 1.2)), sd > 0 ? 'L' : 'R', sd);
  drive('pit lane inner', pit.entryS + 60, pit.exitS - 60, (i) => sd * (pit.mode[i] === 2 ? pit.inner[i] - 2 : pit.mode[i] ? pit.center[i] : 0), sd > 0 ? 'L' : 'R', sd);
}

// static checks: barrier holes (wall gap flags), segments of the collider polylines that do not join
const gapRuns: { from: number; to: number; side: string }[] = [];
for (const side of [1, -1] as const) {
  const g = side > 0 ? t.wallGapL : t.wallGapR;
  for (let i = 0; i < t.n; i++) if (g[i] && !g[wrap(i - 1)]) { let e = i; while (g[wrap(e + 1)] && e - i < t.n) e++; gapRuns.push({ from: Math.round(i * t.spacing), to: Math.round((e + 1) * t.spacing), side: side > 0 ? 'L' : 'R' }); }
}

// open ends: every end of a barrier polyline must meet another barrier (within 10 cm) — otherwise it is a hole
{
  const c = t.colliders!;
  const ends: [number, number, number][] = [];
  // polyline ends = segment ends not shared with another segment's end
  const keyOf = (x: number, z: number) => `${Math.round(x * 100)},${Math.round(z * 100)}`;
  const cnt = new Map<string, number>();
  for (let s = 0; s < c.count; s++) for (const k of [keyOf(c.ax[s], c.az[s]), keyOf(c.bx[s], c.bz[s])]) cnt.set(k, (cnt.get(k) ?? 0) + 1);
  for (let s = 0; s < c.count; s++) for (const [x, z] of [[c.ax[s], c.az[s]], [c.bx[s], c.bz[s]]] as [number, number][]) if (cnt.get(keyOf(x, z)) === 1) ends.push([x, z, s]);
  for (const [x, z, own] of ends) {
    let best = Infinity;
    for (let s = 0; s < c.count; s++) {
      const ax = c.ax[s], az = c.az[s], ex = c.bx[s] - ax, ez = c.bz[s] - az;
      if (Math.abs(ax - x) > 40 && Math.abs(c.bx[s] - x) > 40) continue;
      const len2 = ex * ex + ez * ez || 1;
      const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / len2));
      const dd = Math.hypot(x - ax - ex * u, z - az - ez * u);
      if (s !== own && dd < best) best = dd;   // any other segment (a T-junction touches one: distance 0)
    }
    // a garage door: the end of a front pillar beside the opening (the room behind it is closed)
    // a garage door: a front pillar's end beside an opening (the room behind it is closed)
    const ns = nearestS(x, z), ni = Math.round(ns / t.spacing) % t.n;
    const latD = Math.abs((x - t.px[ni]) * t.nx[ni] + (z - t.pz[ni]) * t.nz[ni]);
    const door = !!t.pit && inGarageRow(t, ns, 1) && Math.abs(latD - t.pit.outer[ni]) < 0.3;
    if (best > 0.1 && !door) {
      let bi = 0, bd = Infinity; for (let i = 0; i < t.n; i++) { const q = (t.px[i] - x) ** 2 + (t.pz[i] - z) ** 2; if (q < bd) { bd = q; bi = i; } }
      const d = (x - t.px[bi]) * t.nx[bi] + (z - t.pz[bi]) * t.nz[bi];
      problems.push({ k: 0, kind: 'escape', run: 'open barrier end', s: Math.round(bi * t.spacing), side: d > 0 ? 'L' : 'R', x: +x.toFixed(1), z: +z.toFixed(1), d: +d.toFixed(2), note: `barrier ends, nearest other barrier ${best.toFixed(2)} m away` });
    }
  }
}
// collision vs the visible barrier meshes: both ways, every 0.5 m (collider → nearest visible face, visible
// track-facing face → nearest collider), in the ground plane
const meshCheck = (() => {
  const g = buildTrackGeometry(t);
  const segs: number[] = [];
  const addMesh = (geo: THREE.BufferGeometry | null | undefined) => {
    if (!geo) return;
    const pos = geo.attributes.position, idx = geo.index;
    const tri = idx ? idx.count / 3 : pos.count / 3;
    for (let k = 0; k < tri; k++) {
      const v = [0, 1, 2].map((q) => (idx ? idx.getX(k * 3 + q) : k * 3 + q));
      for (let e = 0; e < 3; e++) {
        const a = v[e], b = v[(e + 1) % 3];
        const dx = pos.getX(b) - pos.getX(a), dz = pos.getZ(b) - pos.getZ(a);
        if (dx * dx + dz * dz < 1e-6) continue;   // vertical edge
        segs.push(pos.getX(a), pos.getZ(a), pos.getX(b), pos.getZ(b));
      }
    }
  };
  for (const list of Object.values(g.walls)) list!.slice(0, 4).forEach(addMesh);
  addMesh(g.pit?.outerWall); addMesh(g.pit?.cushions); addMesh(g.pit?.garages);
  const grid = new Map<string, number[]>();
  const key = (x: number, z: number) => `${Math.floor(x / 10)},${Math.floor(z / 10)}`;
  for (let k = 0; k < segs.length; k += 4) { const kk = key((segs[k] + segs[k + 2]) / 2, (segs[k + 1] + segs[k + 3]) / 2); (grid.get(kk) ?? grid.set(kk, []).get(kk)!).push(k); }
  const toMesh = (x: number, z: number) => {
    let best = Infinity;
    const gx = Math.floor(x / 10), gz = Math.floor(z / 10);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const k of grid.get(`${gx + a},${gz + b}`) ?? []) {
      const ax = segs[k], az = segs[k + 1], ex = segs[k + 2] - ax, ez = segs[k + 3] - az;
      const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
      best = Math.min(best, Math.hypot(x - ax - ex * u, z - az - ez * u));
    }
    return best;
  };
  const c = t.colliders!;
  let worst = 0, wx = 0, wz = 0, n = 0;
  for (let s = 0; s < c.count; s++) {
    const len = Math.hypot(c.bx[s] - c.ax[s], c.bz[s] - c.az[s]);
    const steps = Math.max(1, Math.ceil(len / 0.5));
    for (let q = 0; q <= steps; q++) {
      const x = c.ax[s] + (c.bx[s] - c.ax[s]) * (q / steps), z = c.az[s] + (c.bz[s] - c.az[s]) * (q / steps);
      const d = toMesh(x, z); n++;
      if (d > worst) { worst = d; wx = x; wz = z; }
    }
  }
  return { worst, wx, wz, n };
})();
console.log(`collider → visible barrier mesh: ${meshCheck.n} points, max ${(meshCheck.worst * 100).toFixed(1)} cm at (${meshCheck.wx.toFixed(1)}, ${meshCheck.wz.toFixed(1)})`);
if (meshCheck.worst > 0.1) problems.push({ k: 0, kind: 'escape', run: 'collider ≠ mesh', s: 0, side: '-', x: meshCheck.wx, z: meshCheck.wz, d: 0, note: `collision ${(meshCheck.worst * 100).toFixed(0)} cm from the visible barrier` });

function nearestS(x: number, z: number) { let bi = 0, bd = Infinity; for (let i = 0; i < t.n; i++) { const q = (t.px[i] - x) ** 2 + (t.pz[i] - z) ** 2; if (q < bd) { bd = q; bi = i; } } return bi * t.spacing; }
// landmarks inside the barriers (a car could drive into them: scenery has no collision)
for (const l of t.data.landmarks ?? []) {
  let bi = 0, bd = Infinity; for (let i = 0; i < t.n; i++) { const q = (t.px[i] - l.x) ** 2 + (t.pz[i] - l.z) ** 2; if (q < bd) { bd = q; bi = i; } }
  const d = (l.x - t.px[bi]) * t.nx[bi] + (l.z - t.pz[bi]) * t.nz[bi];
  const r = ((l.radius as number) ?? 10);
  if (Math.abs(d) - r < allowed(bi, d > 0 ? 1 : -1)) problems.push({ k: 0, kind: 'stuck', run: 'landmark inside barrier', s: Math.round(bi * t.spacing), side: d > 0 ? 'L' : 'R', x: l.x, z: l.z, d: +d.toFixed(1), note: l.kind });
}

problems.sort((a, b) => a.s - b.s);
problems.forEach((p, k) => (p.k = k + 1));
// numbered places on the map: problems within 40 m on the same side are one place
const spots: { n: number; s: number; side: string; x: number; z: number; kinds: string[]; items: number[] }[] = [];
for (const p of problems) {
  const sp = spots.find((q) => q.side === p.side && Math.abs(q.s - p.s) < 40);
  if (sp) { sp.items.push(p.k); if (!sp.kinds.includes(p.kind)) sp.kinds.push(p.kind); }
  else spots.push({ n: spots.length + 1, s: p.s, side: p.side, x: p.x, z: p.z, kinds: [p.kind], items: [p.k] });
}
mkdirSync('scripts/physics/.work', { recursive: true });
writeFileSync(`scripts/physics/.work/boundary-${tag}.json`, JSON.stringify({ track: id, length: Math.round(t.length), spots, problems, gapRuns }, null, 1));
writeFileSync(`scripts/physics/.work/boundary-${tag}.svg`, mapSvg(t, spots));
console.log(`${data.name}: ${Math.round(t.length)} m — ${spots.length} places, ${problems.length} problems (${problems.filter((p) => p.kind === 'escape').length} escapes, ${problems.filter((p) => p.kind === 'stuck').length} stuck, ${problems.filter((p) => p.kind === 'launch').length} launches); barrier steps: ${gapRuns.length}`);
for (const p of problems) console.log(`  #${p.k} ${p.kind.padEnd(6)} ${p.run.padEnd(15)} s=${String(p.s).padStart(5)} ${p.side} (${p.x}, ${p.z}) ${p.note}`);
for (const g of gapRuns) console.log(`  barrier step ${g.side} ${g.from}–${g.to} m${t.data.closedBarriers && t.pit?.mode[Math.round(g.from / t.spacing) % t.n] ? ' (pit wall end: closed by the lane wall and a crash cushion)' : ''}`);
for (const q of spots) console.log(`  place ${q.n}: s=${q.s} ${q.side} ${q.kinds.join('+')} (problems ${q.items.join(', ')})`);
process.exitCode = problems.length ? 1 : 0;

function mapSvg(t: BuiltTrack, ps: typeof spots) {
  const { minX, maxX, minZ, maxZ } = t.bounds;
  const pad = 70, W = 1400;
  const sc = (W - 2 * pad) / Math.max(maxX - minX, maxZ - minZ);
  const H = Math.round((maxZ - minZ) * sc + 2 * pad + 60);
  const P = (x: number, z: number) => `${((x - minX) * sc + pad).toFixed(1)},${((z - minZ) * sc + pad + 50).toFixed(1)}`;
  const poly = (f: (i: number) => [number, number]) => { const a: string[] = []; for (let i = 0; i <= t.n; i += 2) { const [x, z] = f(i % t.n); a.push(P(x, z)); } return a.join(' '); };
  const at = (i: number, d: number): [number, number] => [t.px[i] + t.nx[i] * d, t.pz[i] + t.nz[i] * d];
  let walls = '';
  const c = t.colliders!;
  for (let s = 0; s < c.count; s++) walls += `M${P(c.ax[s], c.az[s])}L${P(c.bx[s], c.bz[s])}`;
  const col = (k: string[]) => (k.includes('escape') ? '#ff3b3b' : k.includes('stuck') ? '#ffb020' : '#c35bff');
  const marks = ps.map((p) => { const [x, y] = P(p.x, p.z).split(',').map(Number); return `<circle cx="${x}" cy="${y}" r="15" fill="${col(p.kinds)}" stroke="#000" stroke-width="2"/><text x="${x}" y="${y + 5}" text-anchor="middle" font-family="system-ui" font-size="15" font-weight="700" fill="#fff">${p.n}</text>`; }).join('');
  const sLabels = [0, 1000, 2000, 3000, 4000].map((s) => { const i = Math.round(s / t.spacing) % t.n; const [x, y] = P(...at(i, 0)).split(',').map(Number); return `<circle cx="${x}" cy="${y}" r="3" fill="#9fb3c8"/><text x="${x + 6}" y="${y - 6}" font-family="system-ui" font-size="11" fill="#9fb3c8">${s} m</text>`; }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="100%" height="100%" fill="#10161f"/>
<text x="${pad}" y="36" font-family="system-ui" font-size="22" font-weight="700" fill="#e8edf2">${t.data.name} — chegara testi: ${ps.length} ta muammoli joy${ps.length ? ' (qizil: chiqib ketadi / teshik, sariq: tiqilib qoladi)' : ''}</text>
<polygon points="${poly((i) => at(i, t.hw[i]))} ${poly((i) => at(i, -t.hw[i])).split(' ').reverse().join(' ')}" fill="#39414d"/>
<path d="${walls}" stroke="#4fc3f7" stroke-width="1.6" fill="none"/>
${sLabels}${marks}</svg>`;
}
