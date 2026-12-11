/**
 * One generation of the ghost training: every bot drives one flying lap at the same time in ONE collision world,
 * as "ghosts" (walls only — no contacts between the cars), with the same car physics, physics level, AI driver and
 * fixed 60 Hz timestep as the race. Each bot's driver only differs by its genome (see ../genome.ts).
 *
 * Measured per bot: lap and sector times, the time through every corner (braking point → exit) and penalties per
 * sector — track limits (all four wheels past the white lines), wall hits, spins / recoveries — and a DNF if it
 * cannot finish. Pure TS: runs in a Web Worker and in node (tests).
 */
import type { BuiltTrack } from '../../tracks/buildTrack';
import type { CarSpec } from '../../data/carSpec';
import { createCarState, driveCar, settleCar, DEFAULT_MODS, type CarInput, type CarState } from '../../physics/carPhysics';
import { PhysicsWorld, physicsReady } from '../../physics/world';
import { LapTimer, PROFILE_STEP } from '../../game/lapTimer';
import { AIDriver } from '../driver';
import { getProfile } from '../profile';
import { applyGenome, genomeLayout, type GenomeLayout } from '../genome';
import { TYRES, freshTyres, slideCondition, tyreBaseGrip, tyreGripW, updateTyres, type TyreState } from '../../data/tyres';
import type { CarModifiers } from '../../physics/carPhysics';

export const DT = 1 / 60;
const ASSISTS = { steering: true, braking: true, traction: true, autoGear: true };

/** time penalties (s) added to the sector where it happened */
export const PENALTY = { trackLimit: 1.5, wall: 3, spin: 8, dnf: 60 };
/** v56 robust training: much bigger penalties — one wall hit / spin costs more than any genome can gain */
export const PENALTY_SAFE = { trackLimit: 4, wall: 10, spin: 20, dnf: 60 };

/**
 * v56 driving conditions of a training lap (the race has all of them; a genome must be safe in every one):
 * tyre temperature (°C, cold = out-lap), tyre wear (0..1), fuel (kg), ERS off / QUALY, start from a standing car.
 * `tyres: true` runs the tyre model (temperature, wear) and feeds its grip to the driver like the race does.
 */
export interface TrainCond { name: string; tyres?: boolean; temp?: number; wear?: number; fuel?: number; ers?: 0 | 1 | 2 | 3; slowStart?: boolean }
export const TRAIN_CONDS: TrainCond[] = [
  { name: 'hot' },
  { name: 'cold', tyres: true, temp: 45, fuel: 30, slowStart: true },
  { name: 'worn', tyres: true, temp: 100, wear: 0.45, fuel: 20 },
  { name: 'fullFuel', tyres: true, temp: 95, wear: 0.05, fuel: 100, ers: 0 },
  { name: 'qualy', tyres: true, temp: 100, wear: 0, fuel: 5, ers: 3 },
  { name: 'worn60', tyres: true, temp: 105, wear: 0.6, fuel: 10, ers: 0 },
];

export interface BotResult {
  /** lap time (s), Infinity = did not finish */
  lap: number;
  sectors: number[];
  /** sector time + penalties (the fitness, lower is better) */
  fit: number[];
  fitLap: number;
  /** time from each corner's braking point to its exit (s), NaN if not measured */
  corners: number[];
  trackLimits: number;
  walls: number;
  spins: number;
  clean: boolean;
}

interface Bot {
  car: CarState;
  ai: AIDriver;
  timer: LapTimer;
  input: CarInput;
  done: boolean;
  dnf: boolean;
  lastHit: number;
  wasOff: boolean;
  wasRecover: boolean;
  pen: number[];
  tl: number; walls: number; spins: number;
  result: BotResult | null;
  tyres?: TyreState;
  mods: CarModifiers;
}

/** flying start ≈ 420 m before the line, but after the last corner (same as the lap simulation) */
export function flyingStart(track: BuiltTrack) {
  let startS = track.length - 420;
  for (const b of track.brakeZones) if (b.end > startS && b.end < track.length - 80) startS = b.end + 15;
  return startS;
}

export class GhostRun {
  readonly bots: Bot[] = [];
  readonly layout: GenomeLayout;
  private world?: PhysicsWorld;
  private frame = 0;
  time = 0;
  /** a lap slower than this is a DNF (s, from the start) */
  private maxTime: number;

  private pen = PENALTY;
  constructor(readonly track: BuiltTrack, readonly spec: CarSpec, calib: number, genomes: ArrayLike<number>[], maxLap = 200, readonly cond: TrainCond | null = null) {
    if (cond) this.pen = PENALTY_SAFE;
    this.layout = genomeLayout(track);
    const base = getProfile(track, spec);
    const startS = flyingStart(track);
    const si = Math.floor(startS / track.spacing) % track.n;
    this.world = physicsReady() ? new PhysicsWorld(track) : undefined;
    this.maxTime = maxLap + 30;
    genomes.forEach((g, id) => {
      const applied = applyGenome(track, base, this.layout, g);
      const car = createCarState(track, startS, applied.line[si]);
      car.u = cond?.slowStart ? 12 : Math.min(45, track.racing.speed[si] * 0.9); car.gear = car.u > 40 ? 6 : car.u > 25 ? 4 : 3; car.rpm = 10000;
      car.energyMode = (cond?.ers ?? 1) as CarState['energyMode'];
      let tyres: TyreState | undefined;
      if (cond?.tyres) {
        tyres = freshTyres('medium');
        const tp = cond.temp ?? 100, wr = cond.wear ?? 0;
        tyres.temp = tp; tyres.tempW = [tp, tp, tp, tp]; tyres.wear = wr; tyres.wearW = [wr, wr, wr, wr];
      }
      const mods: CarModifiers = { ...DEFAULT_MODS, extraMass: cond?.fuel ?? 0, gripW: [1, 1, 1, 1] };
      const ai = new AIDriver({ id, car, spec, track, difficulty: 'expert', personality: { brake: 0, consistency: 1, aggression: 0 }, aggression: 0, calib, genome: applied });
      ai.qualifying = false;
      this.world?.addCar(car, spec, false, true);
      this.bots.push({
        car, ai, timer: new LapTimer(track.length, track.sectorS, startS),
        input: { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false },
        done: false, dnf: false, lastHit: car.hitEvent, wasOff: false, wasRecover: false, pen: [0, 0, 0], tl: 0, walls: 0, spins: 0, result: null,
        tyres, mods,
      });
    });
  }

  get finished() { return this.bots.every((b) => b.done); }
  get running() { let k = 0; for (const b of this.bots) if (!b.done) k++; return k; }

  /** one 1/60 s tick for every bot still driving; returns true when all are done */
  step(): boolean {
    const plan = this.frame++ % 2 === 0;
    const live = this.bots.filter((b) => !b.done);
    if (!live.length) return true;
    for (const b of live) {
      if (plan) b.ai.plan({ others: [], time: b.car.time, started: true, far: false }, DT * 2);
      b.ai.control(DT, b.input);
    }
    const prev = live.map((b) => [b.car.s, b.car.time]);
    for (const b of live) {
      if (b.tyres) {
        // the race's tyre model: temperature and wear → grip → the driver feels it (as Session does)
        updateTyres(b.tyres, DT, b.car, 0, this.spec.tyreWear ?? 1);
        const m = b.mods;
        m.grip = tyreBaseGrip(b.tyres, 0); m.gripW = tyreGripW(b.tyres, m.gripW ?? [1, 1, 1, 1]); m.slideCond = slideCondition(b.tyres, 0);
        const w = m.gripW, g = m.grip * Math.min(w[0], w[1], w[2], w[3]), sc = 0.9 + 0.1 * m.slideCond;
        b.ai.tyreGrip = Math.sqrt(Math.max(0.4, Math.min(1.05, g))) * sc;
        b.ai.gripRel = Math.sqrt(Math.max(0.4, Math.min(1.05, g / TYRES[b.tyres.compound].dryGrip))) * sc;
      }
      driveCar(b.car, b.input, DT, this.track, this.spec, ASSISTS, b.mods);
    }
    if (this.world) this.world.step();
    this.time += DT;
    live.forEach((b, k) => {
      const c = b.car;
      settleCar(c, this.track, DT);
      const timing = b.timer.lap === 1;
      const sec = b.timer.sector;
      // incidents (only on the timed lap) — each one counted once when it starts
      const wall = c.hitEvent !== b.lastHit;
      b.lastHit = c.hitEvent;
      const recover = b.ai.mode === 'recover';
      if (timing) {
        if (c.offTrack && !b.wasOff) { b.tl++; b.pen[sec] += this.pen.trackLimit; }
        if (wall) { b.walls++; b.pen[sec] += this.pen.wall; }
        if (recover && !b.wasRecover) { b.spins++; b.pen[sec] += this.pen.spin; }
      }
      b.wasOff = c.offTrack; b.wasRecover = recover;
      for (const e of b.timer.update(prev[k][0], c.s, prev[k][1], DT)) {
        if (e.kind === 'lap' && !b.done) this.finish(b, e.time);
      }
      if (!b.done && (this.time > this.maxTime || (b.timer.lap === 1 && b.timer.current(c.time) > this.maxTime - 30))) {
        b.dnf = true; this.finish(b, Infinity);
      }
    });
    return this.finished;
  }

  private finish(b: Bot, lap: number) {
    b.done = true;
    this.world?.removeCar(b.car);
    const t = b.timer;
    const last = t.completedLaps[t.completedLaps.length - 1];
    const sectors = isFinite(lap) && last ? last.sectors.slice(0, 3) : [Infinity, Infinity, Infinity];
    // a DNF: the sectors it finished count, the rest get the DNF penalty
    if (!isFinite(lap)) for (let s = 0; s < 3; s++) sectors[s] = t.sectorTimes[s] ?? Infinity;
    const fit = sectors.map((x, s) => (isFinite(x) ? x : this.pen.dnf * 2) + b.pen[s] + (isFinite(lap) ? 0 : this.pen.dnf));
    const prof = isFinite(lap) ? t.lastProfile : null;
    const corners = this.layout.corners.map((cd) => {
      if (!prof) return NaN;
      const a = Math.floor((cd.brakeI * this.track.spacing) / PROFILE_STEP), e = Math.ceil((cd.exitI * this.track.spacing) / PROFILE_STEP);
      return e > a && e < prof.length ? prof[e] - prof[a] : NaN;
    });
    b.result = {
      lap, sectors, fit, fitLap: fit[0] + fit[1] + fit[2], corners,
      trackLimits: b.tl, walls: b.walls, spins: b.spins,
      clean: isFinite(lap) && b.tl === 0 && b.walls === 0 && b.spins === 0,
    };
  }

  /** x, z, yaw, state (0 driving, 1 done, 2 DNF, 3 off / recovering) per bot */
  positions(out = new Float32Array(this.bots.length * 4)) {
    this.bots.forEach((b, k) => {
      out[k * 4] = b.car.x; out[k * 4 + 1] = b.car.z; out[k * 4 + 2] = b.car.yaw;
      out[k * 4 + 3] = b.done ? (b.dnf ? 2 : 1) : b.wasRecover || b.wasOff ? 3 : 0;
    });
    return out;
  }

  results(): BotResult[] { return this.bots.map((b) => b.result!); }

  free() { this.world?.free(); this.world = undefined; }
}
