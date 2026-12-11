/**
 * Wheel assemblies. Each wheel is its own object, NOT part of the body, so a pit crew can take it off:
 *
 *   wheelAnchor_XX   hub position on the chassis (suspension travel only)
 *    ├─ uprightPivot  rotation.y = steering (front): the upright's brake duct / deflectors — steer, never spin
 *    └─ steerPivot   rotation.y = physical wheel heading
 *        ├─ blur discs (spin blur over the rim faces, do not rotate)
 *        ├─ wheel cover (the rim's outer face disc): fixed to the upright — steers, does NOT spin
 *        └─ spinPivot  rotation.x = rolling ONLY
 *            ├─ rim    (from the car GLB, re-centred on the axle; without its cover)
 *            └─ tyre   (procedural, per compound)
 *
 * Steering and rolling never share an Object3D. Left and right wheels use the same geometry (no negative
 * scale), all four roll forward. The rim's spin axis is its thinnest bounding-box axis (local X).
 */
import * as THREE from 'three';
import { TYRE_SIZE, type Compound } from '../data/tyres';
import { createTyreMaterial, spinBlurTexture, tyreGeometry, type Axle, type TyreDetail, type TyreMaterial } from './tyreVisuals';

export type Corner = 'FL' | 'FR' | 'RL' | 'RR';
export const CORNERS: Corner[] = ['FL', 'FR', 'RL', 'RR'];

export interface WheelAssembly {
  corner: Corner;
  axle: Axle;
  /** the detachable part (steer pivot and everything below) */
  unit: THREE.Group;
  steer: THREE.Group;
  spin: THREE.Group;
  tyre: THREE.Mesh;
  rim: THREE.Object3D | null;
  /** the wheel cover (non-rotating) */
  cover: THREE.Mesh | null;
  /** the upright's bodywork (brake duct, deflectors) under the anchor; steered with the wheel (set by the car) */
  upright: THREE.Group | null;
  blur: THREE.Mesh[];
  tyreMat: TyreMaterial;
  compound: Compound;
  angle: number;
}

/**
 * Rim geometry from the car GLB, re-centred: the bounding-box centre goes to the origin and the thinnest
 * axis becomes X (the axle). Cached per source geometry; shared between cars.
 */
const rimCache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
export function centredRimGeometry(g: THREE.BufferGeometry, worldMatrix: THREE.Matrix4) {
  const hit = rimCache.get(g);
  if (hit) return hit;
  const c = g.clone().applyMatrix4(worldMatrix);
  c.computeBoundingBox();
  const bb = c.boundingBox!;
  const ctr = bb.getCenter(new THREE.Vector3());
  c.translate(-ctr.x, -ctr.y, -ctr.z);
  const size = bb.getSize(new THREE.Vector3());
  // the axle is the thinnest axis: rotate it onto X if the source used another one
  if (size.y < size.x && size.y < size.z) c.rotateZ(Math.PI / 2);
  else if (size.z < size.x && size.z < size.y) c.rotateY(Math.PI / 2);
  c.userData.shared = true;
  rimCache.set(g, c);
  return c;
}

/** Gap kept between a wheel cover / upright bodywork and the tyre (car units; ≥ 2 cm at full scale with margin). */
export const COVER_GAP = 0.035 / 0.93;

/**
 * Split a centred rim (axle = X) into its outer cover (the face disc within 4 cm of the outermost plane on the
 * outboard side — with any spokes / hubs drawn on it) and the rest. The cover is trimmed radially so its edge stays
 * COVER_GAP inside the tyre's bead: it does not turn with the tyre, so it must never touch it.
 */
const splitCache = new WeakMap<THREE.BufferGeometry, { cover: THREE.BufferGeometry | null; body: THREE.BufferGeometry }>();
export function splitRimCover(g: THREE.BufferGeometry, left: boolean, axle: Axle) {
  const hit = splitCache.get(g);
  if (hit) return hit;
  const pos = g.attributes.position;
  g.computeBoundingBox();
  const out = left ? g.boundingBox!.max.x : g.boundingBox!.min.x;
  const I = g.index ? Array.from(g.index.array) : Array.from({ length: pos.count }, (_, i) => i);
  const coverIdx: number[] = [], bodyIdx: number[] = [];
  for (let t = 0; t < I.length; t += 3) {
    let face = true;
    for (let q = 0; q < 3; q++) if (Math.abs(pos.getX(I[t + q]) - out) > 0.04) { face = false; break; }
    (face ? coverIdx : bodyIdx).push(I[t], I[t + 1], I[t + 2]);
  }
  let cover: THREE.BufferGeometry | null = null;
  if (coverIdx.length) {
    cover = g.clone();
    cover.setIndex(coverIdx);
    // trim: scale the disc radially so its rim stays inside the bead with the gap
    let rMax = 0;
    for (const i of coverIdx) rMax = Math.max(rMax, Math.hypot(pos.getY(i), pos.getZ(i)));
    const allowed = TYRE_SIZE[axle].bead - COVER_GAP;
    if (rMax > allowed) {
      const k = allowed / rMax, a = cover.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < a.count; i++) a.setXYZ(i, a.getX(i), a.getY(i) * k, a.getZ(i) * k);
      a.needsUpdate = true;
    }
    cover.userData.shared = true;
  }
  const body = g.clone();
  body.setIndex(bodyIdx);
  body.userData.shared = true;
  const r = { cover, body };
  splitCache.set(g, r);
  return r;
}

const blurGeo = new THREE.CircleGeometry(1, 40);
blurGeo.userData.shared = true;

export function createWheel(corner: Corner, compound: Compound, detail: TyreDetail,
  rim: { geometry: THREE.BufferGeometry; material: THREE.Material } | null): WheelAssembly {
  const axle: Axle = corner[0] === 'F' ? 'front' : 'rear';
  const unit = new THREE.Group();
  unit.name = 'wheelUnit_' + corner;
  const steer = unit; // the unit itself is the steer pivot (rotation.y)
  steer.name = 'steerPivot_' + corner;
  const spin = new THREE.Group();
  spin.name = 'spinPivot_' + corner;
  steer.add(spin);
  const tyreMat = createTyreMaterial(compound, axle);
  const tyre = new THREE.Mesh(tyreGeometry(axle, detail), tyreMat);
  tyre.name = 'tyre_' + corner;
  tyre.userData.carPart = 'wheel';
  tyre.castShadow = true;
  spin.add(tyre);
  let rimMesh: THREE.Mesh | null = null, cover: THREE.Mesh | null = null;
  if (rim) {
    // the rim turns with the tyre; its cover is fixed to the upright (steers, doesn't spin)
    const parts = splitRimCover(rim.geometry, corner[1] === 'L', axle);
    rimMesh = new THREE.Mesh(parts.body, rim.material);
    rimMesh.name = 'rim_' + corner;
    rimMesh.userData.carPart = 'wheel';
    spin.add(rimMesh);
    if (parts.cover) {
      cover = new THREE.Mesh(parts.cover, rim.material);
      cover.name = 'wheelCover_' + corner;
      cover.userData.carPart = 'wheel';
      steer.add(cover);
    }
  }
  // spin-blur discs on both faces, not rotating (they read as a blurred rim at speed)
  const blurMat = new THREE.MeshBasicMaterial({ map: spinBlurTexture(), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const r = TYRE_SIZE[axle].bead * 0.98;
  const w = TYRE_SIZE[axle].width / 2;
  const blur = [-1, 1].map((s) => {
    const d = new THREE.Mesh(blurGeo, blurMat);
    d.name = 'spinBlur';
    d.userData.carPart = 'wheel';
    d.scale.setScalar(r);
    d.rotation.y = Math.PI / 2;
    d.position.x = s * w * 0.78;
    d.visible = false;
    d.renderOrder = 2;
    steer.add(d);
    return d;
  });
  return { corner, axle, unit, steer, spin, tyre, rim: rimMesh, cover, upright: null, blur, tyreMat, compound, angle: 0 };
}

/** Roll and steer one wheel. omega rad/s (from the physics wheel speed), steer rad, kmh for the blur. */
export function updateWheel(w: WheelAssembly, omega: number, steer: number, dt: number, kmh: number) {
  w.angle = (w.angle + omega * dt) % (Math.PI * 2);
  w.spin.rotation.x = w.angle;
  w.tyreMat.userData.uSpin.value = w.angle;
  w.steer.rotation.y = steer;
  if (w.upright) w.upright.rotation.y = steer;
  // anti-strobe: above ~60 km/h fade in the blur discs and smear the tyre texture round the wheel
  const b = THREE.MathUtils.clamp((kmh - 55) / 70, 0, 1);
  w.tyreMat.userData.uBlur.value = b;
  const mat = w.blur[0].material as THREE.MeshBasicMaterial;
  mat.opacity = b * 0.92;
  for (const d of w.blur) d.visible = b > 0.01;
}

/** Take a wheel off its anchor (pit stop) — the caller animates `unit` away and disposes it. */
export function detachWheel(w: WheelAssembly) {
  w.unit.removeFromParent();
  return w.unit;
}

/** Put a wheel unit on an anchor. */
export function attachWheel(anchor: THREE.Object3D, w: WheelAssembly) {
  anchor.add(w.unit);
  w.unit.position.set(0, 0, 0);
}

export function disposeWheel(w: WheelAssembly) {
  w.tyreMat.dispose();
  (w.blur[0].material as THREE.Material).dispose();
}

/** Debug: axle line and pivot sphere per wheel ("G'ildirak debug"). */
export function wheelDebug(w: WheelAssembly, on: boolean) {
  let dbg = w.steer.getObjectByName('wheelDebug');
  if (!on) { if (dbg) { dbg.visible = false; (dbg.userData.mark as THREE.Object3D).visible = false; } return; }
  if (!dbg) {
    dbg = new THREE.Group();
    dbg.name = 'wheelDebug';
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.9, 6), new THREE.MeshBasicMaterial({ color: '#ff2bd6', depthTest: false }));
    axle.rotation.z = Math.PI / 2;
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), new THREE.MeshBasicMaterial({ color: '#2bff6a', depthTest: false }));
    for (const o of [axle, ball]) { o.renderOrder = 10; o.userData.carPart = 'debug'; }
    // a marker on the tread shows the rolling direction
    const mark = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.05, 0.02), new THREE.MeshBasicMaterial({ color: '#ffe000', depthTest: false }));
    mark.position.y = TYRE_SIZE.radius;
    mark.renderOrder = 10;
    mark.userData.carPart = 'debug';
    w.spin.add(mark);
    dbg.add(axle, ball);
    dbg.userData.mark = mark;
    w.steer.add(dbg);
  }
  dbg.visible = true;
  (dbg.userData.mark as THREE.Object3D).visible = true;
}
