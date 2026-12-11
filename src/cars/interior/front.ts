/**
 * PHASE 2 — Front section (parts 1–7) of Bolid 2026 v2, in car body space (+Z forward, +Y up, +X = the car's left).
 *
 *   1  Front wing      the model's wing (main plane + end plates) + two titanium pylons that bolt it under the nose
 *   2  Nose cone       the model's nose shell + four quick-release pins / latches onto the monocoque front bulkhead
 *   3  Front impact structure  carbon crash cone fitted inside the nose (ray casts), honeycomb crush core at the tip
 *   4  Front suspension  per side: uprights, upper + lower wishbones (aero carbon legs, titanium clevises),
 *                      pushrod into the chassis; inside the monocoque: rockers, torsion bars, dampers, heave damper
 *   5  Steering rack   rack housing with pinion, sliding rack bar, bellows boots; intermediate shaft from the column
 *   6  Steering arms   track rods from the rack ends out through the chassis side to the uprights' steering arms
 *   7  Brake ducts     inlet scoops on the uprights feeding the carbon drums around the brakes (they steer)
 *
 * Moving: the uprights and ducts follow each wheel's steering and suspension travel (read from the wheel anchors),
 * the wishbones / pushrods / track rods re-aim every frame, the rockers turn with the travel, the rack slides with
 * the steering. Garage only — races keep the model's own simple suspension.
 */
import * as THREE from 'three';
import { imat } from './materials';
import { cylinderBetween, merge, roundedBox } from './shapes';
import { castDist, surfaces, type Surface } from './fit';
import { fitShell, type BuiltPart, type TubSeg } from './cockpit';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, name = '') => { const o = new THREE.Mesh(g, m); o.name = name; return o; };
const lod = (high: THREE.Object3D, low: THREE.Object3D, dist = 3) => { const l = new THREE.LOD(); l.addLevel(high, 0); l.addLevel(low, dist); return l; };
const UP = V(0, 1, 0);

/* ------------------------------------------------------------------ links (re-aimed every frame) */

const unitCyl = new Map<number, THREE.BufferGeometry>();
const unitBellows = (() => {
  // rubber gaiter: a lathe with ridges, from y 0 to 1, radius ≈ 1
  const pts: THREE.Vector2[] = [];
  for (let k = 0; k <= 16; k++) pts.push(new THREE.Vector2(k % 2 ? 1 : 0.72, k / 16));
  const g = new THREE.LatheGeometry(pts, 10);
  g.userData.shared = true;
  return g;
})();
function linkGeo(radial: number) {
  let g = unitCyl.get(radial);
  if (!g) { g = new THREE.CylinderGeometry(1, 1, 1, radial, 1).translate(0, 0.5, 0); g.userData.shared = true; unitCyl.set(radial, g); }
  return g;
}

/** A straight member between two points: `rx` across (horizontal), `rz` the other way (thin for aero legs). */
export class Link {
  mesh: THREE.Mesh;
  constructor(mat: THREE.Material, name: string, public rx: number, public rz = rx, radial = 8, bellows = false) {
    this.mesh = mesh(bellows ? unitBellows : linkGeo(radial), mat, name);
  }
  set(a: THREE.Vector3, b: THREE.Vector3) {
    const d = new THREE.Vector3().subVectors(b, a), len = Math.max(1e-4, d.length());
    const Y = d.multiplyScalar(1 / len);
    const X = new THREE.Vector3().crossVectors(Y, UP);
    if (X.lengthSq() < 1e-6) X.set(1, 0, 0);
    X.normalize();
    const Z = new THREE.Vector3().crossVectors(X, Y).normalize();
    this.mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
    this.mesh.position.copy(a);
    this.mesh.scale.set(this.rx, len, this.rz);
  }
}

/**
 * A member that crosses the bodywork: outer piece, a gaiter through the slot (pass-through), inner piece. The slot is
 * fixed in the chassis (`p1` just outside the skin, `p2` just inside the monocoque wall, from the rest pose); as the
 * member moves, the gaiter stays at the points of the member nearest to them.
 */
export class SlotLink {
  outer: Link; slot: Link; inner: Link;
  constructor(public p1: THREE.Vector3, public p2: THREE.Vector3, outer: Link, slot: Link, inner: Link, why: string) {
    this.outer = outer; this.slot = slot; this.inner = inner;
    slot.mesh.userData.passThrough = why;
  }
  /** a = outer end (on the wheel side), b = inner end */
  set(a: THREE.Vector3, b: THREE.Vector3) {
    const ab = new THREE.Vector3().subVectors(b, a), l2 = Math.max(1e-8, ab.lengthSq());
    const tOf = (p: THREE.Vector3) => THREE.MathUtils.clamp(new THREE.Vector3().subVectors(p, a).dot(ab) / l2, 0.02, 0.98);
    const p1 = a.clone().lerp(b, tOf(this.p1)), p2 = a.clone().lerp(b, Math.max(tOf(this.p2), tOf(this.p1) + 0.01));
    this.outer.set(a, p1); this.slot.set(p1.clone().lerp(a, 0.02), p2); this.inner.set(p2, b);
  }
  meshes() { return [this.outer.mesh, this.slot.mesh, this.inner.mesh]; }
}

/* ------------------------------------------------------------------ corner geometry (wheel-centre space) */

// upright pick-ups for the car's left corner (x = outwards); the right corner mirrors x
const UBJ = V(-0.15, 0.2, 0.012);     // upper ball joint
const LBJ = V(-0.155, -0.17, 0);      // lower ball joint
const PUSH = V(-0.16, -0.13, 0.016);  // pushrod pick-up
const ARM = V(-0.15, 0.09, -0.11);    // steering arm (track rod outer joint), behind the axle
const mirror = (p: THREE.Vector3, side: number) => V(p.x * side, p.y, p.z);

function buildUpright(side: number, low: boolean) {
  const S = (x: number, y: number, z: number) => V(x * side, y, z);
  const r = low ? 6 : 10;
  const ti = imat('titanium'), alu = imat('aluminium'), steel = imat('steel');
  const g = new THREE.Group();
  // hub carrier (bearing housing) on the axle, arms out to the joints
  const carrier = mesh(cylinderBetween(S(-0.172, 0, 0), S(-0.122, 0, 0), 0.068, 0.068, low ? 10 : 20), alu, 'hub_carrier');
  carrier.userData.xray = true;   // the wheel bearings inside show in X-ray
  g.add(carrier);
  g.add(mesh(merge([
    cylinderBetween(S(-0.155, 0.05, 0.004), mirror(UBJ, side), 0.02, 0.012, r),
    cylinderBetween(S(-0.157, -0.05, 0), mirror(LBJ, side), 0.022, 0.014, r),
    cylinderBetween(S(-0.152, 0.02, -0.04), mirror(ARM, side), 0.014, 0.01, r),
    cylinderBetween(S(-0.158, -0.06, 0.01), mirror(PUSH, side), 0.012, 0.01, r),
  ]), ti, 'upright'));
  for (const p of [UBJ, LBJ, ARM, PUSH]) {
    const s = mesh(new THREE.SphereGeometry(p === PUSH ? 0.011 : 0.014, r, low ? 4 : 8), steel, 'ball_joint');
    s.position.copy(mirror(p, side));
    g.add(s);
  }
  return g;
}

function buildDuct(side: number, low: boolean) {
  const S = (x: number, y: number, z: number) => V(x * side, y, z);
  const c = imat('carbonDS');
  const g = new THREE.Group();
  const seg = low ? 14 : 30;
  // drum around the brake (a band inside the rim) with a back plate on the inboard side
  const band = new THREE.CylinderGeometry(0.195, 0.195, 0.095, seg, 1, true).rotateZ(Math.PI / 2).translate(-0.0825 * side, 0, 0);
  const plate = new THREE.RingGeometry(0.086, 0.195, seg, 1).rotateY(Math.PI / 2).translate(-0.13 * side, 0, 0);
  // inlet scoop just inboard of the tyre, mouth facing forward, then a hose into the back plate
  const mouth: THREE.Vector3[][] = [];
  const ring = (cz: number, w: number, h: number, cx: number, cy: number) => {
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; pts.push(S(cx + (Math.cos(a) * w) / 2, cy + (Math.sin(a) * h) / 2, cz)); }
    return pts;
  };
  mouth.push(ring(0.155, 0.046, 0.1, -0.205, -0.01), ring(0.12, 0.044, 0.085, -0.205, -0.012), ring(0.08, 0.04, 0.05, -0.205, -0.02), ring(0.045, 0.036, 0.036, -0.205, -0.03));
  const horn = loftClosed(mouth);
  const hose = cylinderBetween(S(-0.205, -0.03, 0.045), S(-0.13, -0.1, 0.06), 0.018, 0.018, low ? 6 : 10, true);
  const duct = mesh(merge([band, plate, horn, hose]), c, 'brake_duct');
  duct.userData.xray = true;   // the brakes inside show in X-ray
  g.add(duct);
  return g;
}

/** Loft through closed rings (same point count), open at both ends. */
function loftClosed(rings: THREE.Vector3[][]) {
  const n = rings[0].length, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  rings.forEach((r, i) => r.forEach((p, j) => { pos.push(p.x, p.y, p.z); uv.push(j / n, i / rings.length); }));
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < n; j++) {
    const a = i * n + j, b = i * n + ((j + 1) % n), c = a + n, d = b + n;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/* ------------------------------------------------------------------ build */

export interface FrontParts {
  parts: BuiltPart[];
  /** extra exploded-view movers (each side's duct moves outwards on its own) */
  extras: { obj: THREE.Object3D; v: THREE.Vector3 }[];
  update(): void;
  /** each front corner's steering frame (uprights): sensors on them follow it */
  corners: { up: THREE.Object3D; side: number }[];
}

interface CornerState { key: 'FL' | 'FR'; side: number; rest: THREE.Vector3; up: THREE.Group; duct: THREE.Group; anchor: THREE.Object3D | null; steer: THREE.Object3D | null }

export function buildFront(body: THREE.Object3D, byName: (n: string) => THREE.Object3D | null, shell: Surface[], tub: Surface[], anchorsPos: Partial<Record<'FL' | 'FR', THREE.Vector3>>): FrontParts {
  const it = buildFrontSteps(body, byName, shell, tub, anchorsPos);
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}

/** The same, yielding progress between the heavier pieces (the garage builds it over several frames). */
export function* buildFrontSteps(body: THREE.Object3D, byName: (n: string) => THREE.Object3D | null, shell: Surface[], tub: Surface[], anchorsPos: Partial<Record<'FL' | 'FR', THREE.Vector3>>): Generator<number, FrontParts, void> {
  const parts: BuiltPart[] = [];
  const extras: FrontParts['extras'] = [];

  // ---- the model's own simple suspension (flat wishbone strips, upright, the inboard pick-up bar) and the track-rod
  // strip are replaced (piece 5 stayed visible: in the exploded view it was left behind like a copy of part 4)
  for (const k of ['FL', 'FR']) for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const o = byName(`suspension_${k}_${n}`);
    if (o) { o.visible = false; o.userData.replaced = true; }
  }
  // the track-rod strip across the car and the wishbone pick-up bars inside the nose
  for (const n of ['chassis_7', 'chassis_3', 'chassis_19']) {
    const o = byName(n);
    if (o) { o.visible = false; o.userData.replaced = true; }
  }

  // nose profile at x = 0: top and bottom of the shell
  const nose = surfaces(body, [byName('nose')], (m) => m.userData.carPart === 'skin' || m.name === 'nose_2');
  const topAt = (z: number) => 1.5 - castDist(nose, V(0, 1.5, z), V(0, -1, 0), 2);
  const botAt = (z: number) => -0.5 + castDist(nose, V(0, -0.5, z), V(0, 1, 0), 2);

  // ---- 3 front impact structure: a carbon cone inside the nose from the front bulkhead to the tip
  const zA = 2.2, zB = 3.16;
  const ycAt = (z: number) => { const t = topAt(z), b = botAt(z); return Number.isFinite(t) && Number.isFinite(b) ? (t + b) / 2 : 0.3; };
  // keep above the front wing's actuators / hydraulic lines that run under the nose
  const yMinAt = (z: number) => (z < 2.98 ? 0.285 : -Infinity);
  const crash: TubSeg = { z0: zA, z1: zB, yc: 0.4, ycAt, yMinAt, xMax: 0.3, yMax: 0.9, frac: 0.62, rearPlate: true, frontPlate: true, wall: 0.012 };
  const core: TubSeg = { ...crash, z0: 2.78, z1: zB - 0.025, frac: 0.25, inset: 0.02, wall: 0.03, rearPlate: true, frontPlate: false };
  {
    const outerHi = mesh(fitShell(shell, [crash], false).geometry, imat('carbon'), 'impact_structure');
    outerHi.userData.xray = true;
    const outerLo = mesh(fitShell(shell, [crash], true).geometry, imat('carbon'), 'impact_structure_lod');
    outerLo.userData.xray = true;
    const coreMesh = mesh(fitShell(shell, [core], true).geometry, imat('honeycomb'), 'honeycomb_core');
    const g = new THREE.Group();
    g.add(lod(outerHi, outerLo), coreMesh);
    parts.push({ id: 3, node: g, explode: V(0, 0.35, 0.75) });
  }

  yield 0.16;
  // ---- 2 nose cone: the model's nose shell + quick-release pins and latches on the monocoque's front bulkhead
  {
    const g = new THREE.Group();
    for (const [x, y] of [[0.09, 0.42], [-0.09, 0.42], [0.08, 0.54], [-0.08, 0.54]]) {
      const pin = mesh(cylinderBetween(V(x, y, 2.128), V(x, y, 2.255), 0.0065, 0.0065, 10), imat('steel'), 'nose_pin');
      pin.userData.embedded = 'tub';
      const latch = mesh(roundedBox(0.03, 0.028, 0.018, 0.005, 0.001), imat('anodBlue'), 'nose_latch');
      latch.position.set(x, y, 2.137);
      latch.userData.embedded = 'tub';
      g.add(pin, latch);
    }
    parts.push({ id: 2, node: g, explode: V(0, 0.05, 0.6) });
  }

  // ---- 1 front wing: two titanium pylons between the nose underside and the main plane, bolted through both
  {
    const g = new THREE.Group();
    const wing = surfaces(body, [byName('fw_mainplane')]);
    // the main plane's centre section starts under the nose tip (z ≈ 3.2)
    const zc = 3.265, chord = 0.07;
    for (const x of [0.05, -0.05]) {
      let yNose = Infinity, yWing = -Infinity;
      for (let k = -2; k <= 2; k++) for (const dx of [-0.008, 0.008]) {
        const z = zc + (k * chord) / 4;
        yNose = Math.min(yNose, -0.5 + castDist(shell, V(x + dx, -0.5, z), V(0, 1, 0), 2));    // nose underside
        yWing = Math.max(yWing, 0.4 - castDist(wing, V(x + dx, 0.4, z), V(0, -1, 0), 1));     // main plane top
      }
      if (!Number.isFinite(yNose) || !Number.isFinite(yWing) || yNose - yWing < 0.012) continue;
      const h = yNose - yWing - 0.008;
      const py = mesh(roundedBox(0.012, h, chord, 0.004, 0), imat('titanium'), 'wing_pylon');
      py.position.set(x, yWing + 0.004 + h / 2, zc);
      g.add(py);
      py.userData.exterior = 'pylon between the nose underside and the wing main plane';
      for (const dz of [-0.022, 0.022]) {
        const bolt = mesh(cylinderBetween(V(x, yWing - 0.004, zc + dz), V(x, yNose + 0.02, zc + dz), 0.0035, 0.0035, 6), imat('steel'), 'pylon_bolt');
        bolt.userData.passThrough = 'wing bolts run from the main plane up through the nose underside into the nose tip';
        g.add(bolt);
      }
    }
    parts.push({ id: 1, node: g, explode: V(0, 0, 0.95) });
  }

  // ---- corners: uprights (part 4) and brake ducts (part 7) in each wheel's steering frame
  const corners: CornerState[] = [];
  const g4 = new THREE.Group(), g5 = new THREE.Group(), g6 = new THREE.Group(), g7 = new THREE.Group();
  for (const [key, side] of [['FL', 1], ['FR', -1]] as const) {
    const rest = (anchorsPos[key] ?? V(0.84 * side, 0.365, 2.01)).clone();
    const up = new THREE.Group();
    up.add(lod(buildUpright(side, false), buildUpright(side, true)));
    up.position.copy(rest);
    g4.add(up);
    const duct = new THREE.Group();
    duct.add(lod(buildDuct(side, false), buildDuct(side, true)));
    duct.position.copy(rest);
    const ductMove = new THREE.Group();
    ductMove.add(duct);
    g7.add(ductMove);
    extras.push({ obj: ductMove, v: V(0.45 * side, 0.1, 0.15) });
    for (const o of [up, duct]) o.traverse((m) => { if ((m as THREE.Mesh).isMesh) m.userData.exterior = 'inside the wheel'; });
    corners.push({ key, side, rest, up, duct, anchor: null, steer: null });
  }
  const atCorner = (c: CornerState, p: THREE.Vector3) => {
    const q = mirror(p, c.side);
    return q.applyAxisAngle(UP, c.up.rotation.y).add(c.up.position);
  };

  // where a straight line from a (outside) to b (inside) crosses the bodywork and the monocoque wall behind it:
  // the slot's ends (just outside the skin, just inside the monocoque)
  const slotT = (a: THREE.Vector3, b: THREE.Vector3): [THREE.Vector3, THREE.Vector3] => {
    const L = a.distanceTo(b), dir = b.clone().sub(a).normalize(), d = castDist(shell, a, dir, L);
    if (!Number.isFinite(d)) return [a.clone().lerp(b, 0.97), a.clone().lerp(b, 0.98)];
    let e = d;
    for (let k = 0; k < 4; k++) {
      const t = castDist(tub, a.clone().addScaledVector(dir, e + 0.001), dir, 0.15);
      if (!Number.isFinite(t)) break;
      e += 0.001 + t;
    }
    return [a.clone().addScaledVector(dir, Math.max(0, d - 0.028)), a.clone().addScaledVector(dir, Math.min(L * 0.98, e + 0.028))];
  };

  yield 0.19;
  // ---- 4 front suspension
  const carbon = imat('carbon'), ti = imat('titanium'), steel = imat('steel');
  // skin position (|x|) at height y, station z: the widest over a small patch (for the clevis brackets)
  const skinX = (side: number, y: number, z: number) => {
    let x = 0;
    for (const dy of [-0.014, 0, 0.014]) for (const dz of [-0.016, 0, 0.016]) {
      const d = castDist(shell, V(side * 1.2, y + dy, z + dz), V(-side, 0, 0), 1.2);
      if (Number.isFinite(d)) x = Math.max(x, 1.2 - d);
    }
    return x;
  };
  const legs: { link: Link; inner: THREE.Vector3; c: CornerState; joint: THREE.Vector3 }[] = [];
  const pickups: [number, number, THREE.Vector3][] = [[0.565, 2.12, UBJ], [0.565, 1.8, UBJ], [0.4, 2.14, LBJ], [0.4, 1.82, LBJ]];
  for (const c of corners) for (const [y, z, joint] of pickups) {
    const x = skinX(c.side, y, z);
    const clevis = mesh(roundedBox(0.022, 0.026, 0.032, 0.005, 0.001), ti, 'wishbone_clevis');
    const cx = c.side * (x + 0.004 + 0.011);
    clevis.position.set(cx, y, z);
    clevis.userData.exterior = 'bolted to the outside of the chassis';
    g4.add(clevis);
    for (const dz of [-0.009, 0.009]) {
      const bolt = mesh(cylinderBetween(V(cx, y, z + dz), V(cx - c.side * 0.06, y, z + dz), 0.003, 0.003, 6), steel, 'clevis_bolt');
      bolt.userData.passThrough = 'clevis bolts run through the chassis skin into inserts in the monocoque';
      g4.add(bolt);
    }
    const link = new Link(carbon, 'wishbone_leg', 0.016, 0.0055, 10);
    link.mesh.userData.exterior = 'wishbone between the chassis and the upright';
    g4.add(link.mesh);
    legs.push({ link, inner: V(cx, y, z), c, joint });
  }

  // rockers inside the monocoque's front bay (axis along Z), torsion bars, dampers, heave damper
  const rockers: { g: THREE.Group; c: CornerState; pivot: THREE.Vector3; push: SlotLink; damper: [Link, Link]; dMount: THREE.Vector3 }[] = [];
  const rockerShape = (side: number) => {
    const s = new THREE.Shape();
    const pts = [V(0.05 * side, 0, 0), V(0, 0.048, 0), V(-0.04 * side, -0.026, 0)];
    s.moveTo(pts[0].x, pts[0].y);
    s.lineTo(pts[1].x, pts[1].y);
    s.lineTo(pts[2].x, pts[2].y);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.002, bevelSegments: 2, curveSegments: 4 });
    g.translate(0, 0, -0.006);
    return g;
  };
  const ARM_PUSH = (side: number) => V(0.05 * side, 0, 0), ARM_DAMP = () => V(0, 0.048, 0), ARM_HEAVE = (side: number) => V(-0.04 * side, -0.026, 0);
  for (const c of corners) {
    const pivot = V(0.058 * c.side, 0.525, 2.0);
    const g = new THREE.Group();
    g.position.copy(pivot);
    g.add(mesh(rockerShape(c.side), ti, 'rocker'));
    g.add(mesh(cylinderBetween(V(0, 0, -0.022), V(0, 0, 0.022), 0.011, 0.011, 12), steel, 'rocker_pivot'));
    g4.add(g);
    // torsion bar: coaxial with the rocker, back to its fixed splined end
    g4.add(mesh(cylinderBetween(pivot.clone().setZ(1.978), pivot.clone().setZ(1.68), 0.0075, 0.0075, 10), steel, 'torsion_bar'));
    const tEnd = mesh(roundedBox(0.03, 0.03, 0.022, 0.005, 0.001), imat('anodGold'), 'torsion_bar_mount');
    tEnd.position.copy(pivot).setZ(1.67);
    g4.add(tEnd);
    // pushrod: from the upright, through a slot in the chassis side, to the rocker
    const a = atCorner(c, PUSH), b = pivot.clone().add(ARM_PUSH(c.side));
    const [t1, t2] = slotT(a, b);
    const push = new SlotLink(t1, t2, new Link(carbon, 'pushrod', 0.0095, 0.0095, 10), new Link(imat('rubber'), 'pushrod_gaiter', 0.016, 0.016, 10, true), new Link(carbon, 'pushrod', 0.0095, 0.0095, 10), 'the pushrod enters the chassis through a slot with a rubber gaiter');
    push.outer.mesh.userData.exterior = 'pushrod from the upright to the chassis';
    g4.add(...push.meshes());
    // damper: rocker top arm → mount further back
    const dMount = V(0.045 * c.side, 0.56, 1.74);
    const shaft = new Link(steel, 'damper_shaft', 0.0055, 0.0055, 8), dbody = new Link(imat('anodBlue'), 'damper', 0.016, 0.016, 12);
    g4.add(shaft.mesh, dbody.mesh);
    const mount = mesh(roundedBox(0.026, 0.026, 0.02, 0.005, 0.001), imat('anodGold'), 'damper_mount');
    mount.position.copy(dMount).add(V(0, 0, -0.012));
    g4.add(mount);
    rockers.push({ g, c, pivot, push, damper: [shaft, dbody], dMount });
  }
  const heave = [new Link(steel, 'heave_shaft', 0.005, 0.005, 8), new Link(imat('anodRed'), 'heave_damper', 0.014, 0.014, 12)];
  g4.add(heave[0].mesh, heave[1].mesh);
  parts.push({ id: 4, node: g4, explode: V(0, 0.45, 0) });

  yield 0.22;
  // ---- 5 steering rack: housing + pinion on the monocoque floor, sliding bar, gaiters; intermediate shaft
  const RY = 0.455, RZ = 1.9, HOUSE = 0.07, END = 0.1;
  const alu = imat('aluminium');
  g5.add(mesh(cylinderBetween(V(-HOUSE, RY, RZ), V(HOUSE, RY, RZ), 0.017, 0.017, 14), alu, 'rack_housing'));
  g5.add(mesh(cylinderBetween(V(0, RY, RZ), V(0, RY + 0.022, RZ - 0.05), 0.02, 0.018, 12), alu, 'pinion_housing'));
  for (const x of [-0.07, 0.07]) {
    const lug = mesh(roundedBox(0.026, 0.05, 0.03, 0.004, 0.001), alu, 'rack_mount');
    lug.position.set(x, RY - 0.03, RZ);
    g5.add(lug);
  }
  const rackBar = mesh(cylinderBetween(V(-END, RY, RZ), V(END, RY, RZ), 0.0085, 0.0085, 10), steel, 'rack_bar');
  g5.add(rackBar);
  const boots = [new Link(imat('rubber'), 'rack_gaiter', 0.015, 0.015, 10, true), new Link(imat('rubber'), 'rack_gaiter', 0.015, 0.015, 10, true)];
  g5.add(boots[0].mesh, boots[1].mesh);
  // intermediate shaft: from the steering column's end through the footwell front wall to the pinion
  const colEnd = V(0, 0.45, 1.38), pinTop = V(0, RY + 0.024, RZ - 0.06), wallOut = V(0, 0.452, 1.565);
  const slotShaft = mesh(cylinderBetween(colEnd.clone().lerp(wallOut, -0.05), wallOut, 0.0105, 0.0105, 10), imat('rubber'), 'shaft_seal');
  slotShaft.userData.passThrough = 'the intermediate shaft runs through a sealed bearing in the footwell front wall';
  g5.add(slotShaft);
  g5.add(mesh(cylinderBetween(wallOut, pinTop, 0.009, 0.009, 10), steel, 'intermediate_shaft'));
  const uj = mesh(new THREE.SphereGeometry(0.014, 10, 8), steel, 'shaft_joint');
  uj.position.copy(wallOut);
  g5.add(uj);
  parts.push({ id: 5, node: g5, explode: V(0, 0.95, 0) });

  // ---- 6 steering arms (track rods): rack end → through the chassis side → upright's steering arm
  const rods: { c: CornerState; link: SlotLink; ends: THREE.Mesh[] }[] = [];
  for (const c of corners) {
    const a = atCorner(c, ARM), b = V(END * c.side, RY, RZ);
    const [t1, t2] = slotT(a, b);
    const link = new SlotLink(t1, t2, new Link(carbon, 'track_rod', 0.013, 0.0055, 10), new Link(imat('rubber'), 'track_rod_gaiter', 0.015, 0.015, 10, true), new Link(steel, 'track_rod', 0.0075, 0.0075, 10), 'the track rod leaves the chassis through a slot with a rubber gaiter');
    link.outer.mesh.userData.exterior = 'track rod from the chassis to the upright';
    g6.add(...link.meshes());
    const ends = [0, 1].map((k) => { const e = mesh(new THREE.SphereGeometry(k ? 0.0095 : 0.012, 10, 8), steel, 'rod_end'); g6.add(e); return e; });
    ends[0].userData.exterior = 'rod end on the upright';
    rods.push({ c, link, ends });
  }
  parts.push({ id: 6, node: g6, explode: V(0, 0.7, 0) });

  // ---- 7 brake ducts
  parts.push({ id: 7, node: g7, explode: V(0, 0, 0) });

  const travelOf = (c: CornerState) => (c.anchor ? c.anchor.position.y - ((c.anchor.userData.rest as number | undefined) ?? c.rest.y) : 0);
  const update = () => {
    for (const c of corners) {
      if (!c.anchor) { c.anchor = byName('wheelAnchor_' + c.key); c.steer = byName('steerPivot_' + c.key); }
      const pos = c.anchor ? c.anchor.position : c.rest, steer = c.steer ? c.steer.rotation.y : 0;
      c.up.position.copy(pos); c.up.rotation.y = steer;
      c.duct.position.copy(pos); c.duct.rotation.y = steer;
    }
    for (const l of legs) l.link.set(l.inner, atCorner(l.c, l.joint));
    const heaveEnds: THREE.Vector3[] = [];
    for (const r of rockers) {
      // a wheel moving up pushes the pushrod: the rocker turns about Z (outer arm up)
      const th = THREE.MathUtils.clamp(travelOf(r.c), -0.04, 0.04) * 10 * r.c.side;
      r.g.rotation.z = th;
      const arm = (v: THREE.Vector3) => v.applyAxisAngle(new THREE.Vector3(0, 0, 1), th).add(r.pivot);
      r.push.set(atCorner(r.c, PUSH), arm(ARM_PUSH(r.c.side)));
      const top = arm(ARM_DAMP());
      const mid = top.clone().lerp(r.dMount, 0.45);
      r.damper[0].set(top, mid); r.damper[1].set(mid.clone().lerp(top, 0.15), r.dMount);
      heaveEnds.push(arm(ARM_HEAVE(r.c.side)));
    }
    if (heaveEnds.length === 2) {
      const m = heaveEnds[0].clone().lerp(heaveEnds[1], 0.42);
      heave[0].set(heaveEnds[0], m); heave[1].set(m.clone().lerp(heaveEnds[0], 0.1), heaveEnds[1]);
    }
    // rack: follows the steering (both uprights' arms sit behind the axle)
    const steer = corners[0].steer ? corners[0].steer.rotation.y : 0;
    const shift = -0.11 * steer;
    rackBar.position.x = shift;
    boots[0].set(V(HOUSE, RY, RZ), V(END + shift, RY, RZ));
    boots[1].set(V(-HOUSE, RY, RZ), V(-END + shift, RY, RZ));
    for (const r of rods) {
      const a = atCorner(r.c, ARM), b = V(END * r.c.side + shift, RY, RZ);
      r.link.set(a, b);
      r.ends[0].position.copy(a); r.ends[1].position.copy(b);
    }
  };
  update();
  return { parts, extras, update, corners: corners.map((c) => ({ up: c.up, side: c.side })) };
}
