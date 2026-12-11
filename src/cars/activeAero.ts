/**
 * Bolid 2026 v2 — the visible 2026 active-aero mechanisms.
 *
 * Rear wing: the flap (rw_flap) only rotates about an axis across the car (the rear wing's X axis). The Car Builder's
 * "Aktiv aero turi" picks the hinge and the travel (physics/carParams.ts ACTIVE_AERO):
 *   top / mid / under  hinge at 90 % / 50 % / 10 % of the chord, the leading edge turns up ≈ 28° (flatter flap)
 *   macIn / macOut     Macarena: hinge at ≈ 45 % chord, the flap flips over forwards / backwards and ends upside down
 * A hydraulic actuator on the pylon drives a crank on the flap through a link rod.
 *
 * Front wing (the same on every option): inside the nose on each side a hydraulic actuator (green), a rocker (red)
 * and a pushrod down to the upper front-wing flap, plus the hydraulic line (blue). The rocker and the piston move with
 * the flaps; they are seen in X-ray mode and in the close-up camera.
 *
 * Everything is in the car body's own space (the assembled v2 node tree); updates run after the flap rotations.
 */
import * as THREE from 'three';
import { ACTIVE_AERO, type AeroMechId } from '../physics/carParams';

const isMesh = (o: THREE.Object3D): o is THREE.Mesh => (o as THREE.Mesh).isMesh === true;
const meshesOf = (o: THREE.Object3D | null) => { const l: THREE.Mesh[] = []; o?.traverse((m) => { if (isMesh(m)) l.push(m); }); return l; };

/** Something that follows the flaps (actuators, rods); called after every flap update. */
export interface AeroLink { update(): void }

/** Vertices of a node's meshes in the space of `space` (every `stride`-th). */
function pointsIn(space: THREE.Object3D, node: THREE.Object3D, stride = 1) {
  space.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(space.matrixWorld).invert();
  const out: THREE.Vector3[] = [];
  for (const m of meshesOf(node)) {
    const M = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
    const a = m.geometry.attributes.position;
    for (let i = 0; i < a.count; i += stride) out.push(new THREE.Vector3().fromBufferAttribute(a, i).applyMatrix4(M));
  }
  return out;
}

/** Modified copy of a mesh's geometry, edited in the space of `space` (cached per geometry and key). */
const geoCache = new Map<string, THREE.BufferGeometry>();
function editIn(space: THREE.Object3D, m: THREE.Mesh, key: string, fn: (p: THREE.Vector3) => void) {
  const k = m.geometry.uuid + '|' + key;
  let g = geoCache.get(k);
  if (!g) {
    space.updateMatrixWorld(true);
    const M = new THREE.Matrix4().multiplyMatrices(new THREE.Matrix4().copy(space.matrixWorld).invert(), m.matrixWorld), inv = M.clone().invert();
    g = m.geometry.clone();
    const a = g.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3();
    for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i).applyMatrix4(M); fn(v); v.applyMatrix4(inv); a.setXYZ(i, v.x, v.y, v.z); }
    a.needsUpdate = true;
    g.computeBoundingBox(); g.computeBoundingSphere();
    g.userData.shared = true;
    for (const name of Object.keys(m.geometry.attributes)) if (name !== 'position') g.setAttribute(name, m.geometry.attributes[name]);
    geoCache.set(k, g);
  }
  m.geometry = g;
}
/** Clearance the moving flaps keep from the parts around them (m). */
export const AERO_GAP = 0.006;

/**
 * Keep a flap clear of the parts at its ends: where the model runs the flap into an endplate or the nose, the flap's
 * end is cut back to `gap` before that surface (the vertices beyond are pressed onto the cut, so the visible shape
 * is unchanged). Done in `space` (car body); the flap must turn about an axis close to the car's X there.
 */
export function fitBetween(space: THREE.Object3D, flap: THREE.Object3D, obstacles: (THREE.Object3D | null)[], gap = AERO_GAP) {
  const fp = pointsIn(space, flap);
  if (!fp.length) return;
  const fb = new THREE.Box3();
  for (const p of fp) fb.expandByPoint(p);
  const c = (fb.min.x + fb.max.x) / 2;
  let lo = fb.min.x - 1, hi = fb.max.x + 1;
  for (const o of obstacles) {
    if (!o) continue;
    for (const q of pointsIn(space, o)) {
      if (q.y < fb.min.y - 0.012 || q.y > fb.max.y + 0.012 || q.z < fb.min.z - 0.004 || q.z > fb.max.z + 0.004) continue;
      if (q.x >= c && q.x < fb.max.x + gap) hi = Math.min(hi, q.x - gap);
      if (q.x < c && q.x > fb.min.x - gap) lo = Math.max(lo, q.x + gap);
    }
  }
  if (lo <= fb.min.x && hi >= fb.max.x) return;
  // squeeze the last few cm of each end into the free space (keeps the shape, no flattened caps)
  const R = 0.04, hiA = hi - R, loA = lo + R;
  const kHi = fb.max.x > hi ? R / (fb.max.x - hiA) : 1, kLo = fb.min.x < lo ? R / (loA - fb.min.x) : 1;
  const key = 'fit' + lo.toFixed(4) + ':' + hi.toFixed(4);
  for (const m of meshesOf(flap)) editIn(space, m, key, (p) => {
    if (p.x > hiA && kHi < 1) p.x = hiA + (p.x - hiA) * kHi;
    else if (p.x < loA && kLo < 1) p.x = loA - (loA - p.x) * kLo;
  });
}

/**
 * Push the parts of a fixed node that lie in a flap's swept path (all angles of its travel) forward out of it, plus a
 * small gap: in each 5 mm height band of the node's own width, nothing stays behind the frontmost swept point.
 */
function clearSweep(space: THREE.Object3D, node: THREE.Object3D, swept: THREE.Vector3[], key: string, gap = AERO_GAP) {
  const nb = new THREE.Box3();
  for (const p of pointsIn(space, node)) nb.expandByPoint(p);
  const env = new Map<number, number>();
  for (const q of swept) {
    if (q.x < nb.min.x - 0.01 || q.x > nb.max.x + 0.01) continue;
    const k = Math.floor(q.y / 0.005);
    for (let b = k - 2; b <= k + 2; b++) env.set(b, Math.max(env.get(b) ?? -Infinity, q.z));
  }
  if (!env.size) return;
  for (const m of meshesOf(node)) editIn(space, m, key, (p) => {
    const e = env.get(Math.floor(p.y / 0.005));
    if (e !== undefined && p.z < e + gap && p.z > e - 0.25) p.z = e + gap;
  });
}

/* ------------------------------------------------------------------ materials (shared) */
let MATS: Record<'metal' | 'rod' | 'green' | 'red' | 'blue' | 'dark', THREE.MeshStandardMaterial> | null = null;
function mats() {
  if (MATS) return MATS;
  const m = (color: string, metalness: number, roughness: number, emissive = '#000000', ei = 0) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness, emissive, emissiveIntensity: ei });
  MATS = {
    metal: m('#3a3f47', 0.8, 0.35),
    dark: m('#1b1e23', 0.6, 0.5),
    rod: m('#d6dbe2', 1.0, 0.18),
    green: m('#39d353', 0.3, 0.35, '#1d8f2c', 0.6),
    red: m('#e2342b', 0.3, 0.4, '#8a1410', 0.5),
    blue: m('#2f7bff', 0.2, 0.4, '#1446a8', 0.6),
  };
  for (const v of Object.values(MATS)) v.userData.shared = true;
  return MATS;
}
const tag = <T extends THREE.Object3D>(o: T, name: string) => { o.name = name; o.userData.carPart = 'aero'; o.traverse((c) => { c.userData.carPart = 'aero'; }); return o; };

/** A unit cylinder along +Y from 0 to 1 that gets stretched between two points every frame. */
const UNIT_CYL = new THREE.CylinderGeometry(1, 1, 1, 10, 1).translate(0, 0.5, 0);
UNIT_CYL.userData.shared = true;
const Y = new THREE.Vector3(0, 1, 0);
function placeBetween(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, r: number) {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(1e-4, d.length());
  mesh.position.copy(a);
  mesh.quaternion.setFromUnitVectors(Y, d.multiplyScalar(1 / len));
  mesh.scale.set(r, len, r);
}

/* ------------------------------------------------------------------ rear wing */

export interface RearMech {
  pivot: THREE.Group;      // on the hinge, rear-wing axes (rotates about X)
  deg: number;             // full travel (rotation about +X, degrees)
  flip: number;
  span: number;
  links: AeroLink[];
}

/**
 * Put rw_flap on the chosen mechanism's hinge (keeping it where it is) and add its actuator. The flap tips are pulled
 * in by a few mm when needed so they never touch the endplates while turning.
 */
export function buildRearMech(byName: (n: string) => THREE.Object3D | null, id: AeroMechId, ghost: boolean): RearMech | null {
  const rear = byName('rear_wing'), flap = byName('rw_flap');
  if (!rear || !flap) return null;
  const mech = ACTIVE_AERO.mechanisms[id] ?? ACTIVE_AERO.mechanisms.top;
  const pts = pointsIn(rear, flap);
  if (!pts.length) return null;
  let xMin = Infinity, xMax = -Infinity;
  for (const p of pts) { xMin = Math.min(xMin, p.x); xMax = Math.max(xMax, p.x); }
  const cx = (xMin + xMax) / 2;
  // chord line at mid-span: leading edge = foremost points (+Z forward), trailing edge = rearmost
  const mid = pts.filter((p) => Math.abs(p.x - cx) < 0.2);
  const zMax = Math.max(...mid.map((p) => p.z)), zMin = Math.min(...mid.map((p) => p.z));
  const avg = (sel: THREE.Vector3[]) => sel.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / Math.max(1, sel.length));
  const le = avg(mid.filter((p) => p.z > zMax - 0.012)), te = avg(mid.filter((p) => p.z < zMin + 0.012));
  // clearance: the flap tips stay a few mm off the endplates, and the pylon's top ends a few mm ahead of the flap's
  // leading edge (in the model they touch), so the flap turns freely at every angle
  fitBetween(rear, flap, [byName('rw_endplates')]);
  const hinge = le.clone().lerp(te, mech.hinge);
  hinge.x = cx;
  hinge.y += mech.lift;
  // the flap's whole swept path; the pylon is cut back out of it
  const swept: THREE.Vector3[] = [];
  const fpts = pointsIn(rear, flap, 1);
  for (let k = 0; k <= 60; k++) {
    const phi = -mech.deg * (k / 60) * Math.PI / 180, c = Math.cos(phi), s = Math.sin(phi);
    for (const p of fpts) { const dy = p.y - hinge.y, dz = p.z - hinge.z; swept.push(new THREE.Vector3(p.x, hinge.y + dy * c - dz * s, hinge.z + dy * s + dz * c)); }
  }
  const pylonNode = byName('rw_pillar');
  // (the key carries the flap's own chord, so every rear-wing option gets its own cut)
  const sk = `sweep:${id}:${le.toArray().map((v) => v.toFixed(4)).join(',')}:${te.toArray().map((v) => v.toFixed(4)).join(',')}`;
  if (pylonNode) clearSweep(rear, pylonNode, swept, sk, 0.01);
  // the main plane's trailing edge keeps clear of the flap's path too (the high-downforce main plane is taller,
  // a Macarena flap swings past it)
  const mainNode = byName('rw_mainplane');
  if (mainNode) clearSweep(rear, mainNode, swept, sk, 0.008);
  const pivot = new THREE.Group();
  pivot.name = 'rw_flap_pivot';
  pivot.position.copy(hinge);
  rear.add(pivot);
  pivot.updateMatrixWorld(true);
  pivot.attach(flap);   // keeps the flap exactly where it is

  const links: AeroLink[] = [];
  if (!ghost) {
    const M = mats();
    // pylon actuator: mounted on the swan-neck pylon just ahead of / below the hinge, a crank on the flap
    const pylon = byName('rw_pillar');
    const pb = new THREE.Box3();
    if (pylon) for (const p of pointsIn(rear, pylon)) pb.expandByPoint(p);
    const px = pylon ? pb.max.x + 0.012 : cx + 0.03;
    // a lug under the flap just behind its leading edge (moves with the flap); the actuator sits on the pylon ahead
    const lugAt = new THREE.Vector3(px, le.y - 0.018, le.z - 0.03);
    const crankLocal = lugAt.clone().sub(hinge);
    const mount = new THREE.Vector3(px, le.y - 0.02, le.z + 0.075);
    const crank = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.02, 0.016), M.metal);
    crank.position.copy(crankLocal).add(new THREE.Vector3(0, 0.008, 0));
    pivot.add(tag(crank, 'rw_crank'));
    const boss = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.012, 12).rotateZ(Math.PI / 2), M.dark);
    boss.position.copy(crankLocal);
    pivot.add(tag(boss, 'rw_link_pin'));
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.03, 0.03), M.dark);
    bracket.position.copy(mount);
    rear.add(tag(bracket, 'rw_actuator_mount'));
    const body = new THREE.Mesh(UNIT_CYL, M.metal), rod = new THREE.Mesh(UNIT_CYL, M.rod);
    rear.add(tag(body, 'rw_actuator')); rear.add(tag(rod, 'rw_link_rod'));
    const tip = new THREE.Vector3(), dir = new THREE.Vector3(), a = new THREE.Vector3(), inv = new THREE.Matrix4();
    links.push({
      update() {
        pivot.updateMatrix();
        tip.copy(crankLocal).applyMatrix4(pivot.matrix);    // pivot's parent is the rear wing
        void inv;
        dir.subVectors(tip, mount).normalize();
        // cylinder body (fixed length, swings on its mount) and the piston / link rod out to the crank
        a.copy(mount).addScaledVector(dir, 0.055);
        placeBetween(body, mount, a, 0.009);
        placeBetween(rod, a.copy(mount).addScaledVector(dir, 0.03), tip, 0.0035);
      },
    });
  }
  return { pivot, deg: -mech.deg, flip: mech.flip, span: xMax - xMin, links };
}

/* ------------------------------------------------------------------ front wing actuators (inside the nose) */

/**
 * Per side: hydraulic actuator (green) lying along the nose, a rocker (red) pivoting across the car, a pushrod down
 * to the upper flap and the hydraulic line (blue) running back. `flap2` = the upper element pivots (L, R).
 */
export function buildFrontActuators(body: THREE.Object3D, byName: (n: string) => THREE.Object3D | null, ghost: boolean): { links: AeroLink[]; group: THREE.Group | null } {
  const nose = byName('nose');
  if (ghost || !nose) return { links: [], group: null };
  const M = mats();
  const group = tag(new THREE.Group(), 'fw_actuators');
  body.add(group);
  const nosePts = pointsIn(body, nose, 2);
  const links: AeroLink[] = [];
  for (const [side, sx] of [['L', 1], ['R', -1]] as const) {
    const flap = byName('fw_flap2_' + side);
    if (!flap) continue;
    const fp = pointsIn(body, flap);
    // pushrod attachment: upper surface of the flap near its inboard end, a little behind the leading edge
    const xIn = Math.min(...fp.map((p) => Math.abs(p.x)));
    const inner = fp.filter((p) => Math.abs(p.x) > xIn + 0.01 && Math.abs(p.x) < xIn + 0.05);
    if (!inner.length) continue;
    const zLe = Math.max(...inner.map((p) => p.z));
    const near = inner.filter((p) => p.z > zLe - 0.07 && p.z < zLe - 0.03);
    const att = near.length ? near.reduce((a, p) => (p.y > a.y ? p : a), near[0]).clone() : inner[0].clone();
    flap.updateMatrixWorld(true);
    const attLocal = flap.worldToLocal(body.localToWorld(att.clone()));
    // nose section over the attachment point: rocker sits inside it
    // nose section over the attachment point: the rocker sits inside it, 3.5 cm in from the side wall
    const sec = nosePts.filter((p) => Math.abs(p.z - att.z) < 0.025);
    const top = sec.length ? Math.max(...sec.map((p) => p.y)) : att.y + 0.12;
    const bot = sec.length ? Math.min(...sec.map((p) => p.y)) : att.y + 0.02;
    const ry = bot + (top - bot) * 0.45;
    const band = sec.filter((p) => Math.abs(p.y - ry) < 0.02);
    const half = band.length ? Math.max(...band.map((p) => Math.abs(p.x))) : 0.1;
    const rx = sx * Math.max(0.03, half - 0.05);
    const rockerPos = new THREE.Vector3(rx, ry, att.z);
    // rocker: a red triangular plate, pivot across the car
    const shape = new THREE.Shape();
    shape.moveTo(0, 0); shape.lineTo(0.0, -0.032); shape.lineTo(-0.034, 0.004); shape.closePath();
    const rockGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.008, bevelEnabled: false }).rotateY(Math.PI / 2).translate(-0.004, 0, 0);
    const rocker = new THREE.Group();
    rocker.position.copy(rockerPos);
    const plate = new THREE.Mesh(rockGeo, M.red);
    rocker.add(plate);
    group.add(tag(rocker, 'fw_rocker_' + side));
    const armDown = new THREE.Vector3(0, -0.032, 0), armBack = new THREE.Vector3(0, 0.004, -0.034);
    // actuator: green cylinder lying along the nose behind the rocker
    const cylEnd = new THREE.Vector3(rx, rockerPos.y + 0.006, rockerPos.z - 0.2);
    const cyl = new THREE.Mesh(UNIT_CYL, M.green), piston = new THREE.Mesh(UNIT_CYL, M.rod), push = new THREE.Mesh(UNIT_CYL, M.rod);
    group.add(tag(cyl, 'fw_actuator_' + side)); group.add(tag(piston, 'fw_piston_' + side)); group.add(tag(push, 'fw_pushrod_' + side));
    // hydraulic line back along the nose
    const line = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      cylEnd.clone(), cylEnd.clone().add(new THREE.Vector3(sx * 0.01, 0.01, -0.06)), cylEnd.clone().add(new THREE.Vector3(-sx * 0.02, 0.025, -0.16)),
      cylEnd.clone().add(new THREE.Vector3(-sx * 0.03, 0.04, -0.34)),
    ]), 24, 0.0035, 6, false), M.blue);
    group.add(tag(line, 'fw_hydraulic_line_' + side));
    const tipDown = new THREE.Vector3(), tipBack = new THREE.Vector3(), p = new THREE.Vector3(), w = new THREE.Vector3(), inv = new THREE.Matrix4();
    let rest = NaN;
    links.push({
      update() {
        // the flap's current attachment point (body space)
        flap.updateMatrixWorld(true);
        inv.copy(body.matrixWorld).invert();
        w.copy(attLocal).applyMatrix4(flap.matrixWorld).applyMatrix4(inv);
        // rocker angle follows the pushrod: the lower arm points at the attachment point
        const ang = Math.atan2(-(w.z - rockerPos.z), -(w.y - rockerPos.y));
        if (Number.isNaN(rest)) rest = ang;
        rocker.rotation.x = -(ang - rest) * 1.0;
        rocker.updateMatrix();
        tipDown.copy(armDown).applyMatrix4(rocker.matrix);
        tipBack.copy(armBack).applyMatrix4(rocker.matrix);
        placeBetween(push, tipDown, w, 0.0028);
        // actuator: the cylinder stays put, its piston reaches the rocker's back arm
        p.copy(cylEnd).lerp(tipBack, 0.62);
        placeBetween(cyl, cylEnd, p, 0.009);
        placeBetween(piston, p, tipBack, 0.004);
      },
    });
  }
  return { links, group };
}

/* ------------------------------------------------------------------ X-ray */

const XRAY = new WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>();
let xrayMat: THREE.MeshStandardMaterial | null = null;
/** X-ray: the nose (and the chassis front) turns see-through so the front-wing actuators show. */
export function setXRay(byName: (n: string) => THREE.Object3D | null, on: boolean) {
  xrayMat ??= Object.assign(new THREE.MeshStandardMaterial({ color: '#9fd8ff', transparent: true, opacity: 0.14, depthWrite: false, metalness: 0, roughness: 0.6 }), {});
  xrayMat.userData.shared = true;
  for (const n of ['nose', 'chassis']) {
    for (const m of meshesOf(byName(n))) {
      if (m.userData.carPart === 'aero') continue;
      if (on && !XRAY.has(m)) { XRAY.set(m, m.material); m.material = xrayMat; }
      else if (!on && XRAY.has(m)) { m.material = XRAY.get(m)!; XRAY.delete(m); }
    }
  }
}
