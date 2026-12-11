/**
 * Body panels with a real thickness: every bodywork mesh gets an inner skin 5 mm inside it (dark carbon, facing in)
 * and a rim along its open edges, so no panel is a single see-through face when the car is opened up (garage
 * "Ichki tuzilish"). Built per geometry once and shared.
 */
import * as THREE from 'three';
import { imat } from './materials';

const THICK = 0.005;
const cache = new Map<string, THREE.BufferGeometry>();

/** Inner skin + edge rim of a geometry (in the same space as the geometry). */
export function innerSkin(g: THREE.BufferGeometry, thick = THICK) {
  const hit = cache.get(g.uuid);
  if (hit) return hit;
  const src = g.index ? g : g;
  const pos = src.attributes.position as THREE.BufferAttribute;
  if (!src.attributes.normal) src.computeVertexNormals();
  const nor = src.attributes.normal as THREE.BufferAttribute;
  const idx = src.index ? Array.from(src.index.array) : Array.from({ length: pos.count }, (_, i) => i);
  // weld by position so seams in the UV / normal split do not count as edges; average normals per welded vertex
  const key = (i: number) => `${Math.round(pos.getX(i) * 2e4)},${Math.round(pos.getY(i) * 2e4)},${Math.round(pos.getZ(i) * 2e4)}`;
  const weld = new Map<string, number>(), id = new Int32Array(pos.count);
  const wn: THREE.Vector3[] = [], wp: THREE.Vector3[] = [];
  for (let i = 0; i < pos.count; i++) {
    const k = key(i);
    let w = weld.get(k);
    if (w === undefined) { w = wp.length; weld.set(k, w); wp.push(new THREE.Vector3().fromBufferAttribute(pos, i)); wn.push(new THREE.Vector3()); }
    id[i] = w;
    wn[w].add(new THREE.Vector3().fromBufferAttribute(nor, i));
  }
  for (const n of wn) n.normalize();
  const inner = wp.map((p, w) => p.clone().addScaledVector(wn[w], -thick));
  const out: number[] = [];
  const push = (v: THREE.Vector3) => out.push(v.x, v.y, v.z);
  // inner skin: same triangles, reversed (faces the inside)
  const edges = new Map<string, { a: number; b: number; n: number }>();
  for (let t = 0; t < idx.length; t += 3) {
    const a = id[idx[t]], b = id[idx[t + 1]], c = id[idx[t + 2]];
    if (a === b || b === c || a === c) continue;
    push(inner[a]); push(inner[c]); push(inner[b]);
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const k = u < v ? `${u}_${v}` : `${v}_${u}`;
      const e = edges.get(k);
      if (e) e.n++; else edges.set(k, { a: u, b: v, n: 1 });
    }
  }
  // rim: open edges (used by one triangle) join the outer and the inner skin
  for (const e of edges.values()) {
    if (e.n !== 1) continue;
    const A = wp[e.a], B = wp[e.b], Ai = inner[e.a], Bi = inner[e.b];
    push(A); push(Ai); push(Bi); push(A); push(Bi); push(B);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  geo.computeVertexNormals();
  // planar UVs for the carbon weave
  const p2 = geo.attributes.position as THREE.BufferAttribute, uv = new Float32Array(p2.count * 2);
  for (let i = 0; i < p2.count; i++) { uv[i * 2] = (p2.getX(i) + p2.getZ(i)) * 3; uv[i * 2 + 1] = (p2.getY(i) + p2.getZ(i) * 0.5) * 3; }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.userData.shared = true;
  cache.set(g.uuid, geo);
  return geo;
}

/** Add the inner skins to the bodywork meshes of the given nodes (as children, tagged so the interior views find them). */
export function addBodyThickness(nodes: (THREE.Object3D | null)[]) {
  const skins: THREE.Mesh[] = [];
  for (const n of nodes) {
    const meshes: THREE.Mesh[] = [];
    n?.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.userData.carPart === 'glb') meshes.push(m); });
    for (const m of meshes) {
      const skin = new THREE.Mesh(innerSkin(m.geometry), imat('carbonInner'));
      skin.name = 'inner_skin';
      skin.userData.carPart = 'skin';
      m.add(skin);
      skins.push(skin);
    }
  }
  return skins;
}
