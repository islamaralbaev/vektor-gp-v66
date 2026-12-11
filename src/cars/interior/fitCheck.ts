/**
 * Dev check (garage, `window.__interiorFit()`): does every interior part stay inside the bodywork?
 *  - crossings: triangle intersections of the part with the body panels (three-mesh-bvh)
 *  - outside: sampled vertices that lie beyond the nearest panel (signed clearance < 0) or have no floor below them
 * The cockpit opening is open upwards, so "above" is not required. Meshes that belong outside the panels (wishbones,
 * uprights, brake ducts — `userData.exterior`) are only checked for crossings, not for being outside.
 */
import * as THREE from 'three';
import type { CarInstance } from '../carModel';
import { bvhOf, castDist, clearance, crossingTris, isThroughLink, surfaces, type Surface } from './fit';

const isMesh = (o: THREE.Object3D): o is THREE.Mesh => (o as THREE.Mesh).isMesh === true;

export function interiorFitCheck(car: CarInstance) {
  const body = car.body, by = (n: string) => body.getObjectByName(n) ?? null;
  const shellNodes = ['chassis', 'nose', 'sidepod_L', 'sidepod_R', 'engine_cover', 'floor'].map(by);
  const shell = surfaces(body, shellNodes, isThroughLink);
  const tubNode = car.interior?.parts.get(8);
  const tub: Surface[] = [];
  tubNode?.traverse((o) => { const l = o as THREE.LOD; if (l.isLOD) tub.push(...surfaces(body, [l.levels[0].object])); });
  body.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(body.matrixWorld).invert();
  const out: { id: number; name: string; tris: number; crossings: number; tubCrossings: number; passThrough: string[]; outside: number; samples: number; detail: string[] }[] = [];
  const dirs = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, -1, 0)];
  // outside = beyond a panel seen from the car's centre line (sideways), or with no floor under it
  // the diffuser closes the underside behind the floor (z < −1.34)
  const under = [...shell, ...surfaces(body, [by('diffuser')])];
  const outsideOf = (p: THREE.Vector3) => {
    if (!Number.isFinite(castDist(under, p, dirs[2], 2))) return true;
    const ax = Math.abs(p.x);
    if (ax > 0.01) {
      const dir = new THREE.Vector3(Math.sign(p.x), 0, 0);
      const d = castDist(shell, new THREE.Vector3(0, p.y, p.z), dir, 2);
      // a panel between the centre line and the point, and none further out: beyond the bodywork
      // (a panel further out = the point sits inside a double wall, e.g. an insert in the cockpit rim)
      if (d < ax - 0.001 && !Number.isFinite(castDist(shell, p, dir, 1))) return true;
    }
    return false;
  };
  void clearance;
  for (const [id, node] of car.interior?.parts ?? []) {
    let crossings = 0, outside = 0, samples = 0, tubCrossings = 0, tris = 0;
    const passThrough: string[] = [];
    const detail: string[] = [];
    const meshes: THREE.Mesh[] = [];
    node.traverse((o) => {
      if (!isMesh(o)) return;
      // LODs: only the most detailed level
      const lod = o.parent as THREE.LOD | null;
      if (lod?.isLOD && lod.levels[0].object !== o) return;
      meshes.push(o);
    });
    for (const m of meshes) {
      tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
      if (m.userData.passThrough) { if (!passThrough.includes(m.userData.passThrough)) passThrough.push(m.userData.passThrough); continue; }
      if (!m.geometry.index) m.geometry.setIndex(Array.from({ length: m.geometry.attributes.position.count }, (_, i) => i));
      for (const s of shell) {
        const toShell = new THREE.Matrix4().multiplyMatrices(new THREE.Matrix4().copy(s.mesh.matrixWorld).invert(), m.matrixWorld);
        if (bvhOf(s.mesh.geometry).intersectsGeometry(m.geometry, toShell)) { crossings++; let n: THREE.Object3D | null = s.mesh; while (n && !['chassis', 'nose', 'sidepod_L', 'sidepod_R', 'engine_cover', 'floor'].includes(n.name)) n = n.parent; detail.push(`${m.name} × ${n?.name}`); }
      }
      if (id !== 8 && !m.userData.embedded) for (const s of tub) {
        const toTub = new THREE.Matrix4().multiplyMatrices(new THREE.Matrix4().copy(s.mesh.matrixWorld).invert(), m.matrixWorld);
        if (bvhOf(s.mesh.geometry).intersectsGeometry(m.geometry, toTub)) { tubCrossings++; detail.push(`${m.name} × monocoque`); }
      }
      const a = m.geometry.attributes.position, M = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
      const step = Math.max(1, Math.floor(a.count / 120));
      for (let i = 0; i < a.count; i += step) {
        const p = new THREE.Vector3().fromBufferAttribute(a, i).applyMatrix4(M);
        samples++;
        if (!m.userData.exterior && outsideOf(p)) { outside++; if (detail.length < 12 && !detail.includes('out:' + m.name)) detail.push('out:' + m.name); }
      }
    }
    // where: centroids of crossing triangles (body space)
    for (const m of meshes) {
      if (m.userData.passThrough) continue;
      const a = m.geometry.attributes.position, M = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
      const pts: THREE.Vector3[] = []; for (let i = 0; i < a.count; i++) pts.push(new THREE.Vector3().fromBufferAttribute(a, i).applyMatrix4(M));
      const idx = m.geometry.index!; const tris: number[] = []; for (let f = 0; f < idx.count; f++) tris.push(idx.getX(f));
      const hit = [...crossingTris(pts, tris, id === 8 || m.userData.embedded ? shell : [...shell, ...tub])];
      if (hit.length) detail.push(`${m.name}: ${hit.length} tris e.g. ` + hit.filter((_, k) => k % Math.ceil(hit.length / 4) === 0).map((f) => { const c = pts[tris[f * 3]].clone().add(pts[tris[f * 3 + 1]]).add(pts[tris[f * 3 + 2]]).multiplyScalar(1 / 3); return `(${c.x.toFixed(3)},${c.y.toFixed(3)},${c.z.toFixed(3)})`; }).join(' '));
    }
    out.push({ id, name: node.name, tris: Math.round(tris), crossings, tubCrossings, passThrough, outside, samples, detail });
  }
  return out;
}

/** Dev: which shell meshes have triangles inside the cockpit volume. */
export function chassisInfo(car: CarInstance) {
  const body = car.body;
  body.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(body.matrixWorld).invert();
  const rows: string[] = [];
  for (const n of ['chassis', 'nose', 'sidepod_L', 'sidepod_R', 'engine_cover', 'floor']) body.getObjectByName(n)?.traverse((o) => {
    if (!isMesh(o) || o.userData.carPart === 'skin') return;
    const M = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld), a = o.geometry.attributes.position;
    const bb = new THREE.Box3(); let inC = 0;
    const p = new THREE.Vector3();
    for (let i = 0; i < a.count; i++) { p.fromBufferAttribute(a, i).applyMatrix4(M); bb.expandByPoint(p); if (Math.abs(p.x) < 0.18 && p.y > 0.15 && p.y < 0.62 && p.z > 0 && p.z < 1.4) inC++; }
    const f = (v: THREE.Vector3) => `${v.x.toFixed(2)},${v.y.toFixed(2)},${v.z.toFixed(2)}`;
    rows.push(`${n}/${o.name} ud=${JSON.stringify(o.userData).slice(0, 60)} mat=${(o.material as THREE.Material).name} verts=${a.count} inCockpit=${inC} bb=[${f(bb.min)}]..[${f(bb.max)}]`);
  });
  for (const w of ['wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR', 'front_wheel_L', 'wheel_fl']) { const o = body.getObjectByName(w); if (o) rows.push(w + ' ' + new THREE.Box3().setFromObject(o).applyMatrix4(inv).getCenter(new THREE.Vector3()).toArray().map((v) => v.toFixed(2)).join(',')); }
  const names: string[] = []; body.traverse((o) => { if (o.parent === body || o.parent?.parent === body) names.push(o.name); });
  rows.push('nodes: ' + names.join(' '));
  return rows;
}

/** Dev: profile of the cockpit well — first panel hits from inside. */
export function wellProfile(car: CarInstance) {
  const body = car.body, by = (n: string) => body.getObjectByName(n) ?? null;
  const shell = surfaces(body, ['chassis', 'nose', 'sidepod_L', 'sidepod_R', 'engine_cover', 'floor'].map(by), (m) => m.userData.carPart === 'skin');
  const rows: string[] = [];
  const all = (o: THREE.Vector3, d: THREE.Vector3) => {
    const hits: string[] = [];
    const ray = new THREE.Ray();
    for (const s of shell) {
      ray.origin.copy(o).applyMatrix4(s.toLocal); ray.direction.copy(d).transformDirection(s.toLocal);
      for (const h of s.bvh.raycast(ray, THREE.DoubleSide)) { const p = h.point.clone().applyMatrix4(s.toBody); hits.push(`${s.mesh.name}@${(p.y * Math.abs(d.y) + p.x * Math.abs(d.x) + p.z * Math.abs(d.z)).toFixed(3)}`); }
    }
    return hits.sort((a, b) => Number(b.split('@')[1]) - Number(a.split('@')[1])).join(' ');
  };
  for (let z = -0.3; z <= 1.85; z += 0.1) rows.push(`z=${z.toFixed(2)} down x0: ${all(new THREE.Vector3(0, 1.5, z), new THREE.Vector3(0, -1, 0))} | side y0.3: ${all(new THREE.Vector3(-1.2, 0.3, z), new THREE.Vector3(1, 0, 0))}`);
  for (let y = 0.1; y <= 0.75; y += 0.1) rows.push(`y=${y.toFixed(2)} along z x0: ${all(new THREE.Vector3(0, y, -0.6), new THREE.Vector3(0, 0, 1))}`);
  return rows;
}
