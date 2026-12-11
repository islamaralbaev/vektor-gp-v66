/**
 * Phones: the distant / Low-quality car (LOD 2) is ~150 separate meshes, i.e. ~150 draw calls per car — with 10–20
 * cars that alone is 1 500–3 000 draw calls, more than a mid-range phone can submit at 60 FPS. The car's rigid
 * bodywork is merged here into one mesh per material (≈ 15), in the body's own space, so it still pitches / rolls
 * with the body. Everything that moves or can break off stays separate: wheels and uprights, the front and rear
 * wings (active aero flaps, damage), mirrors, wheel covers, the steering wheel, helmet and driver.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CarInstance } from './carModel';

const KEEP = /^(fw_|rw_|rear_wing|front_wing|mirror|wheelCover|wheel_|steering|helmet|driver)/i;
const FAR_DROP = /^(fw_(rocker|actuator|piston|pushrod|hydraulic)|rw_(crank|link|actuator)|steering_wheel|driver_body|aero_led|spinBlur)/;
const isMesh = (o: THREE.Object3D): o is THREE.Mesh => (o as THREE.Mesh).isMesh === true;

/** Merge the car's rigid parts; returns the number of meshes before / after (and the geometries to dispose). */
export function mergeStaticParts(inst: CarInstance, far = false): { before: number; after: number; geos: THREE.BufferGeometry[] } {
  const body = inst.body;
  body.updateMatrixWorld(true);
  // the distant car (LOD 2, never closer than ~20 m to the camera): the small mechanisms inside the wings, the
  // steering wheel, the driver's body inside the cockpit and the aero LEDs can't be seen — one draw call each, gone
  if (far) {
    const drop: THREE.Object3D[] = [];
    body.traverse((o) => { if (isMesh(o) && FAR_DROP.test(o.name)) drop.push(o); });
    for (const o of drop) o.removeFromParent();
  }
  const keepRoots = new Set<THREE.Object3D>([
    ...Object.values(inst.anchors), inst.parts.frontWing, inst.parts.rearWing, inst.parts.mirrorL, inst.parts.mirrorR,
    inst.parts.steering, inst.parts.helmet, inst.parts.driverBody, ...inst.aero.flaps.map((f) => f.obj),
  ].filter(Boolean) as THREE.Object3D[]);
  const movable = (m: THREE.Object3D) => {
    for (let q: THREE.Object3D | null = m; q && q !== body; q = q.parent) {
      if (keepRoots.has(q) || (q.name && KEEP.test(q.name))) return true;
      if (!q.visible) return true;
    }
    return false;
  };
  let before = 0;
  body.traverse((o) => { if (isMesh(o)) before++; });
  const out: THREE.BufferGeometry[] = [];
  // 1. the rigid bodywork, in the body's space
  let removed = mergeUnder(body, (o) => (o.userData.carPart === 'glb' || o.userData.carPart === 'seal') && !movable(o), out);
  // 2. inside each part that moves as one piece (a wing, a mirror, the steering wheel, the driver): its own pieces,
  //    in that part's space (the part still moves / breaks off as a whole); the active-aero flaps stay as they are
  const flaps = new Set(inst.aero.flaps.map((f) => f.obj));
  // (the uprights: the suspension pieces that move with each wheel, in that wheel's upright pivot)
  const uprights: THREE.Object3D[] = [];
  body.traverse((o) => { if (o.name.startsWith('uprightPivot_')) uprights.push(o); });
  for (const root of [inst.parts.frontWing, inst.parts.rearWing, inst.parts.mirrorL, inst.parts.mirrorR, inst.parts.steering, inst.parts.driverBody, inst.parts.helmet, ...uprights]) {
    if (!root) continue;
    removed += mergeUnder(root, (o) => {
      if (o.userData.carPart !== 'glb' && !o.userData.upright) return false;
      for (let q: THREE.Object3D | null = o; q && q !== root; q = q.parent) if (flaps.has(q) || !q.visible || (q !== o && keepRoots.has(q))) return false;
      return true;
    }, out);
  }
  // v58: pieces too small to see beyond ~90 m (the helmet in the cockpit, the suspension inside the wheels, the
  // wing's actuator rockers) — the far car hides them there (one draw call each, ~6 per car)
  if (far) {
    const small: THREE.Object3D[] = [];
    if (inst.parts.helmet) small.push(inst.parts.helmet);
    for (const u of uprights) u.traverse((o) => { if (isMesh(o) && !/tyre|rim|wheel|brake|disc/i.test(o.name)) small.push(o); });
    body.traverse((o) => { if (isMesh(o) && /^fw_rocker|^rw_(crank|link)/.test(o.name)) small.push(o); });
    inst.root.userData.farSmall = small;
  }
  return { before, after: before - removed + out.length, geos: out };
}

/** Merge the meshes under `root` that `ok` accepts into one mesh per material, in root's space; returns how many meshes went. */
function mergeUnder(root: THREE.Object3D, ok: (m: THREE.Mesh) => boolean, out: THREE.BufferGeometry[]) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[]; meshes: THREE.Mesh[]; shadow: boolean }>();
  root.traverse((o) => {
    if (!isMesh(o) || Array.isArray(o.material) || !ok(o)) return;
    const g = o.geometry;
    const attrs = Object.keys(g.attributes).sort();
    if (!attrs.includes('position') || g.morphAttributes.position) return;
    // (v58: indexed and non-indexed pieces of one material go together — the pieces cut clear of the tyres are
    // non-indexed, and keying on it gave every material two draw calls)
    const key = `${o.material.uuid}|${attrs.map((a) => a + g.attributes[a].itemSize).join(',')}`;
    const e = groups.get(key) ?? { mat: o.material, geos: [], meshes: [], shadow: o.castShadow };
    const gg = g.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    // the merge needs identical attribute layouts: plain (non-interleaved) copies
    for (const a of attrs) { const at = gg.attributes[a]; if ((at as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) gg.setAttribute(a, (at as THREE.InterleavedBufferAttribute).clone()); }
    e.geos.push(gg); e.meshes.push(o);
    groups.set(key, e);
  });
  let removed = 0;
  for (const e of groups.values()) {
    if (e.meshes.length < 2) { e.geos.forEach((g) => g.dispose()); continue; }
    if (e.geos.some((x) => x.index) && e.geos.some((x) => !x.index)) {
      e.geos = e.geos.map((x) => { if (!x.index) return x; const n = x.toNonIndexed(); x.dispose(); return n; });
    }
    const g = mergeGeometries(e.geos, false);
    e.geos.forEach((x) => x.dispose());
    if (!g) continue;
    g.userData = { shared: false };
    const m = new THREE.Mesh(g, e.mat);
    m.name = 'merged_' + (e.mat.name || 'mat');
    m.userData = { carPart: 'merged' };
    m.castShadow = e.shadow;
    root.add(m);
    out.push(g);
    for (const o of e.meshes) { o.removeFromParent(); removed++; }
  }
  return removed;
}

/**
 * v59: the car far away (> ~120 m, LOD 2): everything — bodywork, wings, wheels, tyres — as one mesh per material in
 * the car's own space, at rest (no wheel spin, steering, pitch / roll or flaps: none of it can be seen that far).
 * ~30–36 draw calls → ~12. The four tyres share the front-left tyre's material (their wear differs by a few %).
 * Built once, hidden; DriveScene shows it instead of the live parts beyond the distance (an intact car only).
 */
export function buildFarAll(inst: CarInstance): { group: THREE.Group; geos: THREE.BufferGeometry[] } | null {
  const root = inst.root;
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const small = new Set<THREE.Object3D>((root.userData.farSmall as THREE.Object3D[] | undefined) ?? []);
  const tyreMats = new Map<THREE.Material, THREE.Material>();
  const fl = inst.wheels.FL?.tyreMat;
  if (fl) for (const k of Object.keys(inst.wheels) as (keyof typeof inst.wheels)[]) tyreMats.set(inst.wheels[k].tyreMat, fl);
  const groups = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[]; attrs: string[] }>();
  const m = new THREE.Matrix4();
  // (the root itself is hidden while the LODs are built: visibility is checked below it)
  const shown = (o: THREE.Object3D) => { for (let q: THREE.Object3D | null = o; q && q !== root; q = q.parent) if (!q.visible) return false; return true; };
  root.traverse((o) => {
    // (v61: the safety LEDs keep their own vertex-coloured mesh; beyond ~120 m their halo shows the signal)
    if (!isMesh(o) || o.userData.carPart === 'leds' || !shown(o) || small.has(o) || Array.isArray(o.material) || (o as THREE.SkinnedMesh).isSkinnedMesh || (o as unknown as THREE.InstancedMesh).isInstancedMesh) return;
    const g = o.geometry as THREE.BufferGeometry;
    if (!g.attributes.position) return;
    const mat = tyreMats.get(o.material) ?? o.material;
    const attrs: string[] = Object.keys(g.attributes).filter((a) => a === 'position' || a === 'normal' || a === 'uv').sort();
    const key = `${mat.uuid}|${attrs.map((a) => a + g.attributes[a].itemSize).join(',')}`;
    let e = groups.get(key);
    if (!e) { e = { mat, geos: [], attrs }; groups.set(key, e); }
    let c = g.index ? g.toNonIndexed() : g.clone();
    for (const a of Object.keys(c.attributes)) if (!attrs.includes(a)) c.deleteAttribute(a);
    c.morphAttributes = {};
    m.multiplyMatrices(inv, o.matrixWorld);
    c.applyMatrix4(m);
    e.geos.push(c);
  });
  if (!groups.size) return null;
  const group = new THREE.Group();
  group.name = 'farAll';
  const geos: THREE.BufferGeometry[] = [];
  for (const e of groups.values()) {
    const g = mergeGeometries(e.geos, false);
    e.geos.forEach((x) => x.dispose());
    if (!g) continue;
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, e.mat);
    mesh.castShadow = false; mesh.receiveShadow = false;
    group.add(mesh);
    geos.push(g);
  }
  group.visible = false;
  root.add(group);
  return { group, geos };
}
