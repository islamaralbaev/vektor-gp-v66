import { useEffect, useState } from 'react';
/**
 * v56 loading progress: the real phases of starting a session, with their measured times (window.__vgpLoad for the
 * load measurements) and a progress % for the loading screen. Weights are the share of a typical first launch
 * (measured on Lazurit / Chorsu, software GPU) — the bar moves with the work actually done.
 */
export type LoadPhase = 'track' | 'terrain' | 'ai' | 'session' | 'scene' | 'cars' | 'shaders' | 'frames' | 'done';
export const LOAD_PHASES: LoadPhase[] = ['track', 'terrain', 'ai', 'session', 'scene', 'cars', 'shaders', 'frames'];
const WEIGHT: Record<LoadPhase, number> = { track: 8, terrain: 6, ai: 8, session: 4, scene: 22, cars: 14, shaders: 26, frames: 12, done: 0 };
export const LOAD_PHASE_NAME: Record<'uz' | 'en', Record<LoadPhase, string>> = {
  uz: { track: 'Trassa quriladi', terrain: 'Relyef', ai: 'Raqiblar tayyorlanmoqda', session: 'Sessiya', scene: 'Sahna quriladi', cars: 'Mashinalar', shaders: 'Grafika tayyorlanmoqda (shaderlar)', frames: 'Birinchi kadrlar', done: 'Tayyor' },
  en: { track: 'Building the circuit', terrain: 'Terrain', ai: 'Preparing opponents', session: 'Session', scene: 'Building the scene', cars: 'Cars', shaders: 'Preparing graphics (shaders)', frames: 'First frames', done: 'Ready' },
};

/** phase start times (performance.now), `t0` = the start */
export const loadTimes: Record<string, number> = {};
let phase: LoadPhase | null = null;
let within = 0;
if (typeof window !== 'undefined') (window as unknown as { __vgpLoad: typeof loadTimes }).__vgpLoad = loadTimes;

export function loadBegin(first: LoadPhase = 'track') {
  for (const k of Object.keys(loadTimes)) delete loadTimes[k];
  loadTimes.t0 = performance.now();
  phase = null; within = 0;
  loadPhase(first);
}

/** enter a phase (ignored if it is not after the current one) */
export function loadPhase(p: LoadPhase) {
  if (phase && LOAD_PHASES.indexOf(p) <= LOAD_PHASES.indexOf(phase) && p !== 'done') return;
  if (phase === 'done') return;
  phase = p; within = 0;
  loadTimes[p] = performance.now();
  if (p === 'done') loadTimes.ready = loadTimes.done;
}

/** progress inside the current phase, 0..1 */
export function loadWithin(f: number) { within = Math.max(within, Math.min(1, f)); }

export function loadProgress(): { phase: LoadPhase | null; pct: number } {
  if (!phase) return { phase: null, pct: 0 };
  if (phase === 'done') return { phase, pct: 100 };
  let done = 0, total = 0;
  const k = LOAD_PHASES.indexOf(phase);
  LOAD_PHASES.forEach((p, i) => { total += WEIGHT[p]; if (i < k) done += WEIGHT[p]; });
  done += WEIGHT[phase] * within;
  return { phase, pct: Math.min(99, Math.round((done / total) * 100)) };
}

/** the loading screens' progress (polled: the work runs on the main thread in big synchronous steps) */
export function useLoadProgress() {
  const [v, setV] = useState(loadProgress);
  useEffect(() => { const id = setInterval(() => setV(loadProgress()), 100); return () => clearInterval(id); }, []);
  return v;
}
