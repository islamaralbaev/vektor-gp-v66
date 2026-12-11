/**
 * Race version of the car: a closed exterior.
 *
 * The model's bodywork is single-sided shells with openings (the exhaust / rain-light outlet, cooling outlets, the
 * sidepod inlets, gaps between panels). Seen through them the backs of the panels were culled, so one looked straight
 * through the car — at the seat, the belts, the far side. In races the car is sealed:
 *  - every shell panel (chassis, nose, sidepods, engine cover, floor, diffuser) gets a dark inner face (the same
 *    geometry drawn back-face only): an opening now shows the dark inside of the bodywork;
 *  - a bulkhead (firewall) in the livery's paint closes the tub right behind the driver's head, so nothing of the
 *    cockpit shows through the engine cover from behind or from the side; its outline follows the skin's section
 *    (concave parts too) 2.5 cm inside it, so no part of it sticks out of the bodywork.
 * The garage's "Ichki tuzilish" view uses the open car (no seal), where the interior is meant to be seen.
 */
import * as THREE from 'three';

const SHELLS = ['chassis', 'nose', 'sidepod_L', 'sidepod_R', 'engine_cover', 'floor', 'diffuser'];

let innerMat: THREE.MeshBasicMaterial | null = null;
let wallMat: THREE.MeshBasicMaterial | null = null;
const inner = () => {
  if (!innerMat) { innerMat = new THREE.MeshBasicMaterial({ color: '#0b0c0f', side: THREE.BackSide }); innerMat.name = 'seal_inner'; innerMat.userData.shared = true; }
  return innerMat;
};
const wall = () => {
  if (!wallMat) { wallMat = new THREE.MeshBasicMaterial({ color: '#0b0c0f', side: THREE.DoubleSide }); wallMat.name = 'seal_wall'; wallMat.userData.shared = true; }
  return wallMat;
};

let ductMat: THREE.MeshStandardMaterial | null = null;
const duct = () => {
  if (!ductMat) { ductMat = new THREE.MeshStandardMaterial({ color: '#141518', roughness: 0.55, metalness: 0.2, side: THREE.DoubleSide }); ductMat.name = 'seal_duct'; ductMat.userData.shared = true; }
  return ductMat;
};

const isMesh = (o: THREE.Object3D): o is THREE.Mesh => (o as THREE.Mesh).isMesh === true;

/**
 * Star-shaped outline of a section: points binned by angle around the bounding-box centre, the outermost point of
 * each bin; empty bins take the smaller radius of their neighbours (never bridging a notch outwards).
 */
function outline(pts: [number, number][], bins: number): { h: [number, number][]; cx: number; cy: number } {
  if (pts.length < 3) return { h: [], cx: 0, cy: 0 };
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const r = new Array<number>(bins).fill(-1);
  for (const [x, y] of pts) {
    const a = Math.atan2(y - cy, x - cx);
    const k = Math.min(bins - 1, Math.floor(((a + Math.PI) / (Math.PI * 2)) * bins));
    r[k] = Math.max(r[k], Math.hypot(x - cx, y - cy));
  }
  if (r.every((v) => v < 0)) return { h: [], cx, cy };
  const filled = r.map((v, k) => {
    if (v >= 0) return v;
    let a = -1, b = -1;
    for (let d = 1; d < bins && (a < 0 || b < 0); d++) { if (a < 0 && r[(k - d + bins) % bins] >= 0) a = r[(k - d + bins) % bins]; if (b < 0 && r[(k + d) % bins] >= 0) b = r[(k + d) % bins]; }
    return Math.min(a < 0 ? b : a, b < 0 ? a : b);
  });
  return { h: filled.map((v, k) => { const a = -Math.PI + ((k + 0.5) / bins) * Math.PI * 2; return [cx + Math.cos(a) * v, cy + Math.sin(a) * v] as [number, number]; }), cx, cy };
}

/**
 * Seal the car (body space = model units). `zWall`: where the bulkhead goes (just behind the driver's head).
 * Returns the meshes added and the bulkhead geometry (to dispose with the car).
 */
export function sealBody(body: THREE.Object3D, zWall: number, paint?: THREE.Material, intakeY = Infinity): { added: THREE.Mesh[]; geos: THREE.BufferGeometry[] } {
  const added: THREE.Mesh[] = [];
  const geos: THREE.BufferGeometry[] = [];
  body.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(body.matrixWorld).invert();
  const shellMeshes: THREE.Mesh[] = [];
  for (const name of SHELLS) {
    let node: THREE.Object3D | null = null;
    body.traverse((o) => { if (!node && o.name === name) node = o; });
    if (!node) continue;
    (node as THREE.Object3D).traverse((o) => {
      if (!isMesh(o) || o.userData.carPart !== 'glb' || o.userData.upright || !o.visible) return;
      shellMeshes.push(o);
    });
  }
  // 1. dark inner faces
  for (const m of shellMeshes) {
    const s = new THREE.Mesh(m.geometry, inner());
    s.name = m.name + '_inner';
    s.userData = { carPart: 'seal', shared: true };
    s.castShadow = false; s.receiveShadow = false;
    m.add(s);
    added.push(s);
  }
  // 2. the bulkhead: the tub's cross-section (chassis + engine cover) at zWall, 2.5 cm inside the bodywork.
  //    Above `intakeY` (the airbox intake over the driver's head) it is not closed there: the intake is an open
  //    dark carbon duct, 7 cm deep, closed at its far end (see below).
  const section = (z: number) => {
    const pts: [number, number][] = [];
    const v = new THREE.Vector3(), m4 = new THREE.Matrix4();
    for (const m of shellMeshes) {
      let named = '';
      for (let q: THREE.Object3D | null = m; q && q !== body; q = q.parent) named += q.name + ' ';
      if (!/\b(chassis|engine_cover)/.test(named)) continue;
      m4.multiplyMatrices(inv, m.matrixWorld);
      const P = m.geometry.attributes.position;
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(m4);
        if (Math.abs(v.z - z) < 0.035) pts.push([v.x, v.y]);
      }
    }
    return pts;
  };
  let top: THREE.Object3D | null = null;
  for (let q: THREE.Object3D | null = body; q; q = q.parent) if (q.name === 'car_v2') top = q;
  if (!top) body.traverse((o) => { if (!top && o.name === 'car_v2') top = o; });
  // (the race car's body group is built in the assembly's own space: car space = body space)
  const toCar = top ? new THREE.Matrix4().multiplyMatrices(new THREE.Matrix4().copy((top as THREE.Object3D).matrixWorld).invert(), body.matrixWorld) : new THREE.Matrix4();
  const plate = (z: number, yMin: number, yMax: number, name: string, mat: THREE.Material, painted: boolean) => {
    // the outline: per direction from the section's centre, the outermost skin point (a star-shaped outline that
    // follows the concave parts — between the engine cover's hump and the sidepod shoulders, under the roll hoop —
    // where a convex hull would stick out of the bodywork), pulled 2.5 cm inside the skin, cut to yMin…yMax
    const { h, cx, cy } = outline(section(z), 120);
    if (h.length < 3) return;
    const pos: number[] = [];
    const shrink = (x: number, y: number): [number, number] => {
      const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1;
      const k = Math.max(0, d - 0.025) / d;
      return [cx + dx * k, Math.max(yMin, Math.min(yMax, cy + dy * k))];
    };
    const c0: [number, number] = [cx, Math.max(yMin, Math.min(yMax, cy))];
    for (let k = 0; k < h.length; k++) {
      const a = shrink(...h[k]), b = shrink(...h[(k + 1) % h.length]);
      pos.push(c0[0], c0[1], z, a[0], a[1], z, b[0], b[1], z);
    }
    // both faces (front and back winding): the paint material is single-sided
    const n0 = pos.length;
    for (let k = 0; k < n0; k += 9) pos.push(pos[k], pos[k + 1], pos[k + 2], pos[k + 6], pos[k + 7], pos[k + 8], pos[k + 3], pos[k + 4], pos[k + 5]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    g.userData = { shared: false };
    // the paint shader projects the livery from car-space positions / normals
    if (painted && toCar) {
      g.setAttribute('carPos', (g.attributes.position as THREE.BufferAttribute).clone().applyMatrix4(toCar));
      g.setAttribute('carNormal', (g.attributes.normal as THREE.BufferAttribute).clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(toCar)));
    }
    const w = new THREE.Mesh(g, mat);
    w.name = name;
    w.userData = { carPart: 'seal', shared: false };
    body.add(w);
    added.push(w);
    geos.push(g);
  };
  // the tub behind the driver: in the livery's paint (where a gap in the bodywork shows it, it reads as the body)
  const painted = !!paint && !!toCar;
  plate(zWall, -Infinity, intakeY, 'seal_bulkhead', painted ? paint! : wall(), painted);
  // the intake duct's end, deep inside: dark carbon
  // the duct itself: a dark carbon liner from just inside the intake's mouth, 7 cm deep, closed at its end (the
  // model's painted inner faces of the airbox would otherwise show through the opening); it stays inside the hump
  if (Number.isFinite(intakeY)) {
    const v = new THREE.Vector3(), m4 = new THREE.Matrix4();
    let zMouth = -Infinity;
    for (const m of shellMeshes) {
      let named = '';
      for (let q: THREE.Object3D | null = m; q && q !== body; q = q.parent) named += q.name + ' ';
      if (!/\bengine_cover/.test(named)) continue;
      m4.multiplyMatrices(inv, m.matrixWorld);
      const P = m.geometry.attributes.position;
      for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(m4); if (v.y > intakeY + 0.04) zMouth = Math.max(zMouth, v.z); }
    }
    // the mouth's ring: the engine cover's vertices in its first 6 cm, over the car's centre line (not the roll
    // hoop's wing pylons either side)
    const pts: [number, number][] = [];
    for (const m of shellMeshes) {
      let named = '';
      for (let q: THREE.Object3D | null = m; q && q !== body; q = q.parent) named += q.name + ' ';
      if (!/\bengine_cover/.test(named)) continue;
      m4.multiplyMatrices(inv, m.matrixWorld);
      const P = m.geometry.attributes.position;
      for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(m4); if (v.y > intakeY && v.z > zMouth - 0.06 && Math.abs(v.x) < 0.18) pts.push([v.x, v.y]); }
    }
    if (Number.isFinite(zMouth) && pts.length > 8) {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 - 0.03, rx = Math.max(0.02, (x1 - x0) / 2 - 0.045), ry = Math.max(0.02, (y1 - y0) / 2 - 0.065);
      const za = zMouth - 0.025, zb = za - 0.07, N = 28;
      // (an open tube + the end disk at zb)
      const g = new THREE.CylinderGeometry(1, 1, 1, N, 1, false).rotateX(Math.PI / 2);
      g.scale(rx, ry, za - zb).translate(cx, cy, (za + zb) / 2);
      g.userData = { shared: false };
      const tube = new THREE.Mesh(g, duct());
      tube.name = 'seal_duct_liner';
      tube.userData = { carPart: 'seal', shared: false };
      body.add(tube); added.push(tube); geos.push(g);
    }
  }
  return { added, geos };
}
