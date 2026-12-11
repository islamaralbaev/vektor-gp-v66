/**
 * GPU warm-up: compile every material's shader program and upload every texture of an object tree up front, so the
 * first time a car, a LOD, a part or a stretch of track comes into view does not stall a frame (on phones a shader
 * compile or a big texture upload costs tens to hundreds of milliseconds). Hidden objects (other LODs, the garage
 * interior's filtered groups) are included: they are made visible for the compile call only.
 */
import * as THREE from 'three';

const TEX_KEYS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap', 'bumpMap', 'lightMap', 'clearcoatNormalMap'] as const;

export function warmUp(gl: THREE.WebGLRenderer, root: THREE.Object3D, camera: THREE.Camera, scene?: THREE.Scene): Promise<number> {
  const t0 = performance.now();
  const shown: THREE.Object3D[] = [];
  root.traverse((o) => { if (!o.visible) { shown.push(o); o.visible = true; } });
  const textures = new Set<THREE.Texture>();
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) for (const k of TEX_KEYS) {
      const t = (mat as unknown as Record<string, unknown>)[k];
      if (t && (t as THREE.Texture).isTexture) textures.add(t as THREE.Texture);
    }
  });
  let done: Promise<unknown>;
  try {
    // compileAsync uses KHR_parallel_shader_compile where the driver has it (no stall at all)
    const target = scene ?? (root as THREE.Scene);
    done = typeof gl.compileAsync === 'function' ? gl.compileAsync(root, camera, target) : Promise.resolve(gl.compile(root, camera, target));
  } catch {
    done = Promise.resolve();
  }
  for (const o of shown) o.visible = false;
  for (const t of textures) { try { gl.initTexture(t); } catch { /* render targets etc. */ } }
  return done.then(() => performance.now() - t0, () => performance.now() - t0);
}
