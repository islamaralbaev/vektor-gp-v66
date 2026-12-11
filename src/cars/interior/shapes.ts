/** Geometry helpers for the interior parts (low/mid-poly, with UVs for the procedural textures). */
import * as THREE from 'three';

/** A pipe / hose / cable through points (smooth). */
export function tube(points: THREE.Vector3[], radius: number, seg = 24, radial = 8) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  return new THREE.TubeGeometry(curve, seg, radius, radial, false);
}

/** A cylinder between two points (axis a → b). */
export function cylinderBetween(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1 = r0, radial = 12, open = false) {
  const d = new THREE.Vector3().subVectors(b, a), len = d.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, radial, 1, open).translate(0, len / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  g.applyQuaternion(q).translate(a.x, a.y, a.z);
  return g;
}

/** Rounded rectangle extruded along Z (centred), with a small bevel. */
export function roundedBox(w: number, h: number, d: number, r: number, bevel = 0.002) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.0005, d - 2 * bevel), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 4 });
  g.translate(0, 0, -(d - 2 * bevel) / 2);
  return g;
}

/**
 * Flat strap (seat belt webbing) along a curve: width across `side(t)` (unit), thickness along the curve normal.
 * UV u = across, v = along (metres × 8 so the weave repeats).
 */
export function strap(curve: THREE.Curve<THREE.Vector3>, side: (t: number) => THREE.Vector3, width: number, thick = 0.003, seg = 24) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const len = curve.getLength();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, p = curve.getPointAt(t), tan = curve.getTangentAt(t), sd = side(t).clone().normalize();
    const n = new THREE.Vector3().crossVectors(tan, sd).normalize();
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const v = p.clone().addScaledVector(sd, (a * width) / 2).addScaledVector(n, (b * thick) / 2);
      pos.push(v.x, v.y, v.z); uv.push((a + 1) / 2, t * len * 8);
    }
  }
  for (let i = 0; i < seg; i++) for (let k = 0; k < 4; k++) {
    const a = i * 4 + k, b = i * 4 + ((k + 1) % 4), c = a + 4, d = b + 4;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Loft through cross-sections (each an array of the same number of points). `closedSection` joins each section's
 * last point to its first. UV: u around the section (by arc length), v along (metres).
 */
export function loft(sections: THREE.Vector3[][], closedSection = false, flip = false) {
  const n = sections[0].length, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let along = 0;
  for (let i = 0; i < sections.length; i++) {
    if (i) along += sections[i][0].distanceTo(sections[i - 1][0]);
    let around = 0;
    for (let j = 0; j < n; j++) {
      const p = sections[i][j];
      if (j) around += p.distanceTo(sections[i][j - 1]);
      pos.push(p.x, p.y, p.z); uv.push(around * 4, along * 4);
    }
  }
  const m = closedSection ? n : n - 1;
  for (let i = 0; i < sections.length - 1; i++) for (let j = 0; j < m; j++) {
    const a = i * n + j, b = i * n + ((j + 1) % n), c = a + n, d = b + n;
    if (flip) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Merge several geometries (positions, normals, uvs; all indexed or not) into one. */
export function merge(geos: THREE.BufferGeometry[]) {
  const list = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let o = 0;
  for (const g of list) {
    if (!g.attributes.normal) g.computeVertexNormals();
    pos.set(g.attributes.position.array as Float32Array, o * 3);
    nor.set(g.attributes.normal.array as Float32Array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array as Float32Array, o * 2);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}

/** Triangles of an object (LODs count their most detailed level only). */
export function triCount(o: THREE.Object3D): number {
  const lodObj = o as THREE.LOD;
  if (lodObj.isLOD) return lodObj.levels.length ? triCount(lodObj.levels[0].object) : 0;
  let n = 0;
  const m = o as THREE.Mesh;
  if (m.isMesh) { const g = m.geometry; n += (g.index ? g.index.count : g.attributes.position.count) / 3; }
  for (const c of o.children) if (c.userData.carPart !== 'skin') n += triCount(c);
  return Math.round(n);
}

/**
 * Race mode: bake a static group's meshes into one mesh per material (fewer draw calls on phones). Meshes listed in
 * `keep` stay separate (e.g. the live display). Returns a new group in the same space as `g`.
 */
export function mergeByMaterial(g: THREE.Object3D, keep: THREE.Object3D[] = []) {
  g.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(g.matrixWorld).invert();
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const out = new THREE.Group();
  const kept: THREE.Object3D[] = [];
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (keep.includes(m)) { kept.push(m); return; }
    const geo = m.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    const mat = m.material as THREE.Material;
    if (!byMat.has(mat)) byMat.set(mat, []);
    byMat.get(mat)!.push(geo);
  });
  for (const [mat, geos] of byMat) {
    const mm = new THREE.Mesh(merge(geos), mat);
    mm.name = 'merged';
    out.add(mm);
  }
  for (const k of kept) {
    const M = new THREE.Matrix4().multiplyMatrices(inv, k.matrixWorld);
    M.decompose(k.position, k.quaternion, k.scale);
    out.add(k);
  }
  return out;
}
