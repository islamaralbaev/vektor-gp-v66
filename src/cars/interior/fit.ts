/**
 * Fitting the interior inside the existing bodywork: ray casts against the body panels (BVH-accelerated), the
 * cross-section envelope of the body at a station, and the nearest surface of a mesh (to keep straps off the driver).
 * Everything is in the car body's space.
 */
import * as THREE from 'three';
import { ExtendedTriangle, MeshBVH } from 'three-mesh-bvh';

const isMesh = (o: THREE.Object3D): o is THREE.Mesh => (o as THREE.Mesh).isMesh === true;
const bvhCache = new WeakMap<THREE.BufferGeometry, MeshBVH>();
export const bvhOf = (g: THREE.BufferGeometry) => { let b = bvhCache.get(g); if (!b) { b = new MeshBVH(g); bvhCache.set(g, b); } return b; };

export interface Surface { mesh: THREE.Mesh; toLocal: THREE.Matrix4; toBody: THREE.Matrix4; bvh: MeshBVH }

/** Meshes of the given nodes, ready for queries in `body` space. */
export function surfaces(body: THREE.Object3D, nodes: (THREE.Object3D | null)[], skip?: (m: THREE.Mesh) => boolean): Surface[] {
  body.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(body.matrixWorld).invert();
  const out: Surface[] = [];
  for (const n of nodes) n?.traverse((o) => {
    if (!isMesh(o) || o.userData.carPart === 'aero' || o.userData.interiorId || (skip && skip(o))) return;
    const toBody = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    out.push({ mesh: o, toBody, toLocal: toBody.clone().invert(), bvh: bvhOf(o.geometry) });
  });
  return out;
}

const ray = new THREE.Ray();
/** Distance from `o` along unit `d` to the first surface hit (Infinity when nothing within `max`). */
export function castDist(surf: Surface[], o: THREE.Vector3, d: THREE.Vector3, max = 3) {
  let best = Infinity;
  for (const s of surf) {
    ray.origin.copy(o).applyMatrix4(s.toLocal);
    ray.direction.copy(d).transformDirection(s.toLocal);
    const hit = s.bvh.raycastFirst(ray, THREE.DoubleSide);
    if (!hit) continue;
    const p = hit.point.clone().applyMatrix4(s.toBody);
    const dist = p.distanceTo(o);
    if (dist < best && dist <= max) best = dist;
  }
  return best;
}

/**
 * Body section at station z: distances from the centre (0, yc, z) to the first panel in `n` directions around the
 * X-Y plane (angle 0 = +X / the car's left, π/2 = up). Infinity = open (e.g. the cockpit opening).
 */
export function section(surf: Surface[], z: number, yc: number, n: number, max = 1.2) {
  const out: number[] = [];
  const o = new THREE.Vector3(0, yc, z), d = new THREE.Vector3();
  for (let j = 0; j < n; j++) {
    const a = (j / n) * Math.PI * 2;
    d.set(Math.cos(a), Math.sin(a), 0);
    out.push(castDist(surf, o, d, max));
  }
  return out;
}

/** Push `p` out of the surfaces so it stays at least `gap` in front of the nearest one (outward = face normal). */
export function keepOff(surf: Surface[], p: THREE.Vector3, gap: number) {
  let best: { d: number; q: THREE.Vector3; n: THREE.Vector3 } | null = null;
  const target = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 };
  for (const s of surf) {
    const lp = p.clone().applyMatrix4(s.toLocal);
    const r = s.bvh.closestPointToPoint(lp, target);
    if (!r) continue;
    const q = r.point.clone().applyMatrix4(s.toBody);
    const d = q.distanceTo(p);
    if (!best || d < best.d) {
      // face normal in body space
      const g = s.mesh.geometry, idx = g.index, pa = g.attributes.position as THREE.BufferAttribute, f = r.faceIndex * 3;
      const ia = idx ? idx.getX(f) : f, ib = idx ? idx.getX(f + 1) : f + 1, ic = idx ? idx.getX(f + 2) : f + 2;
      const A = new THREE.Vector3().fromBufferAttribute(pa, ia), B = new THREE.Vector3().fromBufferAttribute(pa, ib), C = new THREE.Vector3().fromBufferAttribute(pa, ic);
      const n = new THREE.Vector3().subVectors(C, B).cross(new THREE.Vector3().subVectors(A, B)).normalize().transformDirection(s.toBody);
      best = { d, q, n };
    }
  }
  if (!best) return p;
  const side = new THREE.Vector3().subVectors(p, best.q).dot(best.n);
  if (side < gap) p.copy(best.q).addScaledVector(best.n, gap);
  return p;
}

/** Principal axes of a node's vertices in body space: centre and axes sorted by extent (largest first). */
export function principal(body: THREE.Object3D, node: THREE.Object3D) {
  body.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(body.matrixWorld).invert();
  const pts: THREE.Vector3[] = [];
  node.traverse((o) => {
    if (!isMesh(o)) return;
    const M = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld), a = o.geometry.attributes.position;
    for (let i = 0; i < a.count; i++) pts.push(new THREE.Vector3().fromBufferAttribute(a, i).applyMatrix4(M));
  });
  const c = pts.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / Math.max(1, pts.length));
  const C = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const p of pts) {
    const d = [p.x - c.x, p.y - c.y, p.z - c.z];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i * 3 + j] += d[i] * d[j];
  }
  // power iteration with deflation
  const axes: THREE.Vector3[] = [];
  const M = new THREE.Matrix3().fromArray(C).transpose();
  let A = M.clone();
  for (let k = 0; k < 3; k++) {
    let v = new THREE.Vector3(1, 0.3 + k, 0.2 * k).normalize();
    for (let it = 0; it < 60; it++) v = v.applyMatrix3(A).normalize();
    for (const u of axes) v.addScaledVector(u, -v.dot(u)).normalize();
    const lam = v.clone().applyMatrix3(A).dot(v);
    axes.push(v.clone());
    const e = A.elements, outer = [v.x * v.x, v.y * v.x, v.z * v.x, v.x * v.y, v.y * v.y, v.z * v.y, v.x * v.z, v.y * v.z, v.z * v.z];
    A = new THREE.Matrix3().fromArray(e.map((x, i) => x - lam * outer[i]));
  }
  return { centre: c, axes, points: pts };
}

/* ---------------------------------------------------------------- keeping parts inside the shell */

const core = (p: THREE.Vector3) => new THREE.Vector3(0, 0.33, p.z);
const ctgt = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 };

/**
 * Signed clearance of body-space point `p` to the shell: > 0 = inside (towards the car's core), < 0 = beyond the
 * panel. `n` is the panel's inward normal at the nearest point `q`.
 */
export function clearance(surf: Surface[], p: THREE.Vector3) {
  let best: { d: number; q: THREE.Vector3; n: THREE.Vector3 } | null = null;
  for (const s of surf) {
    const r = s.bvh.closestPointToPoint(p.clone().applyMatrix4(s.toLocal), ctgt);
    if (!r) continue;
    const q = r.point.clone().applyMatrix4(s.toBody), d = q.distanceTo(p);
    if (best && d >= best.d) continue;
    const g = s.mesh.geometry, idx = g.index, pa = g.attributes.position as THREE.BufferAttribute, f = r.faceIndex * 3;
    const ia = idx ? idx.getX(f) : f, ib = idx ? idx.getX(f + 1) : f + 1, ic = idx ? idx.getX(f + 2) : f + 2;
    const A = new THREE.Vector3().fromBufferAttribute(pa, ia).applyMatrix4(s.toBody);
    const B = new THREE.Vector3().fromBufferAttribute(pa, ib).applyMatrix4(s.toBody);
    const C = new THREE.Vector3().fromBufferAttribute(pa, ic).applyMatrix4(s.toBody);
    const n = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(C, A)).normalize();
    if (n.dot(core(q).sub(q)) < 0) n.negate();
    best = { d, q, n };
  }
  if (!best) return { side: Infinity, q: p.clone(), n: new THREE.Vector3(0, 1, 0) };
  return { side: new THREE.Vector3().subVectors(p, best.q).dot(best.n), q: best.q, n: best.n };
}

/**
 * Triangles (indices into the vertex list, body space) that cut through any shell surface. A BVH over the part
 * (indirect, so its triangle order stays the caller's) is cast against each surface's BVH: a dual-tree walk instead of
 * one shapecast per triangle (≈ 10× faster on the big fitted shells).
 */
export function crossingTris(pos: THREE.Vector3[], tris: number[], surf: Surface[]) {
  const hit = new Set<number>();
  if (!tris.length || !surf.length) return hit;
  const arr = new Float32Array(pos.length * 3);
  pos.forEach((p, i) => { arr[i * 3] = p.x; arr[i * 3 + 1] = p.y; arr[i * 3 + 2] = p.z; });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  g.setIndex(tris);
  // (`indirect` / `resolveTriangleIndex` exist at runtime in three-mesh-bvh 0.7, the bundled types predate them)
  const bvh = new MeshBVH(g, { indirect: true, maxLeafTris: 8 } as ConstructorParameters<typeof MeshBVH>[1]) as MeshBVH & { resolveTriangleIndex(i: number): number };
  for (const s of surf) {
    bvh.bvhcast(s.bvh, s.toBody, {
      intersectsTriangles: (t1: ExtendedTriangle, t2: ExtendedTriangle, i1: number) => {
        const k = bvh.resolveTriangleIndex(i1);
        if (!hit.has(k) && t1.intersectsTriangle(t2)) hit.add(k);
        return false;
      },
    });
  }
  g.dispose();
  return hit;
}

/** Default "inwards" target for cockpit parts: the middle of the cockpit, level with the point's station. */
export const cockpitCentre = (p: THREE.Vector3) => new THREE.Vector3(0, 0.42, Math.min(1.2, Math.max(0.4, p.z)));

/**
 * Deform a flexible geometry (straps, hoses, moulded shells) so no triangle cuts a panel: vertices of crossing
 * triangles step towards `centre(p)` until nothing crosses, then keep a further `gap`. `M` maps the geometry into
 * body space. Coincident vertices move together, so seams stay closed.
 */
export function conformInside(geo: THREE.BufferGeometry, M: THREE.Matrix4, surf: Surface[], gap: number, iters = 14, centre = cockpitCentre) {
  const pa = geo.attributes.position as THREE.BufferAttribute, inv = M.clone().invert();
  const keyOf = (i: number) => `${pa.getX(i).toFixed(5)},${pa.getY(i).toFixed(5)},${pa.getZ(i).toFixed(5)}`;
  const uniq = new Map<string, number>(), vid: number[] = [], pts: THREE.Vector3[] = [];
  for (let i = 0; i < pa.count; i++) {
    const k = keyOf(i);
    let u = uniq.get(k);
    if (u === undefined) { u = pts.length; uniq.set(k, u); pts.push(new THREE.Vector3().fromBufferAttribute(pa, i).applyMatrix4(M)); }
    vid.push(u);
  }
  const tris: number[] = [];
  const idx = geo.index;
  const nTri = (idx ? idx.count : pa.count) / 3;
  for (let f = 0; f < nTri * 3; f++) tris.push(vid[idx ? idx.getX(f) : f]);
  const moved = new Set<number>();
  const step = (u: number, d: number) => { const c = centre(pts[u]).sub(pts[u]); const l = c.length(); if (l > 1e-4) pts[u].addScaledVector(c, Math.min(d, l * 0.5) / l); };
  let left = 0;
  for (let it = 0; it < iters; it++) {
    const hit = crossingTris(pts, tris, surf);
    left = hit.size;
    if ((globalThis as Record<string, unknown>).__fitLog) console.log('conform', geo.uuid.slice(0, 4), 'it', it, 'tris', nTri, 'crossing', hit.size);
    if (!hit.size) break;
    const us = new Set<number>();
    for (const f of hit) for (let k = 0; k < 3; k++) us.add(tris[f * 3 + k]);
    for (const u of us) { step(u, 0.004); moved.add(u); }
  }
  for (const u of moved) step(u, gap);
  for (let i = 0; i < pa.count; i++) { const p = pts[vid[i]].clone().applyMatrix4(inv); pa.setXYZ(i, p.x, p.y, p.z); }
  pa.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingBox(); geo.computeBoundingSphere();
  bvhCache.delete(geo);
  geo.userData.crossingLeft = left;
  return geo;
}

/**
 * Rigid parts (brackets, bottles, boxes): move the whole object towards `centre` in 3 mm steps until no triangle cuts
 * a panel, then a further `gap`. The object's top-level ancestor must be in body space (the interior is built
 * detached, in body coordinates).
 */
export function nudgeInside(obj: THREE.Object3D, surf: Surface[], gap: number, iters = 20, centre = cockpitCentre) {
  let top = obj; while (top.parent) top = top.parent;
  let moved = false;
  const stepBy = (d: number) => {
    top.updateMatrixWorld(true);
    const at = new THREE.Box3().setFromObject(obj).getCenter(new THREE.Vector3());
    const dir = centre(at).sub(at);
    if (dir.lengthSq() < 1e-8) return;
    dir.normalize().multiplyScalar(d);
    const pInv = obj.parent ? new THREE.Matrix3().setFromMatrix4(obj.parent.matrixWorld).invert() : new THREE.Matrix3();
    obj.position.add(dir.applyMatrix3(pInv));
  };
  for (let it = 0; it < iters; it++) {
    top.updateMatrixWorld(true);
    const pts: THREE.Vector3[] = [], tris: number[] = [];
    obj.traverse((o) => {
      if (!isMesh(o)) return;
      const a = o.geometry.attributes.position, base = pts.length;
      for (let i = 0; i < a.count; i++) pts.push(new THREE.Vector3().fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld));
      const idx = o.geometry.index, n = idx ? idx.count : a.count;
      for (let f = 0; f < n; f++) tris.push(base + (idx ? idx.getX(f) : f));
    });
    if (!crossingTris(pts, tris, surf).size) { if (moved) stepBy(gap); return true; }
    stepBy(0.003); moved = true;
  }
  return false;
}

/**
 * Model pieces that are not bodywork although they live in the body nodes: a flat 2-triangle strip that spans the
 * whole car (a track-rod stand-in, replaced by the real steering arms in phase 2), the vane the model runs through
 * the nose, and the inner skins added for the panel thickness.
 */
export const isThroughLink = (m: THREE.Mesh) => {
  if (m.userData.carPart === 'skin') return true;
  // the thin horizontal vane that the model runs straight through the nose (x ±0.24, y 0.38 … 0.41, z 2.39 … 2.53)
  if (m.name === 'nose_2' || m.name === 'chassis_4') return true;
  // the model's wishbone pick-up bars inside the nose (z 2.02 … 2.16 and 1.62 … 1.76): replaced by the real
  // front suspension's clevises in phase 2
  if (m.name === 'chassis_3' || m.name === 'chassis_19') return true;
  // the engine cover's shark fin runs down through the cover into the engine bay (x ≈ −0.01, y 0.51 … 1.13)
  if (m.name === 'engine_cover_15') return true;
  // the model's rear wishbone pick-up bars (lower y 0.27 … 0.31, upper y 0.54 … 0.60, z −1.57 … −1.04): replaced by the
  // real rear suspension
  if (m.name === 'chassis_20' || m.name === 'chassis_21' || m.name === 'engine_cover_12') return true;
  // the beam wing, which the model runs straight through the rear crash box (x ±0.35, y 0.43 … 0.47, z −2.42 … −2.30)
  if (m.name === 'engine_cover_5' || m.name === 'chassis_6') return true;
  const g = m.geometry;
  if (g.attributes.position.count > 8) return false;
  if (!g.boundingBox) g.computeBoundingBox();
  const s = g.boundingBox!.getSize(new THREE.Vector3()).multiply(m.getWorldScale(new THREE.Vector3()));
  return s.x > 1.2 && Math.min(s.y, s.z) < 0.05;
};

/**
 * Place a rigid object at the smallest of the candidate `offsets` (from its current position) where none of its
 * meshes cuts a panel. Meshes flagged `userData.passThrough` (bolts through a skin, bulkhead fittings) are ignored.
 * The top-level ancestor must be in body space. Returns the offset used (null = none found; the object stays put).
 */
export function placeRigid(obj: THREE.Object3D, surf: Surface[], offsets: THREE.Vector3[]) {
  let top = obj; while (top.parent) top = top.parent;
  const base = obj.position.clone();
  const sorted = [...offsets].sort((a, b) => a.lengthSq() - b.lengthSq());
  for (const off of sorted) {
    obj.position.copy(base).add(off);
    top.updateMatrixWorld(true);
    const pts: THREE.Vector3[] = [], tris: number[] = [];
    obj.traverse((o) => {
      if (!isMesh(o) || o.userData.passThrough) return;
      const a = o.geometry.attributes.position, b0 = pts.length;
      for (let i = 0; i < a.count; i++) pts.push(new THREE.Vector3().fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld));
      const idx = o.geometry.index, n = idx ? idx.count : a.count;
      for (let f = 0; f < n; f++) tris.push(b0 + (idx ? idx.getX(f) : f));
    });
    if (!crossingTris(pts, tris, surf).size) return off;
  }
  obj.position.copy(base);
  return null;
}
