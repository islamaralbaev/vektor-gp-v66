/**
 * Main-thread controller of the "AI mashg'ulot" (ghost training): the genetic algorithm (ga.ts) + 1–4 Web Workers
 * that drive the bots (each worker its share of every generation, headless). The screen subscribes to its state.
 * At the end (time is up or To'xtatish) the best clean genome is saved for the track (trainedGenome.ts) and from
 * then on every race AI there drives with it.
 */
import TrainWorker from './trainWorker?worker&inline';
import { createTrainEngine } from './engine';
import { GA } from './ga';
import type { BotResult } from './ghostRun';
import type { WorkerIn, WorkerOut } from './protocol';
import { genomeLayout } from '../genome';
import { TRAINED_FORMAT, loadTrained, saveTrained, type TrainedResult } from '../trainedGenome';
import { requestTrackSim } from '../trackSim';
import { hashTrackGeometry } from '../../game/ghost';
import { getBuiltTrack } from '../../game/session';
import { aiSpec } from '../../game/prepare';
import { getTrackData } from '../../tracks/registry';
import { getPhysicsLevel, PHYSICS_VERSION } from '../../physics/physicsLevel';

export type TrainStatus = 'idle' | 'preparing' | 'running' | 'paused' | 'done' | 'error';

export interface TrainState {
  status: TrainStatus;
  trackId: string;
  bots: number;
  workers: number;
  gen: number;
  /** wall seconds trained (pauses excluded) and the limit */
  elapsed: number;
  minutes: number;
  /** requested × real time (0 = max) and the speed actually reached in the last generation */
  speed: number;
  realSpeed: number;
  /** generation progress: simulated seconds so far, bots still driving */
  genTime: number;
  running: number;
  /** x, z, yaw, state per bot (see GhostRun.positions) */
  pos: Float32Array;
  history: TrainedResult['history'];
  bestLap: number;
  bestSectors: number[];
  bestGen: number;
  oldExpertLap: number;
  targetLap: number;
  seed: number;
  message: string;
  saved: boolean;
}

export interface TrainOptions { trackId: string; minutes: number; bots: number; seed: number; speed: number; continueSaved?: boolean }

type Listener = (s: TrainState) => void;

class EngineHandle {
  private w: Worker | null = null;
  private local: ((m: WorkerIn) => Promise<void>) | null = null;
  constructor(onMsg: (m: WorkerOut) => void) {
    try { this.w = new TrainWorker(); this.w.onmessage = (e: MessageEvent<WorkerOut>) => onMsg(e.data); this.w.onerror = (e) => onMsg({ type: 'error', error: e.message }); }
    catch { this.w = null; this.local = createTrainEngine((m) => setTimeout(() => onMsg(m), 0), 12); }
  }
  get isWorker() { return !!this.w; }
  send(m: WorkerIn) { if (this.w) this.w.postMessage(m); else void this.local!(m); }
  kill() { this.send({ type: 'stop' }); this.w?.terminate(); this.w = null; }
}

export function workerCount() {
  const hc = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2;
  return Math.max(1, Math.min(4, hc - 1));
}

class Trainer {
  state: TrainState = this.blank('lazurit');
  private listeners = new Set<Listener>();
  private ga: GA | null = null;
  private engines: EngineHandle[] = [];
  private split: number[] = [];      // first bot index of each engine
  private pending = 0;
  private results: BotResult[] = [];
  private genWall = 0;
  private genStartSim: number[] = [];
  private runStart = 0;              // wall clock of the current running stretch
  private elapsedBefore = 0;
  private calib = 1;
  private tick: ReturnType<typeof setInterval> | null = null;

  private blank(trackId: string): TrainState {
    return {
      status: 'idle', trackId, bots: 100, workers: workerCount(), gen: 0, elapsed: 0, minutes: 30, speed: 10, realSpeed: 0,
      genTime: 0, running: 0, pos: new Float32Array(0), history: [], bestLap: Infinity, bestSectors: [Infinity, Infinity, Infinity], bestGen: -1,
      oldExpertLap: 0, targetLap: 0, seed: 1, message: '', saved: false,
    };
  }

  subscribe(f: Listener) { this.listeners.add(f); f(this.state); return () => { this.listeners.delete(f); }; }
  private emit(p: Partial<TrainState>) { this.state = { ...this.state, ...p }; for (const f of this.listeners) f(this.state); }

  get active() { return this.state.status === 'running' || this.state.status === 'paused' || this.state.status === 'preparing'; }

  async start(o: TrainOptions) {
    if (this.active) return;
    this.kill();
    this.emit({ ...this.blank(o.trackId), status: 'preparing', minutes: o.minutes, bots: o.bots, seed: o.seed, speed: o.speed, message: 'Trek va Expert AI tayyorlanmoqda…' });
    try {
      const data = getTrackData(o.trackId);
      const track = getBuiltTrack(o.trackId);
      const spec = aiSpec(o.trackId);
      // the bots drive at the old Expert's pace (its calibration to the track's Expert target)
      const sim = await requestTrackSim(data, spec, false);
      this.calib = sim.calib;
      const L = genomeLayout(track);
      const prev = o.continueSaved ? loadTrained(o.trackId) : null;
      this.ga = new GA(L, { bots: o.bots, seed: o.seed }, prev && prev.signature === L.signature ? prev.genes : null);
      const W = Math.min(workerCount(), o.bots);
      this.engines = []; this.split = [];
      let ready = 0;
      await new Promise<void>((resolve, reject) => {
        for (let k = 0; k < W; k++) {
          const h = new EngineHandle((m) => {
            if (m.type === 'ready') { if (++ready === W) resolve(); }
            else if (m.type === 'error') { reject(new Error(m.error)); this.fail(m.error); }
            else this.onMsg(k, m);
          });
          this.engines.push(h);
          this.split.push(Math.floor((k * o.bots) / W));
          h.send({ type: 'init', data, spec, calib: this.calib, physicsLevel: getPhysicsLevel() });
          h.send({ type: 'speed', speed: o.speed });
        }
      });
      this.emit({
        status: 'running', workers: W, oldExpertLap: sim.expertLap, targetLap: data.gameplay?.expertLapTarget ?? 0,
        message: this.engines[0].isWorker ? 'Web Worker' : 'asosiy oqimda (Worker yo‘q)', pos: new Float32Array(o.bots * 4),
      });
      this.elapsedBefore = 0; this.runStart = performance.now();
      this.tick = setInterval(() => this.onTick(), 250);
      this.runGen();
    } catch (err) {
      this.fail(String(err));
    }
  }

  private runGen() {
    const ga = this.ga!;
    this.results = new Array(ga.pop.length);
    this.pending = this.engines.length;
    this.genWall = performance.now();
    this.genStartSim = this.engines.map(() => 0);
    this.engines.forEach((h, k) => {
      const a = this.split[k], b = k + 1 < this.split.length ? this.split[k + 1] : ga.pop.length;
      h.send({ type: 'run', gen: ga.gen, genomes: ga.pop.slice(a, b) });
    });
    this.emit({ gen: ga.gen, genTime: 0, running: ga.pop.length });
  }

  private onMsg(k: number, m: WorkerOut) {
    if (!this.ga || (m.type !== 'pos' && m.type !== 'done') || m.gen !== this.ga.gen) return;
    const a = this.split[k];
    if (m.type === 'pos') {
      const pos = this.state.pos;
      if (pos.length >= (a * 4 + m.pos.length)) pos.set(m.pos, a * 4);
      this.genStartSim[k] = m.time;
      this.emit({ pos, genTime: Math.max(...this.genStartSim), running: m.running });
      return;
    }
    m.results.forEach((r, j) => { this.results[a + j] = r; });
    this.genStartSim[k] = m.time;
    if (--this.pending > 0) return;
    // generation done → statistics, next population
    const ga = this.ga;
    const wall = (performance.now() - this.genWall) / 1000;
    const simT = Math.max(...this.genStartSim);
    const st = ga.evolve(this.results);
    const elapsed = this.elapsedNow();
    const history = [...this.state.history, { gen: st.gen, best: st.best, avg: st.avg, bestClean: st.bestClean, t: Math.round(elapsed) }];
    this.emit({
      history, realSpeed: this.state.status === 'running' ? simT / Math.max(1e-3, wall) : this.state.realSpeed,
      bestLap: ga.best?.lap ?? Infinity, bestSectors: ga.bestSectors.slice(), bestGen: ga.best?.gen ?? -1,
    });
    if (elapsed >= this.state.minutes * 60) { this.finish('Vaqt tugadi'); return; }
    if (this.state.status === 'running' || this.state.status === 'paused') this.runGen();
  }

  private elapsedNow() {
    return this.elapsedBefore + (this.state.status === 'running' ? (performance.now() - this.runStart) / 1000 : 0);
  }
  private onTick() { if (this.state.status === 'running') this.emit({ elapsed: this.elapsedNow() }); }

  pause(p: boolean, message?: string) {
    if (p && this.state.status === 'running') {
      this.elapsedBefore = this.elapsedNow();
      this.emit({ status: 'paused', elapsed: this.elapsedBefore, ...(message !== undefined ? { message } : {}) });
    } else if (!p && this.state.status === 'paused') {
      this.runStart = performance.now();
      this.emit({ status: 'running', ...(message !== undefined ? { message } : {}) });
    } else return;
    for (const h of this.engines) h.send({ type: 'pause', paused: p });
  }

  setSpeed(speed: number) {
    for (const h of this.engines) h.send({ type: 'speed', speed });
    this.emit({ speed });
  }

  setMinutes(minutes: number) { this.emit({ minutes }); }

  /** stop now: the best genome so far is kept (saved) */
  stop() { if (this.state.status === 'running' || this.state.status === 'paused') this.finish('To‘xtatildi'); else if (this.state.status === 'preparing') { this.kill(); this.emit({ status: 'idle', message: '' }); } }

  private finish(why: string) {
    if (this.state.status === 'running') this.elapsedBefore = this.elapsedNow();
    this.kill();
    const saved = this.saveBest();
    this.emit({ status: 'done', elapsed: this.elapsedBefore, message: saved ? `${why}. Eng yaxshi genom saqlandi — endi poygadagi AI shu trekda u bilan haydaydi.` : `${why}. Toza aylana topilmadi — hech narsa saqlanmadi.`, saved });
  }

  private saveBest(): boolean {
    const ga = this.ga, best = ga?.best;
    if (!ga || !best) return false;
    const id = this.state.trackId, data = getTrackData(id);
    const r: TrainedResult = {
      format: TRAINED_FORMAT, version: 1, trackId: id, trackHash: hashTrackGeometry(data), trackName: data.name, signature: ga.L.signature,
      physicsLevel: getPhysicsLevel(), physicsVersion: PHYSICS_VERSION, calib: this.calib, genes: Array.from(best.genes, (x) => +x.toFixed(4)),
      bestLap: best.lap, bestSectors: best.sectors, oldExpertLap: this.state.oldExpertLap, targetLap: this.state.targetLap,
      generations: ga.gen, minutes: +(this.elapsedBefore / 60).toFixed(1), seed: this.state.seed,
      history: this.state.history.map((h) => ({ ...h, best: fin(h.best), avg: fin(h.avg), bestClean: fin(h.bestClean) })), date: new Date().toISOString(),
    };
    saveTrained(r);
    return true;
  }

  private fail(error: string) {
    this.kill();
    this.emit({ status: 'error', message: 'Xato: ' + error });
  }

  private kill() {
    if (this.tick) clearInterval(this.tick);
    this.tick = null;
    for (const h of this.engines) h.kill();
    this.engines = [];
  }
}

const fin = (x: number) => (Number.isFinite(x) ? +x.toFixed(3) : 0);

export const trainer = new Trainer();
