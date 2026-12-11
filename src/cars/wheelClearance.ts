/**
 * Wheel clearance check: every tyre against every body part and against its own wheel cover / upright bodywork,
 * with the steering swept from full left to full right lock (100 % Ackermann on the inner wheel — the most it can
 * turn), the suspension fully compressed and the tyre deformed (tyre model v2: squash + sidewall bulge, lateral
 * lean both ways). Distances in metres (full scale). Used by the dev hook `__wheelClearance()` and the check script.
 */
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { CAR_SCALE } from './carConfig';
import { CORNERS, type Corner } from './wheels';
import { TYRE_SIZE } from '../data/tyres';
import { SUSP_TRAVEL, TYRE_DEFORM, type CarInstance } from './carModel';
import { ackermannAngles } from '../physics/carPhysics';
import { BASE_CAR } from '../data/carSpec';

export interface ClearanceResult {
  corner: Corner;
  /** closest body part (chassis, wings, suspension arms …) over the sweep */
  body: { dist: number; part: string; steerDeg: number; state: string; at?: number[] };
  /** this wheel's cover and upright bodywork (they steer with it: one value) */
  own: { dist: number; part: string };
  intersects: boolean;
  /** the body part a tyre triangle passes through (when intersects) */
  through?: string;
}

/** The tyre shader's deformation, in the wheel's steer frame (car units), for a vertex at spin angle 0. */
function deform(p: THREE.Vector3, axle: 'front' | 'rear', squash: number, lat: number, twist: number) {
  const R = TYRE_SIZE.radius, bead = TYRE_SIZE[axle].bead;
  const r = Math.max(Math.hypot(p.y, p.z), 1e-4);
  const h = Math.min(1, Math.max(0, (r - bead) / (R - bead)));
  const down = -p.y / r;
  const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const flatR = (R - squash) / Math.max(down, 0.05);
  const push = Math.max(0, r - flatR) * ss(0, 0.25, down);
  const k = (r - push * h) / r;
  p.y *= k; p.z *= k;
  p.x += Math.sign(p.x) * squash * 0.9 * Math.sin(Math.PI * h) * ss(0.45, 1, down);
  p.x += lat * h * h * ss(-0.3, 1, down);
  const tw = twist * h * ss(0.5, 1, down), ct = Math.cos(tw), st = Math.sin(tw);
  const x = p.x * ct - p.z * st, z = p.x * st + p.z * ct;
  p.x = x; p.z = z;
  return p;
}

/** Triangles of meshes in `space` coordinates (9 floats each) with their mesh names. */
function soupOf(space: THREE.Object3D, meshes: THREE.Mesh[]) {
  const inv = new THREE.Matrix4().copy(space.matrixWorld).invert();
  const pos: number[] = [], owner: string[] = [];
  const v = new THREE.Vector3(), m4 = new THREE.Matrix4();
  for (const m of meshes) {
    m4.multiplyMatrices(inv, m.matrixWorld);
    const g = m.geometry, P = g.attributes.position, I = g.index ? g.index.array : null;
    const cnt = I ? I.length : P.count;
    for (let t = 0; t < cnt; t++) { v.fromBufferAttribute(P, I ? I[t] : t).applyMatrix4(m4); pos.push(v.x, v.y, v.z); }
    for (let t = 0; t < cnt / 3; t++) owner.push(m.name || m.parent?.name || '?');
  }
  return { pos: new Float32Array(pos), owner };
}

/** A BVH over the soup's triangles that `keep` accepts (by centroid). */
function bvhFromSoup(soup: { pos: Float32Array; owner: string[] }, keep: (x: number, y: number, z: number) => boolean) {
  const P = soup.pos, tris = P.length / 9, out: number[] = [], owner: string[] = [];
  for (let t = 0; t < tris; t++) {
    const o = t * 9;
    if (!keep((P[o] + P[o + 3] + P[o + 6]) / 3, (P[o + 1] + P[o + 4] + P[o + 7]) / 3, (P[o + 2] + P[o + 5] + P[o + 8]) / 3)) continue;
    for (let k = 0; k < 9; k++) out.push(P[o + k]);
    owner.push(soup.owner[t]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  const bvh = new MeshBVH(geo);
  const idx = geo.index!.array;
  return { geo, bvh, owner: { length: owner.length, at: (face: number) => owner[Math.floor(idx[face * 3] / 3)] } };
}

/** Merge meshes (positions only, in `space` coordinates) into one BVH; tri → source name. */
function bvhOf(space: THREE.Object3D, meshes: THREE.Mesh[], skip?: (x: number, y: number, z: number) => boolean) {
  const inv = new THREE.Matrix4().copy(space.matrixWorld).invert();
  const pos: number[] = [], owner: string[] = [];
  const v = new THREE.Vector3(), m4 = new THREE.Matrix4();
  for (const m of meshes) {
    m4.multiplyMatrices(inv, m.matrixWorld);
    const g = m.geometry, P = g.attributes.position;
    const I = g.index ? g.index.array : null;
    const cnt = I ? I.length : P.count;
    const tri = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let t = 0; t < cnt; t += 3) {
      for (let q = 0; q < 3; q++) { v.fromBufferAttribute(P, I ? I[t + q] : t + q).applyMatrix4(m4); tri[q * 3] = v.x; tri[q * 3 + 1] = v.y; tri[q * 3 + 2] = v.z; }
      if (skip && skip((tri[0] + tri[3] + tri[6]) / 3, (tri[1] + tri[4] + tri[7]) / 3, (tri[2] + tri[5] + tri[8]) / 3)) continue;
      pos.push(...tri);
      owner.push(m.name || m.parent?.name || '?');
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const bvh = new MeshBVH(geo);
  // the BVH re-orders the triangles through the index: map a face back to its mesh
  const idx = geo.index!.array;
  const ownerOf = (face: number) => owner[Math.floor(idx[face * 3] / 3)];
  return { geo, bvh, owner: { length: owner.length, at: ownerOf } };
}

export function wheelClearance(inst: CarInstance, opts: { compression?: number; steps?: number } = {}): ClearanceResult[] {
  const body = inst.body;
  body.updateMatrixWorld(true);
  const comp = opts.compression ?? SUSP_TRAVEL;    // car units up (the anchors' travel limit)
  const steps = opts.steps ?? 9;
  const lock = ackermannAngles({ ...BASE_CAR, ackermann: 1 }, BASE_CAR.maxSteer);  // outer 18°, inner (100 % Ackermann)
  const D = TYRE_DEFORM;
  const sq = D.squashMax / CAR_SCALE, la = D.latMax / CAR_SCALE;
  const states: [string, number, number, number][] = [['round', 0, 0, 0], ['squashed, leaning out', sq, la, D.twistMax], ['squashed, leaning in', sq, -la, -D.twistMax]];
  // body parts: everything visible that is not a wheel (tyre / rim / cover / blur) or on an upright
  const fixed: THREE.Mesh[] = [];
  body.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.visible) return;
    let vis = true, wheel = false;
    for (let p: THREE.Object3D | null = m; p && p !== body; p = p.parent) {
      if (!p.visible) vis = false;
      if (/^(wheelUnit_|wheelAnchor_|uprightPivot_)/.test(p.name)) wheel = true;
    }
    if (vis && !wheel && m.userData.carPart !== 'wheel') fixed.push(m);
  });
  // the wishbones' and pushrods' outer ends sit inside the rim on the upright and move with it (the model keeps them
  // rigid on the body): what is inside a wheel's rim bore — at that wheel's steering angle — is not the chassis
  const soup = soupOf(body, fixed);
  const inBore = (c: Corner, d: number, x: number, y: number, z: number) => {
    const a = inst.anchors[c].position, axle = c[0] === 'F' ? 'front' : 'rear';
    const dx = x - a.x, dz = z - a.z, cs = Math.cos(d), sn = Math.sin(d);
    const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;   // into the wheel's steer frame
    return Math.abs(lx) < TYRE_SIZE[axle].width / 2 + 0.04 && Math.hypot(y - (inst.anchors[c].userData.rest as number) - comp, lz) < TYRE_SIZE[axle].bead;
  };
  const bvhCache = new Map<string, ReturnType<typeof bvhFromSoup>>();
  const bodyBvh = (c: Corner, d: number) => {
    const key = c + d.toFixed(4);
    let b = bvhCache.get(key);
    if (!b) { b = bvhFromSoup(soup, (x, y, z) => !CORNERS.some((k) => inBore(k, k === c ? d : 0, x, y, z))); bvhCache.set(key, b); }
    return b;
  };
  const out: ClearanceResult[] = [];
  const target = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 };
  type Hit = NonNullable<Parameters<MeshBVH['closestPointToPoint']>[1]>;
  for (const c of CORNERS) {
    const w = inst.wheels[c], a = inst.anchors[c];
    const axle = c[0] === 'F' ? 'front' : 'rear';
    const rest = new THREE.Vector3(a.position.x, (a.userData.rest as number) + comp, a.position.z);
    const tyreGeo = w.tyre.geometry, P = tyreGeo.attributes.position;
    // own cover + upright bodywork, in the steer frame (they turn with the wheel)
    const ownMeshes: THREE.Mesh[] = [];
    if (w.cover) ownMeshes.push(w.cover);
    w.upright?.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.visible) ownMeshes.push(o as THREE.Mesh); });
    const savedSteer = w.steer.rotation.y, savedUp = w.upright?.rotation.y ?? 0;
    w.steer.rotation.y = 0; if (w.upright) w.upright.rotation.y = 0;
    body.updateMatrixWorld(true);
    const own = ownMeshes.length ? bvhOf(w.steer, ownMeshes) : null;
    w.steer.rotation.y = savedSteer; if (w.upright) w.upright.rotation.y = savedUp;
    body.updateMatrixWorld(true);
    const res: ClearanceResult = { corner: c, body: { dist: Infinity, part: '', steerDeg: 0, state: '' }, own: { dist: Infinity, part: '' }, intersects: false };
    const v = new THREE.Vector3(), q = new THREE.Vector3();
    const left = c[1] === 'L';
    for (const [name, s, l, tw] of states) {
      // the lean points towards the corner: for this wheel ± both ways are covered by the two states
      const verts: THREE.Vector3[] = [];
      for (let i = 0; i < P.count; i += 2) verts.push(deform(v.fromBufferAttribute(P, i).clone(), axle, s, l, tw));
      // own cover / upright (steer frame, anchor at the origin; the hub drops by the squash)
      if (own) for (const p of verts) {
        q.copy(p); q.y -= s;
        own.bvh.closestPointToPoint(q, target as unknown as Hit);
        if (target.distance < res.own.dist) { res.own.dist = target.distance; res.own.part = own.owner.at(target.faceIndex); }
      }
      const angles = axle === 'front' ? Array.from({ length: steps }, (_, k) => -lock.inner + (2 * lock.inner * k) / (steps - 1)) : [0];
      for (const ang of angles) {
        // the wheel on the inside of the turn takes the bigger (Ackermann) angle, the outside one ≤ 18°
        const inside = (ang > 0) === left;
        const d = axle === 'front' ? Math.sign(ang) * Math.min(Math.abs(ang), inside ? lock.inner : lock.outer) : 0;
        const cs = Math.cos(d), sn = Math.sin(d);
        const all = bodyBvh(c, d);
        const pts = new Float32Array(verts.length * 3);
        verts.forEach((p, k) => {
          const x = p.x * cs + p.z * sn, z = -p.x * sn + p.z * cs;
          q.set(rest.x + x, rest.y - s + p.y, rest.z + z);
          pts[k * 3] = q.x; pts[k * 3 + 1] = q.y; pts[k * 3 + 2] = q.z;
          all.bvh.closestPointToPoint(q, target as unknown as Hit);
          if (target.distance < res.body.dist) res.body = { dist: target.distance, part: all.owner.at(target.faceIndex), steerDeg: (d * 180) / Math.PI, state: name, at: [q.x - rest.x, q.y - rest.y, q.z - rest.z, target.point.x - rest.x, target.point.y - rest.y, target.point.z - rest.z].map((x) => +x.toFixed(3)) };
        });
        // any tyre triangle through a body triangle
        if (!res.intersects) {
          const tg = tyreGeo.clone();
          const TP = tg.attributes.position as THREE.BufferAttribute;
          for (let i = 0; i < TP.count; i++) {
            const p = deform(v.fromBufferAttribute(TP, i).clone(), axle, s, l, tw);
            const x = p.x * cs + p.z * sn, z = -p.x * sn + p.z * cs;
            TP.setXYZ(i, rest.x + x, rest.y - s + p.y, rest.z + z);
          }
          // (the BVH's quick whole-geometry test can report touching degenerate triangles: confirm triangle by triangle)
          if (all.bvh.intersectsGeometry(tg, new THREE.Matrix4())) {
            // which part: a body triangle that a tyre triangle passes through
            tg.computeBoundingBox();
            const tyreBvh = new MeshBVH(tg), tbb = tg.boundingBox!;
            all.bvh.shapecast({
              intersectsBounds: (box) => box.intersectsBox(tbb),
              intersectsTriangle: (tri, triIndex) => {
                const hit = tyreBvh.shapecast({ intersectsBounds: (bx) => bx.intersectsTriangle(tri), intersectsTriangle: (t2) => t2.intersectsTriangle(tri) });
                if (hit) { res.intersects = true; res.through = `${all.owner.at(triIndex)} (steer ${((d * 180) / Math.PI).toFixed(1)}°, ${name})`; return true; }
                return false;
              },
            });
          }
          tg.dispose();
        }
      }
    }
    res.body.dist *= CAR_SCALE; res.own.dist *= CAR_SCALE;
    out.push(res);
  }
  for (const b of bvhCache.values()) b.geo.dispose();
  return out;
}
