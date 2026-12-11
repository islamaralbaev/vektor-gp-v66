/**
 * v53: persistent cache of computed geometries (IndexedDB), so heavy one-off geometry work done while loading the
 * first race — e.g. the chassis cleared of the tyres' sweep (≈ 1–2 s on a PC, several times that on a phone) — is
 * not repeated on every app start. Loaded into memory once at start-up (async); lookups are synchronous; writes
 * happen in the background. Any failure (private mode, no IndexedDB, quota) just means "compute again".
 */
import * as THREE from 'three';

const DB = 'vgp-geo', STORE = 'geo', VERSION = 'v53';
type Entry = { attrs: { name: string; size: number; data: Float32Array }[] } | null;
const mem = new Map<string, unknown>();
let db: IDBDatabase | null = null;
let loaded: Promise<void> | null = null;

function open(): Promise<IDBDatabase | null> {
  return new Promise((res) => {
    try {
      if (typeof indexedDB === 'undefined') return res(null);
      const rq = indexedDB.open(DB, 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore(STORE);
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => res(null);
    } catch { res(null); }
  });
}

/** start loading the cache (call early; the loading screen waits for it, at most ~1.5 s) */
export function loadGeoCache(): Promise<void> {
  if (loaded) return loaded;
  const work = (async () => {
    db = await open();
    if (!db) return;
    await new Promise<void>((res) => {
      try {
        const rq = db!.transaction(STORE, 'readonly').objectStore(STORE).openCursor();
        rq.onsuccess = () => {
          const c = rq.result;
          if (!c) return res();
          if (String(c.key).startsWith(VERSION + '|')) mem.set(String(c.key), c.value);
          c.continue();
        };
        rq.onerror = () => res();
      } catch { res(); }
    });
  })();
  loaded = Promise.race([work, new Promise<void>((r) => setTimeout(r, 1500))]);
  return loaded;
}

/** a stable fingerprint of a source geometry (vertex count + a few coordinates) */
export function geoFingerprint(g: THREE.BufferGeometry) {
  const p = g.attributes.position.array as ArrayLike<number>;
  const n = p.length, pick = [0, 1, 2, n >> 2, n >> 1, (3 * n) >> 2, n - 1].map((i) => (p[Math.max(0, i)] ?? 0).toFixed(4));
  return `${n}:${g.index ? g.index.count : 0}:${pick.join(',')}`;
}

/** undefined = unknown, null = "nothing to change" was computed, else a new geometry */
export function getGeo(key: string): THREE.BufferGeometry | null | undefined {
  const k = VERSION + '|' + key;
  if (!mem.has(k)) return undefined;
  const e = mem.get(k) as Entry;
  if (!e) return null;
  const g = new THREE.BufferGeometry();
  for (const a of e.attrs) g.setAttribute(a.name, new THREE.BufferAttribute(a.data, a.size));
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

export function putGeo(key: string, g: THREE.BufferGeometry | null) {
  const k = VERSION + '|' + key;
  let e: Entry = null;
  if (g) {
    if (g.index) return; // (only non-indexed results are stored)
    e = { attrs: Object.entries(g.attributes).filter(([, a]) => !(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute)
      .map(([name, a]) => ({ name, size: a.itemSize, data: new Float32Array(a.array as ArrayLike<number>) })) };
  }
  mem.set(k, e);
  if (!db) return;
  try { db.transaction(STORE, 'readwrite').objectStore(STORE).put(e, k); } catch { /* quota / closed */ }
}

/**
 * v56: any other structured-clonable result (typed arrays, numbers): the racing line of a circuit and similar
 * loading work. undefined = not cached.
 */
export function getData<T>(key: string): T | undefined {
  const k = VERSION + '|d|' + key;
  return mem.has(k) ? (mem.get(k) as T) : undefined;
}
export function putData(key: string, value: unknown) {
  const k = VERSION + '|d|' + key;
  mem.set(k, value);
  if (!db) return;
  try { db.transaction(STORE, 'readwrite').objectStore(STORE).put(value, k); } catch { /* quota / closed */ }
}
/** a short hash of a string (FNV-1a, 2 × 32 bit) for cache keys */
export function hashStr(s: string) {
  let a = 0x811c9dc5, b = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 15); }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}
