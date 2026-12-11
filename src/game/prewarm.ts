/**
 * Pre-warm behind the loading screen: after this, nothing compiles or uploads for the first time while driving.
 *
 *  1. every texture gets its final sampling settings (anisotropy) BEFORE its first upload;
 *  2. bounding volumes of instanced / merged meshes are recomputed (wrong bounds = objects that vanish and pop back);
 *  3. the whole scene is drawn once with EVERYTHING shown and nothing culled — every car LOD, hidden effects (sparks,
 *     smoke, debris, skid marks, pit crews, damage parts), far scenery chunks — into the screen and into every
 *     off-screen target the game uses later (mirror image, speed blur, shadow map). A real draw, not only
 *     renderer.compile(): drivers finish shader compilation and buffer / texture uploads at the first draw;
 *  4. the scene is drawn from points around the lap through the real camera (normal culling), as a last check.
 */
import * as THREE from 'three';
import type { BuiltTrack } from '../tracks/buildTrack';

/** Off-screen passes the game renders later (mirrors, speed blur): each is drawn once during the pre-warm. */
export interface WarmPass { target: THREE.WebGLRenderTarget; camera?: THREE.Camera; extra?: () => void }
export const warmPasses = new Set<WarmPass>();

const TEX_KEYS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap', 'bumpMap', 'lightMap', 'clearcoatNormalMap', 'envMap'] as const;

function eachTexture(root: THREE.Object3D, fn: (t: THREE.Texture) => void) {
  const seen = new Set<THREE.Texture>();
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) {
      for (const k of TEX_KEYS) {
        const t = (mat as unknown as Record<string, unknown>)[k] as THREE.Texture | undefined;
        if (t && t.isTexture && !seen.has(t)) { seen.add(t); fn(t); }
      }
      const u = (mat as THREE.ShaderMaterial).uniforms;
      if (u) for (const k in u) { const t = u[k]?.value as THREE.Texture | undefined; if (t && t.isTexture && !seen.has(t)) { seen.add(t); fn(t); } }
    }
  });
}

/** Step 1 + 2: sampling settings and bounds. */
/** texture filtering by graphics quality (Low: 2×, Medium: 8×, High: the GPU's maximum) */
const ANISO = { low: 2, medium: 8, high: 16 };
const MAX_TEX = { low: 1024, medium: 2048, high: 2048 };

export function prepareScene(gl: THREE.WebGLRenderer, scene: THREE.Object3D, quality: 'low' | 'medium' | 'high' = 'high') {
  const max = Math.min(gl.capabilities.getMaxAnisotropy(), ANISO[quality]);
  const cap = MAX_TEX[quality];
  eachTexture(scene, (t) => {
    // largest texture side by quality (Low 1024, Medium / High 2048): bigger images are scaled down once, here
    const img = t.image as { width?: number; height?: number } | undefined;
    if (img && (img.width ?? 0) > 0 && Math.max(img.width!, img.height!) > cap && typeof document !== 'undefined' && !(t as THREE.DataTexture).isDataTexture && !(t as THREE.CompressedTexture).isCompressedTexture) {
      try {
        const k = cap / Math.max(img.width!, img.height!);
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width! * k)); c.height = Math.max(1, Math.round(img.height! * k));
        c.getContext('2d')!.drawImage(img as CanvasImageSource, 0, 0, c.width, c.height);
        t.image = c; t.needsUpdate = true;
      } catch { /* not drawable */ }
    }
    if ((t as THREE.CanvasTexture).isCanvasTexture || (t as unknown as { isRenderTargetTexture?: boolean }).isRenderTargetTexture) return;
    if (t.anisotropy < max) { t.anisotropy = max; t.needsUpdate = true; }
  });
  // transparent + double-sided materials: three.js draws them in two passes (back faces, then front) and flags the
  // material for a shader re-check before each pass — every frame, for every such mesh (a program-cache lookup and a
  // pile of garbage per draw). They are cut-outs (fences, foliage, banners): one pass looks the same.
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) if (mat.transparent && mat.side === THREE.DoubleSide) mat.forceSinglePass = true;
  });
  // NaN vertices (a bad index in a generator) draw as garbage triangles / flicker on some GPUs and break culling:
  // collapse every triangle that has one (it becomes invisible) and report it once
  scene.traverse((o) => {
    const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    const pa = g?.attributes?.position as THREE.BufferAttribute | undefined;
    if (!g || !pa || (pa as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute || !pa.array) return;
    const a = pa.array as Float32Array;
    let bad = 0;
    for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) { bad++; break; }
    if (!bad) return;
    bad = sanitizeNaN(g);
    console.warn(`[prewarm] ${bad} NaN vertices fixed in "${o.name || o.parent?.name || o.type}"`);
    g.computeBoundingSphere();
  });
  scene.traverse((o) => {
    const im = o as THREE.InstancedMesh;
    if (im.isInstancedMesh) { if (im.count > 0) im.computeBoundingSphere(); return; }
    const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (g && g.isBufferGeometry && g.attributes.position && !(g.attributes.position as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) {
      // (merged static geometry: the bounds stored at creation may be those of the first part only)
      if (!g.boundingSphere || o.userData.merged) g.computeBoundingSphere();
    }
  });
}

/** Collapse triangles with NaN / Infinity vertices onto a finite vertex (degenerate = not drawn). Returns the count. */
export function sanitizeNaN(g: THREE.BufferGeometry) {
  const pa = g.attributes.position as THREE.BufferAttribute, a = pa.array as Float32Array, n = pa.count;
  const ok = (v: number) => Number.isFinite(a[v * 3]) && Number.isFinite(a[v * 3 + 1]) && Number.isFinite(a[v * 3 + 2]);
  let fixed = 0, lastGood = -1;
  for (let v = 0; v < n && lastGood < 0; v++) if (ok(v)) lastGood = v;
  if (lastGood < 0) { a.fill(0); pa.needsUpdate = true; return n; }
  const copy = (dst: number, src: number) => { a[dst * 3] = a[src * 3]; a[dst * 3 + 1] = a[src * 3 + 1]; a[dst * 3 + 2] = a[src * 3 + 2]; };
  if (!g.index) {
    for (let t = 0; t + 2 < n; t += 3) {
      if (ok(t) && ok(t + 1) && ok(t + 2)) { lastGood = t; continue; }
      const src = ok(t) ? t : ok(t + 1) ? t + 1 : ok(t + 2) ? t + 2 : lastGood;
      for (let k = 0; k < 3; k++) { if (!ok(t + k)) fixed++; copy(t + k, src); }
    }
  } else {
    for (let v = 0; v < n; v++) { if (ok(v)) lastGood = v; else { copy(v, lastGood); fixed++; } }
  }
  pa.needsUpdate = true;
  return fixed;
}

/**
 * v56: the pre-warm draws into a small corner of the screen (behind the curtain): shader compilation, texture and
 * buffer uploads are the same as at full size, but the pixels cost nothing (a software / phone GPU spent most of
 * the pre-warm shading full-size frames nobody sees).
 */
const VP = new THREE.Vector4();
function small<T>(gl: THREE.WebGLRenderer, fn: () => T): T {
  gl.getViewport(VP);
  const w = VP.z, h = VP.w;
  gl.setViewport(0, 0, Math.min(w, 96), Math.min(h, 64));
  try { return fn(); } finally { gl.setViewport(0, 0, w, h); }
}

/** Step 3: one draw of everything, unculled, into the screen and every registered off-screen pass. */
export function drawEverything(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
  const hidden: THREE.Object3D[] = [], culled: THREE.Object3D[] = [], empty: THREE.InstancedMesh[] = [];
  const ranges: { g: THREE.BufferGeometry; start: number; count: number }[] = [];
  scene.traverse((o) => {
    if (!o.visible) { hidden.push(o); o.visible = true; }
    if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; }
    const im = o as THREE.InstancedMesh;
    if (im.isInstancedMesh && im.count === 0 && im.instanceMatrix.count > 0) { empty.push(im); im.count = 1; }
    const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (g && g.isBufferGeometry && g.drawRange.count === 0) { ranges.push({ g, start: g.drawRange.start, count: 0 }); g.setDrawRange(0, 3); }
  });
  const layers = camera.layers.mask;
  camera.layers.enableAll();
  const prevTarget = gl.getRenderTarget();
  try {
    eachTexture(scene, (t) => { try { gl.initTexture(t); } catch { /* render-target textures */ } });
    gl.shadowMap.needsUpdate = true;
    gl.setRenderTarget(null);
    small(gl, () => gl.render(scene, camera));
    for (const p of warmPasses) {
      // Never sample the texture attached to the framebuffer being written (mirror feedback).
      const feedback: THREE.Object3D[] = [];
      scene.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (m && (Array.isArray(m) ? m : [m]).some((v) =>
          (v as THREE.MeshBasicMaterial).map === p.target.texture)) {
          if (o.visible) { feedback.push(o); o.visible = false; }
        }
      });
      const vp = p.target.viewport.clone();
      try {
        p.target.viewport.set(0, 0, Math.min(vp.z, 96), Math.min(vp.w, 64));   // (v56: compile + upload, no pixels)
        gl.setRenderTarget(p.target);
        gl.render(scene, p.camera ?? camera);
      } finally { p.target.viewport.copy(vp); for (const o of feedback) o.visible = true; }
      gl.setRenderTarget(null);
      small(gl, () => p.extra?.());
    }
  } finally {
    gl.setRenderTarget(prevTarget);
    camera.layers.mask = layers;
    for (const o of hidden) o.visible = false;
    for (const o of culled) o.frustumCulled = true;
    for (const im of empty) im.count = 0;
    for (const r of ranges) r.g.setDrawRange(r.start, r.count);
  }
}

const P = new THREE.Vector3(), Q = new THREE.Quaternion(), L = new THREE.Vector3();

/** Step 4: the view from `k` of `n` points around the lap (driver's eye height, looking along the track). */
export function drawFromTrack(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, t: BuiltTrack, k: number, n: number) {
  P.copy(camera.position); Q.copy(camera.quaternion);
  const i = Math.floor((k / n) * t.n) % t.n;
  camera.position.set(t.px[i], t.py[i] + 1.1, t.pz[i]);
  camera.lookAt(L.set(t.px[i] + t.tx[i] * 30, t.py[i] + 1.0, t.pz[i] + t.tz[i] * 30));
  camera.updateMatrixWorld();
  small(gl, () => gl.render(scene, camera));
  camera.position.copy(P); camera.quaternion.copy(Q);
  camera.updateMatrixWorld();
}
