/**
 * Performance monitor: frame times, renderer statistics and a spike logger.
 *
 * Every rendered frame is timed (start of one animation frame to the start of the next). A frame longer than
 * SPIKE_MS is logged with what happened inside it: shader programs linked, textures and vertex buffers uploaded
 * (counted on the WebGL context itself), a garbage collection (the JS heap dropped), the number of physics substeps,
 * the time spent in the simulation / AI / render calls, React commits and store updates, LOD switches, objects that
 * came into view by distance, camera switches.
 *
 * Nothing here allocates per frame: counters are plain numbers, the frame-time history is a ring buffer.
 */
import type * as THREE from 'three';

export const SPIKE_MS = 25;
export const BAD_MS = 33;
const HISTORY = 600;        // frames kept for the graph (≥ 5 s at 120 Hz)
const MAX_SPIKES = 400;

export interface Spike {
  /** session time (s) and where on the lap */
  t: number; s: number; sector: number; lap: number;
  ms: number;
  /** the typical frame time around it */
  typical: number;
  /** the first seconds of a session (lights, garage): not "while driving" */
  driving: boolean;
  cause: string;
  simMs: number; aiMs: number; renderMs: number; substeps: number;
  programs: number; texUploads: number; texKB: number; bufUploads: number; bufKB: number;
  heapDropMB: number; reactCommits: number; reactMs: number; storeSets: number;
  lod: number; streamed: number; camera: number; marks: string;
}

/** counters of the frame in progress */
const c = {
  programs: 0, shaders: 0, texUploads: 0, texBytes: 0, bufUploads: 0, bufBytes: 0,
  substeps: 0, simMs: 0, aiMs: 0, renderMs: 0, reactCommits: 0, reactMs: 0, storeSets: 0,
  lod: 0, streamed: 0, camera: 0,
};
let marks = '';

export const perf = {
  /** frame times (ms), ring buffer */
  frames: new Float32Array(HISTORY),
  head: 0,
  count: 0,
  spikes: [] as Spike[],
  /** totals of the last finished frame (renderer.info with autoReset off) */
  calls: 0, triangles: 0, textures: 0, geometries: 0, programsTotal: 0, heapMB: 0,
  fps: 0,
  /** render scale chosen by the dynamic resolution (1 = the quality's pixel ratio) */
  scale: 1,
  /** lap position of the car the camera follows (set by the session probe) */
  where: { t: 0, s: 0, sector: 0, lap: 0, driving: false },
  /** frames / time while driving, for the per-lap summary */
  drivenFrames: 0, drivenMs: 0, minFps: Infinity,
  gl: null as THREE.WebGLRenderer | null,
  /** thresholds (ms). `relative` > 0 (slow test machines without a GPU): a spike is also at least that many times
   *  the running typical frame time, so a uniformly slow renderer does not make every frame a "spike" */
  spikeMs: SPIKE_MS, badMs: BAD_MS, relative: 0, typical: 0,
  /** machines without a GPU (automated checks with software WebGL, where drawing alone takes hundreds of ms): judge
   *  the main thread's work per frame (simulation + scene update + render calls + React) instead of the frame time */
  cpuMode: false,
  /** automated checks: simulation steps per rendered frame (0 = real time) */
  virtualSteps: 0,
  cpuSum: 0, cpuMax: 0,
  /** running totals (tests / the stutter report): programs linked, texture / buffer KB uploaded, React commits, store
   *  updates, heap dropped by GC (MB), LOD switches, objects streamed in */
  tot: { programs: 0, texKB: 0, bufKB: 0, react: 0, store: 0, gcMB: 0, lod: 0, streamed: 0, frames: 0 },
};

let lastStart = 0, lastEnd = 0, lastHeap = 0, fpsAcc = 0, fpsN = 0, fpsT = 0;
const heapNow = () => (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0;

/** Count shader links, texture uploads and new vertex buffers on the WebGL context itself. */
export function instrumentGL(renderer: THREE.WebGLRenderer) {
  perf.gl = renderer;
  const gl = renderer.getContext() as WebGL2RenderingContext & { __vgpPerf?: boolean };
  if (gl.__vgpPerf) return;
  gl.__vgpPerf = true;
  const wrap = <K extends keyof WebGL2RenderingContext>(name: K, before: (args: unknown[]) => void) => {
    const orig = gl[name] as unknown as (...a: unknown[]) => unknown;
    if (typeof orig !== 'function') return;
    (gl as unknown as Record<string, unknown>)[name as string] = function (this: unknown, ...a: unknown[]) { before(a); return orig.apply(gl, a); };
  };
  wrap('linkProgram', () => { c.programs++; });
  wrap('compileShader', () => { c.shaders++; });
  // (width, height given as numbers in the long forms; an image / canvas / video source in the short ones)
  const size = (a: unknown[], wi: number, long: number) => {
    if (a.length >= long) return (a[wi] as number) * (a[wi + 1] as number) * 4;
    const src = a[a.length - 1] as { width?: number; height?: number; videoWidth?: number; videoHeight?: number } | null;
    return src ? (src.width ?? src.videoWidth ?? 0) * (src.height ?? src.videoHeight ?? 0) * 4 : 0;
  };
  wrap('texImage2D', (a) => { c.texUploads++; c.texBytes += size(a, 3, 9); });
  wrap('texSubImage2D', (a) => { c.texUploads++; c.texBytes += size(a, 4, 9); });
  wrap('texStorage2D', (a) => { c.texBytes += size(a, 3, 5); });
  wrap('compressedTexImage2D', (a) => { c.texUploads++; c.texBytes += size(a, 3, 6) / 6; });
  wrap('texImage3D', (a) => { c.texUploads++; c.texBytes += size(a, 3, 10); });
  wrap('bufferData', (a) => {
    const d = a[1] as ArrayBufferView | number | null;
    c.bufUploads++;
    c.bufBytes += typeof d === 'number' ? d : d ? d.byteLength : 0;
  });
  renderer.info.autoReset = false;
  // time spent inside render calls (main view, mirrors, shadow pass)
  const render = renderer.render.bind(renderer);
  renderer.render = (scene: THREE.Object3D, camera: THREE.Camera) => { const t0 = performance.now(); render(scene, camera); lastEnd = performance.now(); c.renderMs += lastEnd - t0; };
}

/** Marks from the game code (cheap: a counter each). */
export const perfMark = {
  substeps: (n: number, ms: number) => { c.substeps += n; c.simMs += ms; },
  ai: (ms: number) => { c.aiMs += ms; },
  render: (ms: number) => { c.renderMs += ms; },
  react: (ms: number) => { c.reactCommits++; c.reactMs += ms; },
  store: () => { c.storeSets++; },
  lod: () => { c.lod++; },
  streamed: () => { c.streamed++; },
  camera: () => { c.camera++; },
  /** a named one-off event (kept short: it is written into the spike's row) */
  note: (what: string) => { if (marks.length < 120) marks += (marks ? ',' : '') + what; },
};

function causeOf(sp: Spike) {
  const parts: string[] = [];
  if (sp.programs > 0) parts.push(`shader kompilyatsiyasi ×${sp.programs}`);
  if (sp.texKB > 64) parts.push(`tekstura yuklash ${sp.texUploads} ta / ${(sp.texKB / 1024).toFixed(1)} MB`);
  if (sp.bufKB > 64) parts.push(`geometriya yuklash ${sp.bufUploads} ta / ${(sp.bufKB / 1024).toFixed(1)} MB`);
  if (sp.heapDropMB > 2) parts.push(`GC −${sp.heapDropMB.toFixed(0)} MB`);
  if (sp.substeps > 3) parts.push(`fizika ${sp.substeps} qadam (${sp.simMs.toFixed(0)} ms)`);
  else if (sp.simMs > 8) parts.push(`fizika/AI ${sp.simMs.toFixed(0)} ms (AI ${sp.aiMs.toFixed(0)})`);
  if (sp.reactMs > 4 || sp.reactCommits > 2) parts.push(`React ${sp.reactCommits} commit / ${sp.reactMs.toFixed(0)} ms`);
  if (sp.lod > 0) parts.push(`LOD almashuvi ×${sp.lod}`);
  if (sp.streamed > 0) parts.push(`obyekt ko‘rindi ×${sp.streamed}`);
  if (sp.camera > 0) parts.push('kamera almashdi');
  if (sp.marks) parts.push(sp.marks);
  if (!parts.length) parts.push(sp.renderMs > sp.ms * 0.6 ? `chizish (GPU) ${sp.renderMs.toFixed(0)} ms` : 'noma’lum (brauzer / tizim)');
  return parts.join(' + ');
}

/** Called once at the very start of every rendered frame. */
export function perfFrame(now: number) {
  const gl = perf.gl;
  if (lastStart > 0) {
    const wall = now - lastStart;
    const ms = perf.cpuMode ? Math.max(0, lastEnd - lastStart) + c.reactMs : wall;
    perf.frames[perf.head] = ms;
    perf.head = (perf.head + 1) % HISTORY;
    if (perf.count < HISTORY) perf.count++;
    fpsAcc += ms; fpsN++;
    if (now - fpsT > 500) {
      perf.fps = fpsAcc > 0 ? (1000 * fpsN) / fpsAcc : 0;
      if (perf.where.driving && fpsN > 5) perf.minFps = Math.min(perf.minFps, perf.fps);
      fpsAcc = 0; fpsN = 0; fpsT = now;
    }
    const heap = heapNow();
    const drop = lastHeap > 0 && heap < lastHeap ? (lastHeap - heap) / 1048576 : 0;
    lastHeap = heap;
    perf.heapMB = heap / 1048576;
    if (gl) {
      const r = gl.info.render, m = gl.info.memory;
      perf.calls = r.calls; perf.triangles = r.triangles; perf.textures = m.textures; perf.geometries = m.geometries;
      perf.programsTotal = gl.info.programs?.length ?? 0;
      gl.info.reset();
    }
    const T = perf.tot;
    T.programs += c.programs; T.texKB += c.texBytes / 1024; T.bufKB += c.bufBytes / 1024; T.react += c.reactCommits; T.store += c.storeSets;
    T.gcMB += drop; T.lod += c.lod; T.streamed += c.streamed; T.frames++;
    const w = perf.where;
    if (w.driving) { perf.drivenFrames++; perf.drivenMs += ms; perf.cpuSum += Math.max(0, lastEnd - lastStart); perf.cpuMax = Math.max(perf.cpuMax, lastEnd - lastStart); }
    // (a tab in the background / a paused game gives one huge frame: not a spike)
    // the typical frame time: follows down quickly, up slowly (a spike must not raise its own threshold)
    perf.typical = perf.typical === 0 ? ms : perf.typical + (ms - perf.typical) * (ms < perf.typical ? 0.2 : 0.01);
    const limit = perf.relative > 0 ? Math.max(perf.spikeMs, perf.typical * perf.relative) : perf.spikeMs;
    if (ms > limit && ms < 2000 && perf.spikes.length < MAX_SPIKES) {
      const sp: Spike = {
        typical: +perf.typical.toFixed(1),
        t: +w.t.toFixed(2), s: Math.round(w.s), sector: w.sector, lap: w.lap, ms: +ms.toFixed(1), driving: w.driving, cause: '',
        simMs: +c.simMs.toFixed(1), aiMs: +c.aiMs.toFixed(1), renderMs: +c.renderMs.toFixed(1), substeps: c.substeps,
        programs: c.programs, texUploads: c.texUploads, texKB: Math.round(c.texBytes / 1024), bufUploads: c.bufUploads, bufKB: Math.round(c.bufBytes / 1024),
        heapDropMB: +drop.toFixed(1), reactCommits: c.reactCommits, reactMs: +c.reactMs.toFixed(1), storeSets: c.storeSets,
        lod: c.lod, streamed: c.streamed, camera: c.camera, marks,
      };
      sp.cause = causeOf(sp);
      perf.spikes.push(sp);
    }
  }
  lastStart = now;
  c.programs = c.shaders = c.texUploads = c.texBytes = c.bufUploads = c.bufBytes = 0;
  c.substeps = c.simMs = c.aiMs = c.renderMs = c.reactCommits = c.reactMs = c.storeSets = 0;
  c.lod = c.streamed = c.camera = 0;
  marks = '';
}

export function perfReset() {
  perf.spikes.length = 0; perf.count = 0; perf.head = 0; perf.drivenFrames = 0; perf.drivenMs = 0; perf.minFps = Infinity;
  lastStart = 0;
}

/** The spike report (also window.vgpPerf.report() in the browser console). */
export function perfReport() {
  const driving = perf.spikes.filter((s) => s.driving);
  return {
    frames: perf.drivenFrames,
    avgFps: perf.drivenMs > 0 ? +((1000 * perf.drivenFrames) / perf.drivenMs).toFixed(1) : 0,
    minFps: perf.minFps === Infinity ? 0 : +perf.minFps.toFixed(1),
    spikes25: driving.length,
    spikes33: driving.filter((s) => s.ms > (perf.relative > 0 ? Math.max(perf.badMs, s.typical * perf.relative * (BAD_MS / SPIKE_MS)) : perf.badMs)).length,
    loading: perf.spikes.length - driving.length,
    list: perf.spikes.slice(),
  };
}

if (typeof window !== 'undefined') (window as unknown as Record<string, unknown>).vgpPerf = { perf, report: perfReport, reset: perfReset };

// v60 tests: the last frame's draw calls / triangles (perf.calls, perf.triangles) from the page
if (import.meta.env.DEV || import.meta.env.VITE_TEST_HOOKS) (globalThis as unknown as { __perf?: typeof perf }).__perf = perf;
