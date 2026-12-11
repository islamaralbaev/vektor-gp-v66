/**
 * Race control for Quick Race (and multiplayer): grid, five-light start, lap
 * counting, positions, gaps, fastest lap, finish and classification.
 * Every car — player, AI or remote — is a RaceCar driven by the same physics.
 */
import type { CarSetup } from '../physics/setup';
import { specWithSetup } from './setups';
import type { BuiltTrack } from '../tracks/buildTrack';
import type { CarSpec } from '../data/carSpec';
import type { CarBuild } from '../cars/build';
import { teamBuild } from '../cars/build';
import { summarize } from '../cars/parts';
import { TEAMS } from '../data/teams';
import { createCarState, DEFAULT_MODS, type CarInput, type CarModifiers, type CarState } from '../physics/carPhysics';
import { inWingZone } from '../tracks/buildTrack';
import { LapTimer } from './lapTimer';
import { AIDriver, randomPersonality, type Difficulty } from '../ai/driver';
import { mulberry } from '../tracks/generator';
import type { Pose } from './session';
import { freshTyres, type Compound, type TyreState } from '../data/tyres';
import { freshDamage, type CarDamage } from '../physics/damage';
import type { RaceLength } from './raceLength';

export type StartPos = 'pole' | 'random' | 'last';
export interface RaceSetup {
  aiCount: number;      // 1..19
  laps: number;         // the race distance in laps (from `length` on the circuit; multiplayer: the room's)
  /** v58: 5 / 10 laps or 25 / 50 / 100 % of 305 km */
  length?: RaceLength;
  difficulty: Difficulty;
  aggression: number;   // 0..1
  start: StartPos;
}
export const DEFAULT_RACE: RaceSetup = { aiCount: 9, laps: 5, length: 'l5', difficulty: 'medium', aggression: 0.5, start: 'random' };

export interface RaceCar {
  id: number;
  kind: 'player' | 'ai' | 'remote';
  name: string;          // driver
  short: string;         // 3-letter tag for the tower
  team: string;
  color: string;
  build: CarBuild;
  spec: CarSpec;
  car: CarState;
  prev: Pose;
  render: Pose & { steer: number };
  input: CarInput;
  mods: CarModifiers;
  timer: LapTimer;
  ai: AIDriver | null;
  // race status
  position: number;
  finished: boolean;
  finishTime: number | null;
  bestLap: number | null;
  lastLap: number | null;
  gap: number;           // seconds behind the leader
  lapsDown: number;
  cpk: number;           // last 50 m checkpoint reached
  wingEligible: boolean;
  wasInZone: boolean;
  /** physics tick bookkeeping (lap distance and clock before the tick) */
  prevS: number;
  t0: number;
  ping?: number;
  /** multiplayer id (server entry) */
  netId?: string;
  /** multiplayer: the owner left — hidden and out of the classification */
  gone?: boolean;
  /** current tyre set (compound, wear 0..1, temperature °C) */
  tyres: TyreState;
  /** Car Setup the spec was built with (null = parts only) */
  setup: CarSetup | null;
  /** fuel on board, kg (races) */
  fuel: number;
  /** last pose that was safely inside the barriers (out-of-world safety net) */
  safe?: { x: number; z: number; yaw: number; at: number };
  /** garage: car raised on its stands (m), tyre blankets on */
  lift?: number;
  blankets?: boolean;
  /** race pit stops: number made, the lap the current tyres went on, time left on the jacks (AI) */
  pitStops?: number;
  stintFrom?: number;
  pitHold?: number;
  /**
   * In its pit box: time since stopping, the tyre and wing work, the set fitted at "new wheels on", the last step
   * (null when not in a stop); `wheelsOff` (0…1) — the wheels pulled off the hubs, for the car's look.
   */
  svc?: { t: number; tyreT: number; wingT: number; tyres: TyreState; step: string } | null;
  wheelsOff?: number;
  /** far from the player (set every tick by the session) */
  far?: boolean;
  /** team (TEAMS id): the minimap marks the player's teammate */
  teamId?: string;
  /** scripted move (garage ↔ pit box): no physics, no collisions */
  scripted?: boolean;
  /** was in the pit lane on the previous tick (in-lap flag on entering) */
  wasInPit?: boolean;
  /** v58: taken away by the marshals (hidden, no physics; classified as retired) */
  cleared?: boolean;
  /** damage state (all cars; physics effects only with the "To'liq" setting) */
  damage: CarDamage;
  /** v61: disqualified (touched the Safety car) */
  dsq?: boolean;
  /** hitEvent of the last impact already turned into damage */
  lastImpactSeq?: number;
}

const CP = 50;

export function makeRaceCar(opts: { id: number; kind: RaceCar['kind']; name: string; team: string; color: string; build: CarBuild; track: BuiltTrack; s: number; d: number; compound?: Compound; setup?: CarSetup }): RaceCar {
  const base = summarize(opts.build.parts).spec;
  const spec = opts.setup ? specWithSetup(base, opts.setup, opts.track) : base;
  const car = createCarState(opts.track, opts.s, opts.d);
  const pose = { x: car.x, y: car.y, z: car.z, yaw: car.yaw };
  return {
    id: opts.id, kind: opts.kind, name: opts.name, team: opts.team, color: opts.color,
    short: opts.name.split(' ').pop()!.slice(0, 3).toUpperCase(),
    build: opts.build, spec, car, prev: { ...pose }, render: { ...pose, steer: 0 },
    input: { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false },
    mods: { ...DEFAULT_MODS },
    timer: new LapTimer(opts.track.length, opts.track.sectorS, opts.s),
    ai: null, position: opts.id + 1, finished: false, finishTime: null, bestLap: null, lastLap: null,
    gap: 0, lapsDown: 0, cpk: -1, wingEligible: false, wasInZone: false, prevS: 0, t0: 0,
    tyres: freshTyres(opts.compound ?? 'medium'),
    setup: opts.setup ?? null, fuel: 0, damage: freshDamage(),
  };
}

/** AI drivers for a race: one per team seat, skipping the player's seat; the player's teammate comes first (so a
 *  short grid always has them). */
export function aiLineup(count: number, playerTeam: string) {
  const seats: { team: (typeof TEAMS)[number]; idx: 0 | 1 }[] = [];
  const mate = TEAMS.find((t) => t.id === playerTeam);
  if (mate) seats.push({ team: mate, idx: 1 });
  for (const team of TEAMS) for (const idx of [0, 1] as const) {
    if (team.id === playerTeam) continue;
    seats.push({ team, idx });
  }
  return seats.slice(0, count);
}

export type RacePhase = 'grid' | 'lights' | 'racing' | 'done';

export class Race {
  /** car ids that got overtake mode this tick (the session shows a message for the player) */
  overtakeEvents: number[] = [];
  readonly setup: RaceSetup;
  readonly track: BuiltTrack;
  cars: RaceCar[];
  phase: RacePhase = 'grid';
  /** session time when the lights started / went out */
  lightsStart: number;
  lightsOut: number;
  litCount = 0;
  startClock = 0;        // car.time at lights out
  fastest: { id: number; time: number } | null = null;
  private firstReach: number[] = [];
  playerFinishedAt: number | null = null;
  doneAt: number | null = null;
  order: RaceCar[] = [];
  /** v58: time penalties (s) by car id — added to the finish time in the classification */
  penaltyOf: (id: number) => number = () => 0;
  /** set by multiplayer: the server dictates the lights-out moment */
  externalStart = false;

  constructor(track: BuiltTrack, setup: RaceSetup, cars: RaceCar[], now: number, seed = 1) {
    this.track = track;
    this.setup = setup;
    this.cars = cars;
    const r = mulberry(seed);
    this.lightsStart = now + 2;
    this.lightsOut = this.lightsStart + 4 + 0.5 + r() * 2;
    // grid order until the start
    this.order = cars.slice().sort((a, b) => b.timer.progress - a.timer.progress);
    this.order.forEach((rc, i) => (rc.position = i + 1));
  }

  get started() { return this.phase === 'racing' || this.phase === 'done'; }
  raceTime(car: CarState) { return this.started ? car.time - this.startClock : 0; }

  /** Lights sequence: a light every second, then a random hold before lights out. */
  updateLights(now: number, clock: number) {
    if (this.phase === 'grid' && now >= this.lightsStart) this.phase = 'lights';
    if (this.phase === 'lights') {
      this.litCount = Math.min(5, Math.max(0, Math.floor(now - this.lightsStart) + 1));
      if (now >= this.lightsOut) { this.phase = 'racing'; this.litCount = 0; this.startClock = clock; return true; }
    }
    return false;
  }

  /** Per-tick bookkeeping after physics: Wing Boost eligibility, slipstream, laps, positions, gaps. */
  update(now: number) {
    const L = this.track.length;
    const cars = this.cars;
    // slipstream + Wing Boost eligibility (gap < 1 s to the car ahead at the detection point)
    for (const rc of cars) {
      const c = rc.car;
      let slip = 0, gapAhead = Infinity;
      for (const o of cars) {
        if (o === rc) continue;
        let ds = o.car.s - c.s;
        if (ds < -L / 2) ds += L;
        if (ds > L / 2) ds -= L;
        if (ds <= 1.5 || ds > 40) continue;
        gapAhead = Math.min(gapAhead, ds / Math.max(8, c.u));
        const dd = Math.abs(o.car.d - c.d);
        if (dd < 1.8) slip = Math.max(slip, (1 - ds / 40) * (1 - dd / 1.8));
      }
      rc.mods.slipstream = this.started ? slip : 0;
      // active aero: straight mode is allowed in every zone for every car (no 1-second rule).
      // Overtake mode: within 1.0 s of the car ahead at a zone's detection point (its start) → extra hybrid
      // power (E) until the next detection point.
      const inZone = inWingZone(this.track, c.s);
      if (inZone && !rc.wasInZone) {
        rc.wingEligible = this.started && rc.timer.lap >= 2 && gapAhead < 1.0;
        rc.mods.overtake = rc.wingEligible;
        if (rc.wingEligible) this.overtakeEvents.push(rc.id);
      }
      rc.wasInZone = inZone;
      rc.mods.wingAllowed = true;
    }
    if (!this.started) return;
    const clock = cars[0]?.car.time ?? 0;
    for (const rc of cars) {
      // 50 m checkpoints for live gaps
      const k = Math.floor(rc.timer.progress / CP);
      if (k > rc.cpk && k >= 0) {
        rc.cpk = k;
        if (this.firstReach[k] === undefined) this.firstReach[k] = rc.car.time;
        rc.gap = rc.car.time - this.firstReach[k];
      }
    }
    // order: finished cars by finish time, then by race distance
    this.order = cars.slice().sort((a, b) => {
      // retired cars (damage) at the back, in the order they stopped
      if (a.damage.retired !== b.damage.retired) return a.damage.retired ? 1 : -1;
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      if (a.finished && b.finished) return (a.finishTime ?? 0) + this.penaltyOf(a.id) - (b.finishTime ?? 0) - this.penaltyOf(b.id);
      return b.timer.progress - a.timer.progress;
    });
    const leader = this.order[0];
    this.order.forEach((rc, i) => {
      rc.position = i + 1;
      rc.lapsDown = rc.finished ? 0 : Math.max(0, Math.floor((leader.timer.progress - rc.timer.progress) / L));
      if (i === 0) rc.gap = 0;
    });
    if (this.phase === 'racing' && cars.every((c) => c.finished || c.kind === 'remote' || c.damage.retired)) { this.phase = 'done'; this.doneAt = now; }
    if (this.playerFinishedAt !== null && this.phase === 'racing' && now - this.playerFinishedAt > 60) { this.phase = 'done'; this.doneAt = now; }
    void clock;
  }

  /** A lap completed by `rc` (from its timer events). Returns true when that car finished. */
  onLap(rc: RaceCar, lapTime: number, valid: boolean, now: number) {
    rc.lastLap = lapTime;
    if (valid && (rc.bestLap === null || lapTime < rc.bestLap)) rc.bestLap = lapTime;
    let fastest = false;
    if (valid && (this.fastest === null || lapTime < this.fastest.time)) { this.fastest = { id: rc.id, time: lapTime }; fastest = true; }
    const done = rc.timer.completedLaps.length >= this.setup.laps;
    // the race is over for everyone once the leader has taken the flag
    const leaderDone = this.cars.some((c) => c.finished);
    if (done || (leaderDone && !rc.finished)) {
      rc.finished = true;
      rc.finishTime = rc.timer.lapStart - this.startClock;
      if (rc.kind === 'player') this.playerFinishedAt = now;
    }
    return { finished: rc.finished, fastest };
  }

  /** Gap text for the tower and results. */
  gapText(rc: RaceCar) {
    if (rc.position === 1 || !this.started) return '';
    if (rc.lapsDown > 0) return `+${rc.lapsDown} L`;
    const leader = this.order[0];
    if (rc.finished && leader.finished && rc.finishTime !== null && leader.finishTime !== null) return '+' + (rc.finishTime + this.penaltyOf(rc.id) - leader.finishTime - this.penaltyOf(leader.id)).toFixed(3);
    return '+' + Math.max(0, rc.gap).toFixed(1);
  }
}

/** Grid slots: the player's slot from the setup, AI in the remaining slots. */
export function gridOrder(total: number, start: StartPos, seed: number) {
  const r = mulberry(seed);
  const playerSlot = start === 'pole' ? 0 : start === 'last' ? total - 1 : Math.floor(r() * total);
  return playerSlot;
}

export { teamBuild, randomPersonality };
