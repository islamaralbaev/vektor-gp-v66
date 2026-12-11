/**
 * Loads the GLB of a model-based circuit exactly as it is (GLTFLoader: its own materials, textures, alpha,
 * colour spaces and UVs). One download with progress for the loading screen, cached for the session.
 *
 * The only edit: walls and fences (userData.category 'wall' / 'fence') are moved outward along the track
 * normal by the measured `profile.shiftL/R` — the circuit is 1 m wider than the model.
 *
 * Single-file builds (VITE_MODEL_FORMAT=json) fetch the same bytes split into parts (the host's file limit)
 * and join them before parsing; nothing is re-encoded.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { DRACO_PATH } from '../../cars/carConfig';
import type { BuiltTrack } from '../buildTrack';
import { shiftIndex, wallShiftAt } from './wallShift';

export interface LoadedTrackModel { root: THREE.Group; triangles: number; meshes: number }

const cache = new Map<string, Promise<LoadedTrackModel>>();
const done = new Map<string, LoadedTrackModel>();
const progress = new Map<string, number>();

export function trackModelProgress(url: string) { return progress.get(url) ?? 0; }

async function fetchBytes(url: string): Promise<ArrayBuffer> {
  const split = import.meta.env.VITE_MODEL_FORMAT === 'json';
  const urls: string[] = [];
  let known = 0;
  if (split) {
    const man = await (await fetch(url + '.parts.json')).json() as { parts: string[]; size: number };
    known = man.size;
    const base = url.slice(0, url.lastIndexOf('/') + 1);
    urls.push(...man.parts.map((p) => base + p));
  } else urls.push(url);
  const chunks: Uint8Array[] = [];
  let total = 0, loaded = 0;
  for (const u of urls) {
    const res = await fetch(u);
    if (!res.ok) throw new Error(`${u}: ${res.status}`);
    const len = Number(res.headers.get('content-length') ?? 0);
    total += len;
    const reader = res.body?.getReader();
    if (!reader) { const b = new Uint8Array(await res.arrayBuffer()); chunks.push(b); loaded += b.length; continue; }
    for (;;) {
      const { done: end, value } = await reader.read();
      if (end) break;
      chunks.push(value); loaded += value.length;
      const expected = known || total;
      if (expected > 0) progress.set(url, Math.min(0.95, loaded / expected));
    }
  }
  const out = new Uint8Array(loaded);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out.buffer;
}

let draco: DRACOLoader | null = null;

export function loadTrackModel(url: string): Promise<LoadedTrackModel> {
  const hit = cache.get(url);
  if (hit) return hit;
  progress.set(url, 0);
  const p = fetchBytes(url).then((buf) => new Promise<LoadedTrackModel>((resolve, reject) => {
    draco ??= new DRACOLoader().setDecoderPath(DRACO_PATH);
    new GLTFLoader().setDRACOLoader(draco).parse(buf, '', (gltf) => {
      const root = gltf.scene as THREE.Group;
      let triangles = 0, meshes = 0;
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        meshes++;
        triangles += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
      });
      const res = { root, triangles, meshes };
      progress.set(url, 1);
      done.set(url, res);
      resolve(res);
    }, reject);
  }));
  p.catch(() => cache.delete(url));
  cache.set(url, p);
  return p;
}

/** Synchronous access for the scene (suspends until loaded). */
export function useTrackModel(url: string): LoadedTrackModel {
  const hit = done.get(url);
  if (hit) return hit;
  throw loadTrackModel(url);
}

const shifted = new WeakSet<THREE.Object3D>();

/** Move the model's walls and fences outward by the measured shift (once per loaded model). */
export function shiftWallsAndFences(model: LoadedTrackModel, track: BuiltTrack) {
  if (!track.data.profile?.shiftL || shifted.has(model.root)) return 0;
  shifted.add(model.root);
  const ix = shiftIndex(track);
  model.root.updateMatrixWorld(true);
  const v = new THREE.Vector3(), inv = new THREE.Matrix4();
  let moved = 0;
  model.root.traverse((o) => {
    const m = o as THREE.Mesh;
    const cat = (m.userData as { category?: string }).category;
    if (!m.isMesh || (cat !== 'wall' && cat !== 'fence')) return;
    const pos = m.geometry.attributes.position as THREE.BufferAttribute;
    inv.copy(m.matrixWorld).invert();
    for (let k = 0; k < pos.count; k++) {
      v.fromBufferAttribute(pos, k).applyMatrix4(m.matrixWorld);
      const sh = wallShiftAt(ix, v.x, v.z);
      if (!sh) continue;
      v.x += sh[0]; v.z += sh[1];
      v.applyMatrix4(inv);
      pos.setXYZ(k, v.x, v.y, v.z);
      moved++;
    }
    pos.needsUpdate = true;
    m.geometry.computeBoundingSphere();
  });
  return moved;
}
