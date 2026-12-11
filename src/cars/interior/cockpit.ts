/**
 * PHASE 1 — Cockpit & safety (parts 8–15) of Bolid 2026 v2, built inside the existing bodywork (car body space,
 * +Z forward, +Y up, +X = the car's left; the driver sits facing +Z, the steering wheel at z ≈ 0.86).
 *
 *   8  Monocoque     carbon tub fitted to the bodywork's own cross-sections (ray casts), double wall, cockpit opening
 *   9  Halo          the existing titanium halo + three titanium mounts into the monocoque
 *   10 Steering wheel  rectangular wheel, grips, buttons, rotaries, shift + clutch paddles, quick-release hub, column
 *   11 Pedals        brake (left) and throttle (right) in the footwell, hinged at the floor, move with the inputs
 *   12 Seat          moulded carbon shell under / behind the driver, extraction handles
 *   13 Seat belts    6-point red harness, chest buckle, kept a few mm off the driver's suit
 *   14 Fire extinguisher  bottle under the knees, nozzle lines to the cockpit and the engine bay, activation switch
 *   15 Driver display the wheel's screen (live canvas in races)
 */
import * as THREE from 'three';
import { imat } from './materials';
import { cylinderBetween, loft, merge, mergeByMaterial, roundedBox, strap, tube } from './shapes';
import { castDist, conformInside, crossingTris, isThroughLink, keepOff, nudgeInside, placeRigid, principal, section, surfaces, type Surface } from './fit';

const I4 = new THREE.Matrix4();

export interface BuiltPart { id: number; node: THREE.Object3D; explode: THREE.Vector3 }
export interface CockpitParts {
  parts: BuiltPart[];
  wheelSpin: THREE.Object3D | null;     // rotate .z with the steering input
  wheelScreen: THREE.Mesh | null;       // display (part 15)
  pedals: { brake: THREE.Object3D; throttle: THREE.Object3D } | null;
  /** the bodywork (fit queries) and the bodywork + the monocoque (later parts stay inside both) */
  shell: Surface[];
  container: Surface[];
  /** the monocoque alone */
  tub: Surface[];
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, name = '') => { const o = new THREE.Mesh(g, m); o.name = name; return o; };
const lod = (high: THREE.Object3D, low: THREE.Object3D, dist = 3) => { const l = new THREE.LOD(); l.addLevel(high, 0); l.addLevel(low, dist); return l; };

/* ------------------------------------------------------------------ 8 monocoque */

const WALL_OUT = 0.006;   // gap to the bodywork's inner face
const WALL = 0.024;       // carbon sandwich thickness

/**
 * Tub from behind the seat (z0) to the front bulkhead behind the front axle (z1): every station's section comes from
 * ray casts against the bodywork (so the tub always sits inside it), smoothed; open directions (the cockpit opening)
 * stay open with a rim. Front and rear bulkheads close it.
 */
export interface TubSeg {
  z0: number; z1: number; yc: number; xMax: number; yMax: number; frac: number; rearPlate: boolean; frontPlate: boolean; openTopTo?: number;
  /** centre height per station (default yc) — e.g. the nose, which drops towards its tip */
  ycAt?: (z: number) => number;
  /** lowest point of the section per station (keeps clear of parts under it) */
  yMinAt?: (z: number) => number;
  /** sandwich thickness (default WALL) */
  wall?: number;
  /** extra gap to the bodywork (default 0) */
  inset?: number;
  /** where the bodywork is open (rays escape), close the section at xMax / yMax / yMin instead of leaving a hole */
  closed?: boolean;
}

/**
 * The tub in three bays, each fitted inside the bodywork by ray casts from its centre line and then shrunk locally
 * wherever it still touches a panel (re-checked with exact triangle tests until nothing crosses):
 *  - fuel-cell bay behind the seat (up to the model's cockpit back wall),
 *  - the cockpit (seat back wall … footwell front wall), open at the top,
 *  - the front bay inside the nose up to the front bulkhead behind the front axle.
 * The model's own cockpit back and front walls sit in the gaps between the bays and act as the tub's bulkheads.
 */
function buildMonocoque(surf: Surface[], low: boolean) {
  return fitShell(surf, MONOCOQUE, low);
}

const MONOCOQUE: TubSeg[] = [
    // engine-mounting bulkhead at the back; the model's cockpit back wall (z 0.127) closes it at the front
    { z0: -0.16, z1: 0.112, yc: 0.42, xMax: 0.3, yMax: 0.7, frac: 0.15, rearPlate: true, frontPlate: false },
    // cockpit: the model's back wall and footwell front wall (z 1.42 … 1.5) are its bulkheads
    { z0: 0.142, z1: 1.4, yc: 0.4, xMax: 0.34, yMax: 0.9, frac: 0.6, rearPlate: false, frontPlate: false, openTopTo: 1.0 },
    // front bay (inside the nose) to the front bulkhead just ahead of the front axle: the front suspension, the
    // rockers and the steering rack mount on it; the impact structure bolts on in front
    { z0: 1.52, z1: 2.17, yc: 0.5, xMax: 0.3, yMax: 0.9, frac: 0.4, rearPlate: false, frontPlate: true },
];

/**
 * A carbon shell fitted inside the bodywork in bays (see buildMonocoque); also used for the nose's impact structure.
 */
export function fitShell(surf: Surface[], segs: TubSeg[], low: boolean) {
  const na = low ? 20 : 40, nzAll = low ? 14 : 34;
  const geos: THREE.BufferGeometry[] = [];
  for (const seg of segs) {
    const nz = Math.max(2, Math.round(nzAll * seg.frac));
    const adj = new Float32Array((nz + 1) * na);
    const R: number[][] = [];
    for (let i = 0; i <= nz; i++) {
      const z = seg.z0 + ((seg.z1 - seg.z0) * i) / nz;
      const yc = seg.ycAt ? seg.ycAt(z) : seg.yc, yMin = seg.yMinAt ? seg.yMinAt(z) : -Infinity;
      R.push(section(surf, z, yc, na, 0.9).map((r, j) => {
        const ang = (j / na) * Math.PI * 2, cx = Math.abs(Math.cos(ang)), sy = Math.sin(ang);
        let m = r;
        // the cockpit opening: straight up is open up to the dash (head rest pads / halo must not close the tub)
        if (seg.openTopTo !== undefined && z < seg.openTopTo && sy > 0.64) return Infinity;
        if (cx > 1e-3) m = Math.min(m, seg.xMax / cx);
        if (sy > 1e-3 && (Number.isFinite(m) || seg.closed)) m = Math.min(m, (seg.yMax - yc) / sy);
        if (sy < -1e-3 && (Number.isFinite(m) || seg.closed)) m = Math.min(m, (yc - yMin) / -sy);
        return m;
      }));
    }
    let built = monocoqueOnce(seg, R, nz, na, adj);
    for (let it = 0; it < 12; it++) {
      const pts: THREE.Vector3[] = [], tris: number[] = [];
      const pa = built.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pa.count; i++) { pts.push(new THREE.Vector3().fromBufferAttribute(pa, i)); tris.push(i); }
      const hit = crossingTris(pts, tris, surf);
      if (!hit.size) break;
      for (const f of hit) {
        const c = built.triCell[f];
        if (c >= 0) { const i = Math.floor(c / na), j = c % na; for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) adj[Math.min(nz, i + di) * na + ((j + dj) % na)] += 0.004; }
        else { const ring = c === -1 ? nz : 0; for (let j = 0; j < na; j++) adj[ring * na + j] += 0.003; }
      }
      built = monocoqueOnce(seg, R, nz, na, adj);
    }
    geos.push(built.geometry);
  }
  return { geometry: merge(geos) };
}

function monocoqueOnce(seg: TubSeg, R: number[][], nz: number, na: number, adj: Float32Array) {
  const { z0, z1 } = seg;
  const zs: number[] = [], ycs: number[] = [];
  for (let i = 0; i <= nz; i++) { const z = z0 + ((z1 - z0) * i) / nz; zs.push(z); ycs.push(seg.ycAt ? seg.ycAt(z) : seg.yc); }
  const wall = seg.wall ?? WALL;
  const OUT = WALL_OUT + (seg.inset ?? 0);
  // smooth around each section (median of 3) and drop isolated open / closed directions
  const sm = R.map((r) => r.map((v, j) => {
    const a = r[(j + na - 1) % na], b = r[(j + 1) % na];
    if (!Number.isFinite(v)) return Number.isFinite(a) && Number.isFinite(b) ? (a + b) / 2 : Infinity;
    const arr = [a, v, b].filter(Number.isFinite).sort((x, y) => x - y);
    return arr[Math.floor(arr.length / 2)];
  }));
  const closed = (i: number, j: number) => i >= 0 && i <= nz && Number.isFinite(sm[i][((j % na) + na) % na]);
  const P = (i: number, j: number, inset: number) => {
    const jj = ((j % na) + na) % na, a = (jj / na) * Math.PI * 2, r = Math.max(0.004, sm[i][jj] - inset - adj[i * na + jj]);   // never through the centre
    return V(Math.cos(a) * r, ycs[i] + Math.sin(a) * r, zs[i]);
  };
  const pos: number[] = [], uv: number[] = [], triCell: number[] = [];
  let cellNow = 0;
  const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, u0: number, v0: number) => {
    // a-b-c-d counter-clockwise seen from the visible side
    for (const [p, u, v] of [[a, 0, 0], [b, 1, 0], [c, 1, 1], [a, 0, 0], [c, 1, 1], [d, 0, 1]] as const) { pos.push(p.x, p.y, p.z); uv.push(u0 + u * 0.25, v0 + v * 0.25); }
    triCell.push(cellNow, cellNow);
  };
  const cell = (i: number, j: number) => closed(i, j) && closed(i, j + 1) && closed(i + 1, j) && closed(i + 1, j + 1);
  for (let i = 0; i < nz; i++) for (let j = 0; j < na; j++) {
    if (!cell(i, j)) continue;
    cellNow = i * na + j;
    const o00 = P(i, j, OUT), o01 = P(i, j + 1, OUT), o10 = P(i + 1, j, OUT), o11 = P(i + 1, j + 1, OUT);
    const i00 = P(i, j, OUT + wall), i01 = P(i, j + 1, OUT + wall), i10 = P(i + 1, j, OUT + wall), i11 = P(i + 1, j + 1, OUT + wall);
    quad(o00, o10, o11, o01, i, j);   // outer face (outwards)
    quad(i00, i01, i11, i10, i, j);   // inner face (towards the driver)
    // rims where the neighbour cell is open (cockpit opening edge)
    if (!cell(i, j - 1)) quad(o00, i00, i10, o10, i, j);
    if (!cell(i, j + 1)) quad(o01, o11, i11, i01, i, j);
    if (!cell(i - 1, j) && i > 0) quad(o00, o01, i01, i00, i, j);
    if (!cell(i + 1, j) && i < nz - 1) quad(o10, i10, i11, o11, i, j);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  // bulkheads: front (behind the front axle) and rear (behind the seat), as thick carbon plates
  const bulk = (i: number, dz: number) => {
    const pts: THREE.Vector2[] = [];
    for (let j = 0; j < na; j++) if (closed(i, j)) { const p = P(i, j, OUT + 0.002); pts.push(new THREE.Vector2(p.x, p.y)); }
    if (pts.length < 3) return null;
    const shape = new THREE.Shape(pts);
    const bg = new THREE.ExtrudeGeometry(shape, { depth: 0.02, bevelEnabled: false });
    bg.translate(0, 0, zs[i] + dz);
    return bg;
  };
  const geos = [g];
  const f = seg.frontPlate ? bulk(nz, -0.02) : null, r = seg.rearPlate ? bulk(0, 0) : null;
  const triOf = (b: THREE.BufferGeometry) => (b.index ? b.index.count : b.attributes.position.count) / 3;
  if (f) { geos.push(f); for (let k = 0; k < triOf(f); k++) triCell.push(-1); }
  if (r) { geos.push(r); for (let k = 0; k < triOf(r); k++) triCell.push(-2); }
  const out = merge(geos);
  return { geometry: out, sections: sm, zs, na, triCell };
}

/** Inner floor height of the tub under x = 0 at station z (from the body section). */
function tubFloor(surf: Surface[], z: number, yc = 0.4) {
  const d = castDist(surf, V(0, yc, z), V(0, -1, 0), 1);
  return Number.isFinite(d) ? yc - d + WALL_OUT + WALL : 0.05;
}

/* ------------------------------------------------------------------ 10 steering wheel + 15 display */

function buildWheel(low: boolean, screenMat: THREE.Material) {
  const g = new THREE.Group();
  const carbon = imat('carbon'), rubber = imat('rubber'), alu = imat('aluminium');
  // body: a flat rectangle with the lower corners cut, grips on both sides (local: x across, y up, +z to the driver)
  const body = mesh(roundedBox(0.25, 0.12, 0.028, 0.022, low ? 0 : 0.002), carbon, 'wheel_body');
  g.add(body);
  for (const sx of [1, -1]) {
    const grip = mesh(new THREE.CapsuleGeometry(0.021, 0.085, low ? 2 : 4, low ? 6 : 12), rubber, 'grip');
    grip.position.set(sx * 0.128, -0.004, -0.002);
    grip.rotation.z = sx * 0.12;
    g.add(grip);
  }
  // display (part 15) in the middle, facing the driver
  const screen = mesh(new THREE.PlaneGeometry(0.1, 0.05), screenMat, 'wheel_display');
  screen.position.set(0, 0.018, 0.0152);
  g.add(screen);
  const bezel = mesh(roundedBox(0.112, 0.06, 0.004, 0.006, 0), imat('plastic'), 'bezel');
  bezel.position.set(0, 0.018, 0.0128);
  g.add(bezel);
  if (!low) {
    // buttons around the display and rotary switches below it
    const btn = (x: number, y: number, m: THREE.Material, r = 0.0065) => {
      const b = mesh(new THREE.CylinderGeometry(r, r, 0.005, 12).rotateX(Math.PI / 2), m, 'button');
      b.position.set(x, y, 0.0158);
      g.add(b);
    };
    const cols = ['buttonRed', 'buttonYellow', 'buttonGreen', 'buttonWhite', 'anodBlue'] as const;
    [[-0.08, 0.04], [-0.08, 0.018], [-0.08, -0.004], [0.08, 0.04], [0.08, 0.018], [0.08, -0.004], [-0.062, 0.05], [0.062, 0.05]]
      .forEach(([x, y], k) => btn(x, y, imat(cols[k % cols.length])));
    for (const [x, y] of [[-0.055, -0.03], [-0.02, -0.036], [0.02, -0.036], [0.055, -0.03], [-0.088, -0.03], [0.088, -0.03]]) {
      const rot = new THREE.Group();
      const knob = mesh(new THREE.CylinderGeometry(0.0095, 0.0105, 0.009, 16).rotateX(Math.PI / 2), alu, 'rotary');
      const mark = mesh(new THREE.BoxGeometry(0.0018, 0.008, 0.0012), imat('buttonWhite'), 'mark');
      mark.position.set(0, 0.004, 0.0048);
      rot.add(knob, mark);
      rot.position.set(x, y, 0.017);
      rot.rotation.z = (x * 31) % 1.2;
      g.add(rot);
    }
  }
  // paddles behind: gear shift (upper, carbon) and clutch (lower, aluminium)
  for (const sx of [1, -1]) {
    const shift = mesh(roundedBox(0.05, 0.075, 0.004, 0.012, 0), carbon, 'shift_paddle');
    shift.position.set(sx * 0.085, 0.02, -0.03);
    shift.rotation.z = sx * 0.25;
    const clutch = mesh(roundedBox(0.045, 0.04, 0.004, 0.01, 0), alu, 'clutch_paddle');
    clutch.position.set(sx * 0.07, -0.045, -0.026);
    g.add(shift, clutch);
  }
  // quick-release hub
  const hub = mesh(new THREE.CylinderGeometry(0.019, 0.022, 0.04, low ? 8 : 16).rotateX(Math.PI / 2), imat('anodBlue'), 'quick_release');
  hub.position.set(0, 0, -0.035);
  const ring = mesh(new THREE.TorusGeometry(0.02, 0.003, 6, low ? 10 : 18), imat('anodRed'), 'release_ring');
  ring.position.set(0, 0, -0.022);
  g.add(hub, ring);
  return { group: g, screen };
}

/* ------------------------------------------------------------------ 11 pedals */

function buildPedal(m: THREE.Material, faceW: number, faceH: number) {
  const pivot = new THREE.Group();
  const arm = mesh(new THREE.BoxGeometry(0.014, 0.15, 0.014).translate(0, 0.075, 0), imat('aluminium'), 'pedal_arm');
  const face = mesh(roundedBox(faceW, faceH, 0.008, 0.01, 0), m, 'pedal_face');
  face.position.set(0, 0.14, -0.012);
  face.rotation.x = -0.3;
  const axle = mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.04, 12).rotateZ(Math.PI / 2), imat('steel'), 'pedal_axle');
  pivot.add(arm, face, axle);
  return pivot;
}

/* ------------------------------------------------------------------ build */

/**
 * Build the cockpit parts. `mode` 'garage' = everything (with LODs); 'race' = only what is seen from outside / the
 * cockpit camera (seat, belts, steering wheel + display).
 */
export function buildCockpit(body: THREE.Object3D, byName: (n: string) => THREE.Object3D | null, mode: 'garage' | 'race', screenMat: THREE.Material): CockpitParts {
  const it = buildCockpitSteps(body, byName, mode, screenMat);
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}

/** The same, yielding a progress value between the heavier parts (the garage builds it over several frames). */
export function* buildCockpitSteps(body: THREE.Object3D, byName: (n: string) => THREE.Object3D | null, mode: 'garage' | 'race', screenMat: THREE.Material): Generator<number, CockpitParts, void> {
  const parts: BuiltPart[] = [];
  const garage = mode === 'garage';
  const shellNodes = ['chassis', 'nose', 'sidepod_L', 'sidepod_R', 'engine_cover', 'floor'].map(byName);
  const shell = surfaces(body, shellNodes, isThroughLink);
  const container = [...shell];   // + the tub once it exists: later parts stay inside both
  const tub: Surface[] = [];
  const driver = byName('driver_body');
  const driverSurf = driver ? surfaces(body, [driver]) : [];

  // ---- 8 monocoque (behind the seat … behind the front axle)
  const zRear = -0.16;
  if (garage) {
    const hi = buildMonocoque(shell, false), lo = buildMonocoque(shell, true);
    const hiMesh = mesh(hi.geometry, imat('carbon'), 'monocoque');
    const node = lod(hiMesh, mesh(lo.geometry, imat('carbon'), 'monocoque_lod'));
    hiMesh.updateMatrixWorld(true);
    tub.push(...surfaces(new THREE.Object3D(), [hiMesh]));
    container.push(...tub);
    node.traverse((o) => { o.userData.xray = true; });
    parts.push({ id: 8, node, explode: V(0, -0.0, 0) });
  }

  yield 0.03;
  // ---- 9 halo mounts: the three feet of the existing halo, bolted into the tub top
  const halo = byName('halo');
  if (garage && halo) {
    const { points } = principal(body, halo);
    const yMin = Math.min(...points.map((p) => p.y));
    const low = points.filter((p) => p.y < yMin + 0.03);
    const clusters: THREE.Vector3[][] = [[], [], []];
    for (const p of low) clusters[p.z > 0.6 ? 0 : p.x > 0 ? 1 : 2].push(p);
    const g = new THREE.Group();
    for (const c of clusters) {
      if (!c.length) continue;
      const f = c.reduce((s, p) => s.add(p), V(0, 0, 0)).multiplyScalar(1 / c.length);
      // a titanium insert block with a load-spreading plate, moulded into the tub top under the halo foot;
      // four bolts run up from it through the chassis skin into the foot
      const foot = new THREE.Group();
      g.add(foot);
      const block = mesh(roundedBox(0.044, 0.03, 0.056, 0.006, 0.002), imat('titanium'), 'halo_mount');
      block.userData.embedded = 'tub';
      const plate = mesh(new THREE.BoxGeometry(0.064, 0.005, 0.08), imat('titanium'), 'halo_plate');
      plate.position.y = -0.0175;
      plate.userData.embedded = 'tub';
      foot.add(block, plate);
      foot.position.set(f.x, f.y - 0.03, f.z);
      const inward = -Math.sign(f.x || 0);
      const offs: THREE.Vector3[] = [];
      for (let dy = 0; dy >= -0.15; dy -= 0.01) for (let dz = -0.07; dz <= 0.0701; dz += 0.0175) for (let dx = 0; dx <= 0.06; dx += 0.015) offs.push(V(dx * inward, dy, dz));
      placeRigid(foot, shell, offs);
      foot.updateMatrix();
      for (const dx of [-0.013, 0.013]) for (const dz of [-0.018, 0.018]) {
        const from = V(dx, 0.015, dz).applyMatrix4(foot.matrix), to = V(f.x + dx, f.y + 0.004, f.z + dz);
        const bolt = mesh(cylinderBetween(from, to, 0.004, 0.004, 6), imat('steel'), 'bolt');
        bolt.userData.passThrough = 'halo bolts run from the insert through the chassis top skin into the halo foot';
        g.add(bolt);
      }
    }
    parts.push({ id: 9, node: g, explode: V(0, 0.55, 0) });
  }

  yield 0.05;
  // ---- 10 steering wheel (+ 15 display), placed on the model's wheel and replacing it
  let wheelSpin: THREE.Object3D | null = null, wheelScreen: THREE.Mesh | null = null;
  const glbWheel = byName('steering_wheel');
  if (glbWheel) {
    const pc = principal(body, glbWheel);
    // wheel plane: largest axis = across, second = up in the plane; the face's normal points back at the driver (−Z)
    // local +X = the driver's right (−X of the car) so that local +Z (the face) points back at the driver
    const across = pc.axes[0].clone(); if (across.x > 0) across.negate();
    let normal = pc.axes[2].clone(); if (normal.z > 0) normal.negate();
    const up = new THREE.Vector3().crossVectors(normal, across).normalize(); if (up.y < 0) up.negate();
    normal = new THREE.Vector3().crossVectors(across, up).normalize();
    const basis = new THREE.Matrix4().makeBasis(across, up, normal);
    const mount = new THREE.Group();
    mount.position.copy(pc.centre);
    mount.quaternion.setFromRotationMatrix(basis);
    const spin = new THREE.Group();
    mount.add(spin);
    const hi = buildWheel(false, screenMat), lo = garage ? buildWheel(true, screenMat) : null;
    spin.add(garage && lo ? lod(hi.group, lo.group, 2.5) : mergeByMaterial(hi.group, [hi.screen]));
    wheelSpin = spin; wheelScreen = hi.screen;
    { const tmp = new THREE.Group(); tmp.add(mount); nudgeInside(mount, container, 0.004); tmp.remove(mount); }
    // column from the quick-release hub forward through the dash to the front bulkhead
    const g = new THREE.Group();
    g.add(mount);
    if (garage) {
      const hubBack = new THREE.Vector3(0, 0, -0.06).applyMatrix4(new THREE.Matrix4().compose(mount.position, mount.quaternion, new THREE.Vector3(1, 1, 1)));
      // column: hub → universal joint → to the footwell front wall (the rack follows in phase 2)
      const colEnd = V(0, 0.45, 1.38), ujAt = hubBack.clone().lerp(colEnd, 0.55);
      const col = mesh(merge([cylinderBetween(hubBack, ujAt, 0.011, 0.011, 10), cylinderBetween(ujAt, colEnd, 0.011, 0.011, 10)]), imat('steel'), 'steering_column');
      const uj = mesh(new THREE.SphereGeometry(0.016, 10, 8), imat('steel'), 'column_joint');
      uj.position.copy(ujAt);
      conformInside(col.geometry, I4, container, 0.005);
      g.add(col, uj);
    }
    glbWheel.visible = false;   // the new wheel replaces the model's simple one
    parts.push({ id: 10, node: g, explode: V(0, 0.45, 0.35) });
  }

  // ---- 11 pedals in the footwell (brake left = +X, throttle right = −X), hinged at the floor
  let pedals: CockpitParts['pedals'] = null;
  if (garage) {
    const zp = 1.3, yf = tubFloor(shell, zp);
    const g = new THREE.Group();
    const base = mesh(new THREE.BoxGeometry(0.13, 0.012, 0.11), imat('carbonMatte'), 'pedal_box');
    base.position.set(0, yf + 0.006, zp);
    g.add(base);
    const brake = buildPedal(imat('aluminium'), 0.05, 0.07), throttle = buildPedal(imat('aluminium'), 0.042, 0.08);
    brake.position.set(0.034, yf + 0.02, zp + 0.035);
    throttle.position.set(-0.034, yf + 0.02, zp + 0.035);
    brake.userData.rest = -0.35; throttle.userData.rest = -0.35;
    brake.rotation.x = throttle.rotation.x = -0.35;
    // brake pedal: a stiff pushrod to the (phase 8) master cylinders
    g.add(brake, throttle);
    nudgeInside(g, container, 0.005);
    pedals = { brake, throttle };
    parts.push({ id: 11, node: g, explode: V(0, 0.35, 0.45) });
  }

  yield 0.07;
  // ---- 12 seat: a moulded shell behind and under the driver
  {
    // centre line of the seating surface (y, z): up the back, round the bottom, under the thighs
    const path: [number, number][] = [[0.665, 0.15], [0.5, 0.155], [0.34, 0.168], [0.235, 0.195], [0.18, 0.25], [0.172, 0.34], [0.18, 0.45], [0.2, 0.58]];
    const half = (k: number) => 0.17 - 0.02 * (k / (path.length - 1));   // shoulders → thighs
    const wall = (k: number) => 0.085 - 0.03 * (k / (path.length - 1));
    const make = (segAround: number) => {
      const secs: THREE.Vector3[][] = [];
      for (let k = 0; k < path.length; k++) {
        const [y, z] = path[k];
        // section in the plane across the path: U shape (side walls rise towards the driver)
        const prev = path[Math.max(0, k - 1)], next = path[Math.min(path.length - 1, k + 1)];
        const t = V(0, next[0] - prev[0], next[1] - prev[1]).normalize();
        const n = V(0, -t.z, t.y);          // towards the driver (front / up)
        if (n.z < 0 && k < 3) n.negate();
        const c = V(0, y, z), h = half(k), w = wall(k);
        const sec: THREE.Vector3[] = [];
        for (let a = 0; a <= segAround; a++) {
          const u = a / segAround;                 // 0 … 1 across: up the left wall, along the pan, up the right wall
          const ang = Math.PI * (1 - u);
          const x = Math.cos(ang) * h, lift = (1 - Math.sin(ang)) * w;   // walls rise at the sides
          sec.push(c.clone().add(V(x, 0, 0)).addScaledVector(n, lift));
        }
        secs.push(sec);
      }
      const front = loft(secs, false, false), back = loft(secs.map((s) => s.map((p) => p.clone().addScaledVector(V(0, 0, 0), 0))), false, true);
      // the back face is the same surface pushed 6 mm away from the driver
      const pa = back.attributes.position as THREE.BufferAttribute;
      back.computeVertexNormals();
      const na = back.attributes.normal as THREE.BufferAttribute;
      for (let i = 0; i < pa.count; i++) pa.setXYZ(i, pa.getX(i) + na.getX(i) * 0.006, pa.getY(i) + na.getY(i) * 0.006, pa.getZ(i) + na.getZ(i) * 0.006);
      back.computeVertexNormals();
      return conformInside(merge([front, back]), I4, container, 0.005);
    };
    const seatHi = mesh(make(18), imat('carbonMatte'), 'seat_shell');
    const g = new THREE.Group();
    g.add(garage ? lod(seatHi, mesh(make(8), imat('carbonMatte'), 'seat_shell_lod')) : mesh(make(10), imat('carbonMatte'), 'seat_shell'));
    if (garage) {
      // extraction handles: loops on both sides near the shoulders, with black strap tabs
      for (const sx of [1, -1]) {
        const h = new THREE.Group();
        h.add(mesh(tube([V(sx * 0.11, 0.65, 0.165), V(sx * 0.125, 0.7, 0.17), V(sx * 0.15, 0.7, 0.172), V(sx * 0.155, 0.65, 0.168)], 0.006, 16, 8), imat('anodRed'), 'extraction_handle'));
        const tab = mesh(new THREE.BoxGeometry(0.03, 0.05, 0.004), imat('harnessBlack'), 'extraction_strap');
        tab.position.set(sx * 0.133, 0.65, 0.163);
        h.add(tab);
        g.add(h);
        if (garage) nudgeInside(h, container, 0.004);
      }
    }
    parts.push({ id: 12, node: g, explode: V(0, 0.42, -0.6) });
  }

  // ---- 13 belts: 2 shoulder, 2 lap, 2 crotch straps to the chest buckle, kept 6 mm off the driver
  {
    const buckle = V(0, 0.4, 0.36);
    if (driverSurf.length) keepOff(driverSurf, buckle, 0.012);
    const off = (pts: THREE.Vector3[]) => pts.map((p, k) => (k === pts.length - 1 ? p : keepOff(driverSurf, p.clone(), 0.007)));
    const straps: { pts: THREE.Vector3[]; side: THREE.Vector3 }[] = [];
    for (const sx of [1, -1]) {
      // shoulder: from behind the seat back over the shoulder down the chest
      straps.push({ pts: off([V(sx * 0.07, 0.6, 0.15), V(sx * 0.08, 0.7, 0.17), V(sx * 0.075, 0.67, 0.25), V(sx * 0.055, 0.56, 0.32), buckle.clone().add(V(sx * 0.02, 0.025, 0))]), side: V(1, 0, 0) });
      // lap: from the seat side at the hip to the buckle
      straps.push({ pts: off([V(sx * 0.17, 0.17, 0.2), V(sx * 0.16, 0.26, 0.31), V(sx * 0.09, 0.35, 0.36), buckle.clone().add(V(sx * 0.025, -0.012, 0))]), side: V(0, 1, 0.4) });
      // crotch (negative-g) straps: from the seat pan between the thighs up to the buckle
      straps.push({ pts: off([V(sx * 0.03, 0.15, 0.42), V(sx * 0.025, 0.25, 0.43), buckle.clone().add(V(sx * 0.008, -0.03, 0.005))]), side: V(1, 0, 0) });
    }
    const geos = straps.map((s) => strap(new THREE.CatmullRomCurve3(s.pts), () => s.side, 0.044, 0.003, garage ? 20 : 10));
    const g = new THREE.Group();
    g.add(mesh(conformInside(merge(geos), I4, container, 0.004), imat('harnessRed'), 'harness'));
    const b = mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.012, garage ? 20 : 10).rotateX(Math.PI / 2), imat('aluminium'), 'buckle');
    b.position.copy(buckle);
    b.lookAt(buckle.clone().add(V(0, 0.2, 1)));
    const knob = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.01, 12).rotateX(Math.PI / 2), imat('anodRed'), 'buckle_release');
    knob.position.copy(buckle).add(V(0, 0.002, 0.008));
    g.add(b, knob);
    parts.push({ id: 13, node: g, explode: V(0, 0.85, 0.1) });
  }

  yield 0.09;
  // ---- 14 fire extinguisher: bottle under the knees, two nozzle lines, the activation switch on the dash
  if (garage) {
    const zb = 0.92, yf = tubFloor(shell, zb);
    const g = new THREE.Group();
    const bottle = mesh(new THREE.CapsuleGeometry(0.048, 0.2, 4, 16).rotateX(Math.PI / 2), imat('extinguisher'), 'extinguisher_bottle');
    bottle.position.set(0, yf + 0.052, zb);
    const valve = mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.05, 12).rotateX(Math.PI / 2), imat('aluminium'), 'extinguisher_valve');
    valve.position.set(0, yf + 0.052, zb - 0.165);
    const strapA = mesh(new THREE.TorusGeometry(0.05, 0.004, 6, 20), imat('steel'), 'bottle_strap');
    strapA.position.set(0, yf + 0.052, zb + 0.05);
    const strapB = strapA.clone(); strapB.position.z = zb - 0.06;
    const unit = new THREE.Group();
    unit.add(bottle, valve, strapA, strapB);
    g.add(unit);
    nudgeInside(unit, container, 0.005);
    const v0 = V(0, yf + 0.052, zb - 0.19).add(unit.position);
    // nozzles: one into the cockpit (beside the seat), one back through the rear bulkhead into the engine bay
    // cockpit line: along the right of the seat, nozzle aimed at the driver's torso
    g.add(mesh(conformInside(tube([v0, V(0.06, yf + 0.06, 0.6), V(0.17, 0.24, 0.42), V(0.19, 0.3, 0.3)], 0.0045, 24, 6), I4, container, 0.004), imat('steel'), 'nozzle_cockpit'));
    // engine line: along the left of the seat, through a bulkhead fitting in the cockpit back wall, into the engine bay
    const wallZ = 0.127, fit = V(-0.235, 0.22, wallZ);
    g.add(mesh(conformInside(tube([v0, V(-0.08, yf + 0.04, 0.6), V(-0.22, 0.2, 0.35), fit.clone().setZ(wallZ + 0.012)], 0.0045, 24, 6), I4, container, 0.004), imat('steel'), 'nozzle_engine'));
    const fit2 = V(-0.2, 0.26, zRear);
    const fuelBay = (p: THREE.Vector3) => new THREE.Vector3(0, 0.4, Math.min(0.05, Math.max(-0.1, p.z)));
    g.add(mesh(conformInside(tube([fit.clone().setZ(wallZ - 0.012), V(-0.23, 0.23, 0.02), fit2.clone().setZ(zRear + 0.04), fit2.clone().setZ(zRear + 0.012)], 0.0045, 16, 6), I4, container, 0.004, 14, fuelBay), imat('steel'), 'nozzle_engine_tub'));
    const bay = (p: THREE.Vector3) => new THREE.Vector3(-0.15, 0.42, Math.max(-0.24, Math.min(-0.17, p.z)));
    // into the engine bay: the nozzle sits ahead of the right cylinder bank, aimed at the engine
    g.add(mesh(conformInside(tube([fit2.clone().setZ(zRear - 0.012), V(-0.215, 0.33, -0.19), V(-0.235, 0.41, -0.215), V(-0.245, 0.43, -0.222)], 0.0045, 16, 6), I4, shell, 0.004, 14, bay), imat('steel'), 'nozzle_engine_bay'));
    for (const [at, what] of [[fit, 'the cockpit back wall'], [fit2, 'the tub rear bulkhead']] as const) {
      const grommet = mesh(cylinderBetween(at.clone().setZ(at.z - 0.014), at.clone().setZ(at.z + 0.014 + (at === fit2 ? 0.012 : 0)), 0.009, 0.009, 10), imat('aluminium'), 'bulkhead_fitting');
      grommet.userData.passThrough = `bulkhead fitting: the engine line passes through ${what} here`;
      g.add(grommet);
    }
    const tip = (p: THREE.Vector3) => { const n = mesh(new THREE.CylinderGeometry(0.007, 0.004, 0.018, 8), imat('anodRed'), 'nozzle'); n.position.copy(p); return n; };
    const t1 = tip(V(0.19, 0.305, 0.29)), t2 = tip(V(-0.245, 0.43, -0.232));
    t1.rotation.x = -Math.PI / 2; t2.rotation.x = Math.PI / 2;
    g.add(t1, t2);
    // activation switch on the dash, wired to the valve
    const sw = new THREE.Group();
    const box = mesh(roundedBox(0.04, 0.03, 0.02, 0.004, 0), imat('plastic'), 'switch_box');
    const btn = mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.008, 14).rotateX(Math.PI / 2), imat('buttonRed'), 'switch_button');
    btn.position.set(0, 0, -0.013);
    sw.add(box, btn);
    sw.position.set(-0.07, 0.62, 0.99);
    sw.lookAt(V(-0.05, 0.55, 0.3));
    g.add(sw);
    nudgeInside(sw, container, 0.004);
    g.add(mesh(tube([sw.position.clone().add(V(0, -0.012, -0.004)), V(-0.09, 0.45, 0.99), V(-0.05, yf + 0.08, 0.85), v0.clone().add(V(0, 0.02, 0.02))], 0.003, 20, 6), imat('wireYellow'), 'switch_wire'));
    conformInside((g.children[g.children.length - 1] as THREE.Mesh).geometry, I4, container, 0.004);
    parts.push({ id: 14, node: g, explode: V(0.7, 0.15, 0.1) });
  }

  // ---- 15 driver display: the wheel's screen as its own node (child of the wheel; info card + highlight)
  if (wheelScreen) {
    wheelScreen.userData.ownPart = 15;
    parts.push({ id: 15, node: wheelScreen, explode: V(0, 0, 0) });
  }
  return { parts, wheelSpin, wheelScreen, pedals, shell, container, tub };
}
