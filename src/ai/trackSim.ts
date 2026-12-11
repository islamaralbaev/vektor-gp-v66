/**
 * Client for the track simulation worker, with a per-track cache (memory +
 * localStorage). Falls back to the main thread where workers are unavailable.
 */
import SimWorker from './simWorker?worker&inline';
import { runTrackSim, type SimRequest, type SimResult } from './trackSimCore';
import type { TrackData } from '../tracks/types';
import type { CarSpec } from '../data/carSpec';
import { load, save } from '../save/storage';
import { hashTrack } from '../game/ghost';
import { getPhysicsLevel } from '../physics/physicsLevel';

const VERSION = 10;  // cyclic racing-line speed envelope
const mem = new Map<string, Promise<SimResult>>();

const specKey = (c: CarSpec) => hashTrack(c);

export function trackSimKey(data: TrackData, spec: CarSpec, ghost: boolean) {
  // (the physics level changes how the AI's car behaves: its own calibration; Simulyator keeps the old key)
  const lv = getPhysicsLevel();
  return `sim${VERSION}:${hashTrack(data)}:${specKey(spec)}:${ghost ? 'g' : 'c'}${lv === 'sim' ? '' : ':' + lv}`;
}

/** Cached result if one exists (no work started). */
export function cachedTrackSim(data: TrackData, spec: CarSpec, ghost: boolean): SimResult | null {
  return load<SimResult | null>(trackSimKey(data, spec, ghost), null) ?? (ghost ? null : load<SimResult | null>(trackSimKey(data, spec, true), null));
}

export function requestTrackSim(data: TrackData, spec: CarSpec, ghost: boolean): Promise<SimResult> {
  const k = trackSimKey(data, spec, ghost);
  const hit = mem.get(k);
  if (hit) return hit;
  const stored = cachedTrackSim(data, spec, ghost);
  if (stored) { const p = Promise.resolve(stored); mem.set(k, p); return p; }
  const req: SimRequest = { data, spec, target: data.gameplay?.expertLapTarget ?? 0, ghost, physicsLevel: getPhysicsLevel() };
  const p = new Promise<SimResult>((resolve, reject) => {
    let w: Worker | null = null;
    try { w = new SimWorker(); } catch { w = null; }
    const fallback = () => {
      // main thread: let the loading screen paint first
      setTimeout(() => { runTrackSim(req).then(resolve, reject); }, 30);
    };
    if (!w) { fallback(); return; }
    w.onmessage = (e: MessageEvent<{ ok: boolean; res?: SimResult; error?: string }>) => {
      w!.terminate();
      if (e.data.ok && e.data.res) resolve(e.data.res); else reject(new Error(e.data.error));
    };
    w.onerror = () => { w!.terminate(); fallback(); };
    w.postMessage(req);
  }).then((res) => { save(k, res); return res; });
  mem.set(k, p);
  p.catch(() => mem.delete(k));
  return p;
}
