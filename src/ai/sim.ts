/**
 * Offline lap simulation with the real car physics (fixed 60 Hz) and an Expert AI
 * driver, no traffic. Used to calibrate AI pace against a track's Expert lap target
 * and to record the "Claude'ga qarshi" ideal-lap ghost. Pure TS — runs in a Web Worker.
 */
import type { BuiltTrack } from '../tracks/buildTrack';
import type { CarSpec } from '../data/carSpec';
import { createCarState, stepCar, DEFAULT_MODS, type CarInput } from '../physics/carPhysics';
import { PhysicsWorld, physicsReady } from '../physics/world';
import { LapTimer, PROFILE_STEP } from '../game/lapTimer';
import { AIDriver } from './driver';
import type { AppliedGenome } from './genome';

export const GHOST_HZ = 30;
const DT = 1 / 60;
const ASSISTS = { steering: true, braking: true, traction: true, autoGear: true };

/** Ghost samples: per frame [t, x, y, z, yaw, speed m/s, gear] at GHOST_HZ. */
export const GHOST_STRIDE = 7;

export interface SimLap {
  time: number;
  valid: boolean;           // no track-limit, wall or spin problems
  sectors: number[];
  profile: number[];        // lap time at every PROFILE_STEP metres
  speeds: number[];         // speed (m/s) at every PROFILE_STEP metres
  samples: number[];        // GHOST_STRIDE values per frame
}

export function simulateLap(track: BuiltTrack, spec: CarSpec, calib: number, record = false, qualy = false, onIncident?: (s: number, wall: boolean, offTrack: boolean) => void, genome: AppliedGenome | null = null): SimLap {
  const L = track.length;
  // flying start ≈ 420 m before the line, but after the last corner (some circuits have one right there)
  let startS = L - 420;
  for (const b of track.brakeZones) if (b.end > startS && b.end < L - 80) startS = b.end + 15;
  const si = Math.floor(startS / track.spacing) % track.n;
  const car = createCarState(track, startS, track.racing.offset[si]);
  car.u = Math.min(45, track.racing.speed[si] * 0.9); car.gear = car.u > 40 ? 6 : car.u > 25 ? 4 : 3; car.rpm = 10000;
  const ai = new AIDriver({ id: 0, car, spec, track, difficulty: 'expert', personality: { brake: 0, consistency: 1, aggression: 0 }, aggression: 0, calib, genome });
  // race pace: MID energy mode; the ideal lap (ghost) is a qualifying lap in QUALY
  ai.qualifying = qualy;
  car.energyMode = qualy ? 2 : 1;
  const timer = new LapTimer(L, track.sectorS, startS);
  const input: CarInput = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
  const mods = { ...DEFAULT_MODS };
  // same collision engine as the game (call initPhysics() first; without it walls are not simulated)
  const world = physicsReady() ? new PhysicsWorld(track) : undefined;
  world?.addCar(car, spec);
  const nProf = Math.ceil(L / PROFILE_STEP) + 1;
  const speeds = new Array<number>(nProf).fill(0);
  const samples: number[] = [];
  let valid = true, lastHit = car.hitEvent, lastSample = -1, result: SimLap | null = null;
  let frame = 0;
  for (let step = 0; step < 60 * 400 && !result; step++) {
    if (frame++ % 2 === 0) ai.plan({ others: [], time: car.time, started: true, far: false }, DT * 2);
    ai.control(DT, input);
    const prevS = car.s, t0 = car.time;
    stepCar(car, input, DT, track, spec, ASSISTS, mods, world);
    const wall = car.hitEvent !== lastHit;
    if (car.offTrack || wall || ai.mode === 'recover') {
      if (timer.lap > 0) { valid = false; onIncident?.(car.s, wall, car.offTrack); }
      lastHit = car.hitEvent;
    }
    for (const e of timer.update(prevS, car.s, t0, DT)) {
      if (e.kind === 'lap') {
        const last = timer.completedLaps[timer.completedLaps.length - 1];
        result = { time: e.time, valid, sectors: last.sectors, profile: Array.from(timer.lastProfile ?? []), speeds, samples };
      }
    }
    if (timer.lap === 1 && !result) {
      const lt = timer.current(car.time);
      const dist = timer.progress;
      const k = Math.floor(dist / PROFILE_STEP);
      if (k >= 0 && k < nProf && !speeds[k]) speeds[k] = car.u;
      if (record) {
        const f = Math.floor(lt * GHOST_HZ);
        if (f !== lastSample) {
          lastSample = f;
          samples.push(+lt.toFixed(3), +car.x.toFixed(3), +car.y.toFixed(3), +car.z.toFixed(3), +car.yaw.toFixed(4), +car.u.toFixed(2), car.gear);
        }
      }
    }
  }
  world?.free();
  return result ?? { time: Infinity, valid: false, sectors: [], profile: [], speeds, samples };
}

/**
 * Find the pace multiplier that makes an Expert lap match `target` seconds (±0.5 s).
 * Laps with mistakes count as "too fast". Returns the multiplier and the lap it gives.
 */
export function calibrate(track: BuiltTrack, spec: CarSpec, target: number): { calib: number; lap: SimLap } {
  let lo = 0.8, hi = 1.12;
  let best = { calib: 1, lap: simulateLap(track, spec, 1) };
  if (!(target > 0)) return best;
  for (let it = 0; it < 10; it++) {
    const mid = (lo + hi) / 2;
    const lap = simulateLap(track, spec, mid);
    const ok = lap.valid && isFinite(lap.time);
    if (ok && (Math.abs(lap.time - target) < Math.abs(best.lap.time - target) || !best.lap.valid)) best = { calib: mid, lap };
    if (!ok || lap.time < target) hi = mid; else lo = mid;
    if (ok && Math.abs(lap.time - target) < 0.15) break;
  }
  return best;
}

/** The fastest clean lap the Expert driver can do (for the ideal-lap ghost). */
export function fastestLap(track: BuiltTrack, spec: CarSpec): { calib: number; lap: SimLap } {
  let lo = 0.9, hi = 1.1;
  let best: { calib: number; lap: SimLap } | null = null;
  for (let it = 0; it < 8; it++) {
    const mid = (lo + hi) / 2;
    const lap = simulateLap(track, spec, mid, false, true);
    if (lap.valid && isFinite(lap.time)) { lo = mid; if (!best || lap.time < best.lap.time) best = { calib: mid, lap }; }
    else hi = mid;
  }
  const calib = best?.calib ?? 0.95;
  // final run with recording
  const lap = simulateLap(track, spec, calib, true, true);
  return { calib, lap };
}
