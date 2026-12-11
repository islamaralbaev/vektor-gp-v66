/**
 * Dev check (garage, `window.__assembly()`): is the car one assembled machine?
 * For every part — the 65 interior parts and the outside pieces (body panels, wings, halo, mirrors, wheels) — it
 * reports where it hangs in the scene (parent), which part it is fastened to (the nearest other part) and the
 * distance to it:
 *   contact  ≤ 3 mm    (touching / bolted on)
 *   gap      3–15 mm   (a visible gap)
 *   floating > 15 mm   (not attached to anything)
 * plus "inside": a part completely buried inside another one (it can't be seen and is not attached where it should
 * be), and a parent check (an interior part has to live in its catalogue group, a wheel-mounted part on its wheel).
 */
import * as THREE from 'three';
import type { CarInstance } from '../carModel';
import { PART_BY_ID } from './catalog';
import { bvhOf } from './fit';

const isMesh = (o: THREE.Object3D): o is THREE.Mesh => (o as THREE.Mesh).isMesh === true;

export interface AssemblyRow {
  id: string;          // interior part id or the outside piece's node name
  name: string;
  parent: string;      // scene path to the body
  nearest: string;     // the part it touches / is fastened to
  distMm: number;
  status: 'contact' | 'gap' | 'floating' | 'inside' | 'parent?';
  note?: string;
}

interface Piece { id: string; name: string; node: THREE.Object3D; meshes: THREE.Mesh[]; box: THREE.Box3 }

const SHELL = new Set(['chassis', 'nose', 'sidepod_L', 'sidepod_R', 'engine_cover', 'floor', 'diffuser']);
const OUTSIDE = ['chassis', 'nose', 'sidepod_L', 'sidepod_R', 'engine_cover', 'floor', 'diffuser', 'halo', 'mirror_L', 'mirror_R', 'front_wing', 'rear_wing', 'rain_light',
  'wheelUnit_FL', 'wheelUnit_FR', 'wheelUnit_RL', 'wheelUnit_RR', 'steerPivot_FL', 'steerPivot_FR', 'steerPivot_RL', 'steerPivot_RR'];

function pathOf(o: THREE.Object3D, body: THREE.Object3D) {
  const n: string[] = [];
  for (let q = o.parent; q && q !== body; q = q.parent) n.unshift(q.name || q.type);
  return n.join('/') || 'carBody';
}

/** `only`: check just these piece ids (long checks run in chunks); every row lists its contacts (`links`). */
export function assemblyCheck(car: CarInstance, only?: string[]): (AssemblyRow & { links: string[] })[] {
  const body = car.body;
  body.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(body.matrixWorld).invert();
  // (a LOD hides its levels by camera distance: that is not "hidden" here — its most detailed level is checked)
  const vis = (o: THREE.Object3D) => { for (let q: THREE.Object3D | null = o; q && q !== body; q = q.parent) if (!q.visible && !(q.parent as THREE.LOD | null)?.isLOD) return false; return true; };
  const owned = new Set<THREE.Mesh>();
  const pieces: Piece[] = [];
  const collect = (id: string, name: string, node: THREE.Object3D) => {
    const meshes: THREE.Mesh[] = [];
    node.traverse((o) => {
      if (!isMesh(o) || owned.has(o) || !vis(o) || o.userData.carPart === 'skin' || o.userData.carPart === 'debug' || o.name === 'spinBlur') return;
      const lod = o.parent as THREE.LOD | null;
      if (lod?.isLOD && lod.levels[0].object !== o) return;
      meshes.push(o);
    });
    if (!meshes.length) return;
    for (const m of meshes) owned.add(m);
    const box = new THREE.Box3();
    for (const m of meshes) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox!.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld))); }
    pieces.push({ id, name, node, meshes, box });
  };
  // interior parts first (they own their meshes), then the outside pieces with what is left
  for (const [id, node] of car.interior?.parts ?? []) collect(String(id), PART_BY_ID.get(id)?.nameEn ?? node.name, node);
  for (const n of OUTSIDE) { const o = body.getObjectByName(n); if (o) collect(n, n, o); }

  const m4 = new THREE.Matrix4(), tmp1 = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 }, tmp2 = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 };
  // (stop as soon as the two touch: only contact / the nearest distance matter)
  const dist = (a: Piece, b: Piece, cap: number, stop = 0.0025) => {
    let best = Infinity;
    for (const ma of a.meshes) for (const mb of b.meshes) {
      // world → a's local: b's geometry in a's frame
      m4.copy(ma.matrixWorld).invert().multiply(mb.matrixWorld);
      const r = bvhOf(ma.geometry).closestPointToGeometry(mb.geometry, m4, tmp1 as never, tmp2 as never, 0, Math.min(best, cap));
      if (r && tmp1.distance < best) best = tmp1.distance;
      if (best <= stop) return best;
    }
    return best;
  };
  // the scale from a mesh's local frame to body units (uniform)
  const scaleOf = (m: THREE.Mesh) => new THREE.Vector3().setFromMatrixScale(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)).x;

  const rows: (AssemblyRow & { links: string[] })[] = [];
  const ray = new THREE.Ray();
  // contacts (≤ 3 mm) between all pieces: the whole car has to hang together from the chassis
  const links = new Map<Piece, Set<Piece>>(pieces.map((p) => [p, new Set<Piece>()]));
  const nearest = new Map<Piece, { d: number; who: Piece | null }>();
  const todo = only ? pieces.filter((p) => only.includes(p.id)) : pieces;
  for (const a of todo) {
    let best = Infinity, who: Piece | null = null;
    const near = a.box.clone().expandByScalar(0.06);
    for (const b of pieces) {
      if (b === a || !near.intersectsBox(b.box)) continue;
      const d = dist(a, b, 0.06) * scaleOf(a.meshes[0]);
      if (d <= 0.003) { links.get(a)!.add(b); links.get(b)!.add(a); }
      if (d < best) { best = d; who = b; }
    }
    nearest.set(a, { d: best, who });
  }
  const reach = new Set<Piece>();
  const roots = pieces.filter((p) => p.id === 'chassis' || p.id === '8');
  const queue = [...roots];
  for (const r of roots) reach.add(r);
  while (queue.length) { const p = queue.shift()!; for (const q of links.get(p)!) if (!reach.has(q)) { reach.add(q); queue.push(q); } }
  for (const a of todo) {
    const { d: best, who } = nearest.get(a)!;
    // buried: every sampled vertex of a inside one other (closed) piece whose box holds a's box
    let inside: Piece | null = null;
    for (const b of pieces) {
      // (inside the bodywork is where interior parts belong: only a part buried in another solid part counts)
      if (b === a || SHELL.has(b.id) || !b.box.containsBox(a.box)) continue;
      let all = true, n = 0;
      for (const m of a.meshes) {
        const P = m.geometry.attributes.position, M = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
        const step = Math.max(1, Math.floor(P.count / 12));
        for (let i = 0; i < P.count && all; i += step) {
          const p = new THREE.Vector3().fromBufferAttribute(P, i).applyMatrix4(M);
          let hits = 0;
          for (const mb of b.meshes) {
            const L = new THREE.Matrix4().multiplyMatrices(inv, mb.matrixWorld).invert();
            ray.origin.copy(p).applyMatrix4(L); ray.direction.set(0.577, 0.577, 0.577).transformDirection(L);
            hits += bvhOf(mb.geometry).raycast(ray, THREE.DoubleSide).length;
          }
          n++;
          if (hits % 2 === 0) all = false;
        }
      }
      if (all && n > 3) { inside = b; break; }
    }
    // parent: an interior part lives in its catalogue group (or inside the part that carries it)
    const info = PART_BY_ID.get(Number(a.id));
    const parent = pathOf(a.node, body);
    let parentOk = true;
    if (info) parentOk = parent.split('/').includes(info.group) || parent.includes('interior') || /wheelAnchor|steerPivot|spinPivot/.test(parent);
    const connected = only ? true : reach.has(a);
    const status: AssemblyRow['status'] = inside ? 'inside' : !parentOk ? 'parent?' : best <= 0.003 && connected ? 'contact' : best <= 0.015 ? 'gap' : 'floating';
    rows.push({ id: a.id, name: a.name, parent, nearest: who ? `${who.id} ${who.name}` : '—', distMm: Number.isFinite(best) ? Math.round(best * 1000 * 10) / 10 : 999, status, note: inside ? `inside ${inside.id} ${inside.name}` : !connected ? 'not connected to the chassis (a loose group)' : `${links.get(a)!.size} contacts`, links: [...links.get(a)!].map((p) => p.id) });
  }
  return rows;
}

/** ids of the pieces the check covers */
export function assemblyIds(car: CarInstance): string[] {
  const ids = [...(car.interior?.parts.keys() ?? [])].map(String);
  for (const n of OUTSIDE) if (car.body.getObjectByName(n)) ids.push(n);
  return ids;
}
