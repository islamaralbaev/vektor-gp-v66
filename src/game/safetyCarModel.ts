/**
 * v60 — the Safety car 3D model (public/models/safety_car/sc_lod0..2.glb, built by scripts/build-safety-car.mjs from
 * "2021 | Aston Martin Vantage F1 Safety Car" by kevin, CC-BY-4.0: maker badges removed, Vektor GP colours, our own
 * LODs). This module loads the three LODs once and turns each into a ready-to-draw group:
 *   - the four wheel nodes (spin + front steer) found by name,
 *   - the light bar lamps split into a left and a right half (they flash in turn),
 *   - "SAFETY CAR" lettering projected onto both doors (one decal mesh, LOD0 + LOD1),
 *   - the materials the race needs to drive (lamps, head / tail lights) collected by name.
 * The procedural model in RaceControlFX stays as the fallback (load failure, Low graphics).
 */
import * as THREE from 'three';
import { skipWhenHidden } from './skipHidden';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import { DRACO_PATH } from '../cars/carConfig';

export const SC_URLS = [0, 1, 2].map((l) => `models/safety_car/sc_lod${l}.glb`);
export const SC_WHEEL_R = 0.35;
export const SC_WHEELBASE = 2.7;
/** LOD distances from the camera: LOD0 → 40 m → LOD1 → 120 m → LOD2 */
export const SC_LOD_M = [40, 120];

/** the materials whose meshes cast the shadow (LOD0, High graphics) */
const SHADOW_MATS = new Set(['sc_paint', 'sc_paint_dark', 'sc_window', 'sc_tyre']);

export type WheelId = 'FL' | 'FR' | 'RL' | 'RR';
export interface ScLodView {
  root: THREE.Group;
  wheels: Partial<Record<WheelId, THREE.Object3D>>;
  head: THREE.MeshStandardMaterial[];
  tail: THREE.MeshStandardMaterial[];
  /** v61: every lamp's glow (one additive overlay) and the halo anchors */
  glow: ScGlow | null;
  halo: THREE.Vector3[];
  /** v61: rim blur discs (LOD0) */
  blur: ScBlur | null;
  meshes: number;
  triangles: number;
}

let draco: DRACOLoader | null = null;
let loading: Promise<THREE.Object3D[]> | null = null;

/** the three LOD scenes (cached promise; rejects if any file fails) */
export function loadSafetyCarScenes(): Promise<THREE.Object3D[]> {
  if (loading) return loading;
  draco ??= new DRACOLoader().setDecoderPath(DRACO_PATH);
  const gl = new GLTFLoader().setDRACOLoader(draco);
  const base = (import.meta.env.BASE_URL ?? './').replace(/\/?$/, '/');
  loading = Promise.all(SC_URLS.map((u) => gl.loadAsync(base + u).then((g) => g.scene)));
  loading.catch(() => { loading = null; });
  return loading;
}

let sideTex: THREE.CanvasTexture | null = null;
/** "SAFETY CAR" lettering with a red underline on a transparent canvas */
function lettering() {
  if (sideTex) return sideTex;
  const cv = document.createElement('canvas');
  cv.width = 1024; cv.height = 192;
  const g = cv.getContext('2d')!;
  g.clearRect(0, 0, cv.width, cv.height);
  g.fillStyle = '#ffffff';
  g.font = 'italic 900 118px "Saira", "Arial Narrow", sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('SAFETY CAR', 512, 82);
  g.fillStyle = '#c8f000';
  g.beginPath(); g.moveTo(150, 150); g.lineTo(900, 150); g.lineTo(880, 172); g.lineTo(130, 172); g.closePath(); g.fill();
  sideTex = new THREE.CanvasTexture(cv);
  sideTex.colorSpace = THREE.SRGBColorSpace;
  sideTex.anisotropy = 4;
  return sideTex;
}

/** one decal mesh with the lettering on both doors, projected onto the paint mesh (car frame) */
function doorLettering(paint: THREE.Mesh) {
  paint.updateWorldMatrix(true, false);
  const size = new THREE.Vector3(1.75, 0.33, 0.7);
  const geos: THREE.BufferGeometry[] = [];
  for (const s of [1, -1]) {
    const g = new DecalGeometry(paint, new THREE.Vector3(s * 0.95, 0.56, -0.15), new THREE.Euler(0, (s * Math.PI) / 2, 0), size);
    // keep only the faces that look outwards on this side (the projector box also catches the inner shell)
    const n = g.getAttribute('normal'), p = g.getAttribute('position'), uv = g.getAttribute('uv');
    const P: number[] = [], N: number[] = [], U: number[] = [];
    for (let t = 0; t < p.count; t += 3) {
      const nx = (n.getX(t) + n.getX(t + 1) + n.getX(t + 2)) / 3;
      if (nx * s < 0.35) continue;
      for (let k = 0; k < 3; k++) {
        P.push(p.getX(t + k), p.getY(t + k), p.getZ(t + k)); N.push(n.getX(t + k), n.getY(t + k), n.getZ(t + k)); U.push(uv.getX(t + k), uv.getY(t + k));
      }
    }
    const h = new THREE.BufferGeometry();
    h.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    h.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    h.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    geos.push(h); g.dispose();
  }
  const merged = mergeTwo(geos[0], geos[1]);
  // the decal is in world space of the paint mesh; bring it into the paint's parent frame
  const inv = new THREE.Matrix4().copy(paint.parent ? paint.parent.matrixWorld : new THREE.Matrix4()).invert();
  merged.applyMatrix4(inv);
  const m = new THREE.MeshStandardMaterial({
    map: lettering(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    metalness: 0.3, roughness: 0.4,
  });
  m.name = 'sc_lettering';
  const mesh = new THREE.Mesh(merged, m);
  mesh.name = 'sc_lettering';
  mesh.renderOrder = 2;
  return mesh;
}

function mergeTwo(a: THREE.BufferGeometry, b: THREE.BufferGeometry) {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const x = a.getAttribute(name) as THREE.BufferAttribute, y = b.getAttribute(name) as THREE.BufferAttribute;
    const arr = new Float32Array(x.array.length + y.array.length);
    arr.set(x.array as Float32Array, 0); arr.set(y.array as Float32Array, x.array.length);
    out.setAttribute(name, new THREE.BufferAttribute(arr, x.itemSize));
  }
  a.dispose(); b.dispose();
  return out;
}

/** a ready-to-draw copy of one LOD scene (the loaded scene itself is kept untouched as the template) */
export function makeScLodView(scene: THREE.Object3D, lod: number, shadows: boolean): ScLodView {
  const root = new THREE.Group();
  root.name = `sc_lod${lod}`;
  skipWhenHidden(root);
  const copy = scene.clone(true);
  root.add(copy);
  const v: ScLodView = { root, wheels: {}, head: [], tail: [], glow: null, halo: [], blur: null, meshes: 0, triangles: 0 };
  copy.updateMatrixWorld(true);
  let paint: THREE.Mesh | null = null;
  const glowSrc: { m: THREE.Mesh; kind: 'bar' | 'head' | 'tail' }[] = [];
  copy.traverse((o) => {
    const w = /^sc_wheel_(FL|FR|RL|RR)$/.exec(o.name);
    if (w) v.wheels[w[1] as WheelId] = o;
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const n = (m.material as THREE.Material).name;
    if (n === 'sc_lamp') glowSrc.push({ m, kind: 'bar' });
    if (n === (lod === 0 ? 'sc_lens' : 'sc_lights')) glowSrc.push({ m, kind: 'head' });
    if (n === 'sc_tail') glowSrc.push({ m, kind: 'tail' });
    if (n === 'sc_paint' && !/wheel/.test(m.name)) paint = m;
  });
  if (paint && lod < 2) (paint as THREE.Mesh).parent!.add(doorLettering(paint));
  // own materials per view (the light states are per car, the template stays clean)
  const seen = new Map<THREE.Material, THREE.Material>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const src = m.material as THREE.Material;
    if (!seen.has(src)) seen.set(src, src.name === 'sc_lettering' ? src : src.clone());
    m.material = seen.get(src)!;
    const mat = m.material as THREE.MeshStandardMaterial;
    if (mat.name === 'sc_lights' || mat.name === 'sc_lens') v.head.includes(mat) || v.head.push(mat);
    if (mat.name === 'sc_tail') v.tail.includes(mat) || v.tail.push(mat);
    // v60 optimisation: only the big shapes cast the shadow (the silhouette is the same)
    m.castShadow = shadows && lod === 0 && SHADOW_MATS.has(mat.name);
    m.receiveShadow = false;
  });
  for (const mat of v.head) { mat.emissive.set('#ffffff'); mat.emissiveMap = mat.map; mat.emissiveIntensity = 0; mat.needsUpdate = true; }
  for (const mat of v.tail) { mat.emissive.set('#ff1a10'); mat.emissiveIntensity = 0.25; }
  v.glow = buildGlow(copy, glowSrc);
  if (v.glow) copy.add(v.glow.mesh);
  if (lod === 0) { v.blur = buildWheelBlur(v.wheels); if (v.blur) copy.add(v.blur.mesh); }
  v.halo = v.glow?.anchors ?? [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    v.meshes++;
    const g = m.geometry;
    v.triangles += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
  });
  return v;
}

/* ------------------------------------------------------------------ v61 lights: one additive overlay */

/** light channels of the overlay: roof bar left / centre / right, headlight left / right, tail (x for the sweep) */
export const CH = { barL: 0, barC: 1, barR: 2, headL: 3, headR: 4, tail: 5 } as const;
export interface ScGlow {
  mesh: THREE.Mesh;
  col: THREE.BufferAttribute;
  ch: Uint8Array;
  /** tail: |x| / half width (0 centre … 1 edge) */
  xn: Float32Array;
  /** halo anchors (car frame): bar L C R, head L R, tail L R */
  anchors: THREE.Vector3[];
}

/**
 * The SC's lamps glow as ONE additive, vertex-coloured copy of their own surfaces (the roof bar, the front lenses,
 * the tail strip) laid over them: every light state is a colour per vertex (black = off adds nothing) — one draw
 * call for all the SC's lights, no material changes, no shader recompiles.
 */
function buildGlow(copy: THREE.Object3D, src: { m: THREE.Mesh; kind: 'bar' | 'head' | 'tail' }[]): ScGlow | null {
  if (!src.length) return null;
  copy.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(copy.matrixWorld).invert();
  const P: number[] = [], C: number[] = [];
  const parts: { kind: string; from: number; to: number }[] = [];
  const mt = new THREE.Matrix4();
  for (const { m, kind } of src) {
    const g0 = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    mt.multiplyMatrices(inv, m.matrixWorld);
    g0.applyMatrix4(mt);
    const p = g0.getAttribute('position'), nrm = g0.getAttribute('normal');
    const from = P.length / 3;
    for (let t = 0; t < p.count; t += 3) {
      const cz = (p.getZ(t) + p.getZ(t + 1) + p.getZ(t + 2)) / 3;
      // headlights: the front lamps only, outward faces; tail: rear faces; the bar: every face
      if (kind === 'head' && cz < 1.6) continue;
      if (kind === 'tail' && nrm && (nrm.getZ(t) + nrm.getZ(t + 1) + nrm.getZ(t + 2)) / 3 > 0.2) continue;
      for (let k = 0; k < 3; k++) {
        // pushed 4 mm along the normal so it never fights with the surface below
        const nx = nrm ? nrm.getX(t + k) : 0, ny = nrm ? nrm.getY(t + k) : 0, nz = nrm ? nrm.getZ(t + k) : 0;
        P.push(p.getX(t + k) + nx * 0.004, p.getY(t + k) + ny * 0.004, p.getZ(t + k) + nz * 0.004); C.push(0, 0, 0);
      }
    }
    parts.push({ kind, from, to: P.length / 3 });
    g0.dispose();
  }
  const n = P.length / 3;
  const ch = new Uint8Array(n), xn = new Float32Array(n);
  const anchors: THREE.Vector3[] = [];
  const bb = (kind: string) => {
    const b = new THREE.Box3();
    for (const q of parts) if (q.kind === kind) for (let i = q.from; i < q.to; i++) b.expandByPoint(new THREE.Vector3(P[3 * i], P[3 * i + 1], P[3 * i + 2]));
    return b;
  };
  const bar = bb('bar'), head = bb('head'), tail = bb('tail');
  const bw = Math.max(0.01, bar.max.x - bar.min.x), bcx = (bar.min.x + bar.max.x) / 2;
  const tw = Math.max(0.01, (tail.max.x - tail.min.x) / 2), tcx = (tail.min.x + tail.max.x) / 2;
  for (const q of parts) for (let i = q.from; i < q.to; i += 3) {
    const x = (P[3 * i] + P[3 * i + 3] + P[3 * i + 6]) / 3;
    let c: number = CH.tail;
    if (q.kind === 'bar') c = Math.abs(x - bcx) < bw / 6 ? CH.barC : x > bcx ? CH.barL : CH.barR;   // +x = the car's left
    else if (q.kind === 'head') c = x > 0 ? CH.headL : CH.headR;
    for (let k = 0; k < 3; k++) { ch[i + k] = c; xn[i + k] = Math.min(1, Math.abs(P[3 * (i + k)] - tcx) / tw); }
  }
  const cy = (b: THREE.Box3) => (b.min.y + b.max.y) / 2;
  if (!bar.isEmpty()) anchors.push(new THREE.Vector3(bcx + bw / 3, cy(bar), bar.min.z), new THREE.Vector3(bcx, cy(bar), bar.min.z), new THREE.Vector3(bcx - bw / 3, cy(bar), bar.min.z));
  if (!head.isEmpty()) anchors.push(new THREE.Vector3(head.max.x - 0.18, cy(head), head.max.z + 0.02), new THREE.Vector3(head.min.x + 0.18, cy(head), head.max.z + 0.02));
  if (!tail.isEmpty()) anchors.push(new THREE.Vector3(tail.max.x - 0.25, cy(tail), tail.min.z - 0.02), new THREE.Vector3(tail.min.x + 0.25, cy(tail), tail.min.z - 0.02));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  const col = new THREE.Float32BufferAttribute(C, 3);
  col.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('color', col);
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  mat.name = 'sc_glow';
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'sc_glow';
  mesh.renderOrder = 3;
  return { mesh, col, ch, xn, anchors };
}

/** lamp colours (linear, ×intensity) */
const AMBER = [1.0, 0.55, 0.05], GREEN = [0.15, 1.0, 0.3], WHITE = [1.0, 0.97, 0.9], RED = [1.0, 0.06, 0.03];

export interface ScLightState {
  /** SC out on track with the lights on (amber bar, wig-wag, tail sweep) */
  on: boolean;
  /** race control lets the lapped cars pass: green in the bar centre */
  pass: boolean;
  braking: boolean;
  night: boolean;
  t: number;
}

/** paint the overlay for this frame; returns the halo intensities (bar L C R, head L R, tail L R) */
export function paintGlow(gl: ScGlow, s: ScLightState, out: number[][]) {
  const flash = Math.floor(s.t * 4) % 2 === 0;             // centre lamp: 2 Hz
  const wig = Math.floor(s.t * 3) % 2 === 0;               // headlights: left / right in turn
  const sweepP = (s.t % 0.9) / 0.9;                         // tail: from the centre out to the edges
  const lv: number[][] = [
    s.on ? AMBER.map((x) => x * 2.2) : [0, 0, 0],
    s.on ? (s.pass ? GREEN.map((x) => x * 2.4) : flash ? AMBER.map((x) => x * 2.6) : [0, 0, 0]) : [0, 0, 0],
    s.on ? AMBER.map((x) => x * 2.2) : [0, 0, 0],
  ];
  const base = s.night ? 0.55 : 0;
  const headL = (s.on && wig ? 1.6 : 0) + base, headR = (s.on && !wig ? 1.6 : 0) + base;
  const a = gl.col.array as Float32Array;
  for (let i = 0; i < gl.ch.length; i++) {
    const c = gl.ch[i];
    let r = 0, g = 0, b = 0;
    if (c <= 2) { [r, g, b] = lv[c]; }
    else if (c === CH.headL || c === CH.headR) { const k = c === CH.headL ? headL : headR; r = WHITE[0] * k; g = WHITE[1] * k; b = WHITE[2] * k; }
    else {
      // tail: running lights at night, the sweep while out, full brightness when braking (STOP)
      let k = s.night ? 0.35 : 0;
      if (s.on && gl.xn[i] <= sweepP && gl.xn[i] > sweepP - 0.45) k = Math.max(k, 1.4);
      if (s.braking) k = 2.2;
      r = RED[0] * k; g = RED[1] * k; b = RED[2] * k;
    }
    a[3 * i] = r; a[3 * i + 1] = g; a[3 * i + 2] = b;
  }
  gl.col.needsUpdate = true;
  out[0] = lv[0]; out[1] = lv[1]; out[2] = lv[2];
  out[3] = WHITE.map((x) => x * headL); out[4] = WHITE.map((x) => x * headR);
  const tk = s.braking ? 2.2 : s.on ? 0.9 : s.night ? 0.3 : 0;
  out[5] = RED.map((x) => x * tk); out[6] = RED.map((x) => x * tk);
}

/* ------------------------------------------------------------------ v61 wheel blur */

let blurTex: THREE.CanvasTexture | null = null;
/** a radial smear of the spokes: what a fast-turning rim looks like (no strobing spokes) */
function blurTexture() {
  if (blurTex) return blurTex;
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const g = cv.getContext('2d')!;
  const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grd.addColorStop(0, 'rgba(30,32,36,0.95)'); grd.addColorStop(0.18, 'rgba(70,74,80,0.9)');
  grd.addColorStop(0.55, 'rgba(48,51,56,0.82)'); grd.addColorStop(0.86, 'rgba(36,38,42,0.85)');
  grd.addColorStop(0.93, 'rgba(90,94,100,0.7)'); grd.addColorStop(1, 'rgba(20,20,22,0)');
  g.fillStyle = grd; g.beginPath(); g.arc(128, 128, 128, 0, Math.PI * 2); g.fill();
  for (let r = 30; r < 118; r += 7) { g.strokeStyle = `rgba(150,155,162,${0.05 + ((r * 13) % 7) / 90})`; g.lineWidth = 2; g.beginPath(); g.arc(128, 128, r, 0, Math.PI * 2); g.stroke(); }
  blurTex = new THREE.CanvasTexture(cv);
  blurTex.colorSpace = THREE.SRGBColorSpace;
  return blurTex;
}

export interface ScBlur { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial }
/** the four blur discs as one mesh in the car frame, on each rim's outer face; faded in with the wheel speed */
function buildWheelBlur(wheels: Partial<Record<WheelId, THREE.Object3D>>): ScBlur | null {
  const geos: THREE.BufferGeometry[] = [];
  for (const id of ['FL', 'FR', 'RL', 'RR'] as const) {
    const w = wheels[id]; if (!w) continue;
    const side = w.position.x >= 0 ? 1 : -1;
    const g = new THREE.CircleGeometry(0.265, 28);
    g.rotateY(side * Math.PI / 2);
    g.translate(w.position.x + side * 0.118, w.position.y, w.position.z);
    geos.push(g);
  }
  if (!geos.length) return null;
  const merged = mergeGeos(geos);
  const mat = new THREE.MeshStandardMaterial({ map: blurTexture(), transparent: true, opacity: 0, depthWrite: false, metalness: 0.6, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  mat.name = 'sc_wheel_blur';
  const mesh = new THREE.Mesh(merged, mat);
  mesh.name = 'sc_wheel_blur';
  mesh.visible = false;
  return { mesh, mat };
}

function mergeGeos(list: THREE.BufferGeometry[]) {
  const n = list.reduce((a, g) => a + (g.index ? g.index.count : g.getAttribute('position').count), 0);
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2);
  let o = 0;
  for (const g0 of list) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    P.set(g.getAttribute('position').array as Float32Array, o * 3);
    N.set(g.getAttribute('normal').array as Float32Array, o * 3);
    U.set(g.getAttribute('uv').array as Float32Array, o * 2);
    o += g.getAttribute('position').count;
    g0.dispose(); if (g !== g0) g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  return out;
}
