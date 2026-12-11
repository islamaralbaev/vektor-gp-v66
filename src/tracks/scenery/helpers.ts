/** Shared helpers for instanced, chunked, distance-culled scenery. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuiltTrack } from '../buildTrack';
import type { Terrain } from '../terrain';
import { perfMark } from '../../game/perf';

export function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

export function inCtrlRange(from: number, to: number, c: number) {
  return from <= to ? c >= from && c <= to : c >= from || c <= to;
}

export interface Spot { x: number; y: number; z: number; yaw: number; i: number; sgn: number }

/**
 * Points along a control-point range, `offset` metres beyond the barrier on the chosen side(s).
 * `yaw` makes local +z point along the track and local +x point away from it.
 */
export function alongTrack(t: BuiltTrack, terrain: Terrain, from: number, to: number, spacing: number, side: 'left' | 'right' | 'both', offset: number | ((r: () => number) => number), seed = 1): Spot[] {
  const out: Spot[] = [];
  const r = rng(seed);
  const step = Math.max(1, Math.round(spacing / t.spacing));
  const sides = side === 'both' ? [1, -1] : [side === 'left' ? 1 : -1];
  for (let i = 0; i < t.n; i += step) {
    if (!inCtrlRange(from, to, t.ctrlAt[i])) continue;
    for (const sgn of sides) {
      let wall = sgn > 0 ? t.wallL[i] : t.wallR[i];
      // never in the pit lane: behind its outer wall (and behind the garages along the lane)
      const p = t.pit;
      if (p && p.mode[i] && p.side === sgn) wall = Math.max(wall, p.outer[i] + 0.5 + (p.mode[i] === 2 ? 15 : 0));
      const off = typeof offset === 'number' ? offset : offset(r);
      const d = (wall + off) * sgn;
      const x = t.px[i] + t.nx[i] * d, z = t.pz[i] + t.nz[i] * d;
      const yaw = Math.atan2(t.tx[i], t.tz[i]);
      out.push({ x, y: terrain.heightAt(x, z), z, yaw: sgn > 0 ? yaw : yaw + Math.PI, i, sgn });
    }
  }
  return out;
}

/** True when (x,z) keeps `margin` metres from every barrier of the circuit. */
export function clearOfTrack(t: BuiltTrack, x: number, z: number, margin: number) {
  for (let i = 0; i < t.n; i += 3) {
    const dx = x - t.px[i], dz = z - t.pz[i];
    const lim = Math.max(t.wallL[i], t.wallR[i]) + margin;
    if (dx * dx + dz * dz < lim * lim) return false;
  }
  return true;
}

export function clearOfLandmarks(t: BuiltTrack, x: number, z: number, extra = 0) {
  for (const l of t.data.landmarks ?? []) {
    const r = ((l.radius as number) ?? (l.kind === 'madrasah' || l.kind === 'imamComplex' ? 55 : l.kind === 'pigeonPlaza' ? 18 : 25)) + extra;
    if ((x - l.x) ** 2 + (z - l.z) ** 2 < r * r) return false;
  }
  return true;
}

/** Colour a geometry for merging: non-indexed, position+normal+color only, transformed. */
export function part(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, m?: THREE.Matrix4) {
  const ng = g.index ? g.toNonIndexed() : g.clone();
  ng.deleteAttribute('uv');
  if (m) ng.applyMatrix4(m);
  const c = new THREE.Color(color);
  const n = ng.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) { col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b; }
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return ng;
}
export const TINT = '#ff00ff'; // sentinel: these vertices take the per-instance colour

export const M = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

export function merge(parts: THREE.BufferGeometry[]) {
  const g = mergeGeometries(parts, false)!;
  g.computeBoundingSphere();
  return g;
}

/** Shared animated time uniform for crowd bobbing etc. */
export const sceneryTime = { value: 0 };

/**
 * Vertex-coloured material where magenta vertices take the per-instance colour,
 * optionally bobbing each instance (cheering crowds) entirely on the GPU.
 */
export function tintMaterial(opts: { bob?: number; emissive?: THREE.ColorRepresentation; rough?: number; metal?: number } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: opts.rough ?? 0.85, metalness: opts.metal ?? 0, flatShading: true });
  if (opts.emissive) { m.emissive = new THREE.Color(opts.emissive); }
  const bob = opts.bob ?? 0;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sceneryTime;
    shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader
      .replace('#include <color_vertex>', `
        #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
          vColor.xyz = color.xyz;
          #ifdef USE_INSTANCING_COLOR
            if (color.r > 0.99 && color.g < 0.01 && color.b > 0.99) vColor.xyz = instanceColor.xyz;
          #endif
        #endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${bob > 0 ? `transformed.y += ${bob.toFixed(3)} * abs(sin(uTime * 3.4 + float(gl_InstanceID) * 1.37)) * step(0.6, position.y);` : ''}`);
  };
  m.customProgramCacheKey = () => 'tint' + bob;
  return m;
}

export interface Item { x: number; y: number; z: number; yaw: number; s?: number | [number, number, number]; color?: THREE.ColorRepresentation }

/**
 * Builds InstancedMeshes in spatial chunks so off-screen chunks are frustum
 * culled, and hides chunks beyond `maxDist` (simple distance LOD).
 */
export function buildChunks(geometry: THREE.BufferGeometry, material: THREE.Material, items: Item[], chunk = 48, shadow = false) {
  const group = new THREE.Group();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), e = new THREE.Euler();
  const col = new THREE.Color();
  for (let a = 0; a < items.length; a += chunk) {
    const slice = items.slice(a, a + chunk);
    const mesh = new THREE.InstancedMesh(geometry, material, slice.length);
    slice.forEach((it, k) => {
      p.set(it.x, it.y, it.z);
      q.setFromEuler(e.set(0, it.yaw, 0));
      if (Array.isArray(it.s)) sc.set(it.s[0], it.s[1], it.s[2]); else sc.setScalar(it.s ?? 1);
      m.compose(p, q, sc);
      mesh.setMatrixAt(k, m);
      if (it.color !== undefined) mesh.setColorAt(k, col.set(it.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.castShadow = shadow;
    mesh.receiveShadow = false;
    group.add(mesh);
  }
  return group;
}

/* ------------------------------------------------------------------ distance fades (no pop-in) */

/**
 * Scenery never pops in or out: the cut-off is a dithered fade in the fragment shader (by view depth), and a near /
 * far LOD pair cross-fades over the same band with complementary dither patterns. The CPU side only hides chunks that
 * are entirely beyond the fade (with a margin), so when a chunk is switched it is already fully faded out.
 *   uVgpFade = (near LOD distance, far cut-off, band as a fraction of the distance)
 */
export interface FadeUniform { value: THREE.Vector3; base: [number, number] }
const fades = new Set<FadeUniform>();
/** distances × this: bigger on a big / high-resolution screen and a narrow field of view (LOD by size on screen) */
let lodScale = 1;
export const getLodScale = () => lodScale;
export function setLodScale(k: number) {
  if (Math.abs(k - lodScale) < 0.02) return;
  lodScale = k;
  for (const f of fades) f.value.set(f.base[0] * k, f.base[1] * k, f.value.z);
}
export function fadeUniform(near: number, far: number, band = 0.14, subscribe = true): FadeUniform {
  const f: FadeUniform = { value: new THREE.Vector3(near * lodScale, far * lodScale, band), base: [near, far] };
  if (subscribe) fades.add(f);
  return f;
}
export const addFade = (f: FadeUniform) => {
  f.value.set(f.base[0] * lodScale, f.base[1] * lodScale, f.value.z);
  fades.add(f);
};
export const dropFade = (f: FadeUniform) => { fades.delete(f); };

const FADE_GLSL = `
uniform vec3 uVgpFade;
float vgpB2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float vgpDither() {
  // 4×4 ordered (Bayer) dither threshold in (0, 1)
  return vgpB2(0.5 * gl_FragCoord.xy) * 0.25 + vgpB2(gl_FragCoord.xy) + 0.03125;
}
`;
const FADE_MAIN: Record<'hi' | 'lo' | 'far', string> = {
  hi: 'if (vgpDither() >= 1.0 - smoothstep(uVgpFade.x * (1.0 - uVgpFade.z), uVgpFade.x, vgpD)) discard;',
  lo: 'if (vgpDither() < 1.0 - smoothstep(uVgpFade.x * (1.0 - uVgpFade.z), uVgpFade.x, vgpD)) discard; if (vgpDither() >= 1.0 - smoothstep(uVgpFade.y * (1.0 - uVgpFade.z), uVgpFade.y, vgpD)) discard;',
  far: 'if (vgpDither() >= 1.0 - smoothstep(uVgpFade.y * (1.0 - uVgpFade.z), uVgpFade.y, vgpD)) discard;',
};
const faded = new WeakSet<THREE.Material>();

/** Give every material under `root` the fade (`hi`: fades out at the near distance; `lo`: fades in there and out at
 *  the far cut-off; `far`: only the far cut-off). Call before the materials are first used. */
export function applyFade(root: THREE.Object3D, mode: 'hi' | 'lo' | 'far', u: FadeUniform) {
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) {
      if (faded.has(mat)) continue;
      faded.add(mat);
      const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
      mat.onBeforeCompile = (shader, renderer) => {
        prev.call(mat, shader, renderer);
        shader.uniforms.uVgpFade = u;
        shader.fragmentShader = FADE_GLSL + shader.fragmentShader.replace(/void\s+main\s*\(\s*\)\s*\{/, (h) => `${h}\n  float vgpD = 1.0 / gl_FragCoord.w;\n  ${FADE_MAIN[mode]}`);
      };
      mat.customProgramCacheKey = () => prevKey.call(mat) + '|fade:' + mode;
      mat.needsUpdate = true;
    }
  });
}

/** (view depth is at most the distance; at the screen's corner the distance is ~1.4 × the depth) */
const EDGE = 1.45;

/**
 * Two-level LOD for chunk groups built from the same items with the same chunk size: chunk k of `near` up to
 * `nearDist` from the camera, chunk k of `far` from there up to `maxDist` (the shaders cross-fade; see applyFade).
 */
export function lodCull(near: THREE.Object3D, far: THREE.Object3D, cam: THREE.Vector3, nearDist: number, maxDist: number, band = 0.14) {
  nearDist *= lodScale; maxDist *= lodScale;
  for (let k = 0; k < near.children.length; k++) {
    const a = near.children[k] as THREE.InstancedMesh, b = far.children[k];
    const bs = a.boundingSphere;
    if (!bs) continue;
    const c = bs.center.distanceTo(cam), d = c - bs.radius;
    const av = d < nearDist * EDGE, bv = c + bs.radius > nearDist * (1 - band) && d < maxDist * EDGE;
    if (a.visible !== av) { a.visible = av; perfMark.lod(); }
    if (b && b.visible !== bv) { b.visible = bv; perfMark.lod(); }
  }
}

/** Hide chunks entirely beyond the fade at `maxDist` (call every few frames). */
export function distanceCull(group: THREE.Object3D, cam: THREE.Vector3, maxDist: number) {
  maxDist *= lodScale * EDGE;
  for (const c of group.children) {
    const mesh = c as THREE.InstancedMesh;
    const bs = mesh.boundingSphere;
    if (!bs) continue;
    const v = bs.center.distanceTo(cam) - bs.radius < maxDist;
    if (c.visible !== v) { c.visible = v; if (v) perfMark.streamed(); }
  }
}
