/**
 * The training engine of one worker: builds the track once, then drives one generation of its share of the bots at
 * a time (GhostRun), headless, at the requested speed (× real time; 0 = as fast as it can). Sends the bots'
 * positions ~10× a second for the screen and the results when the generation is done. Works in short slices so
 * pause / speed / stop messages are handled at once. Used by the Web Worker and (no workers) on the main thread.
 */
import { buildTrack, type BuiltTrack } from '../../tracks/buildTrack';
import { initPhysics } from '../../physics/world';
import { setPhysicsLevel } from '../../physics/physicsLevel';
import { GhostRun } from './ghostRun';
import type { WorkerIn, WorkerOut } from './protocol';
import type { CarSpec } from '../../data/carSpec';

export function createTrainEngine(post: (m: WorkerOut, t?: Transferable[]) => void, sliceMs = 30) {
  let track: BuiltTrack | null = null;
  let spec: CarSpec | null = null;
  let calib = 1;
  let speed = 1;
  let paused = false;
  let run: GhostRun | null = null;
  let gen = -1;
  let simAt = 0, wallAt = 0;   // pacing anchor: sim time and wall clock when speed / pause last changed
  let lastPos = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let busyMs = 0, sliceStart = 0;

  function anchor() { simAt = run?.time ?? 0; wallAt = performance.now(); }

  function loop() {
    timer = null;
    if (!run || paused) return;
    const t0 = performance.now();
    sliceStart = t0;
    // how far the simulation may be by now (× real time); max speed: a 30 ms slice
    const allowed = speed > 0 ? simAt + ((t0 - wallAt) / 1000) * speed : Infinity;
    let done = false;
    while (!done && run.time < allowed && performance.now() - t0 < sliceMs) done = run.step();
    busyMs += performance.now() - sliceStart;
    const now = performance.now();
    if (now - lastPos > 100 || done) {
      lastPos = now;
      const pos = run.positions();
      post({ type: 'pos', gen, pos, time: run.time, running: run.running, busyMs }, [pos.buffer]);
    }
    if (done) {
      const results = run.results();
      const time = run.time;
      run.free(); run = null;
      post({ type: 'done', gen, results, time, busyMs });
      return;
    }
    // (ahead of the requested speed: wait a little)
    timer = setTimeout(loop, run.time >= allowed ? 8 : 0);
  }

  return async (m: WorkerIn) => {
    try {
      if (m.type === 'init') {
        await initPhysics();
        setPhysicsLevel(m.physicsLevel);
        track = buildTrack(m.data);
        spec = m.spec; calib = m.calib;
        post({ type: 'ready' });
      } else if (m.type === 'run') {
        if (!track || !spec) throw new Error('not initialised');
        run?.free();
        gen = m.gen; busyMs = 0;
        run = new GhostRun(track, spec, calib, m.genomes);
        anchor();
        if (!timer) loop();
      } else if (m.type === 'speed') {
        speed = m.speed; anchor();
      } else if (m.type === 'pause') {
        paused = m.paused; anchor();
        if (!paused && run && !timer) loop();
      } else if (m.type === 'stop') {
        if (timer) clearTimeout(timer);
        timer = null;
        run?.free(); run = null;
      }
    } catch (err) {
      post({ type: 'error', error: String(err) });
    }
  };
}
