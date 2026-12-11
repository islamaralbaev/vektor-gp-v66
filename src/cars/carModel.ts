/**
 * THE car. Every car in the game (player, AI, remote players, garage, Car Builder, ghost) is built here
 * from the car GLB — there is no other car geometry anywhere.
 *
 *   root  (userData.carRoot, scaled by CAR_SCALE; position/yaw set by the caller)
 *    └─ body  (userData.carBody; ride height, pitch and roll)
 *        ├─ GLB parts: body, halo, mirrors, wings, driver, steering wheel   (userData.carPart = 'glb')
 *        └─ wheelAnchor_FL/FR/RL/RR → wheel assemblies (see wheels.ts)      (userData.carPart = 'wheel')
 *
 * Loading: wheels/tyres baked into the GLB are stripped (rims are re-used, centred on the axle), anchors
 * come from the wheel_XX empties (or the rim/tyre bounding boxes), every "paint" material gets the livery.
 */
import * as THREE from 'three';
import { ackermannAngles } from '../physics/carPhysics';
import { geoFingerprint, getGeo, putGeo } from '../game/geoCache';
import { BASE_CAR } from '../data/carSpec';
import { useEffect } from 'react';
import type { CarBuild } from './build';
import { paintLivery, paintHelmet, createPaintMaterial } from './livery';
import { CAR_SCALE, NODE, WHEEL_NODE, PLAYER_DRIVER_LAYER, type CarLod } from './carConfig';
import { COVER_GAP, CORNERS, createWheel, centredRimGeometry, updateWheel, attachWheel, detachWheel, disposeWheel, wheelDebug, type Corner, type WheelAssembly } from './wheels';
import { TYRE_SIZE, type Compound } from '../data/tyres';
import type { TyreDetail } from './tyreVisuals';
import { applyVariantsV2, rimVariant, updateAero, type AeroRig } from './variants';
import { V2_ASSEMBLY, V2_FLAPS } from './v2/assembly';
import { buildInterior, buildInteriorAsync, type InteriorRig } from './interior';
import { sealBody } from './sealBody';

export interface SharedLivery { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture }
export function createSharedLivery(build: CarBuild, size = 512): SharedLivery {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  paintLivery(canvas, build);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.anisotropy = 4;
  return { canvas, texture };
}

export interface CarOptions {
  lod: CarLod;
  /** clearcoat paint and rich materials */
  physical?: boolean;
  shadows?: boolean;
  /** AI cars share one livery texture per team build */
  livery?: SharedLivery;
  compound?: Compound;
  /** the player's car: its driver goes on its own layer so the cockpit camera can hide it */
  player?: boolean;
  /** translucent single-colour car (Time Trial ghost) */
  ghost?: boolean;
  tyreDetail?: TyreDetail;
  /** v2 interior: 'garage' = every system (Ichki tuzilish), 'race' = only what is seen (seat, belts, wheel + display) */
  interior?: 'garage' | 'race';
  /** race version: a closed exterior (dark inner faces + a bulkhead behind the driver, see sealBody.ts) */
  sealed?: boolean;
}

/** Camera calibration points in body space (model units), computed from the GLB nodes. */
export interface CarCalib {
  helmetBox: THREE.Box3;
  eye: THREE.Vector3;          // driver's eye: helmet centre → visor
  tcam: THREE.Vector3;         // TV pod, before the auto-raise (done per aspect in the camera rig)
  bodyTopAt: (x: number, z: number) => number;   // body surface height (for the TV pod)
}

export interface CarInstance {
  root: THREE.Group;
  body: THREE.Group;
  lod: CarLod;
  parts: {
    halo: THREE.Object3D | null; helmet: THREE.Object3D | null; driverBody: THREE.Object3D | null; steering: THREE.Object3D | null;
    mirrorL: THREE.Object3D | null; mirrorR: THREE.Object3D | null; frontWing: THREE.Object3D | null; rearWing: THREE.Object3D | null;
    mirrorGlass: THREE.Mesh[]; wheelScreen: THREE.Mesh | null;
  };
  anchors: Record<Corner, THREE.Group>;
  wheels: Record<Corner, WheelAssembly>;
  rims: Partial<Record<Corner, { geometry: THREE.BufferGeometry; material: THREE.Material }>>;
  materials: { halo: THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial; paint: THREE.Material; [k: string]: THREE.Material };
  calib: CarCalib;
  meta: { wheelbase: number; tyreRadius: number };
  compound: Compound;
  /** active aero flaps (straight mode) */
  aero: AeroRig;
  /** v2 interior systems (garage / player's cockpit) */
  interior: InteriorRig | null;
  /**
   * v2 in the garage: build every system on demand ("Ichki tuzilish"), a phase per frame with progress 0 … 1.
   * Selecting the car stays instant; the seconds of fitting are only paid when the view is opened.
   */
  attachInterior?: (onProgress?: (f: number) => void, cancelled?: () => boolean) => Promise<InteriorRig | null>;
  repaint: (b: CarBuild) => void;
  setCompound: (c: Compound, corners?: Corner[]) => void;
  dispose: () => void;
}

/* ------------------------------------------------------------------ shared materials */
const shared = new Map<string, THREE.Material>();
function sharedMat(name: string, physical: boolean) {
  const key = name + (physical ? ':p' : ':s');
  let m = shared.get(key);
  if (m) return m;
  const P = (o: THREE.MeshPhysicalMaterialParameters) => (physical ? new THREE.MeshPhysicalMaterial(o) : new THREE.MeshStandardMaterial(o));
  switch (name) {
    case 'carbon': m = P({ color: '#141518', roughness: 0.42, metalness: 0.2, ...(physical ? { clearcoat: 0.6, clearcoatRoughness: 0.25 } : {}) }); break;
    case 'carbon_plain': m = P({ color: '#1b1c20', roughness: 0.5, metalness: 0.15 }); break;
    case 'cockpit': m = P({ color: '#101113', roughness: 0.8, metalness: 0 }); break;
    case 'rain_light': m = new THREE.MeshStandardMaterial({ color: '#300', emissive: '#ff1a1a', emissiveIntensity: 0.35 }); break;
    case 'visor': m = P({ color: '#0a0b0e', roughness: 0.06, metalness: 0.5, ...(physical ? { clearcoat: 1 } : {}) }); break;
    case 'glove': m = new THREE.MeshStandardMaterial({ color: '#d8dce2', roughness: 0.8 }); break;
    case 'wheel_body': m = new THREE.MeshStandardMaterial({ color: '#141518', roughness: 0.45, metalness: 0.3 }); break;
    case 'wheel_grip': m = new THREE.MeshStandardMaterial({ color: '#0b0b0c', roughness: 0.92 }); break;
    case 'wheel_screen': m = new THREE.MeshBasicMaterial({ color: '#050608' }); break;
    case 'mirror_glass': m = new THREE.MeshStandardMaterial({ color: '#8fa3b6', roughness: 0.08, metalness: 0.9 }); break;
    default: m = P({ color: '#202226', roughness: 0.5 });
  }
  m.userData.shared = true;
  if (!m.name) m.name = name;   // v61: the car lights find the RIS light by its material name
  shared.set(key, m);
  return m;
}

const isMesh = (o: THREE.Object3D): o is THREE.Mesh => (o as THREE.Mesh).isMesh === true;

/** Find a named node (the GLTF loader keeps node names on the objects). */
function findNode(root: THREE.Object3D, name: string) {
  let hit: THREE.Object3D | null = null;
  root.traverse((o) => { if (!hit && o.name === name) hit = o; });
  return hit as THREE.Object3D | null;
}

/** Build a car from the loaded GLB scene. */
export function createCar(gltfScene: THREE.Object3D, build: CarBuild, opts: CarOptions): CarInstance {
  const physical = !!opts.physical && !opts.ghost;
  const compound = opts.compound ?? 'medium';
  const root = new THREE.Group();
  root.name = 'car';
  root.userData.carRoot = true;
  root.rotation.order = 'YXZ';
  root.scale.setScalar(CAR_SCALE);
  const body = new THREE.Group();
  body.name = 'carBody';
  body.userData.carBody = true;
  root.add(body);

  // ---- clone the GLB (geometry is shared, materials are replaced below)
  // Bolid 2026 v2 (the only car): built part by part from the assembly file (meshes taken from the GLB by name)
  const src = assembleV2(gltfScene);
  src.updateMatrixWorld(true);
  const srcInv = new THREE.Matrix4().copy(src.matrixWorld).invert();
  const toSrc = (o: THREE.Object3D) => new THREE.Matrix4().multiplyMatrices(srcInv, o.matrixWorld);
  const meta = (findNode(src, 'car_v2')?.userData ?? {}) as { anchors?: Record<Corner, number[]>; wheelbase?: number; tyreRadius?: number };

  // ---- strip wheels / tyres; keep rims (per corner) and anchors
  const anchorsPos: Partial<Record<Corner, THREE.Vector3>> = {};
  const rimGeo: Partial<Record<Corner, THREE.BufferGeometry[]>> = {};
  const strip: THREE.Object3D[] = [];
  src.traverse((o) => {
    if (!WHEEL_NODE.test(o.name)) return;
    const corner = (o.name.match(/(FL|FR|RL|RR)$/)?.[1] ?? null) as Corner | null;
    if (/^wheel_(FL|FR|RL|RR)$/.test(o.name) && !isMesh(o) && o.children.length === 0) {
      anchorsPos[corner!] = new THREE.Vector3().setFromMatrixPosition(toSrc(o));
    } else if (/^rim/i.test(o.name) && corner) {
      const list = (rimGeo[corner] ??= []);
      o.traverse((m) => { if (isMesh(m)) list.push(m.geometry.clone().applyMatrix4(toSrc(m))); });
    }
    strip.push(o);
  });
  for (const o of strip) o.removeFromParent();
  // fall back to the GLB extras, then to the rim bounding boxes
  for (const c of CORNERS) {
    if (!anchorsPos[c] && meta.anchors?.[c]) anchorsPos[c] = new THREE.Vector3().fromArray(meta.anchors[c]);
    if (!anchorsPos[c] && rimGeo[c]?.length) {
      const bb = new THREE.Box3();
      for (const g of rimGeo[c]!) { g.computeBoundingBox(); bb.union(g.boundingBox!); }
      anchorsPos[c] = bb.getCenter(new THREE.Vector3());
    }
    if (!anchorsPos[c]) anchorsPos[c] = new THREE.Vector3(c[1] === 'L' ? 0.8 : -0.8, TYRE_SIZE.radius, c[0] === 'F' ? 2.0 : -1.7);
  }

  // ---- materials
  const own: THREE.Material[] = [];
  const keep = <T extends THREE.Material>(m: T) => { own.push(m); return m; };
  const liveryCanvas = opts.ghost ? null : opts.livery ? opts.livery.canvas : (() => { const c = document.createElement('canvas'); c.width = c.height = opts.lod === 0 ? 1024 : 512; return c; })();
  const liveryTex = opts.ghost ? null : opts.livery ? opts.livery.texture : new THREE.CanvasTexture(liveryCanvas!);
  if (liveryTex && !opts.livery) { liveryTex.colorSpace = THREE.SRGBColorSpace; liveryTex.flipY = false; liveryTex.anisotropy = 4; }
  const ghostMat = opts.ghost ? keep(new THREE.MeshBasicMaterial({ color: '#3fe0ff', transparent: true, opacity: 0.3, depthWrite: false })) : null;
  const paint = ghostMat ?? keep(createPaintMaterial(liveryTex!, physical));
  const halo = keep(physical
    ? new THREE.MeshPhysicalMaterial({ color: build.livery.haloColor, roughness: 0.38, metalness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.18 })
    : new THREE.MeshStandardMaterial({ color: build.livery.haloColor, roughness: 0.4, metalness: 0.2 }));
  const rimMat = keep(new THREE.MeshStandardMaterial({ color: build.livery.rimColor, roughness: 0.35, metalness: 0.6 }));
  const suit = keep(new THREE.MeshStandardMaterial({ color: build.livery.secondary, roughness: 0.85 }));
  const helmetCanvas = document.createElement('canvas');
  helmetCanvas.width = 256; helmetCanvas.height = 128;
  const helmetTex = new THREE.CanvasTexture(helmetCanvas);
  helmetTex.colorSpace = THREE.SRGBColorSpace;
  const helmetMat = keep(new THREE.MeshStandardMaterial({ map: helmetTex, roughness: 0.25, metalness: 0.1 }));
  const byName = (n: string): THREE.Material => {
    if (ghostMat) return ghostMat;
    switch (n) {
      case 'paint': return paint;
      case 'halo': return halo;
      case 'rim': return rimMat;
      case 'suit': return suit;
      case 'helmet': return helmetMat;
      default: return sharedMat(n, physical);
    }
  };

  // ---- adopt the remaining GLB objects into the body
  const mirrorGlass: THREE.Mesh[] = [];
  let wheelScreen: THREE.Mesh | null = null;
  const top = findNode(src, 'car_v2') ?? src;
  for (const child of [...top.children]) {
    child.applyMatrix4(toSrc(child.parent!));
    body.add(child);
  }
  body.traverse((o) => {
    if (!isMesh(o)) return;
    o.userData.carPart = 'glb';
    o.userData.shared = true;
    const name = (Array.isArray(o.material) ? o.material[0] : o.material).name;
    o.material = byName(name);
    o.castShadow = !!opts.shadows && !opts.ghost;
    o.receiveShadow = false;
    if (name === 'mirror_glass') mirrorGlass.push(o);
    if (name === 'wheel_screen') wheelScreen = o;
    if (opts.ghost) o.renderOrder = 3;
  });
  const parts: CarInstance['parts'] = {
    halo: findNode(body, NODE.halo), helmet: findNode(body, NODE.helmet), driverBody: findNode(body, NODE.driverBody),
    steering: findNode(body, NODE.steering), mirrorL: findNode(body, NODE.mirrorL), mirrorR: findNode(body, NODE.mirrorR),
    frontWing: findNode(body, NODE.frontWing), rearWing: findNode(body, NODE.rearWing), mirrorGlass, wheelScreen,
  };
  // Car Builder parts change the look (modified copies of the model's own nodes) + active aero flap pivots
  const aero = applyVariantsV2(body, (n) => findNode(body, n), build.parts, !!opts.ghost, V2_FLAPS);
  if (!opts.ghost) own.push(aero.led);
  // v2 interior: built inside the bodywork; the detailed steering wheel and its display replace the model's
  const interior = opts.interior && !opts.ghost ? buildInterior(body, (n) => findNode(body, n), opts.interior, anchorsPos) : null;
  if (interior) {
    if (interior.wheelSpin) parts.steering = interior.wheelSpin;
    if (interior.wheelScreen) parts.wheelScreen = interior.wheelScreen;
  }
  // the player's own driver lives on a separate layer (hidden from the cockpit camera, visible elsewhere)
  if (opts.player) for (const p of [parts.helmet, parts.driverBody]) p?.traverse((o) => o.layers.set(PLAYER_DRIVER_LAYER));

  // ---- wheels
  const rims: CarInstance['rims'] = {};
  for (const c of CORNERS) {
    const list = rimGeo[c];
    if (!list?.length) continue;
    // merge the rim pieces of this corner into one geometry and centre it on the axle
    const merged = mergeSimple(list);
    rims[c] = { geometry: rimVariant(centredRimGeometry(merged, new THREE.Matrix4()), build.parts.rims, 'lod' + opts.lod, c[1] === 'L'), material: ghostMat ?? rimMat };
  }
  const detail: TyreDetail = opts.tyreDetail ?? (opts.lod === 0 ? 'high' : opts.lod === 1 ? 'medium' : 'low');
  const anchors = {} as Record<Corner, THREE.Group>;
  const wheels = {} as Record<Corner, WheelAssembly>;
  for (const c of CORNERS) {
    const a = new THREE.Group();
    a.name = 'wheelAnchor_' + c;
    a.position.copy(anchorsPos[c]!);
    a.userData.rest = a.position.y;
    body.add(a);
    anchors[c] = a;
    const w = createWheel(c, compound, detail, rims[c] ?? null);
    if (ghostMat) { w.tyre.material = ghostMat; w.blur.forEach((b) => (b.visible = false)); }
    w.tyre.castShadow = !!opts.shadows && !opts.ghost;
    attachWheel(a, w);
    wheels[c] = w;
  }
  // ---- the upright's bodywork (brake ducts / deflectors around each wheel) is fixed to the upright, not to the
  // chassis: it moves to an "uprightPivot" under the wheel anchor (suspension travel) that also steers at the front.
  // A model piece counts as such bodywork when (nearly) all its triangles sit right inside a wheel; a piece shared by
  // the left and right wheel is split in two. Wishbones / pushrods (reaching in to the chassis) stay on the body.
  body.updateMatrixWorld(true);
  const splitGeos: THREE.BufferGeometry[] = [];
  for (const c of CORNERS) {
    const up = new THREE.Group();
    up.name = 'uprightPivot_' + c;
    anchors[c].add(up);
    wheels[c].upright = up;
  }
  {
    const inv = new THREE.Matrix4().copy(body.matrixWorld).invert();
    const near = (x: number, y: number, z: number): Corner | null => {
      for (const c of CORNERS) {
        const a = anchors[c].position, ax = Math.abs(a.x);
        if (Math.sign(x) === Math.sign(a.x) && Math.abs(x) >= ax - 0.36 && Math.abs(x) <= ax + 0.05 && Math.abs(z - a.z) < 0.4 && Math.abs(y - a.y) < 0.38) return c;
      }
      return null;
    };
    const candidates: THREE.Mesh[] = [];
    body.traverse((o) => { if (isMesh(o) && o.userData.carPart === 'glb') candidates.push(o); });
    const v = new THREE.Vector3(), m4 = new THREE.Matrix4();
    for (const m of candidates) {
      const g = m.geometry, P = g.attributes.position, I = g.index ? g.index.array : null;
      const nTri = (I ? I.length : P.count) / 3;
      if (nTri < 4) continue;
      m4.multiplyMatrices(inv, m.matrixWorld);
      const per: Partial<Record<Corner, number[]>> = {};
      let inside = 0;
      for (let t = 0; t < nTri; t++) {
        let cx = 0, cy = 0, cz = 0;
        for (let q = 0; q < 3; q++) { v.fromBufferAttribute(P, I ? I[t * 3 + q] : t * 3 + q).applyMatrix4(m4); cx += v.x; cy += v.y; cz += v.z; }
        const c = near(cx / 3, cy / 3, cz / 3);
        if (c) { inside++; (per[c] ??= []).push(t); }
      }
      if (inside < nTri * 0.97) continue;
      // chassis pieces that happen to sit next to a wheel stay on the chassis: named body / aero parts, and at the
      // rear anything reaching down to the floor (the diffuser's sides)
      let named = '';
      for (let q: THREE.Object3D | null = m; q && q !== body; q = q.parent) if (q.name) named += q.name + ' ';
      if (/\b(diffuser|floor|front_wing|rear_wing|chassis|engine_cover|nose|sidepod)/.test(named)) continue;
      const lowRear = (Object.keys(per) as Corner[]).some((c) => c[0] === 'R') && boxIn(body, m).min.y < 0.25;
      if (lowRear) continue;
      const corners = Object.keys(per) as Corner[];
      if (corners.length === 1) { anchors[corners[0]].children.find((ch) => ch.name === 'uprightPivot_' + corners[0])!.attach(m); m.userData.upright = corners[0]; continue; }
      // one piece for both wheels: a copy per wheel with its own triangles
      for (const c of corners) {
        const sub = new THREE.Mesh(g.clone(), m.material);
        const idx: number[] = [];
        for (const t of per[c]!) for (let q = 0; q < 3; q++) idx.push(I ? I[t * 3 + q] : t * 3 + q);
        sub.geometry.setIndex(idx);
        sub.name = m.name + '_' + c;
        sub.userData = { ...m.userData, upright: c, shared: false };
        sub.castShadow = m.castShadow;
        m.parent!.add(sub);
        sub.position.copy(m.position); sub.quaternion.copy(m.quaternion); sub.scale.copy(m.scale);
        sub.updateMatrixWorld(true);
        wheels[c].upright!.attach(sub);
        sub.geometry.userData = { shared: false };
        splitGeos.push(sub.geometry);
      }
      m.visible = false;
      m.userData.replaced = true;
    }
    // keep the upright bodywork clear of the tyre (≥ 2 cm, also with the sidewall bulging / leaning): whatever
    // reaches into the tyre's width beyond the bead is pulled in to the bead radius − the gap
    for (const c of CORNERS) {
      const up = wheels[c].upright!, axle = c[0] === 'F' ? 'front' : 'rear';
      const side = Math.sign(anchors[c].position.x) || 1;
      const lim = TYRE_SIZE[axle].bead - COVER_GAP, zone = TYRE_SIZE[axle].width / 2 + 0.045 + COVER_GAP;
      for (const m of [...up.children]) {
        if (!isMesh(m)) continue;
        m.updateMatrix();
        const g = m.geometry.clone().applyMatrix4(m.matrix);
        const P = g.attributes.position as THREE.BufferAttribute;
        let moved = false;
        for (let i = 0; i < P.count; i++) {
          const x = P.getX(i), y = P.getY(i), z = P.getZ(i), r = Math.hypot(y, z);
          if (-side * x < zone && r > lim) { const k = lim / r; P.setXYZ(i, x, y * k, z * k); moved = true; }
        }
        if (!moved) { g.dispose(); continue; }
        g.computeVertexNormals();
        g.userData = { shared: false };
        splitGeos.push(g);
        m.geometry = g;
        m.position.set(0, 0, 0); m.quaternion.identity(); m.scale.set(1, 1, 1);
      }
    }
    // chassis pieces that the tyre would touch somewhere in its travel (steering lock both ways with 100 % Ackermann
    // on the inner wheel, the suspension compressed, the sidewall bulging): the wishbones' / pushrods' / track rods'
    // outer ends reach into the wheel to the upright (which the model keeps rigid on the body) — those are pulled
    // into the rim bore; anything else the tyre sweeps is moved in towards the car's centre line until it is clear
    body.updateMatrixWorld(true);
    const bInv = new THREE.Matrix4().copy(body.matrixWorld).invert();
    const lock = ackermannAngles({ ...BASE_CAR, ackermann: 1 }, BASE_CAR.maxSteer);
    const steps = 9;
    const hits = (c: Corner, x: number, y: number, z: number) => {
      const a = anchors[c].position, front = c[0] === 'F', axle = front ? 'front' : 'rear';
      const hw = TYRE_SIZE[axle].width / 2 + COVER_GAP + 0.03, rin = TYRE_SIZE[axle].bead - COVER_GAP, rout = TYRE_SIZE.radius + COVER_GAP;
      // v53: quick rejects (steering turns (dx, dz) about the upright: |lx| ≤ hw and |lz| ≤ rout need dx² + dz² ≤ hw² + rout²;
      // the tyre's height band) — most points the sweep test asks about are near one wheel only
      const ex = x - a.x, ez = z - a.z, ey = y - a.y;
      if (ex * ex + ez * ez > hw * hw + rout * rout || ey < -rout || ey > rout + SUSP_TRAVEL) return false;
      const rin2 = rin * rin, rout2 = rout * rout, ey2 = ey - SUSP_TRAVEL;
      for (let k = 0; k < (front ? steps : 1); k++) {
        const d = front ? -lock.inner + (2 * lock.inner * k) / (steps - 1) : 0;
        const cs = Math.cos(d), sn = Math.sin(d), dx = x - a.x, dz = z - a.z;
        const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
        if (Math.abs(lx) > hw) continue;
        const r0 = ey * ey + lz * lz, r1 = ey2 * ey2 + lz * lz;
        if ((r0 >= rin2 && r0 <= rout2) || (r1 >= rin2 && r1 <= rout2)) return true;
      }
      return false;
    };
    // (per source geometry and model: cached and shared between all cars of that model)
    const sweepBoxes = CORNERS.map((c) => { const a = anchors[c].position; return new THREE.Box3(new THREE.Vector3(a.x - 0.45, a.y - 0.45, a.z - 0.45), new THREE.Vector3(a.x + 0.45, a.y + 0.45 + SUSP_TRAVEL, a.z + 0.45)); });
    // v58: the pieces a crossed triangle is cut into: 4 cm on the detailed car, coarser on the LODs seen from further
    // away (the 4 cm cut made the lighter LODs' wishbones ~15 000 triangles each — more than the whole far car)
    const cutLen = opts.lod === 0 ? 0.04 : opts.lod === 1 ? 0.1 : 0.22;
    const tClear = performance.now();
    for (const m of candidates) {
      if (!m.visible || m.userData.upright || m.parent === null) continue;
      const toBody = new THREE.Matrix4().multiplyMatrices(bInv, m.matrixWorld);
      const key = 'v2' + toBody.elements.map((e) => e.toFixed(4)).join(',');
      let per = clearCache.get(m.geometry);
      if (!per) { per = new Map(); clearCache.set(m.geometry, per); }
      let fixedGeo = per.get(key);
      if (fixedGeo === undefined) {
        // (v53: also kept between app starts — see geoCache.ts)
        const pkey = 'clear|' + geoFingerprint(m.geometry) + '|' + cutLen + '|' + key;
        const stored = getGeo(pkey);
        if (stored !== undefined) { fixedGeo = stored; if (stored) stored.userData = { shared: true }; }
        else { fixedGeo = clearOfTyres(m.geometry, toBody, sweepBoxes, hits, (c, x, y, z) => moveClear(c, x, y, z), cutLen); putGeo(pkey, fixedGeo); }
        per.set(key, fixedGeo);
      }
      if (fixedGeo) m.geometry = fixedGeo;
    }
    if (import.meta.env.DEV) console.info(`[wheels] chassis cleared of the tyres' sweep in ${(performance.now() - tClear).toFixed(0)} ms`);
    /** where a vertex the tyre sweeps goes: arm ends inside the wheel into the rim bore, anything else inboard */
    function moveClear(c: Corner, x: number, y: number, z: number): [number, number, number] {
      const a = anchors[c].position, axle = c[0] === 'F' ? 'front' : 'rear';
      const lim = TYRE_SIZE[axle].bead - COVER_GAP - SUSP_TRAVEL;
      if (Math.abs(x - a.x) < TYRE_SIZE[axle].width / 2 + 0.06) {
        const lx = x - a.x, ly = y - a.y, lz = z - a.z;
        const reach = c[0] === 'F' ? Math.hypot(ly, Math.hypot(lx, lz)) : Math.hypot(ly, lz);
        const k = Math.min(1, lim / reach);
        return [a.x + lx * (c[0] === 'F' ? k : 1), a.y + ly * k, a.z + lz * k];
      }
      let nx = x;
      for (let s2 = 0; s2 < 40 && hits(c, nx, y, z); s2++) nx -= Math.sign(a.x) * 0.01;
      return [nx, y, z];
    }
  }

  // ---- camera calibration from the model (body space, model units)
  body.updateMatrixWorld(true);
  const helmetBox = parts.helmet ? boxIn(body, parts.helmet) : new THREE.Box3(new THREE.Vector3(-0.13, 0.67, 0.12), new THREE.Vector3(0.13, 0.92, 0.38));
  const hc = helmetBox.getCenter(new THREE.Vector3());
  const m = CAR_SCALE;
  const eye = new THREE.Vector3(0, hc.y - 0.02 / m, hc.z + 0.08 / m);
  const tcam = new THREE.Vector3(0, helmetBox.max.y + 0.2 / m, hc.z - 0.4 / m);
  // race version: the bodywork is closed (nothing of the inside shows through its openings)
  const seal = opts.sealed && !opts.ghost ? sealBody(body, helmetBox.min.z - 0.08, opts.ghost ? undefined : paint, helmetBox.max.y + 0.02) : null;
  if (seal) splitGeos.push(...seal.geos);
  const bodyMeshes: THREE.Mesh[] = [];
  body.traverse((o) => { if (isMesh(o) && o.userData.carPart === 'glb' && o !== parts.helmet && !parts.helmet?.getObjectById(o.id)) bodyMeshes.push(o); });
  const ray = new THREE.Raycaster();
  const bodyTopAt = (x: number, z: number) => {
    body.updateMatrixWorld(true);
    const o = body.localToWorld(new THREE.Vector3(x, 5, z)), d = body.localToWorld(new THREE.Vector3(x, 0, z)).sub(o).normalize();
    ray.set(o, d);
    const hit = ray.intersectObjects(bodyMeshes, false)[0];
    return hit ? body.worldToLocal(hit.point.clone()).y : 0;
  };

  const attachInterior = !opts.ghost && !interior
    ? async (onProgress?: (f: number) => void, cancelled?: () => boolean) => {
      if (inst.interior) return inst.interior;
      const rig = await buildInteriorAsync(body, (n) => findNode(body, n), 'garage', anchorsPos, onProgress, cancelled);
      if (!rig || cancelled?.()) { rig?.dispose(); return null; }
      inst.interior = rig;
      if (rig.wheelSpin) parts.steering = rig.wheelSpin;
      if (rig.wheelScreen) parts.wheelScreen = rig.wheelScreen;
      return rig;
    }
    : undefined;
  const inst: CarInstance = {
    root, body, lod: opts.lod, parts, anchors, wheels, rims, aero, interior, attachInterior,
    materials: { halo, paint, rim: rimMat, suit, helmet: helmetMat },
    calib: { helmetBox, eye, tcam, bodyTopAt },
    meta: { wheelbase: meta.wheelbase ?? anchorsPos.FL!.z - anchorsPos.RL!.z, tyreRadius: meta.tyreRadius ?? TYRE_SIZE.radius },
    compound,
    repaint(b: CarBuild) {
      if (liveryCanvas && !opts.livery) { paintLivery(liveryCanvas, b); liveryTex!.needsUpdate = true; }
      paintHelmet(helmetCanvas, b.livery);
      helmetTex.needsUpdate = true;
      if (!opts.ghost) {
        halo.color.set(b.livery.haloColor);
        rimMat.color.set(b.livery.rimColor);
        suit.color.set(b.livery.secondary);
      }
    },
    setCompound(c: Compound, corners: Corner[] = CORNERS) {
      for (const k of corners) {
        const old = wheels[k];
        const angle = old.angle;
        detachWheel(old);
        disposeWheel(old);
        const w = createWheel(k, c, detail, rims[k] ?? null);
        w.angle = angle;
        w.upright = old.upright;
        w.tyre.castShadow = !!opts.shadows;
        attachWheel(anchors[k], w);
        wheels[k] = w;
      }
      inst.compound = c;
    },
    dispose() {
      for (const mm of own) mm.dispose();
      for (const g of splitGeos) g.dispose();
      helmetTex.dispose();
      if (liveryTex && !opts.livery) liveryTex.dispose();
      for (const c of CORNERS) disposeWheel(wheels[c]);
      inst.interior?.dispose();
    },
  };
  inst.repaint(build);
  return inst;
}

/**
 * Bolid 2026 v2: a car tree built from the assembly file. Each part is a group at its pivot (position / rotation
 * from assembly.ts); the GLB node of the same name supplies its mesh(es), already in the part's own frame.
 */
function assembleV2(scene: THREE.Object3D) {
  const glb = (n: string) => findNode(scene, n);
  const wrap = new THREE.Group();
  const top = new THREE.Group();
  top.name = 'car_v2';
  top.userData = { ...(glb('car_v2')?.userData ?? {}) };
  wrap.add(top);
  const objs: Record<string, THREE.Object3D> = { car_root: top };
  for (const p of V2_ASSEMBLY) {
    if (p.name === 'car_root') continue;
    const g = new THREE.Group();
    g.name = p.name;
    g.position.fromArray(p.position);
    g.quaternion.fromArray(p.rotation);
    (objs[p.parent ?? 'car_root'] ?? top).add(g);
    objs[p.name] = g;
    if (p.kind === 'group' || p.kind === 'anchor') continue;
    const node = glb(p.name);
    if (!node) continue;
    const meshes: THREE.Mesh[] = isMesh(node) ? [node] : (node.children.filter(isMesh) as THREE.Mesh[]);
    for (const m of meshes) {
      const c = m.clone(false) as THREE.Mesh;   // shares geometry and material
      c.position.set(0, 0, 0); c.quaternion.identity(); c.scale.set(1, 1, 1);
      g.add(c);
    }
  }
  // painted parts carry a car-space copy of their vertices for the livery projection (see createPaintMaterial)
  wrap.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(top.matrixWorld).invert();
  top.traverse((o) => {
    if (!isMesh(o)) return;
    const name = (Array.isArray(o.material) ? o.material[0] : o.material).name;
    if (name !== 'paint') return;
    const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    o.geometry = withCarSpace(o.geometry, m);
  });
  return wrap;
}

const carSpaceCache = new Map<string, THREE.BufferGeometry>();
function withCarSpace(g: THREE.BufferGeometry, m: THREE.Matrix4) {
  const k = g.uuid;
  let out = carSpaceCache.get(k);
  if (out) return out;
  out = g.clone();
  out.setAttribute('carPos', (g.attributes.position as THREE.BufferAttribute).clone().applyMatrix4(m));
  out.setAttribute('carNormal', (g.attributes.normal as THREE.BufferAttribute).clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(m)));
  out.userData.shared = true;
  carSpaceCache.set(k, out);
  return out;
}

/** Bounding box of an object in another object's space. */
function boxIn(space: THREE.Object3D, o: THREE.Object3D) {
  const inv = new THREE.Matrix4().copy(space.matrixWorld).invert();
  const box = new THREE.Box3();
  o.traverse((m) => {
    if (!isMesh(m)) return;
    m.geometry.computeBoundingBox();
    box.union(m.geometry.boundingBox!.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)));
  });
  return box;
}

/** Merge non-indexed/indexed position+normal geometries (rim pieces) into one indexed geometry. */
function mergeSimple(list: THREE.BufferGeometry[]) {
  if (list.length === 1) return list[0];
  let n = 0, ni = 0;
  for (const g of list) { n += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), idx = new Uint32Array(ni);
  let o = 0, oi = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array as Float32Array, o * 3);
    if (g.attributes.normal) nor.set(g.attributes.normal.array as Float32Array, o * 3);
    const I = g.index ? g.index.array : Array.from({ length: g.attributes.position.count }, (_, i) => i);
    for (let i = 0; i < I.length; i++) idx[oi + i] = I[i] + o;
    o += g.attributes.position.count; oi += I.length;
  }
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  m.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  m.setIndex(new THREE.BufferAttribute(idx, 1));
  return m;
}

/* ------------------------------------------------------------------ animation */
export interface CarAnimInput {
  steer: number;        // front wheel angle (rad)
  speed: number;        // m/s forward
  yawRate: number;      // rad/s
  lockF: number; lockR: number; spin: number;   // 0..1 from the physics
  ax: number; ay: number;   // m/s² (body pitch / roll)
  wheelInput?: number;  // steering input −1..1 for the cockpit wheel
  /** active aero straight mode (flaps open) */
  aeroOpen?: boolean;
  /** flap travel 0..1 from the physics (aero forces follow the same angle); without it the rig runs its own */
  aeroT?: number;
  /** pedal inputs 0..1 (interior pedals) */
  throttle?: number; brake?: number;
  /** tyre model v2 (local cars): each front wheel's own angle (Ackermann), each tread's speed (wheelspin / lock-ups),
   *  body roll / pitch from the suspension, and the tyre deformation inputs (omit `tyres` = round tyres) */
  steerW?: number[];
  wheelOmega?: number[];
  rollDeg?: number; pitchDeg?: number;
  tyres?: { load: number[]; fy: number[]; alpha: number[] };
  dt: number;
}
/** Tyre deformation per newton (m) and its limits — full-scale metres, the mesh is in car units (÷ CAR_SCALE). */
/** Visual suspension travel of the wheel anchors (car units, each way). */
export const SUSP_TRAVEL = 0.04;
export const TYRE_DEFORM = { squashPerN: 1 / 450e3, squashMax: 0.015, latPerN: 1 / 520e3, latMax: 0.022, twistPerRad: 0.35, twistMax: 0.05 };
const MAX_WHEEL_TURN = Math.PI;   // ±180° of steering-wheel rotation at full lock

/** Per-frame update: wheels roll at their own speed (spin and lock-ups show), steer, body pitch/roll. */
export function animateCar(c: CarInstance, s: CarAnimInput) {
  const R = TYRE_SIZE.radius * CAR_SCALE;
  const halfTrack = 0.8 * CAR_SCALE;
  const kmh = Math.abs(s.speed) * 3.6;
  const D = TYRE_DEFORM;
  const squash = [0, 0, 0, 0];
  CORNERS.forEach((k, i) => {
    const w = c.wheels[k];
    const side = k[1] === 'L' ? 1 : -1;   // +X = left; turning left (yaw rate > 0) slows the left wheels
    let omega = s.wheelOmega?.[i];
    if (omega === undefined) {
      let v = s.speed - side * s.yawRate * halfTrack;
      if (k[0] === 'F' && s.lockF > 0.5) v = 0;
      if (k[0] === 'R') { if (s.lockR > 0.5) v = 0; else v += s.spin * 22 * Math.sign(s.speed || 1); }
      omega = v / R;
    }
    // The wheel pivot follows physical alignment (front steering + toe, static toe only at the rear).
    updateWheel(w, omega, s.steerW?.[i] ?? (k[0] === 'F' ? s.steer : 0), s.dt, kmh);
    // tyre deformation (load → squash + bulge, lateral force → sidewall lean, slip angle → twist), smoothed a little
    const u = w.tyreMat.userData, f = Math.min(1, s.dt * 20);
    const T = s.tyres;
    const sq = T ? Math.min(D.squashMax, Math.max(0, T.load[i]) * D.squashPerN) / CAR_SCALE : 0;
    const la = T ? THREE.MathUtils.clamp(T.fy[i] * D.latPerN, -D.latMax, D.latMax) / CAR_SCALE : 0;
    const tw = T ? THREE.MathUtils.clamp(-T.alpha[i] * D.twistPerRad, -D.twistMax, D.twistMax) : 0;
    u.uSquash.value += (sq - u.uSquash.value) * f;
    u.uLat.value += (la - u.uLat.value) * f;
    u.uTwist.value += (tw - u.uTwist.value) * f;
    squash[i] = u.uSquash.value;
  });
  // chassis: pitch under braking / acceleration and roll in corners — from the suspension model when the physics
  // gives it (2026 car: ≈ 1–1.5° roll in fast corners), else a small estimate from the accelerations
  const b = c.body;
  const ride = (b.userData.ride as number | undefined) ?? 0;
  b.position.y = ride;
  const D2R = Math.PI / 180;
  // + pitch = nose down (rotation.x > 0 lowers +Z), + roll = leaning right, left side up (rotation.z > 0 lifts +X)
  const pitch = s.pitchDeg !== undefined ? s.pitchDeg * D2R : THREE.MathUtils.clamp(-s.ax * 0.0011, -0.012, 0.018);
  const roll = s.rollDeg !== undefined ? s.rollDeg * D2R : THREE.MathUtils.clamp(s.ay * 0.0012, -0.02, 0.02);
  b.rotation.x += (pitch - b.rotation.x) * Math.min(1, s.dt * 8);
  b.rotation.z += (roll - b.rotation.z) * Math.min(1, s.dt * 8);
  // wheels keep contact with the road while the body rolls/pitches: counter the anchor heights (and the squashed
  // tyre lowers its hub so the flattened tread stays on the road)
  CORNERS.forEach((k, i) => {
    const a = c.anchors[k];
    const travel = -(a.position.z * Math.sin(b.rotation.x)) + (a.position.x * Math.sin(b.rotation.z));
    a.position.y = (a.userData.rest as number) + THREE.MathUtils.clamp(travel, -SUSP_TRAVEL, SUSP_TRAVEL) - squash[i];
  });
  // steering wheel: the node's own rotation holds the column tilt (X); Z turns it about the column
  if (c.parts.steering && s.wheelInput !== undefined && !c.interior?.wheelSpin) c.parts.steering.rotation.z = -s.wheelInput * MAX_WHEEL_TURN;
  updateAero(c.aero, !!s.aeroOpen, s.dt, s.aeroT);
  c.interior?.update({ wheel: s.wheelInput ?? s.steer / 0.35, throttle: s.throttle ?? 0, brake: s.brake ?? 0, speed: s.speed, dt: s.dt });
}

/** Wheel debug helpers on/off for a car. */
export function setWheelDebug(c: CarInstance, on: boolean) { for (const k of CORNERS) wheelDebug(c.wheels[k], on); }

/** Dispose a car when its instance is replaced or unmounted. */
export function useDisposeCar(c: CarInstance | null) {
  useEffect(() => () => { c?.dispose(); }, [c]);
}

/** Chassis geometries already cleared of the tyres' sweep (per source geometry, per model / placement); null = untouched. */
const clearCache = new WeakMap<THREE.BufferGeometry, Map<string, THREE.BufferGeometry | null>>();

/**
 * A copy of `g` with every vertex the tyres sweep moved clear (`move`); triangles the sweep crosses between their
 * corners are first cut into ≤ 4 cm pieces so a bar through it bends clear. null when nothing is in the way.
 */
function clearOfTyres(g: THREE.BufferGeometry, toBody: THREE.Matrix4, boxes: THREE.Box3[],
  hits: (c: Corner, x: number, y: number, z: number) => boolean,
  move: (c: Corner, x: number, y: number, z: number) => [number, number, number], cutLen = 0.04) {
  const v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c3 = new THREE.Vector3();
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const anyHit = (p: THREE.Vector3) => CORNERS.find((c) => hits(c, p.x, p.y, p.z)) ?? null;
  // does the sweep cross this triangle? (corners, edge points every 2 cm, centroid)
  const tb = new THREE.Box3();
  const crossed = (pa: THREE.Vector3, pb: THREE.Vector3, pc: THREE.Vector3) => {
    // most triangles are nowhere near a wheel's sweep
    tb.makeEmpty(); tb.expandByPoint(pa); tb.expandByPoint(pb); tb.expandByPoint(pc);
    if (!boxes.some((bx) => bx.intersectsBox(tb))) return false;
    for (const [p, q] of [[pa, pb], [pb, pc], [pc, pa]] as const) {
      const n = Math.max(1, Math.ceil(p.distanceTo(q) / 0.03));
      for (let k = 0; k <= n; k++) if (anyHit(v.lerpVectors(p, q, k / n))) return true;
    }
    // and the inside of the triangle on a 2 cm grid (a big panel can be crossed away from its edges)
    const n = Math.min(25, Math.max(1, Math.ceil(Math.max(pa.distanceTo(pb), pa.distanceTo(pc)) / 0.03)));
    for (let i = 1; i < n; i++) for (let j = 1; i + j < n; j++) {
      v.copy(pa).addScaledVector(e1.subVectors(pb, pa), i / n).addScaledVector(e2.subVectors(pc, pa), j / n);
      if (anyHit(v)) return true;
    }
    return false;
  };
  const P = g.attributes.position, I = g.index ? g.index.array : null;
  const nTri = (I ? I.length : P.count) / 3;
  let any = false;
  for (let t = 0; t < nTri && !any; t++) {
    a.fromBufferAttribute(P, I ? I[t * 3] : t * 3).applyMatrix4(toBody);
    b.fromBufferAttribute(P, I ? I[t * 3 + 1] : t * 3 + 1).applyMatrix4(toBody);
    c3.fromBufferAttribute(P, I ? I[t * 3 + 2] : t * 3 + 2).applyMatrix4(toBody);
    if (crossed(a, b, c3)) any = true;
  }
  if (!any) return null;
  // cut the crossed triangles, move the vertices in the sweep clear; moving a corner can pull a long edge into the
  // sweep, so repeat on the result (a few rounds)
  const fromBody = toBody.clone().invert();
  let fine: THREE.BufferGeometry = g.index ? g.toNonIndexed() : g.clone();
  for (let round = 0; round < 3; round++) {
    const cut = subdivideNear(fine, toBody, () => true, cutLen, (pa, pb, pc) => crossed(pa, pb, pc));
    if (cut) { fine.dispose(); fine = cut; } else if (round > 0) break;
    const FP = fine.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < FP.count; i++) {
      v.fromBufferAttribute(FP, i).applyMatrix4(toBody);
      const c = anyHit(v);
      if (!c) continue;
      const [x, y, z] = move(c, v.x, v.y, v.z);
      v.set(x, y, z).applyMatrix4(fromBody);
      FP.setXYZ(i, v.x, v.y, v.z);
    }
  }
  fine.computeVertexNormals();
  fine.computeBoundingBox(); fine.computeBoundingSphere();
  fine.userData = { shared: true };
  return fine;
}

/**
 * A non-indexed copy of `g` whose triangles near a wheel (`near`, body space via `toBody`) are split until no edge
 * is longer than `maxLen` (body units); null when nothing needed splitting. Attributes are interpolated.
 */
function subdivideNear(g: THREE.BufferGeometry, toBody: THREE.Matrix4, near: (bb: THREE.Box3) => boolean, maxLen: number,
  tri?: (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => boolean) {
  const src = g.index ? g.toNonIndexed() : g;
  const names = Object.keys(src.attributes).filter((k) => k === 'position' || k === 'normal' || k === 'uv');
  const items = names.map((k) => src.attributes[k].itemSize);
  const tris: number[][][] = [];   // [vertex][attr values…]
  const P = src.attributes.position;
  const vert = (i: number) => names.map((k) => { const a = src.attributes[k]; const o: number[] = []; for (let c = 0; c < a.itemSize; c++) o.push(a.array[i * a.itemSize + c] as number); return o; }).flat();
  for (let i = 0; i < P.count; i += 3) tris.push([vert(i), vert(i + 1), vert(i + 2)]);
  const out: number[][][] = [];
  let split = false;
  const bb = new THREE.Box3(), v = new THREE.Vector3();
  const lenB = (a: number[], b: number[]) => {
    const pa = new THREE.Vector3(a[0], a[1], a[2]).applyMatrix4(toBody), pb = new THREE.Vector3(b[0], b[1], b[2]).applyMatrix4(toBody);
    return pa.distanceTo(pb);
  };
  const mid = (a: number[], b: number[]) => a.map((x, k) => (x + b[k]) / 2);
  const stack = tris;
  let guard = 0;
  while (stack.length && guard++ < 400000) {
    const t = stack.pop()!;
    bb.makeEmpty();
    for (const p of t) bb.expandByPoint(v.set(p[0], p[1], p[2]).applyMatrix4(toBody));
    if (!near(bb)) { out.push(t); continue; }
    if (tri) {
      const [pa, pb, pc] = t.map((p) => new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(toBody));
      if (!tri(pa, pb, pc)) { out.push(t); continue; }
    }
    const l = [lenB(t[0], t[1]), lenB(t[1], t[2]), lenB(t[2], t[0])];
    const k = l.indexOf(Math.max(...l));
    if (l[k] <= maxLen) { out.push(t); continue; }
    split = true;
    const a = t[k], b = t[(k + 1) % 3], c = t[(k + 2) % 3], m = mid(a, b);
    stack.push([a, m, c], [m, b, c]);
  }
  if (!split) return null;
  const geo = new THREE.BufferGeometry();
  let off = 0;
  for (let n = 0; n < names.length; n++) {
    const size = items[n], arr = new Float32Array(out.length * 3 * size);
    let w = 0;
    for (const t of out) for (const p of t) for (let c = 0; c < size; c++) arr[w++] = p[off + c];
    geo.setAttribute(names[n], new THREE.BufferAttribute(arr, size));
    off += size;
  }
  return geo;
}
