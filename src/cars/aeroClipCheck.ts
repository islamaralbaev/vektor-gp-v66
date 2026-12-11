/**
 * Dev check (Car Builder, `window.__aeroClip()`): steps the active aero through its whole travel and tests every moving
 * flap against the fixed parts around it with triangle–triangle intersection (three-mesh-bvh). Returns per step the
 * flap angle, whether anything intersects and the smallest gap (m) to the fixed parts.
 */
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { updateAero } from './variants';
import type { CarInstance } from './carModel';

const isMesh = (o: THREE.Object3D): o is THREE.Mesh => (o as THREE.Mesh).isMesh === true;
const meshesOf = (o: THREE.Object3D | null | undefined) => { const l: THREE.Mesh[] = []; o?.traverse((m) => { if (isMesh(m) && m.userData.carPart !== 'aero' && m.userData.carPart !== 'debug') l.push(m); }); return l; };
const bvhs = new WeakMap<THREE.BufferGeometry, MeshBVH>();
const bvhOf = (g: THREE.BufferGeometry) => { let b = bvhs.get(g); if (!b) { b = new MeshBVH(g); bvhs.set(g, b); } return b; };

export function aeroClipCheck(car: CarInstance, steps = 24) {
  const by = (n: string) => car.body.getObjectByName(n) ?? null;
  const rigT = car.aero.t;
  const pairs: { name: string; moving: THREE.Mesh[]; fixed: THREE.Mesh[] }[] = [
    { name: 'rear flap', moving: meshesOf(by('rw_flap')), fixed: [...meshesOf(by('rw_mainplane')), ...meshesOf(by('rw_endplates')), ...meshesOf(by('rw_pillar'))] },
  ];
  for (const s of ['L', 'R']) {
    const others = ['fw_mainplane', 'fw_endplates', 'nose', 'fw_flap1_' + s, 'fw_flap2_' + s];
    for (const f of ['fw_flap1_' + s, 'fw_flap2_' + s]) pairs.push({ name: f, moving: meshesOf(by(f)), fixed: others.filter((o) => o !== f).flatMap((o) => meshesOf(by(o))) });
  }
  const out: { t: number; deg: number; hits: string[]; minGap: number }[] = [];
  const m = new THREE.Matrix4(), inv = new THREE.Matrix4(), p1 = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 }, p2 = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 };
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    updateAero(car.aero, true, 0, t);
    car.root.updateMatrixWorld(true);
    const hits: string[] = [];
    let minGap = Infinity;
    for (const pr of pairs) {
      for (const fx of pr.fixed) {
        const bvh = bvhOf(fx.geometry);
        inv.copy(fx.matrixWorld).invert();
        for (const mv of pr.moving) {
          m.multiplyMatrices(inv, mv.matrixWorld);
          if (bvh.intersectsGeometry(mv.geometry, m)) hits.push(`${pr.name} × ${fx.parent?.name ?? fx.name}`);
          if (pr.name === 'rear flap') {
            const r = bvh.closestPointToGeometry(mv.geometry, m, p1, p2);
            if (r) minGap = Math.min(minGap, r.distance);
          }
        }
      }
    }
    out.push({ t, deg: +angleOf(car, 0).toFixed(1), hits: [...new Set(hits)], minGap: +minGap.toFixed(4) });
  }
  updateAero(car.aero, false, 0, rigT);
  return out;
}

/** current angle (deg) of flap k relative to its rest orientation */
function angleOf(car: CarInstance, k: number) {
  const f = car.aero.flaps[k];
  const q = f.base.clone().invert().multiply(f.obj.quaternion);
  const a = 2 * Math.acos(Math.min(1, Math.abs(q.w))) * 180 / Math.PI;
  return Math.sign(q.x || 1) * a;
}
