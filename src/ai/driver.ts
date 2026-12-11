/**
 * AI driver. Uses exactly the same car physics as the player: it only writes
 * throttle / brake / steering (and Wing Boost / Hybrid requests) into a CarInput.
 *
 *  - plan()    ~30 Hz: racecraft decisions (target speed, lane, overtakes, defence,
 *              avoidance, recovery, boosts). Far-away cars plan less often.
 *  - control() 60 Hz: pure-pursuit steering on the racing line (+ lane offset) with a
 *              speed-dependent look-ahead; pedals that follow the car's speed profile (grip-limited corners,
 *              braking points, trail braking, early throttle — see pedalsOnProfile).
 *
 * Difficulty only changes skill: the share of the profile's speed (Easy 90 %, Medium 95 %, Hard 98 %, Expert 100 %),
 * reactions and mistakes — never physics, never extra caution in corners.
 */
import type { AIFlag } from '../game/raceControl';
import { autoAeroWant } from '../physics/activeAero';
import { Pedal, type BuiltTrack } from '../tracks/buildTrack';
import { trainedGenomeFor } from './trainedGenome';
import type { AppliedGenome } from './genome';
import type { CarSpec } from '../data/carSpec';
import { aeroDrag as aeroDragForce, gripAccel } from '../physics/model';
import { maxSteerAt, resetToTrack, ERS_OFF, type CarInput, type CarState } from '../physics/carPhysics';
import { getProfile, nextBrake, AI_GRIP, type AIProfile } from './profile';
import { mulberry } from '../tracks/generator';
import { inPitLane, dsAlong, PIT_LIMIT, type PitBox } from '../game/pit';
import { perceive, corridorClearance, sideLimit, predictD, lastWorst, SEE_AHEAD, type Seen } from './racecraft';

/** A planned pit stop: drive in, stop in the team's box (the session changes the tyres), drive out. */
export interface AIPitStop { box: PitBox; phase: 'in' | 'stop' | 'out' }

export type Difficulty = 'easy' | 'medium' | 'hard' | 'expert';
export const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard', 'expert'];

/** `emReact`: reaction time to an emergency (a car ahead in our path with time-to-collision < 1 s) */
export const DIFFICULTY: Record<Difficulty, { pace: number; reaction: number; mistakes: number; noise: number; emReact: number }> = {
  easy: { pace: 0.90, reaction: 0.45, mistakes: 0.16, noise: 0.03, emReact: 0.5 },
  medium: { pace: 0.95, reaction: 0.28, mistakes: 0.05, noise: 0.015, emReact: 0.35 },
  hard: { pace: 0.98, reaction: 0.16, mistakes: 0.012, noise: 0.007, emReact: 0.25 },
  expert: { pace: 1.0, reaction: 0.08, mistakes: 0, noise: 0, emReact: 0.15 },
};

const AB = (k: string) => typeof process !== 'undefined' && !!(process as { env?: Record<string, string> }).env?.[k];
const DEBUG_RC = typeof process !== 'undefined' && !!(process as { env?: Record<string, string> }).env?.RC_DEBUG;
let dbgN = 0;
const dbg = (m: string) => { if (dbgN++ < +((process as { env?: Record<string, string> }).env?.RC_DEBUG_N ?? 300)) console.log('  [rc]', m); };

/** Racecraft events (counted for tests / the race report). */
export interface RacecraftStats { attempts: number; passes: number; aborts: number; emergencies: number; escapes: number; fullBrakes: number; defends: number }

/** An overtake in progress: towing behind the target, pulling out beside it, alongside (braking later on the inside). */
interface OvertakePlan { id: number; phase: 'tow' | 'pull' | 'side'; side: number; d: number; since: number; inside: boolean; notFaster: number; best?: number; bestAt?: number; bpI?: number }

export interface Personality {
  brake: number;        // −1 brakes early … +1 brakes late
  consistency: number;  // 0..1
  aggression: number;   // 0..1
}

const LEVEL_NERVE: Record<Difficulty, number> = { easy: 0.7, medium: 0.9, hard: 1.05, expert: 1.2 };

export function randomPersonality(seed: number): Personality {
  const r = mulberry(seed);
  return { brake: r() * 2 - 1, consistency: 0.4 + r() * 0.6, aggression: r() };
}

/** What the AI can see of another car. */
export interface OtherCar { id: number; car: CarState; progress: number }

export interface AIContext {
  others: OtherCar[];   // every other car (incl. the player)
  time: number;
  started: boolean;     // lights out
  far: boolean;         // far from the camera → simplified racecraft
}

type Mode = 'race' | 'overtake' | 'defend' | 'recover' | 'pit';

const wrapAngle = (a: number) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

export class AIDriver {
  readonly id: number;
  readonly car: CarState;
  readonly spec: CarSpec;
  readonly track: BuiltTrack;
  profile: AIProfile;
  readonly diff: Difficulty;
  readonly pers: Personality;
  /** global aggression slider 0..1 (race setup) */
  readonly aggr: number;
  /** pace multiplier that makes an Expert hit the track's Expert lap target */
  calib: number;
  /** √ of the worst tyre's grip (worn / cold tyres): the AI drives a little slower on them */
  tyreGrip = 1;
  /** v62: phase of the tyre-warming weave behind the Safety car */
  weavePh = 0;
  /** v56: tyre condition against fresh, hot tyres of the same compound (√, 1 = full grip; cold / worn / flat-spotted < 1) */
  gripRel = 1;
  /** v59: the best √grip this set has had (reset in the pit lane) */
  private gripPeak = 0;
  private rng: () => number;

  // plan outputs
  mode: Mode = 'race';
  vTarget = 0;
  /** racing: follow the speed profile × this (pace, wobble, mistakes); 0 = use vTarget with a plain PID */
  paceK = 0;
  laneD: number | null = null;      // absolute lateral position wanted (null = racing line)
  private laneAbs: number | null = null;   // where the car's lane is now across the track (moving towards laneD)
  private wantWing = false;
  hybrid = false;
  /** single fast laps (qualifying / time trial ghost): QUALY energy mode */
  qualifying = false;
  /** out-lap / in-lap (after or before a pit stop): ERS OFF, harvesting only */
  outLap = false;
  /** out of the race (damage): stops by the side of the track */
  retired = false;
  /** v58 race control (yellow / VSC / Safety car): pace cap, no overtaking, the car to queue behind, a lane */
  flag: AIFlag | null = null;
  /** pit stop in progress (set by the session's strategy) */
  pit: AIPitStop | null = null;
  /** keep the car's energy mode as it is (lap tests) */
  fixedEnergyMode = false;
  // internal state
  private extra = 0;                 // current lateral offset from the racing line (smoothed)
  private steerCmd = 0;
  private integ = 0;
  private trafficLimit = Infinity;   // speed cap from the car ahead (reaction-filtered)
  private modeTime = 0;
  /** the car being overtaken (−1 none) */
  passId = -1;
  private defendedBp = -1;
  private mistake: { kind: 'early' | 'wide' | 'throttle'; until: number; side: number } | null = null;
  /** driving aids: the same physics as the player, weaker drivers get less traction control (they can spin) */
  readonly assists: { steering: boolean; braking: boolean; traction: number; autoGear: boolean };
  private decidedBp = -1;
  private stuck = 0;
  private yieldUntil = 0;
  private noisePhase: number;
  /** cars alongside (refreshed by plan, used every control tick for side clearance) */
  private near: CarState[] = [];
  private laneBuf = new Float32Array(200);
  /** this car's lateral grip (m/s²) per 1 m/s, as the speed profile assumes it */
  private latG = new Float32Array(101);
  /** learned per track sample: where this driver slid or ran out of steering lock it goes a little slower next time */
  private caution: Float32Array;
  /** what was learned this lap (used from the next lap on) */
  private cautionNext: Float32Array;
  private lastIdx = 0;
  /** deceleration of the car we follow (m/s²) */
  private leadDecel = 0;
  /** time of the first racing plan (no overtaking moves in the first seconds of a race) */
  startTime: number | undefined;
  /** the car in trouble ahead and the side we pass it on */
  private hzId = -1;
  private hzSide = 0;
  /**
   * The start: from lights out each car runs straight on in its own grid lane (`lane`) until `hold` metres, then
   * merges towards the racing line at most 1 m per 50 m and only into free space; after `free` metres (turn 1
   * behind it) the normal racecraft takes over. null once over (or a car that never started from the grid).
   */
  private start: { s0: number; lane: number; d: number; hold: number; free: number; d0run?: number } | null | undefined;
  // ---------- racecraft layer ----------
  /** the cars around (150 m ahead, 30 m behind), refreshed by plan() */
  readonly seen: Seen[] = [];
  private ot: OvertakePlan | null = null;
  /** no new overtake attempt before this time (after an abort) */
  private otRetry = 0;
  /** an emergency: noticed at `since`, acted on after the reaction time */
  private em: { since: number; acting: boolean; quiet: number } | null = null;
  /** emergency evasive move in progress (fast lane change in control()) */
  emergency = false;
  /** after an emergency or being passed: back to the racing line gently until this time */
  private gentleUntil = 0;
  /** 1 while returning gently (set by plan from gentleUntil) */
  private gentleT = 0;
  /** metres of later braking (overtaking on the inside) */
  private lateBrake = 0;
  /** v59: until when we leave the corner to a car alongside on the inside */
  private giveCornerUntil = -1;
  private skill = 1;
  private pinnedT = 0;
  private backOff: { until: number; s0: number } | null = null;
  private formW = 0.03;
  /** how much slower each car around is than our own pace at its position (m/s, smoothed over ~1.5 s; > 0 = it holds us up) */
  private paceGap = new Map<number, number>();
  /** share of the last ~4 s spent held up by the car ahead (its follow cap below our own pace), 0..1 */
  heldUp = 0;
  /** for each braking point (by index in profile.brakePoints): the run from it to the next one (m) */
  private runAfter: number[] = [];
  readonly stats: RacecraftStats = { attempts: 0, passes: 0, aborts: 0, emergencies: 0, escapes: 0, fullBrakes: 0, defends: 0 };

  /** the racing line's lateral offsets this driver follows (the track's, or a trained genome's) */
  private line: ArrayLike<number>;
  /** Straight-mode use per sample (trained genome; null = everywhere as usual) */
  private wingMask: Uint8Array | null;

  constructor(opts: { id: number; car: CarState; spec: CarSpec; track: BuiltTrack; difficulty: Difficulty; personality: Personality; aggression: number; calib?: number; seed?: number; genome?: AppliedGenome | null }) {
    this.id = opts.id;
    this.car = opts.car;
    this.spec = opts.spec;
    this.track = opts.track;
    // the trained genome of this track (AI mashg'ulot), if one is saved: its own speed profile, line and Straight-mode
    // use on top of the usual ones (`genome: null` = none; without a saved result nothing changes)
    const base = getProfile(opts.track, opts.spec);
    const g = opts.genome === undefined ? trainedGenomeFor(opts.track, base) : opts.genome;
    this.profile = g?.profile ?? base;
    this.line = g?.line ?? opts.track.racing.offset;
    if (g) this.safe = { base, g, w: 1, speed: Float32Array.from(g.profile.speed), line: Float64Array.from(g.line) };
    this.wingMask = g?.wing ?? null;
    this.diff = opts.difficulty;
    this.pers = opts.personality;
    this.aggr = opts.aggression;
    this.calib = opts.calib ?? 1;
    this.rng = mulberry(opts.seed ?? opts.id * 977 + 3);
    { const r2 = mulberry((opts.seed ?? opts.id * 977 + 3) * 31 + 7); this.skill = 1 + (r2() - 0.5) * 0.010; this.formW = (2 * Math.PI) / (150 + r2() * 200); }
    this.noisePhase = this.rng() * 100;
    this.caution = new Float32Array(opts.track.n).fill(1);
    this.cautionNext = new Float32Array(opts.track.n).fill(1);
    for (let k = 0; k <= 100; k++) this.latG[k] = gripAccel(this.spec, k, AI_GRIP * (opts.track.data.surfaceGrip ?? 1));
    this.assists = { steering: true, braking: true, traction: this.diff === 'expert' || this.diff === 'hard' ? 2 : 1, autoGear: true };
    const bps = this.profile.brakePoints, L = opts.track.length;
    this.runAfter = bps.map((b, k) => { const nx = bps[(k + 1) % bps.length]; let d = nx.s - b.s; if (d <= 0) d += L; return d; });
  }

  private get pace() {
    const d = DIFFICULTY[this.diff];
    // personal spread: consistent drivers lose less to noise; ±0.6 % talent spread
    const talent = (this.pers.consistency - 0.7) * 0.012;
    return d.pace * this.calib * (1 + talent) * this.tyreGrip;
  }

  private signedDist(other: CarState) {
    const L = this.track.length;
    let ds = other.s - this.car.s;
    if (ds > L / 2) ds -= L;
    if (ds < -L / 2) ds += L;
    return ds;
  }

  /** Sum of upcoming curvature (sign = direction of the next corner, + left). */
  private nextCornerSide(fromI: number, metres = 220) {
    const t = this.track, n = t.n;
    let s = 0;
    for (let k = 0; k < metres / t.spacing; k++) s += t.racing.curv[(fromI + k) % n];
    return s >= 0 ? 1 : -1;
  }

  /** 30 Hz decision step. dt = time since the last plan. */
  /**
   * v56 safety layer of a trained genome: its speeds and line are blended back towards the standard AI profile when
   * the car cannot use them — cold or worn tyres (low grip), the first 30 s of a race (cars all around), in and just
   * after the pit lane (out-lap). Weight 1 = the genome as trained (hot tyres, clear track).
   */
  private safe: { base: AIProfile; g: AppliedGenome; w: number; speed: Float32Array; line: Float64Array } | null = null;
  /** time the car last left the pit lane (s, car time) */
  private pitExitT = -1e9;
  /** genome weight now (tests / HUD) */
  get genomeWeight() { return this.safe ? this.safe.w : 0; }
  private safeT = -1;
  private updateSafety(ctx: AIContext) {
    const sf = this.safe;
    if (!sf) return;
    // (in the pit lane only: the approach to the entry keeps the line it is on — a sudden switch there at speed
    // threw a car into the entry wall)
    const inLane = inPitLane(this.track, this.car);
    if (inLane) this.pitExitT = ctx.time;
    const sinceStart = ctx.time - (this.startTime ?? ctx.time);
    // v59: relative to this set's own best grip on this track (it was absolute: on a cold track — Chimgan — the tyres
    // never reached √grip 0.985 and the trained genome was off ~80 % of the race, the AI drove its old line); a set
    // that has lost ~6–8 % of its grip (worn / overheated) still goes back to the safe profile
    if (inLane) this.gripPeak = 0;
    this.gripPeak = Math.max(this.gripPeak, this.gripRel);
    let w = Math.max(0, Math.min(1, (this.gripRel / Math.max(0.5, this.gripPeak) - 0.92) / 0.04));
    if (sinceStart < 30 && ctx.others.length > 2) w *= Math.max(0, (sinceStart - 15) / 15);
    w *= Math.max(0, Math.min(1, (ctx.time - this.pitExitT - 20) / 20));          // out-lap: back over 20–40 s
    if (inLane) w = 0;
    // smooth: at most 0.5 per second (the line moves a few cm per step, never a jump), in steps of 0.05
    const dt = this.safeT < 0 ? 0 : Math.max(0, ctx.time - this.safeT);
    this.safeT = ctx.time;
    w = sf.w + Math.max(-0.5 * dt, Math.min(0.5 * dt, w - sf.w));
    if (dt === 0) w = Math.min(w, sf.w);
    w = Math.round(w * 20) / 20;
    if (w === sf.w) return;
    sf.w = w;
    const B = sf.base.speed, G = sf.g.profile.speed, O = this.track.racing.offset, GL = sf.g.line;
    for (let k = 0; k < B.length; k++) { sf.speed[k] = B[k] + (G[k] - B[k]) * w; sf.line[k] = O[k] + (GL[k] - O[k]) * w; }
    const src = w >= 0.5 ? sf.g.profile : sf.base;
    this.profile = { ...src, speed: sf.speed, brakePoints: src.brakePoints };
    this.line = sf.line;
    this.wingMask = w >= 0.5 ? sf.g.wing ?? null : null;
  }

  plan(ctx: AIContext, dt: number) {
    const t = this.track, c = this.car, n = t.n;
    const i = c.trackIdx;
    const v = c.u;
    const D = DIFFICULTY[this.diff];
    this.modeTime += dt;
    if (!ctx.started) { this.vTarget = 0; this.laneD = null; this.paceK = 0; return; }
    // v58: a retired car stays where it stopped (no recovery / rejoin teleport) until the marshals take it
    if (this.retired) { this.vTarget = 0; this.paceK = 0; this.stuck = 0; return; }
    this.updateSafety(ctx);
    if (this.pit && this.planPit(ctx)) return;

    // ---------- racecraft ----------
    let lane: number | null = null;
    let traffic = Infinity;
    let leadDecel = 0;
    // (v59: the level sets the nerve too — Expert the bravest, Easy the most careful)
    const aggression = Math.min(1, (this.aggr * 0.6 + this.pers.aggression * 0.4) * LEVEL_NERVE[this.diff]);
    let ahead: OtherCar | null = null, aheadDs = Infinity;
    let behind: OtherCar | null = null, behindDs = -Infinity;
    // the car actually in our path (current position or where we are heading)
    let block: OtherCar | null = null, blockDs = Infinity;
    // (no arrays or closures per plan: this runs ~20× a second for every AI car)
    const pathD0 = c.d, pathD1 = this.laneD ?? this.line[i] + this.extra;
    const look = Math.max(30, v * 1.4);
    this.near.length = 0;
    for (const o of ctx.others) {
      const ds = this.signedDist(o.car);
      if (ds > 0 && ds < aheadDs && ds < 60) { ahead = o; aheadDs = ds; }
      if (ds < 0 && ds > behindDs && ds > -40) { behind = o; behindDs = ds; }
      // in our path: compare with where our line will be at its position (lines cross the track in corners)
      const lineThere = this.line[o.car.trackIdx] + this.extra;
      const ourThere = this.laneD ?? lineThere;
      // where our heading takes us by then (lateral drift across the track)
      const he0 = wrapAngle(c.yaw - Math.atan2(t.tx[i], t.tz[i]));
      const drift = c.d + Math.sin(he0) * ds;
      const od = o.car.d;
      if (ds > 0 && ds < look && ds < blockDs && (Math.abs(od - ourThere) < 2.5 || Math.abs(od - lineThere) < 2.5 || Math.abs(od - drift) < 2.5 || Math.abs(od - pathD0) < 2.5 || Math.abs(od - pathD1) < 2.5)) { block = o; blockDs = ds; }
      if (Math.abs(ds) < 7) this.near.push(o.car);
      // keep a side gap (≥ 1 m between the cars) to cars alongside
      const sideGap = this.spec.width + 1.0;
      // (a car close behind on our side in a braking zone / corner — its nose at our rear wheel: it has a claim to
      // that side, we leave it a car's width + 1 m, as a car fully alongside)
      const claim = ds < 0 && ds > -(this.spec.length + 3) && this.profile.zone[i] !== 0 && Math.abs(c.d - o.car.d) > this.spec.width + 0.3;
      if (Math.abs(ds) < 6.5 || claim) {
        const dd = c.d - o.car.d;
        if (Math.abs(dd) < sideGap) {
          const side = Math.sign(dd || (c.d > 0 ? 1 : -1));
          const want = o.car.d + side * sideGap;
          const lim = this.laneMax(i, side);
          lane = side > 0 ? Math.min(lim, want) : Math.max(-lim, want);
          // no room on that side: in a corner, a car that is mostly behind (or on the outside) backs out; on a
          // straight nobody brakes just because a car is alongside
          const outside = Math.sign(t.racing.curv[i]) === -side && Math.abs(t.racing.curv[i]) > 0.002;
          if (Math.abs(want) > lim && (ds > 1.5 || (outside && ds > -2)) && this.profile.zone[i] !== 0) traffic = Math.min(traffic, o.car.u - 1.5);
        }
      }
    }
    const sinceStartRc = ctx.time - (this.startTime ?? ctx.time);
    // follow / avoid the car in our path: speed we can still brake from to keep the gap
    if (block && block.car.u < 6 && blockDs < 25) {
      // a stopped / crashed car: go around it slowly on the wider side
      const lim = t.hw[i] - 1.1;
      const left = lim - block.car.d, right = block.car.d + lim;
      const side = left > right ? 1 : -1;
      const d = block.car.d + side * 2.7;
      if (Math.abs(d) <= lim + 0.3) { lane = Math.max(-lim, Math.min(lim, d)); const gapD = Math.abs(c.d - block.car.d); traffic = Math.min(traffic, gapD > 2.3 ? 14 : blockDs > 9 ? 4 : gapD > 1.4 ? 2.5 : 0.5); }
      else traffic = Math.min(traffic, 2);
    } else if (block) {
      // only as slow as the difference in braking distance needs: the car ahead follows the same braking points,
      // so a short gap (reaction + a car length) is enough; ~2.2 g assumed (the cars brake at up to 4–5 g)
      // centre to centre: a car length + a margin + reaction distance
      // (towing behind it on a straight for an overtake: closer, in its slipstream)
      // (attacking it: right on its gearbox, through the corners too — closer for better drivers)
      const towing = this.ot?.id === block.id && this.ot.phase === 'tow' && sinceStartRc > 25;
      // (attacking, through a corner that leads onto a long straight: drop back a little instead of being held up
      // behind it — the better exit is the run for a move on the straight)
      const nbr = nextBrake(t, this.profile, i);
      const bpk = nbr.bp ? this.profile.brakePoints.indexOf(nbr.bp) : -1;
      const runNext = bpk >= 0 ? this.runAfter[bpk] - 150 : 0;
      const forRun = towing && this.profile.zone[i] !== 0 && nbr.dist < 120 && runNext > 380;
      // (on a straight in its slipstream: ~2 m nose to gearbox at speed, the braking points are shared; in corners a
      // little more)
      // (v59: closer, like racing drivers — the old 0.08–0.1 s of headway on top kept the train ~15 m apart at the braking
      // points, too far for any move; the emergency logic still watches the time to collision)
      const gapWanted = forRun ? this.spec.length + 6 + v * 0.16 : towing ? this.spec.length + (this.profile.zone[i] === 0 ? 1.0 + v * (0.03 + D.reaction * 0.05) : 1.2 + v * (0.045 + D.reaction * 0.06)) : this.spec.length + 1.5 + v * (0.08 + D.reaction * 0.1) + (ctx.time - (this.startTime ?? ctx.time) < 30 ? 3 + v * 0.1 : 0);
      const room = blockDs - gapWanted;
      const vb = Math.max(0, block.car.u);
      // a car braking on its normal braking curve for the corner keeps braking like we will (same profile): assume
      // up to its profile speed there (a little optimism, more when attacking it); an abnormal stop / spin is the
      // emergency logic's job (time-to-collision with both decelerations)
      // (its own pace can be lower than ours: it brakes earlier — assume up to 5 % slower)
      const vProf = this.profile.speed[block.car.trackIdx] * this.pace * 0.95;
      // (only while it is near its own profile — a car in trouble gets no optimism at all)
      const normal = vb > vProf * 0.8;
      const vbEff = normal ? Math.max(vb, Math.min(vProf, vb + (towing && this.profile.zone[i] === 0 ? 4 : 2))) : vb;
      const cap = room > 0 ? Math.sqrt(vbEff * vbEff + 2 * 22 * room) : vb + room * 0.9;
      traffic = Math.min(traffic, cap);
      // its deceleration (the pedals match it while we are at the follow speed)
      leadDecel = Math.max(0, -block.car.ax);
    }

    // ---------- recovery ----------
    const heading = Math.atan2(t.tx[i], t.tz[i]);
    const he = wrapAngle(c.yaw - heading);
    if (this.mode !== 'recover' && (Math.abs(he) > 1.15 || c.beached || (c.offTrack && v < 22))) this.enter('recover');
    // stuck: not moving although nothing holds us up (queueing behind a car at the start is not being stuck)
    if (Math.abs(v) < 3 && !(traffic < 4)) this.stuck += dt; else this.stuck = 0;
    if (this.mode !== 'recover' && this.stuck > 3) this.enter('recover');
    if (this.mode === 'recover') {
      if (c.beached || Math.abs(he) > 2.0 || this.stuck > 2.5) {
        if (this.modeTime > 1.6 || c.beached) this.rejoin(ctx);
      }
      // let traffic pass before rejoining the racing line
      const danger = ctx.others.some((o) => { const ds = this.signedDist(o.car); return ds < 0 && ds > -70 && o.car.u > v + 6; });
      const yielding = ctx.time < this.yieldUntil || danger;
      this.vTarget = Math.min(traffic, yielding ? Math.min(6, this.profile.speed[i] * 0.3) : Math.min(this.profile.speed[i] * 0.65, 30));
      // stay on the side of the track until it is safe
      this.laneD = yielding ? Math.sign(c.d || 1) * Math.max(0, t.hw[i] - 1.6) : null;
      if (!c.offTrack && Math.abs(he) < 0.25 && v > 14 && !yielding) this.enter('race');
      else if (this.modeTime > 9) this.enter('race');
      this.wantWing = false; this.hybrid = false; this.paceK = 0;
      return;
    }

    // ---------- pace: the speed profile (grip-limited corners, braking points) × skill ----------
    const wobble = D.noise * (1 - this.pers.consistency * 0.6) * Math.sin(ctx.time * 0.37 + this.noisePhase);
    let paceK = this.pace * (1 + wobble);
    // v59: in a race each driver has a little more or less pace (±0.8 %, fixed) and a form that drifts over a few
    // laps (±0.6 %, tyres / feel) — identical robots formed trains nobody could break; single-car runs (training,
    // calibration) are unchanged
    if (ctx.others.length > 2 && !AB('NOSKILL')) paceK *= this.skill * (1 + 0.004 * Math.sin(ctx.time * this.formW + this.noisePhase * 1.7));
    // the first corners after the start: the whole pack is together — a little margin until it has spread out
    this.startTime ??= ctx.time;
    const sinceStart = ctx.time - this.startTime;
    if (sinceStart < 30 && ctx.others.length > 2) paceK *= 0.93 + 0.07 * Math.max(0, (sinceStart - 20) / 10);
    // speed wanted a moment ahead (used for racecraft decisions; the pedals follow the whole profile in control())
    const kv = (i + Math.round((Math.max(v, 0) * 0.15 + 4) / t.spacing)) % n;

    // ---------- mistakes (easier drivers) ----------
    const nb = nextBrake(t, this.profile, i);
    if (nb.bp && nb.dist < Math.max(30, v * 0.7) && this.decidedBp !== nb.bp.i) {
      this.decidedBp = nb.bp.i;
      const chance = D.mistakes * (1.2 - this.pers.consistency * 0.6);
      const clear = !ctx.others.some((o) => Math.abs(this.signedDist(o.car)) < 25);
      if (clear && this.rng() < chance) {
        const side = this.nextCornerSide(nb.bp.i);
        // easier drivers sometimes floor it too early out of a slow corner (with medium TC that can spin them)
        const r = this.rng();
        const kind = r < 0.4 ? 'early' : r < 0.8 || this.diff === 'hard' ? 'wide' : 'throttle';
        this.mistake = { kind, until: ctx.time + (kind === 'throttle' ? 4.5 : 2.6), side };
      }
    }
    let extraWanted = 0;
    if (this.mistake) {
      if (ctx.time > this.mistake.until) this.mistake = null;
      else if (this.mistake.kind === 'early') paceK *= 0.9;
      else { paceK *= 0.96; extraWanted = -this.mistake.side * 1.8; } // runs wide to the outside
    }

    // v58: yellow flag / VSC / Safety car
    const fl = this.flag;
    if (fl && fl.capK < 1) paceK *= fl.capK;
    // v59: race control's gear cap as a speed limit (the AI brakes down to it, as a driver would)
    if (fl?.vMax) traffic = Math.min(traffic, fl.vMax);
    let target = this.profile.speed[kv] * paceK;
    // ---------- racecraft: perception, overtaking, defending, emergencies ----------
    const W = this.spec.width, len = this.spec.length;
    const seen = perceive(t, c, ctx.others, len, W, this.seen);
    const now = ctx.time;
    // are we faster? our profile speed (× our pace) at each car's position against its actual speed, smoothed: a
    // car braking earlier for a corner is not slower — one that is below our pace over a second or two is
    const kg = Math.min(1, dt / 1.5);
    this.heldUp += ((this.trafficLimit < target - 0.3 ? 1 : 0) - this.heldUp) * Math.min(1, dt / 4);
    for (const o of seen) {
      if (o.ds < 0 || o.ds > 120) { this.paceGap.delete(o.id); continue; }
      const g = this.profile.speed[o.car.trackIdx] * paceK - o.vs;
      const prev = this.paceGap.get(o.id);
      this.paceGap.set(o.id, prev === undefined ? g : prev + (g - prev) * kg);
    }
    this.lateBrake = 0;
    let emergencyLane: number | null = null;
    // --- emergency: a car ahead in our path with time-to-collision < 1 s (a spin, a sudden stop, a crash) ---
    // (only a SUDDEN situation: a car on its normal braking curve for a corner is no emergency — we brake there
    // too. Abnormal: far below its speed profile (spun, stopped, off), braking much harder than the profile asks,
    // or moving across into our path)
    let threat: Seen | null = null;
    for (const o of seen) {
      if (o.ds <= 0 || o.ttc >= 1.0) continue;
      const q = o.car.trackIdx;
      const prof = this.profile.speed[q] * this.pace;
      const profDecel = Math.max(0, (prof * prof - (this.profile.speed[(q + 3) % n] * this.pace) ** 2) / (6 * t.spacing));
      const abnormal = o.vs < prof * 0.75 || -(o.car.ax ?? 0) > profDecel + 14 || (Math.abs(o.vdOff) > 3 && Math.sign(c.d - o.d) === Math.sign(o.vdOff));
      if (abnormal && (!threat || o.ttc < threat.ttc)) threat = o;
    }
    if (threat) {
      if (!this.em) { this.em = { since: now, acting: false, quiet: 0 }; this.stats.emergencies++; }
      this.em.quiet = 0;
    } else if (this.em) {
      this.em.quiet += dt;
      if (this.em.quiet > 0.5) { this.em = null; if (this.emergency) this.gentleUntil = now + 2.5; this.emergency = false; }
    }
    if (this.em && threat && now - this.em.since >= D.emReact) {
      // reacting (after the driver's reaction time): the free corridor that keeps the most room, a fast lane change
      // into it and as much braking as it still needs; no corridor → full braking
      // (an escape may use the run-off next to the asphalt — up to 3 m beyond the edge, never near a wall)
      const escLim = (side: number) => { let m = Infinity; for (let j = 0; j <= 40 / t.spacing; j += 2) { const q = (i + j) % n; m = Math.min(m, Math.min(t.hw[q] + 3, (side > 0 ? t.wallL[q] : t.wallR[q]) - 1.6) - W / 2); } return Math.max(0, m); };
      const limL = escLim(1), limR = escLim(-1);
      let best: number | null = null, bestScore = -Infinity, bestClear = -Infinity;
      for (let d = -limR; d <= limL + 1e-6; d += 0.5) {
        const clear = corridorClearance(t, seen, c.d, d, 6, Math.max(0, v), len, W, 1.5);
        const score = Math.min(clear, 2.5) - Math.abs(d - c.d) * 0.08;
        if (clear > 0.35 && score > bestScore) { bestScore = score; best = d; bestClear = clear; }
      }
      if (!this.em.acting) { this.em.acting = true; if (best !== null) this.stats.escapes++; else this.stats.fullBrakes++; if (DEBUG_RC) dbg(`${now.toFixed(1)} #${this.id} EMERGENCY ttc ${threat.ttc.toFixed(2)} ds ${threat.ds.toFixed(1)} cl ${threat.closing.toFixed(1)} their v ${threat.vs.toFixed(1)} ax ${(threat.car.ax ?? 0).toFixed(1)} → ${best !== null ? 'escape d ' + best.toFixed(1) + ' (now ' + c.d.toFixed(1) + ')' : 'full brake'} after ${(now - this.em.since).toFixed(2)} s`); }
      if (best !== null && Math.abs(best - c.d) > 0.3) {
        emergencyLane = best;
        this.emergency = true;
        // into the gap: shed only the speed the room asks for
        traffic = Math.min(traffic, Math.max(threat.vs, 0) + (bestClear > 1.2 ? 9 : 4));
      } else {
        traffic = Math.min(traffic, Math.max(0, threat.vs - 3));
        leadDecel = Math.max(leadDecel, 45);
      }
      if (this.ot) this.abortOvertake(now, 4, `emergency ttc ${threat.ttc.toFixed(2)} ds ${threat.ds.toFixed(1)} closing ${threat.closing.toFixed(1)}`);
    }

    // --- a car in trouble ahead (spun, stopped, sideways — what a yellow flag warns of): seen up to 150 m ahead,
    // slow down early and take the side of the track away from it ---
    let hazard: Seen | null = null;
    if (this.hzId === -1) this.hzSide = 0;
    for (const o of seen) {
      if (o.ds <= 2 || o.ds > SEE_AHEAD) continue;
      // (the start: every car ahead is still slow — the start logic handles the getaway)
      if (this.start) break;
      const q = o.car.trackIdx;
      const trouble = o.vs < this.profile.speed[q] * this.pace * 0.6 || o.spinning || o.halfW > W / 2 + 0.7;
      if (trouble && (!hazard || o.ds < hazard.ds)) hazard = o;
    }
    let hazardLane: number | null = null;
    if (!hazard || hazard.id !== this.hzId) this.hzSide = 0;
    this.hzId = hazard ? hazard.id : -1;
    if (hazard && emergencyLane === null) {
      const limL = sideLimit(t, i, 1, 40, W), limR = sideLimit(t, i, -1, 40, W);
      // the side with the most room past it (its predicted position when we get there), clear of other cars
      const tReach = hazard.ds / Math.max(10, v);
      const dH = predictD(t, hazard, Math.min(3, tReach));
      let best: number | null = null, bestRoom = -Infinity;
      for (let d = -limR; d <= limL + 1e-6; d += 0.5) {
        const room = Math.min(Math.abs(d - dH), Math.abs(d - hazard.d)) - W / 2 - hazard.halfW;
        if (room < 0.8) continue;
        // (v58: standing right behind a stopped car the corridor test (made for moving past at speed) finds no way
        // round it — the car stayed there for good; at a crawl the room beside it is enough)
        const crawl = v < 4 && hazard.vs < 1.5 && hazard.ds < 30;
        const clear = crawl ? 1 : corridorClearance(t, seen, c.d, d, 2.2, Math.max(0, v), len, W, 2.0, hazard.id);
        if (clear < 0.5) continue;
        // (keeping to the side already chosen: no switching across the track while it is ahead)
        const score = room - Math.abs(d - c.d) * 0.15 + (this.hzSide !== 0 && Math.sign(d - hazard.d) === this.hzSide ? 1.5 : 0);
        if (score > bestRoom) { bestRoom = score; best = d; }
      }
      const inPath = Math.abs(hazard.d - c.d) < W / 2 + hazard.halfW + 1.2 || Math.abs(dH - c.d) < W / 2 + hazard.halfW + 1.2;
      if (best !== null && (inPath || hazard.ds < 60)) hazardLane = best;
      this.hzSide = best !== null ? Math.sign(best - hazard.d) : 0;
      // speed to pass it: past it with room — up to its speed + 14 m/s at it; no room — able to stop 12 m short
      const vPass = best !== null ? Math.max(0, hazard.vs) + (v < 4 && hazard.ds < 30 ? 5 : 14) : Math.max(0, hazard.vs);
      const margin = best !== null ? 6 : 12;
      if (inPath || best === null || hazard.ds < 50) traffic = Math.min(traffic, Math.sqrt(vPass * vPass + 2 * 24 * Math.max(0, hazard.ds - margin)));
      // (v58: crawling round a car that stands still: the car itself no longer holds us at zero — at walking pace
      // past it on the free side)
      if (best !== null && v < 4 && hazard.vs < 1.5 && hazard.ds < 30) {
        // (v59: right on its gearbox — a creep while the wheels turn away, not a push into it)
        const tight = Math.abs(c.d - hazard.car.d) < W * 0.95 && hazard.ds < len + 4;
        traffic = Math.max(traffic, tight ? 1.3 : 4);
        if (tight && hazard.ds < len + 1.2 && Math.abs(v) < 0.4) { this.pinnedT += dt; if (this.pinnedT > 1.5 && !this.backOff) { this.backOff = { until: c.time + 2.5, s0: c.s }; this.pinnedT = 0; } } else this.pinnedT = 0;
      }
      if (this.ot) this.abortOvertake(now, 3, `hazard ahead ${hazard.vs < this.profile.speed[hazard.car.trackIdx] * this.pace * 0.6 ? 'slow' : ''}${hazard.spinning ? 'spin' : ''}${hazard.halfW > W / 2 + 0.7 ? 'wide' : ''} vs ${hazard.vs.toFixed(0)} prof ${this.profile.speed[hazard.car.trackIdx].toFixed(0)} hw ${hazard.halfW.toFixed(2)} ds ${hazard.ds.toFixed(0)} s ${hazard.car.s.toFixed(0)}`);
    }

    // --- overtaking: tow → pull out beside the target → alongside (later braking on the inside) → back to the line ---
    const nbI = nb.bp ? nb.bp.i : -1;
    if (fl?.noOvertake && this.ot) this.abortOvertake(now, 2, 'race control');
    if (!emergencyLane && !hazard && this.start === null && !fl?.noOvertake) {
      const ot = this.ot;
      if (ot) {
        const tgt = seen.find((o) => o.id === ot.id);
        const ds = tgt ? tgt.ds : -999;
        // faster: held up behind it, or our pace at its position is clearly above its speed
        const faster = tgt ? this.heldUp > 0.15 || (this.paceGap.get(tgt.id) ?? 0) > 0.8 || ot.phase !== 'tow' && tgt.closing > -0.5 : false;
        ot.notFaster = faster ? 0 : ot.notFaster + dt;
        if (!tgt || ds > 110) this.abortOvertake(now, 1.5, `gone ${ds.toFixed(0)}`);
        else if (ds < -(len + 2)) {
          // past it: back to the racing line once that move is clear of it
          if (corridorClearance(t, seen, c.d, this.line[i], 2, Math.max(0, v), len, W, 1.5) > 0.6 || ds < -(len + 12)) {
            this.stats.passes++; if (DEBUG_RC) dbg(`${now.toFixed(1)} #${this.id} PASSED`); this.ot = null; this.enter('race'); this.gentleUntil = now + 1.5;
          } else lane = ot.d;
        } else if (ot.notFaster > 4 + 4 * aggression || (ot.phase !== 'tow' && now - ot.since > 14)) this.abortOvertake(now, 3, `notFaster ${ot.notFaster.toFixed(1)} t ${(now - ot.since).toFixed(1)} held ${this.heldUp.toFixed(2)} gap ${(this.paceGap.get(ot.id) ?? 0).toFixed(2)} ds ${ds.toFixed(1)} cl ${tgt!.closing.toFixed(1)} cap ${this.trafficLimit.toFixed(1)} tgt ${target.toFixed(1)} v ${v.toFixed(1)} zone ${this.profile.zone[i]} nb ${nb.bp ? nb.dist.toFixed(0) : '-'}`);
        else if (ot.phase === 'tow') {
          // in its slipstream on the racing line; pull out 50–100 m before the braking zone (or now when much faster)
          // (v59: earlier — 50–100 m left too little straight to get alongside; real moves start at the end of the tow)
          const pullAt = Math.max(70, Math.min(150, 45 + v * 1.3));
          // (a real braking zone — not a fast kink: overtakes happen where the cars brake hard)
          const heavy = nb.bp !== null && nb.bp.entry - nb.bp.min > 8;
          const brakingNear = heavy && nb.dist < pullAt && nb.dist > 18;
          // (a car in trouble — far below its profile — is not overtaken by a move: the emergency logic goes around it)
          const tq = tgt!.car.trackIdx, inTrouble = tgt!.vs < this.profile.speed[tq] * this.pace * 0.75;
          const muchFaster = !inTrouble && (this.paceGap.get(tgt!.id) ?? 0) > 6 && ds < 30 && this.profile.zone[i] === 0 && (!nb.bp || nb.dist > 60);
          // can we be at least half alongside by the braking point? (closing speed, the tow's extra speed on the way, a
          // few metres of later braking on the inside)
          const tBrake = nb.bp ? nb.dist / Math.max(10, v) : 3;
          const reach = Math.max(0, tgt!.closing) * tBrake + 2 + (3 + aggression * 4);
          const canReach = ds - len * 0.5 < reach;
          // the classic move: right on its gearbox at the braking point → dive to the inside and brake later
          const dive = heavy && nb.dist < 50 && this.profile.zone[i] !== 2 && ds < len + 8 + 3 * aggression && tgt!.closing > -1.5;
          if (DEBUG_RC && nb.bp && nb.dist < 45 && (ot as { lb?: number }).lb !== nb.bp.i) { (ot as { lb?: number }).lb = nb.bp.i; dbg(`${now.toFixed(1)} #${this.id} TOWBP ds ${ds.toFixed(1)} cl ${tgt!.closing.toFixed(1)} v ${v.toFixed(0)} zone ${this.profile.zone[i]} held ${this.heldUp.toFixed(2)} cap ${this.trafficLimit.toFixed(1)}`); }
          // (on a long straight only when clearly closing: pulling out early otherwise just loses the tow)
          const straightMove = ds < 30 && tgt!.closing > 1.5 && (!nb.bp || nb.dist > 150) && ds - len * 0.5 < tgt!.closing * Math.min(6, (nb.bp ? nb.dist - 60 : 300) / Math.max(10, v)) + 4;
          if (!inTrouble && (dive || (this.profile.zone[i] === 0 && ((brakingNear && ds < len + 8 + Math.max(0, tgt!.closing) * 0.8 && canReach) || muchFaster || straightMove)))) {
            const inside = nb.bp ? this.nextCornerSide(nb.bp.i) : this.nextCornerSide(i);
            // both sides, against where the target will be at the braking point (the racing line moves it across):
            // the side that stays clearest; the inside unless the outside is clearly better
            const tB = Math.min(4, nb.bp ? nb.dist / Math.max(10, v) + 0.4 : 2);
            const dT = predictD(t, tgt!, tB);
            let pick: { side: number; d: number; clear: number } | null = null;
            // (it is crossing the track towards one side before the corner: that side is where it will be — try the
            // other one first)
            const moving = dT - tgt!.d;
            const first = Math.abs(moving) > 1.0 ? -Math.sign(moving) : inside;
            for (const side of [first, -first]) {
              const lim = sideLimit(t, i, side, 50, W);
              // room on that side of where it will be (and of where it is now): a car's width + 1 m both times
              const room = Math.min(lim - side * dT, lim - side * tgt!.d);
              if (room < W + 1.2) continue;
              const d = Math.max(-sideLimit(t, i, -1, 50, W), Math.min(sideLimit(t, i, 1, 50, W), (side > 0 ? Math.max(dT, tgt!.d) : Math.min(dT, tgt!.d)) + side * (W + 1.4)));
              // the outside only with a run long enough to complete it
              if (side !== inside && nb.bp && nb.dist < 60) continue;
              const clear = corridorClearance(t, seen, c.d, d, 2.6, Math.max(0, v), len, W, Math.max(2.4, tB + 0.6));
              if (clear > 0.55 && !pick) pick = { side, d, clear };
            }
            if (pick) {
              const side = pick.side, d = pick.d;
              ot.phase = 'pull'; ot.side = side; ot.d = d; ot.inside = side === inside; ot.bpI = nb.bp ? nb.bp.i : -1; ot.since = now; ot.best = undefined; ot.bestAt = now;
              if (DEBUG_RC) dbg(`${now.toFixed(1)} #${this.id} PULL side ${side} inside ${side === inside} ds ${ds.toFixed(1)} cl ${tgt!.closing.toFixed(1)} nb ${nb.bp ? nb.dist.toFixed(0) : '-'} v ${v.toFixed(0)} clear ${pick.clear.toFixed(2)}`);
            }
          }
          // still towing: right behind it (the slipstream) — and on the last ~160 m before a heavy braking zone, lined
          // up a metre to its inside (still mostly in the tow), so the dive is a short move
          if (this.ot && this.ot.phase === 'tow' && heavy && nb.dist < 110 && ds < 30 && this.profile.zone[i] === 0 && Math.abs(t.racing.curv[i]) < 0.003) {
            const ins = this.nextCornerSide(nb.bp!.i);
            const dLine = Math.max(-sideLimit(t, i, -1, 40, W), Math.min(sideLimit(t, i, 1, 40, W), tgt!.d + ins * 0.6));
            if (corridorClearance(t, seen, c.d, dLine, 2, Math.max(0, v), len, W, 1.5) > 0.4) lane = dLine;
          }
        }
        if (this.ot && this.ot.phase !== 'tow') {
          const p = this.ot, tg = tgt!;
          // keep a car's width + 1 m beside it
          // (beside where it is and where it is going, on our side)
          // (where it will be over the check's horizon, so our lane stays clear of where it is heading)
          let tgFuture = tg.d;
          if (tg.ds >= len + 3) for (const tau of [0.6, 1.2, 1.8]) { const f = predictD(t, tg, tau); tgFuture = p.side > 0 ? Math.max(tgFuture, f) : Math.min(tgFuture, f); }
          const tgEdge = p.side > 0 ? Math.max(tg.d, tgFuture) : Math.min(tg.d, tgFuture);
          p.d = Math.max(-sideLimit(t, i, -1, 40, W), Math.min(sideLimit(t, i, 1, 40, W), tgEdge + p.side * (W + 1.4)));
          // (once our nose is at its rear wheel and we are beside it, it has to leave us room: its line as it is)
          // (v59: also once we have moved out beside its line — it must leave a car's width (the side-gap rule keeps
          // it); its predicted drift across the track aborted every move before it reached 'side': 144 of 144 pulls)
          const claimed = (tg.ds < len + 3 && Math.abs(c.d - tg.d) > W + 0.3) || (tg.ds < len + 14 && Math.abs(c.d - tg.d) > W * 0.6 && Math.sign(c.d - tg.d) === p.side);
          // (v59: pulling out, 1.1 s ahead — a 1.8 s guess of where the target drifts for its corner killed the moves;
          // the emergency logic (time to collision) still watches the real danger)
          // (v59: the check's goal never pulls us back in towards the target: already wider than the clamped lane (on the
          // kerb), the move stays where it is — the clamped lane put us 'into' the target and every side-by-side was dropped)
          const goalD = p.side > 0 ? Math.max(p.d, c.d) : Math.min(p.d, c.d);
          const clear = corridorClearance(t, seen, c.d, goalD, p.phase === 'pull' ? 3.2 : 2.6, Math.max(0, v), len, W, p.phase === 'pull' ? 1.1 : 1.8, -1, claimed ? tg.id : -1);
          const overlap = tg.ds < len * 0.9;
          if (p.phase === 'pull' && overlap) { p.phase = 'side'; if (DEBUG_RC) dbg(`${now.toFixed(1)} #${this.id} SIDE ds ${tg.ds.toFixed(1)} d ${c.d.toFixed(1)} tgt d ${tg.d.toFixed(1)}`); }
          // into the braking zone / corner only when at least partly alongside; the door closing → abort
          // under braking (zone 2) the later braking gains the overlap; at the turn-in (the corner itself, zone 1)
          // without being at least partly alongside → tuck back in behind
          // (the corner being attacked: past its braking point and out of the braking zone = turning in)
          const pastBp = p.bpI !== undefined && p.bpI >= 0 && (i - p.bpI + n) % n < 300 / t.spacing;
          const braking = pastBp && this.profile.zone[i] !== 2;
          if (p.phase === 'pull') { p.best = Math.min(p.best ?? Infinity, tg.ds); if (tg.ds < (p.best ?? Infinity) - 0.01) p.bestAt = now; }
          const stalled = p.phase === 'pull' && now - (p.bestAt ?? now) > 3;
          const outsideNoRoom = !p.inside && this.profile.zone[i] !== 0 && sideLimit(t, i, p.side, 30, W) < Math.abs(p.d) - 0.2 && tg.ds > -len * 0.3;
          // (the side gap itself is kept by the side-gap rule of both cars: abort only when an overlap is predicted)
          // (v59: alongside it, a few cm too close to the target itself is the side-gap rule's job — both cars ease
          // apart — not a reason to give up; anyone else in the way still is)
          const tightOnTarget = p.phase === 'side' && lastWorst !== null && lastWorst.id === tg.id && clear > -0.35;
          if ((clear < 0.05 && !tightOnTarget) || (braking && !overlap && tg.ds > (p.phase === 'side' ? len + 0.5 : len * 0.6)) || outsideNoRoom || stalled) this.abortOvertake(now, 3, `clear ${clear.toFixed(2)} braking ${braking} overlap ${overlap} ds ${tg.ds.toFixed(1)} outside ${outsideNoRoom} stalled ${stalled} worst ${JSON.stringify(lastWorst && { ...lastWorst, tgt: lastWorst.id === tg.id, dO: +lastWorst.dO.toFixed(1), dMe: +lastWorst.dMe.toFixed(1), rel: +lastWorst.rel.toFixed(1) })} myd ${c.d.toFixed(1)} pd ${p.d.toFixed(1)} tgd ${tg.d.toFixed(1)} tvd ${tg.vd.toFixed(1)}`);
          else {
            lane = p.d;
            // once across, out of its path: no follow cap from the target (until then the cap stays)
            if (Math.abs(c.d - tg.d) > W + 0.5) traffic = Infinity;
            // braking later on the inside: a few metres of anticipation less and a little more speed carried in
            // (a racing driver's extra risk for the move, by aggression)
            if (p.inside && (p.phase === 'side' || (nb.bp !== null && nb.dist < 60) || this.profile.zone[i] === 2)) { this.lateBrake = 5 + aggression * 8; paceK *= 1.01 + aggression * 0.015; }
          }
        }
      } else if (now - (this.startTime ?? now) > 25 && now > this.otRetry && v > 15 && this.mode !== 'defend') {
        // a slower car ahead in our path (or we are held up behind it): start the move
        const passCar = block ?? (ahead && aheadDs < 40 ? ahead : null);
        if (passCar && passCar.car.u > 8) {
          const sc = seen.find((o) => o.id === passCar.id);
          const heldUp = this.trafficLimit < target - 0.8;
          if (sc && sc.ds > 2 && sc.ds < 60 && (this.heldUp > 0.2 || (this.paceGap.get(sc.id) ?? 0) > 0.8 - 0.4 * aggression || (heldUp && (this.paceGap.get(sc.id) ?? 0) > 0.2))) {
            this.ot = { id: passCar.id, phase: 'tow', side: 0, d: c.d, since: now, inside: true, notFaster: 0 };
            this.stats.attempts++;
            this.enter('overtake');
            this.passId = passCar.id;
          }
        }
      }
    }
    if (hazardLane !== null && emergencyLane === null) lane = hazardLane;
    if (emergencyLane !== null) lane = emergencyLane;
    this.gentleT = now < this.gentleUntil ? 1 : 0;

    // --- defending: one move to the inside before a braking zone, never weave; room for a car alongside ---
    if (!emergencyLane && !this.ot && this.start === null) {
      // (only against a real threat: the attacker right behind — within ~1.5 car lengths — and closing)
      const atk = behind ? seen.find((o) => o.id === behind!.id) : undefined;
      if (this.mode === 'race' && behind && atk && behindDs > -14 && behindDs < -6 && Math.abs(behind.car.d - c.d) < 1.8 && -atk.closing > 0.8 && nb.bp && nb.dist > 30 && nb.dist < 140 &&
        this.defendedBp !== nbI && aggression > 0.4) {
        this.defendedBp = nbI;
        const inside = this.nextCornerSide(nbI);
        const d = inside * Math.max(0, this.laneMax(i, inside) - 0.4) * 0.7;
        // only a clear move (never into a car already alongside)
        if (corridorClearance(t, seen, c.d, d, 2.0, Math.max(0, v), len, W, 1.5) > 0.6) { this.enter('defend'); this.laneD = d; this.stats.defends++; }
      }
      if (this.mode === 'defend') {
        // the attacker alongside: hold the line we are on (it keeps its car's width + 1 m by the side-gap rule)
        const alongside = seen.some((o) => Math.abs(o.ds) < len && Math.abs(o.d - c.d) < W + 2.5);
        if (!nb.bp || nb.bp.i !== this.defendedBp || nb.dist < 8 || this.modeTime > 3.5 || Math.abs(t.racing.curv[i]) > 0.004) this.enter('race');
        else lane = alongside ? (lane ?? c.d) : this.laneD;
      }
    }
    // ---------- the start: own grid lane, then a gradual merge (no swerve to the racing line) ----------
    if (this.start === undefined) {
      // (the first plan after lights out: the car stands in its grid slot)
      const nb0 = nextBrake(t, this.profile, i);
      const toT1 = nb0.bp ? nb0.dist : 400;
      this.start = Math.abs(v) < 3 ? { s0: c.s, lane: c.d, d: c.d, hold: Math.max(150, Math.min(250, toT1 - 90)), free: Math.max(200, Math.min(toT1 - 10, 560)) } : null;
      // the steering's lateral offset starts where the car stands (not on the racing line: no swerve at launch)
      if (this.start) { this.extra = c.d - this.line[i]; this.laneAbs = c.d; }
    }
    if (this.start) {
      const st = this.start;
      let run = c.s - st.s0; if (run < -t.length / 2) run += t.length; if (run > t.length / 2) run -= t.length;
      if (run > st.free || ctx.time - (this.startTime ?? ctx.time) > 40) this.start = null;
      else {
        if (run > st.hold) {
          // merge: a step towards the line (1 m per 50 m run), kept only where the side is free (1 m gap)
          const goal = this.line[i];
          const step = Math.max(0, run - (st.d0run ?? run)) / 50;
          const next = st.lane + Math.max(-step, Math.min(step, goal - st.lane));
          if (!ctx.others.some((o) => { const ds = this.signedDist(o.car); return ds > -8 && ds < 14 && Math.abs(o.car.d - next) < 3.4; })) st.lane = next;
        }
        // a car alongside closer than 1 m (both merging towards the same line): give it room, a little at a time
        for (const o of ctx.others) {
          const ds = this.signedDist(o.car), dd = st.lane - o.car.d;
          if (Math.abs(ds) < 6.5 && Math.abs(dd) < 3.25) st.lane = Math.max(-this.laneMax(i, -1), Math.min(this.laneMax(i, 1), st.lane + Math.sign(dd || 1) * 0.15));
        }
        st.d0run = run;
        if (this.mode !== 'race') this.enter('race');
        lane = st.lane;
      }
    }
    // v59: lost the inside — a car alongside on the inside of the corner ahead, its nose at least at our rear wheels:
    // as racing drivers do, leave it the corner (a wider, later turn-in on the outside costs a few km/h); until now
    // both braked at the same point and the attacker, on the tighter line, always dropped back
    if (!this.ot && !emergencyLane && this.start === null && nb.bp && (nb.dist < 90 || this.profile.zone[i] !== 0) && !fl?.noOvertake) {
      const ins = this.nextCornerSide(nb.bp.i);
      for (const o of seen) {
        if (o.ds > len * 0.45 || o.ds < -len * 0.9 || Math.sign(o.d - c.d) !== ins || Math.abs(o.d - c.d) < W) continue;
        this.giveCornerUntil = now + 1.6;
      }
    }
    if (now < this.giveCornerUntil && !AB('NOGIVE')) paceK *= 0.94;
    this.paceK = paceK;
    // v58: no overtaking (yellow / VSC / restart): never get past the car ahead — whatever lane we are in, stay a few
    // metres behind it (a stopped / crashed car — the incident itself — may be passed slowly)
    if (fl?.noOvertake && !fl.follow) {
      let near: OtherCar | null = null, nd = Infinity;
      for (const o of ctx.others) {
        if (o.car.u < 6) continue;
        const ds = this.signedDist(o.car);
        if (ds > -1.5 && ds < 45 && ds < nd && Math.abs(o.car.d) < t.hw[o.car.trackIdx] + 2) { near = o; nd = ds; }
      }
      if (near) {
        // (v62: behind the Safety car itself a longer gap — it brakes hard for the incident and swings its tail on the
        // racing line in a hairpin)
        const err = nd - (this.spec.length + (near.id === -1 ? 18 : 6));
        traffic = Math.min(traffic, Math.max(0, near.car.u + Math.max(-10, Math.min(15, err * 0.3))));
      }
    }
    // v58: queue behind the Safety car / the car ahead in the queue: its speed, corrected for the gap wanted
    if (fl?.follow) {
      const ds = this.signedDist(fl.follow);
      if (ds > 0) {
        const err = ds - fl.followGap;
        const vF = Math.max(0, fl.follow.u) + Math.max(-14, Math.min(22, err * 0.32));
        traffic = Math.min(traffic, err < -6 ? Math.max(0, fl.follow.u - 4) : vF);
      }
    }

    // traffic speed cap: releasing it follows the reaction time, braking for it is immediate
    const k = Math.min(1, dt / Math.max(0.05, D.reaction));
    if (traffic === Infinity) this.trafficLimit = Infinity;
    else if (this.trafficLimit === Infinity || traffic < this.trafficLimit) this.trafficLimit = traffic;
    else this.trafficLimit += (traffic - this.trafficLimit) * k;
    this.vTarget = Math.max(0, Math.min(target, this.trafficLimit));
    this.leadDecel = this.trafficLimit < Infinity ? leadDecel : 0;
    this.laneD = lane;
    if (lane === null && extraWanted) this.laneD = this.line[i] + extraWanted;
    if (fl?.lane != null && emergencyLane === null) this.laneD = fl.lane;
    // v62: behind the Safety car with cold tyres: a gentle weave on the straights (±1.1 m, ~2.6 s) to put heat back
    // in — never with a car alongside or just ahead in the next lane
    if (fl?.weave && fl.lane == null && emergencyLane === null && c.u > 8 && c.u < 70 && Math.abs(t.curv[i]) < 0.005 && !AB('NOWEAVE')) {
      const close = ctx.others.some((o) => { const ds = this.signedDist(o.car); return Math.abs(ds) < 9 && Math.abs(o.car.d - c.d) < 3.6; });
      if (!close) {
        this.weavePh += dt * 2.4;
        // (well inside the track: a street circuit's walls are at its edges)
        const lim = t.hw[i] - 2.4, base = this.laneD ?? this.line[i];
        this.laneD = Math.max(-lim, Math.min(lim, base + 1.1 * Math.sin(this.weavePh)));
      }
    }
    // v59: a car alongside (an attacker beside us, or the one we are passing) gets a car's width + 1 m: our wanted lane
    // never moves towards it (the racing line sweeping across the track did — the move was given up or they touched)
    if (emergencyLane === null && !this.start && !AB('NOCLAMP')) {
      let lo = -Infinity, hi = Infinity;
      let aheadAlongside = false;
      for (const o of seen) {
        if (Math.abs(o.ds) > len + 1.5 || Math.abs(o.d - c.d) < W * 0.7) continue;
        if (o.d > c.d) hi = Math.min(hi, o.d - (W + 1.0)); else lo = Math.max(lo, o.d + (W + 1.0));
        if (o.ds > 0.5) aheadAlongside = true;
      }
      // (the track narrows ahead and there is no room for two: the car further back gives way — the side-by-side
      // touches in narrow corners)
      if (aheadAlongside && Math.min(hi, sideLimit(t, i, 1, 40, W)) - Math.max(lo, -sideLimit(t, i, -1, 40, W)) < 0.2) this.giveCornerUntil = Math.max(this.giveCornerUntil, now + 1.0);
      if (lo < hi && (lo > -Infinity || hi < Infinity)) {
        const want = this.laneD ?? this.line[i] + this.extra;
        const clamped = Math.max(Math.min(lo, c.d), Math.min(Math.max(hi, c.d), want));
        if (clamped !== want) this.laneD = clamped;
      }
    }

    // ---------- boosts, same rules as the player ----------
    // active aero: same rules as the player; the request toggles, so ask only when the mode should change
    // opening only: it stays open to the zone's end line (or until the AI brakes)
    this.wantWing = !(fl && (fl.capK < 0.99 || fl.follow)) && !c.wingOpen && c.wingAvailable && autoAeroWant(t, c.s, v, false) && (!this.wingMask || this.wingMask[i] === 1);
    const straight = this.profile.zone[i] === 0;
    // energy: the same modes as the player — MID normally, LOW to save a low battery (back to MID once it has
    // recovered), QUALY when the session asks for a single fast lap; OVERTAKE (E) on a straight within 1 s of the
    // car ahead (or to defend), while there is energy for it
    if (this.fixedEnergyMode) { /* tests: the mode stays as set */ }
    else if (this.outLap) c.energyMode = ERS_OFF;       // out-lap / in-lap: harvest only
    else if (this.qualifying) c.energyMode = 2;
    else if (c.energyMode === ERS_OFF) c.energyMode = 1;
    else if (c.battery < 0.25) c.energyMode = 0;
    else if (c.energyMode === 0 && c.battery > 0.5) c.energyMode = 1;
    else if (c.energyMode === 2) c.energyMode = 1;
    const within1s = ahead !== null && aheadDs / Math.max(v, 1) < 1.0;
    const defend = behind !== null && behindDs > -25;
    this.hybrid = !(fl && (fl.capK < 0.99 || fl.follow)) && straight && v > 22 && c.battery > 0.15 && (within1s || this.mode === 'overtake');
    void defend; // (v59: the defender no longer answers with full deployment — the attacker's tow + E is the edge a pass needs)
  }

  /** Pit stop driving (plan step). Returns false while the pit entry is still far ahead (race on as normal). */
  private planPit(ctx: AIContext): boolean {
    const t = this.track, c = this.car, p = t.pit, pit = this.pit!;
    if (!p) { this.pit = null; return false; }
    const lane = inPitLane(t, c);
    const toEntry = dsAlong(t, c.s, p.entryS);
    // approaching the entry (or on its ramp); a missed entry → next lap
    if (pit.phase === 'in' && !lane && !(toEntry > -60 && toEntry < 320)) { if (this.mode === 'pit') this.enter('race'); return false; }
    if (pit.phase === 'out' && !lane && p.mode[c.trackIdx] === 0) { this.pit = null; this.enter('race'); return false; }
    this.enter('pit');
    this.paceK = 0; this.wantWing = false; this.hybrid = false; this.trafficLimit = Infinity;
    // on the track before the entry: the normal steering, moving over to the pit side only on the last 150 m
    // (a short lane starts right after the last corner: no squeezing to one side while still turning)
    this.laneD = !lane && toEntry < 150 ? p.side * Math.max(0, t.hw[c.trackIdx] - 2.4) : null;
    if (pit.phase === 'stop') { this.vTarget = 0; return true; }
    // speed: down to the limit by the first speed-limit line, then a stopping curve into the box
    const toLimit = dsAlong(t, c.s, p.limitS[0]);
    const lim = PIT_LIMIT - 0.6;
    let v = this.profile.speed[c.trackIdx];
    if (pit.phase === 'in' && !lane) {
      // ~85 km/h at the entry ramp (it bends off the track), then the limit by the speed-limit line
      // (v61: the long entry lane — into it at up to ~170 km/h, then braking in the lane at ≤ 1.1 g to the limit line)
      v = Math.min(v, Math.sqrt(47 * 47 + 2 * 18 * Math.max(0, toEntry - 25)), Math.sqrt(lim * lim + 2 * 10.5 * Math.max(0, toLimit - 10)));
    } else if (toLimit > 0 && pit.phase === 'in') v = Math.min(v, Math.sqrt(lim * lim + 2 * 10.5 * Math.max(0, toLimit - 10)));
    else if (lane) {
      v = lim;
      // Accelerate on the extended merge only after the original limiter line.
      const afterLimit = dsAlong(t, p.limitS[1], c.s);
      if (pit.phase === 'out' && (p.exitExt ?? 0) > 0 && afterLimit > 0 && afterLimit <= (p.exitExt ?? 0) + 160) {
        v = Math.min(this.profile.speed[c.trackIdx], Math.sqrt(lim * lim + 2 * 8 * afterLimit));
      }
    }
    // (v61) the lane's own bends: a lane offset from a bending track turns tighter (inside) or wider (outside) than the
    // track — slow enough for them, braking for them ahead (≤ 1 g)
    for (let a = 0; a <= 220; a += 8) {
      const k = (c.trackIdx + Math.round(a / t.spacing)) % t.n;
      if (!p.mode[k]) continue;
      const kap = t.curv[k] / Math.max(0.15, 1 - t.curv[k] * p.side * p.center[k]);
      const vr = Math.sqrt((1.5 * 9.81) / Math.max(1e-4, Math.abs(kap)));
      v = Math.min(v, Math.sqrt(vr * vr + 2 * 7 * Math.max(0, a - 6)));
    }
    if (pit.phase === 'in') {
      const toBox = dsAlong(t, c.s, pit.box.s);
      if (toBox > -2 && toBox < 600) v = Math.min(v, Math.sqrt(2 * 5 * Math.max(0, toBox - 0.5)));
    }
    // the pit lane is narrow: follow the car ahead in our path (a car stopping in its box, a queue)
    const myD = lane ? (pit.phase !== 'out' && Math.abs(dsAlong(t, c.s, pit.box.s)) < 40 ? pit.box.boxD : p.side * p.center[c.trackIdx]) : c.d;
    for (const o of ctx.others) {
      const ds = this.signedDist(o.car);
      // a car alongside on the pit side before the ramp: drop in behind it instead of squeezing it into the wall
      if (pit.phase === 'in' && !lane && Math.abs(ds) < 7 && ds > -2 && (o.car.d - c.d) * p.side > 0.5) v = Math.min(v, Math.max(0, o.car.u - 4));
      // (v62: the Safety car heading into the pit lane too: it is on our path, whichever side it is on now — never
      // closer than 25 m to it; it is slow in there)
      if (o.id === -1 && ds > 0 && ds < 150) { const room = ds - this.spec.length - 25; v = Math.min(v, room > 0 ? Math.sqrt(Math.max(0, o.car.u) ** 2 + 2 * 7 * room) : Math.max(0, o.car.u - 3)); continue; }
      if (ds <= 0 || ds > 45) continue;
      // (on the way in, a car ahead on the pit side is on our path too: the entry ramp bends off the track)
      // (v61: only before the lane and only a car near the track — a car parked far off on the pit side, a car in its
      // garage, stalled the car in the lane for good)
      const pitSide = pit.phase === 'in' && !lane && Math.sign(o.car.d) === p.side && Math.abs(o.car.d) > Math.abs(c.d) - 1.5 && Math.abs(o.car.d - c.d) < 8;
      if (Math.abs(o.car.d - c.d) > 2.4 && Math.abs(o.car.d - myD) > 2.4 && !pitSide) continue;
      const room = ds - this.spec.length - 2.5;
      v = Math.min(v, room > 0 ? Math.sqrt(Math.max(0, o.car.u) ** 2 + 2 * 9 * room) : 0);
    }
    this.vTarget = Math.max(0, v);
    return true;
  }

  /** Pit stop steering: to the pit side before the entry, the lane centre, the own box. */
  private pitSteer(out: CarInput, dt: number) {
    const t = this.track, c = this.car, p = t.pit!, pit = this.pit!;
    const v = Math.max(0, c.u);
    const ahead = 6 + v * 0.45, k = (c.trackIdx + Math.round(ahead / t.spacing)) % t.n;
    const toBox = dsAlong(t, c.s, pit.box.s);
    const toEntry = dsAlong(t, c.s, p.entryS);
    const over = Math.max(0, Math.min(1, (150 - toEntry) / 100));   // racing line → pit side over 150…50 m before the entry
    const dWant = p.mode[k]
      ? (pit.phase !== 'out' && toBox > -3 && toBox < 14 ? pit.box.boxD : p.side * p.center[k])
      : pit.phase === 'out' ? this.line[k] : this.line[k] + (p.side * (t.hw[k] - 2.6) - this.line[k]) * over;
    const tx = t.px[k] + t.nx[k] * dWant, tz = t.pz[k] + t.nz[k] * dWant;
    const sy = Math.sin(c.yaw), cy = Math.cos(c.yaw), dx = tx - c.x, dz = tz - c.z;
    const fwd = dx * sy + dz * cy, left = dx * cy - dz * sy;
    const alpha = Math.atan2(left, Math.max(fwd, 1));
    const curvature = (2 * Math.sin(alpha)) / Math.max(1, Math.hypot(dx, dz));
    const steer = Math.max(-1, Math.min(1, Math.atan(curvature * this.spec.wheelbase) / maxSteerAt(this.spec, c.u)));
    this.steerCmd += (steer - this.steerCmd) * Math.min(1, dt * 12);
    out.steer = this.steerCmd;
  }

  /** Give up the overtake (no room / not faster): back in behind it, try again at the next opportunity. */
  private abortOvertake(now: number, retryIn: number, why = '') {
    if (this.ot) { this.stats.aborts++; if (DEBUG_RC) dbg(`${now.toFixed(1)} #${this.id} abort ${this.ot.phase} ${why}`); this.ot = null; }
    this.otRetry = now + retryIn;
    this.gentleUntil = now + 1.2;
    if (this.mode === 'overtake') this.enter('race');
  }

  enter(m: Mode) {
    if (this.mode !== m) { this.mode = m; this.modeTime = 0; }
    if (m === 'race') { this.laneD = null; this.passId = -1; }
  }

  /** How far to that side (+1 left, −1 right) of the centre a car may run over the next ~60 m: the asphalt edge
   *  or the wall, minus half a car and a margin. */
  private laneMax(i: number, side: number) {
    const t = this.track, n = t.n;
    let m = Infinity;
    for (let j = 0; j <= 60 / t.spacing; j += 2) {
      const q = (i + j) % n;
      m = Math.min(m, Math.min(t.hw[q], (side > 0 ? t.wallL[q] : t.wallR[q]) - 1.1) - 1.45);
    }
    return Math.max(0, m);
  }

  /** Put a spun / beached car back at the edge of the track, facing forward, yielding first. */
  private rejoin(ctx: AIContext) {
    const c = this.car, t = this.track;
    resetToTrack(c, t);
    const i = c.trackIdx;
    const side = -Math.sign(this.line[i] || 1);
    const d = side * Math.max(0, t.hw[i] - 1.6);
    c.x += t.nx[i] * d; c.z += t.nz[i] * d; c.d = d;
    this.yieldUntil = ctx.time + 2.5;
    this.stuck = 0;
    this.mode = 'recover';
    this.modeTime = 0;
  }

  /**
   * Pedals that follow the speed profile (× pace) like a racing driver:
   *  - braking: the deceleration needed to reach every slower point of the profile in the next few hundred metres
   *    (a few metres of reaction subtracted) → brake at the computed braking point, with feed-forward pressure.
   *    The profile's braking curve already shares the grip with cornering, so the pressure fades as the car turns
   *    in: trail braking towards the apex.
   *  - exit: as soon as the profile ahead rises above the car's speed the throttle goes in, full once the
   *    deficit is ~1 m/s; traction control (the same assist as the player's) handles wheelspin.
   *  - traffic: the follow speed (trafficLimit) caps the profile.
   */
  private vtS = { H: 0, i: 0, k: 1, cap: Infinity };
  private vt(j: number) {
    const s = this.vtS, n = this.track.n;
    return j <= s.H && s.H > 0 ? this.laneBuf[j] : Math.min(this.profile.speed[(s.i + j) % n] * s.k * this.caution[(s.i + j) % n], s.cap);
  }
  private vtAt(x: number) { const f = x / this.track.spacing, j = Math.floor(f), w = f - j; return this.vt(j) * (1 - w) + this.vt(j + 1) * w; }

  private pedalsOnProfile(c: CarState, v: number, i: number, out: CarInput, pace = this.paceK) {
    const t = this.track, n = t.n, sp = t.spacing, P = this.profile.speed, k = pace, cap = this.trafficLimit, C = this.caution;
    // off the racing line (side by side, overtaking, defending): the path is tighter there, so the profile's
    // corner speeds are scaled to that path's curvature, with the braking curve in front of them rebuilt
    const lb = this.laneBuf;
    let H = 0;
    // (also when the car itself is still off the line it wants: after the start, a lane change, a moment)
    // (normal tracking error around the line, ~1 m in corners, doesn't count)
    const dev0 = c.d - (this.laneD ?? this.line[i] + this.extra);
    const dev = Math.sign(dev0) * Math.max(0, Math.abs(dev0) - 1.0);
    if (this.laneD !== null || Math.abs(this.extra) > 0.4 || dev !== 0) {
      H = Math.min(lb.length - 1, Math.ceil((v * v / 40 + 40) / sp));
      for (let j = 0; j <= H; j++) {
        const q = (i + j) % n;
        // offset from the racing line along the way; a path parallel to the line at offset e (inside > 0 in a
        // corner) has curvature κ/(1 − κ·e), so its grip-limited speed is the line's × √(1 − κ·e)
        const e = (this.laneD !== null ? this.laneD - this.line[q] : this.extra) + dev * Math.max(0, 1 - (j * sp) / 50);
        const kr = t.racing.curv[q];
        const f = Math.max(0.55, Math.min(1, Math.sqrt(Math.max(0.05, 1 - kr * e))));
        // + getting back onto the line costs curvature too (≈ 2·offset / 40 m²) while the car is still off it:
        // keep the total within ~2.9 g of lateral grip
        const kBack = (2 * Math.abs(dev) * Math.max(0, 1 - (j * sp) / 50)) / 1600;
        const kp = Math.abs(kr / Math.max(0.3, 1 - kr * e)) + kBack;
        // grip-limited speed on that path (lateral grip of this car at that speed, a few iterations)
        let vl = P[q] * k * f;
        if (kBack > 0) for (let it = 0; it < 3; it++) vl = Math.min(vl, Math.sqrt((this.latG[Math.min(100, Math.round(vl))] * k * k) / Math.max(kp, 1e-6)));
        lb[j] = Math.min(vl * C[q], cap);
      }
      // Rebuild the braking curve on the tighter line using the car's local braking envelope.
      // (v59: the dive on the inside brakes on the limit — the normal 8 % reserve goes, plus a little of the profile's)
      const kb = (this.lateBrake > 0 ? 1.04 : 0.92) * k * k;
      for (let j = H - 1; j >= 0; j--) {
        const q = (i + j) % n;
        const ds = this.profile.distance[q];
        const dec = Math.max(1, this.profile.brake[q] * kb);
        lb[j] = Math.min(lb[j], Math.sqrt(lb[j + 1] * lb[j + 1] + 2 * dec * ds));
      }
    }
    // (target speed j samples ahead / at x metres ahead: methods over fields, not closures — no allocation per tick)
    const vs = this.vtS; vs.H = H; vs.i = i; vs.k = k; vs.cap = cap;
    // reaction distance before the braking point: braking style (late brakers +, early −)
    // (overtaking on the inside: a few metres later)
    // Look one brake/steering response interval ahead before turn-in.
    const react = Math.max(0, 1.0 + v * 0.075 - this.pers.brake - this.lateBrake);
    let frac = c.s - i * sp; if (frac < -sp || frac > 2 * sp) frac = 0;
    const vRef = this.vtAt(react + frac);
    // the profile's slope there = the deceleration it asks for (its braking curve already shares the grip with
    // cornering, so this fades as the car turns in: trail braking to the apex)
    const v2 = this.vtAt(react + frac + 6);
    const dist = this.profile.distance[i] * 6 / sp;
    const aProf = (vRef * vRef - v2 * v2) / (2 * dist);
    const m = this.spec.mass;
    // deceleration with no pedal: drag + rolling resistance (+ a little engine braking)
    const coast = aeroDragForce(this.spec, v, false) / m + 1.1 + 9.81 * t.grade[i];
    const brakeFull = (this.spec.maxBrakeForce * this.spec.brakePressure) / m;
    const err = vRef - v;
    if (aProf > coast + 1 || err < -0.4 || (cap < Infinity && v > cap - 1 && this.leadDecel > coast + 2)) {
      // braking zone (or above the curve): feed-forward pressure for the profile's deceleration, corrected by the
      // speed error in both directions (ahead of the curve → less pressure)
      let b = ((aProf - coast) / brakeFull) * 1.02 - err * 0.15;
      // following a car: match its braking, and close any excess speed over the follow speed quickly
      if (cap < Infinity && v > cap - 1) {
        let bf = (this.leadDecel - coast) / brakeFull + (v - cap) * 0.3;
        // (turning while braking: more pressure than the profile asks for would lock the rear and spin it — unless
        // it is an emergency, the follow gap absorbs the rest)
        if (!this.emergency && Math.abs(t.racing.curv[i]) > 0.004) bf = Math.min(bf, Math.max(b, 0.7));
        b = Math.max(b, bf);
      }
      out.brake = Math.max(0, Math.min(1, b));
      out.throttle = 0;
      if (out.brake < 0.03) out.brake = 0;
    } else {
      out.brake = 0;
      // flat out below the profile; holding speed through a constant-radius corner needs part throttle
      const naturalDecel = this.profile.coast[i] * k * k;
      const feed = this.profile.pedal[i] === Pedal.Coast && aProf > naturalDecel - 0.6 ? 0 : 0.45;
      out.throttle = Math.max(0, Math.min(1, feed + err * (err > 0 ? 0.6 : 0.5)));
    }
  }

  private learn(c: CarState, i: number, dt: number) {
    const t = this.track, n = t.n, N = this.cautionNext;
    // a new lap: what was learned on the last one is used from now on
    if (i < this.lastIdx - n / 2) this.caution.set(N);
    this.lastIdx = i;
    if (this.mode === 'recover' || this.paceK === 0) return;
    const sliding = c.slipR > 0.22 || (c.slipR > 0.12 && Math.abs(this.steerCmd) > 0.95);
    if (sliding) {
      const from = Math.round(-90 / t.spacing), to = Math.round(15 / t.spacing);
      for (let j = from; j <= to; j++) { const q = (i + j + n) % n; N[q] = Math.max(0.88, N[q] - 0.12 * dt); }
    } else if (N[i] < 1) N[i] = Math.min(1, N[i] + 0.0003);
  }

  /** 60 Hz control step: steering, throttle and brake into `out`. */
  control(dt: number, out: CarInput): CarInput {
    if (this.retired) { const st = Math.abs(this.car.u) < 1.5; out.throttle = this.car.gear === -1 ? 1 : 0; out.brake = this.car.gear === -1 ? 0 : st ? 0.45 : 1; out.steer = 0; out.wingBoost = false; out.hybrid = false; return out; }
    const t = this.track, c = this.car, n = t.n;
    const i = c.trackIdx;
    const v = Math.max(0, c.u);
    // lane change towards the planned lateral position, rate-limited (no weaving)
    const want = this.laneD === null ? 0 : this.laneD - this.line[i];
    // (an emergency: as fast as the car can move across; overtaking: a decisive move; afterwards: gently back)
    // (in a corner a lane change costs grip the tyres don't have: slowly there, except to avoid a crash)
    const cornering = Math.abs(t.racing.curv[i]) > 0.004 && v > 25;
    const rate = (this.emergency ? Math.min(6, 1.8 + 140 / Math.max(v, 20)) : cornering ? 0.6 : this.mode === 'overtake' ? (this.ot?.phase === 'pull' ? (v > 60 ? 3.2 : 3.6) : v > 60 ? 2.0 : 2.6) : this.gentleT > 0 ? 1.0 : v > 60 ? 1.3 : 2.2) * dt;
    if (this.laneD !== null && this.start) {
      // the start's lane is an absolute position across the track: rate-limit the move of the car's own position, not of its
      // offset from the racing line (the line itself crosses the track; following it would drag the car along)
      this.laneAbs ??= this.extra + this.line[i];
      this.laneAbs += Math.max(-rate, Math.min(rate, this.laneD - this.laneAbs));
      this.extra = this.laneAbs - this.line[i];
    } else { this.laneAbs = null; this.extra += Math.max(-rate, Math.min(rate, want - this.extra)); }
    // immediate side clearance from cars alongside (no leaning on each other)
    for (const o of this.near) {
      let ds = o.s - c.s;
      if (ds > t.length / 2) ds -= t.length;
      if (ds < -t.length / 2) ds += t.length;
      if (Math.abs(ds) > 5.8) continue;
      const dd = c.d - o.d;
      const overlap = this.spec.width + 0.9 - Math.abs(dd);
      if (overlap > 0) this.extra += Math.sign(dd || 1) * Math.min(overlap, 0.6) * dt * 4;
    }
    const lim0 = t.hw[i] - 0.9;
    this.extra = Math.max(-lim0 - this.line[i], Math.min(lim0 - this.line[i], this.extra));

    // pure pursuit on the (offset) racing line
    // look-ahead: short enough to follow a line that crosses the track from edge to edge (outside – inside – outside)
    const ld = Math.min(40, Math.max(9, 7 + v * 0.22));
    const k = (i + Math.round(ld / t.spacing)) % n;
    // a chord to a point around a corner cuts inside by ≈ ld²·κ/8 (κ of the racing line itself, between here and
    // the aim point): aim that much further out
    let kl = 0;
    const steps = Math.max(1, Math.round(ld / t.spacing));
    for (let j = 0; j <= steps; j++) kl += t.racing.curv[(i + j) % n];
    const sag = (ld * ld * (kl / (steps + 1))) / 8;
    // (a lane: a fixed position across the track — aim at it, not at the line's position ahead + the offset)
    const off = (this.laneD !== null && this.start ? this.line[i] : this.line[k]) + this.extra - Math.max(-1.2, Math.min(1.2, sag));
    // never aim closer than ~2 m to a wall (pure pursuit cuts tight corners towards the inside)
    const limL = Math.min(t.hw[k] - 0.9, t.wallL[k] - 2.1), limR = Math.min(t.hw[k] - 0.9, t.wallR[k] - 2.1);
    let dk = Math.max(-limR, Math.min(limL, off));
    // already too close to a wall here: aim further away from it
    const rel = c.yaw - Math.atan2(t.tx[i], t.tz[i]);
    const reach = (this.spec.length / 2) * Math.abs(Math.sin(rel)) + (this.spec.width / 2) * Math.abs(Math.cos(rel)) + 0.45;
    const nearL = t.wallL[i] - reach - c.d, nearR = t.wallR[i] - reach + c.d;
    if (nearL < 0) dk = Math.min(dk, c.d + nearL * 2);
    if (nearR < 0) dk = Math.max(dk, c.d - nearR * 2);
    const tx = t.px[k] + t.nx[k] * dk, tz = t.pz[k] + t.nz[k] * dk;
    const dx = tx - c.x, dz = tz - c.z;
    const sy = Math.sin(c.yaw), cy = Math.cos(c.yaw);
    const fwd = dx * sy + dz * cy;
    const left = dx * cy - dz * sy;
    const alpha = Math.atan2(left, Math.max(fwd, 0.5));
    const dist = Math.hypot(dx, dz);
    const curvature = (2 * Math.sin(alpha)) / Math.max(dist, 1);
    // + yaw-rate feedback: at speed the tyres need slip angles, so the kinematic angle alone turns too little
    // + the tyres' slip angles (front − rear): what a driver adds to the geometric angle at speed (understeer)
    const aF = (c.wheelSlip[0] + c.wheelSlip[1]) / 2, aR = (c.wheelSlip[2] + c.wheelSlip[3]) / 2;
    const slipComp = v > 8 ? Math.max(-0.08, Math.min(0.08, -(aF - aR))) : 0;
    const delta = Math.atan(curvature * this.spec.wheelbase) + slipComp + 0.15 * (v * curvature - c.r);
    const steer = Math.max(-1, Math.min(1, delta / maxSteerAt(this.spec, c.u)));
    const pitSteering = this.mode === 'pit' && !!this.pit && !!t.pit && (inPitLane(t, c) || t.pit.mode[(i + Math.round((6 + v * 0.45) / t.spacing)) % n] !== 0);
    if (!pitSteering) this.steerCmd += (steer - this.steerCmd) * Math.min(1, dt * 14);
    out.steer = this.steerCmd;

    if (pitSteering) this.pitSteer(out, dt);
    if (this.paceK > 0) this.pedalsOnProfile(c, v, i, out);
    else {
      // PID on target speed (recovery, rejoining, grid)
      const err = this.vTarget - c.u;
      this.integ = Math.max(-3, Math.min(3, this.integ + err * dt));
      if (err > 0) { out.throttle = Math.min(1, Math.max(0, 0.35 + 0.5 * err + 0.06 * this.integ)); out.brake = 0; }
      else { out.throttle = err > -0.8 ? Math.max(0, 0.3 + 0.4 * err) : 0; out.brake = err < -0.8 ? Math.min(1, -err * (this.mode === 'pit' ? 0.35 : 0.18)) : 0; }
    }
    // A pit call can arrive before the last braking corner. Keep its feed-forward braking until the entry ramp.
    // (v58: only while it is fast — from a standstill (a queue under the Safety car) the PID above pulls away)
    if (this.mode === 'pit' && this.pit?.phase === 'in' && t.pit && !pitSteering && v > 8 &&
        dsAlong(t, c.s, t.pit.entryS) > 60 && !inPitLane(t, c)) {
      const pitBrake = out.brake, pitThrottle = out.throttle;
      this.pedalsOnProfile(c, v, i, out, this.pace);
      out.brake = Math.max(pitBrake, out.brake);
      out.throttle = out.brake > 0 ? 0 : Math.min(pitThrottle, out.throttle);
    }
    if (this.vTarget < 0.5 && v < 1) { out.throttle = 0; out.brake = 1; }
    // v58: standing (or rolling back) in a queue on a hill without pulling away: hold it on the brakes
    if (this.mode !== 'recover' && c.u < 0.5 && out.throttle < 0.15) { out.throttle = 0; out.brake = 1; }
    // mistake: full throttle while still turning out of the corner
    if (this.mistake?.kind === 'throttle' && Math.abs(this.steerCmd) > 0.25 && out.brake === 0 && v < 40) out.throttle = 1;
    // feed the throttle in gently while the rear is sliding
    if (c.slipR > 0.07 && this.mistake?.kind !== 'throttle') out.throttle *= Math.max(0, 1 - (c.slipR - 0.07) * 10);
    // learn: a big slide (or the steering at full lock while sliding) here → a little slower here next lap; clean
    // passes slowly give it back
    this.learn(c, i, dt);
    // and come off the brakes when the rear steps out under trail braking (it would only spin)
    if (c.slipR > 0.09 && out.brake > 0) out.brake *= Math.max(0.15, 1 - (c.slipR - 0.09) * 8);
    // an evasive move at speed: the tyres' grip is shared between braking and turning — a limited steering angle and
    // less brake while it is turned (full lock + full brake at 150 km/h would only spin the car)
    if (this.emergency && v > 22) {
      const lim = Math.max(0.25, Math.min(0.6, 18 / v));
      out.steer = Math.max(-lim, Math.min(lim, out.steer));
      const turn = Math.abs(out.steer) / lim;
      if (turn > 0.4) out.brake *= 1 - 0.45 * (turn - 0.4);
    }
    // v58: the gearbox selects reverse when the brake (> 50 %) is held at a standstill — the AI never means that: it
    // holds the car at 45 %, and a car that somehow is in reverse pulls away forwards
    // v59: pinned against a car that stands still (nose on its gearbox, no room to turn): back off ~3 m, then go round
    if (this.backOff) {
      const bo = this.backOff;
      if (this.car.time > bo.until || Math.abs(this.car.s - bo.s0) > 3.5) this.backOff = null;
      else { out.steer = -out.steer * 0.5; if (c.gear !== -1) { out.throttle = 0; out.brake = 1; } else { out.throttle = 0; out.brake = 0.55; } }
    }
    if (!this.backOff) {
      if (c.u < 1.5 && out.brake > 0.45 && out.throttle < 0.05) out.brake = 0.45;
      // (in reverse the pedals swap: the throttle brakes a car rolling back, and from a standstill selects first)
      if (c.gear === -1) { out.brake = 0; out.throttle = c.u < -0.5 ? 1 : 0.4; }
    }
    out.shiftUp = false; out.shiftDown = false;
    out.wingBoost = this.wantWing; out.wingSource = 'ai';
    this.wantWing = false;
    out.hybrid = this.hybrid;
    return out;
  }
}
