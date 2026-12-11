/**
 * v58 Race control: yellow flags → VSC → Safety car.
 *
 * 1. Yellow flags. Every car is watched: a spin, a car stopped (> 2 s, not in the pit lane) or a heavy impact puts a
 *    yellow on its mini-sector (200 m) and the one before it; double yellow when the car stands on the asphalt.
 *    No overtaking in a yellow sector (AI ~12 % slower there, no moves); the player gets a "give the place back"
 *    warning and +5 s if he doesn't.
 * 2. VSC. A car that stays stopped off the racing surface (or a mechanical failure that pulls over) → with the
 *    track's probability a Virtual Safety Car: every car must stay slower than the VSC reference (racing-line speed
 *    × 0.71, ≈ 40 % longer lap) — the delta (s, positive = slower than the reference = good) is shown; below zero for
 *    more than 5 s → +5 s. No overtaking, no OVERTAKE / straight mode. "VSC ending" 12 s before green.
 * 3. Safety car. A car stopped on the track, a multi-car accident → the Safety car leaves the pit exit in front of
 *    the leader; the field queues behind it (no overtaking), lapped cars overtake the queue and the SC once it is
 *    formed and rejoin at its tail; "SC in this lap", the SC goes into the pit lane, the leader sets the pace and the
 *    race restarts at the control line (no overtaking before it).
 * Setting "Safety car": off (yellow flags only) · real (the track's safetyCarProbability, scaled by the race
 * distance; random mechanical failures) · many (every incident escalates; one failure per race — for testing).
 * Multiplayer: the host decides; the state goes to the other players (snapshot) and their own cars obey it.
 */
import { TYRES } from '../data/tyres';
import type { Session } from './session';
import type { RaceCar } from './race';
import { createCarState, type CarState } from '../physics/carPhysics';
import { inPitLane, PIT_LIMIT } from './pit';
import type { BuiltTrack } from '../tracks/buildTrack';
import { mulberry } from '../tracks/generator';
import { useGame } from './store';
import type { StringKey } from '../i18n/strings';

export type RCState = 'green' | 'vsc' | 'vscEnd' | 'sc' | 'scIn';
export type ScSetting = 'off' | 'real' | 'many';
export const MINI = 200;
/** VSC / SC delta reference: racing-line speed × this (≈ a 40 % longer lap) */
export const VSC_K = 0.71;
/** cars not yet in the Safety-car queue catch it up at up to this pace (the SC delta) */
const SC_CATCH_K = 0.93;  // (v59: was 0.84 — before the queue the 7th-gear cap limits the speed)
const QUEUE_GAP = 16;
const PENALTY = 5;
/** v59: highest gear under VSC, and under the Safety car before a car has caught the queue */
export const VSC_GEAR = 3, SC_GEAR = 7;
/**
 * v61 the Safety car as a road car (Vantage-class: 4.0 L V8 twin-turbo, 535 PS ≈ 393 kW, 685 Nm, 8-speed, final
 * drive 2.93, 295/30 R21 rear tyres — r ≈ 0.355 m). Top speed on a straight: the end of 6th gear (~6 800 rpm).
 */
export const SC_MASS = 1700, SC_POWER = 393e3 * 0.86, SC_CDA = 0.78, SC_BRAKE = 7, SC_WHEEL_R = 0.355, SC_FINAL = 2.93;
export const SC_GEARS = [5.0, 3.2, 2.14, 1.72, 1.31, 1.0, 0.82, 0.64];
export const SC_V6 = (6800 / 60) * 2 * Math.PI * SC_WHEEL_R / (SC_GEARS[5] * SC_FINAL);   // ≈ 86 m/s (311 km/h)
export const SC_INC_V = 80 / 3.6;
/** v61: a car out of the race is taken off the track this long after it retired (s) */
export const RETIRED_CLEAR_S = 40;
/** before the queue has formed (the catching cars are held in 7th gear) */
export const SC_V_CATCH = 235 / 3.6;
/** the SC's body for the physics world (a kinematic box: the cars hit it, it does not move) */
export const SC_SPEC = { width: 1.94, length: 4.47, mass: SC_MASS };
/** two rotated rectangles (centre, yaw, half width, half length) overlap — separating-axis test */
export function boxesTouch(ax: number, az: number, ay: number, aw: number, al: number, bx: number, bz: number, by: number, bw: number, bl: number) {
  const axes = [ay, by].flatMap((y) => [[Math.cos(y), -Math.sin(y)], [Math.sin(y), Math.cos(y)]]);
  const proj = (x: number, z: number, y: number, w: number, l: number, n: number[]) => {
    const r = w * Math.abs(Math.cos(y) * n[0] - Math.sin(y) * n[1]) + l * Math.abs(Math.sin(y) * n[0] + Math.cos(y) * n[1]);
    const c = x * n[0] + z * n[1];
    return [c - r, c + r];
  };
  for (const n of axes) {
    const [a0, a1] = proj(ax, az, ay, aw, al, n), [b0, b1] = proj(bx, bz, by, bw, bl, n);
    if (a1 < b0 || b1 < a0) return false;
  }
  return true;
}
/** corner speed of the road car on its tyres (μ ≈ 1.1, a safety margin), never above the F1 car's own line speed */
function scCornerV(t: BuiltTrack, k: number) {
  const curv = Math.abs(t.racing.curv[k] ?? 0);
  const v = curv > 1e-5 ? Math.sqrt((1.1 * 9.81 * 0.9) / curv) : 999;
  // (never below 10 m/s: the racing line's data has a few metres of ~2 m/s at Oydin ko'rfaz's hairpin)
  return Math.max(10, Math.min(v, t.racing.speed[k] * 0.97));
}
/** within this distance of the car / SC ahead in the queue: "behind the Safety car" */
const CAUGHT_M = 120;

/** what the race control tells one AI driver (read by AIDriver.plan) */
export interface AIFlag {
  /** pace multiplier (1 = racing) */
  capK: number;
  /** v59: speed cap (m/s) — the top speed in the capped gear (VSC 3rd, SC 7th before the queue) */
  vMax?: number;
  /** no new overtakes; a move in progress is given up */
  noOvertake: boolean;
  /** keep this gap (m) to that car (queue / SC) */
  follow: CarState | null;
  followGap: number;
  /** lane override (pulling over with a failure; lapped cars passing the SC) */
  lane: number | null;
  /** v62: behind the Safety car with tyres cooling below their window — weave gently on the straights to keep heat */
  weave?: boolean;
}
export const GREEN_FLAG: AIFlag = { capK: 1, noOvertake: false, follow: null, followGap: 0, lane: null };

export interface Incident {
  id: number;
  carId: number;
  kind: 'spin' | 'stop' | 'impact' | 'failure';
  s: number;
  onTrack: boolean;
  since: number;
  /** last time the car was still in trouble */
  seen: number;
  decided: boolean;
  /** time the marshals have it away (car hidden), null = not yet planned */
  clearAt: number | null;
  cleared: boolean;
}

interface CarWatch {
  stopT: number;
  spinT: number;
  okT: number;
  hitSeq: number;
  inc: Incident | null;
  /** VSC / SC delta (s): + slower than the reference (fine), − faster */
  delta: number;
  below: number;
  /** after a restart: may race again once it has crossed the control line */
  lapAtRestart: number | null;
  queueT?: number;
  failure: { onTrack: boolean; side: number; t0: number } | null;
}

export interface RCSnapshot {
  st: RCState; y: number[]; sc: [number, number, number, number] | null; cl: number[]; inc: [number, number][];
}

export class RaceControl {
  state: RCState = 'green';
  since = 0;
  readonly setting: ScSetting;
  readonly mirror: boolean;
  /** v59: car id → highest gear allowed now (none = all) */
  readonly gearCaps = new Map<number, number>();
  /** v59: cars that have caught the Safety car queue this neutralisation (HUD: "SC ORQASIDA") */
  readonly caughtSet = new Set<number>();
  readonly nMini: number;
  yellow: Uint8Array;
  incidents: Incident[] = [];
  private incSeq = 0;
  private watch = new Map<number, CarWatch>();
  readonly flags = new Map<number, AIFlag>();
  penalties = new Map<number, number>();
  /** the player's pending "give the place back" (car id passed, deadline) */
  giveBack: { id: number; until: number; name: string } | null = null;
  /** Safety car (kinematic, on the racing line) */
  sc: {
    car: CarState; phase: 'wait' | 'out' | 'in' | 'gone'; prog: number; lights: boolean; v: number; a?: number;
    prevPose?: { x: number; y: number; z: number; yaw: number };
    /** v61: in the pit lane while off duty — driving to its spot (50 m past the last garage) or parked there */
    park?: 'driving' | 'parked' | null;
    /** v61: gear / engine speed (sound), lap distance where it left the box */
    gear?: number; rpm?: number;
  } | null = null;
  private scDeployed = 0;
  private scInAnnounced = false;
  private unlap = new Map<number, number>();
  private unlapDone = false;
  private restartLeaderGo = false;
  private failurePlan: { at: number; done: boolean } | null = null;
  private rng: () => number;
  /** HUD: the last green (yellow cleared / restart) for a short green banner */
  greenAt = -10;
  /** events for the sound (radio beep) — incremented on every state change the player should hear */
  radioSeq = 0;
  private lastOrder: number[] = [];

  constructor(private session: Session, opts: { mirror?: boolean; seed?: number } = {}) {
    this.mirror = !!opts.mirror;
    const st = useGame.getState().settings;
    this.setting = (st.safetyCar ?? 'real') as ScSetting;
    const t = session.track;
    this.nMini = Math.max(1, Math.ceil(t.length / MINI));
    this.yellow = new Uint8Array(this.nMini);
    this.rng = mulberry((opts.seed ?? 7) * 977 + 13);
    const race = session.race;
    if (race && !this.mirror && this.setting !== 'off') {
      const km = (race.setup.laps * t.length) / 1000;
      const prob = t.data.gameplay?.safetyCarProbability ?? 0.3;
      // (v59: a planned failure in ~65 % of full-distance races — with the VSC / SC decisions about half of the Grand
      // Prix see a neutralisation, as in real F1; v58 gave ~18 % and short races almost never)
      const p = this.setting === 'many' ? 1 : Math.min(0.95, (0.35 + prob) * (0.25 + 0.75 * Math.min(1, km / 305)));
      if (this.rng() < p) {
        const lo = this.setting === 'many' ? 0.3 : 0.15, hi = this.setting === 'many' ? 0.55 : 0.85;
        this.failurePlan = { at: (lo + (hi - lo) * this.rng()) * race.setup.laps * t.length, done: false };
      }
    }
  }

  get neutralised() { return this.state !== 'green'; }
  flagFor(id: number) { return this.flags.get(id) ?? GREEN_FLAG; }
  penaltyOf(id: number) { return this.penalties.get(id) ?? 0; }
  deltaOf(id: number) { return this.watch.get(id)?.delta ?? 0; }
  miniOf(s: number) { const L = this.session.track.length; return Math.floor((((s % L) + L) % L) / MINI) % this.nMini; }
  /** yellow level at lap distance s (0 none, 1 yellow, 2 double yellow) */
  yellowAt(s: number) { return this.yellow[this.miniOf(s)]; }
  /** is there a yellow within `ahead` metres in front of s (or at s)? */
  yellowAhead(s: number, ahead = 150) {
    const a = this.miniOf(s), b = this.miniOf(s + ahead);
    return Math.max(this.yellow[a], this.yellow[b]);
  }
  /** a car that has been taken away by the marshals (hidden, out of the physics) */
  isCleared(rc: RaceCar) { return !!rc.cleared; }

  private w(rc: RaceCar): CarWatch {
    let x = this.watch.get(rc.id);
    if (!x) { x = { stopT: 0, spinT: 0, okT: 0, hitSeq: rc.car.hitEvent, inc: null, delta: 1, below: 0, lapAtRestart: null, failure: null }; this.watch.set(rc.id, x); }
    return x;
  }

  private setState(st: RCState, now: number) {
    if (st === this.state) return;
    const prev = this.state;
    this.state = st; this.since = now; this.radioSeq++;
    const s = this.session;
    // (VSC / SC / their ends: the big banner says it — no second toast with the same words under it)
    if (st === 'vsc') { for (const rc of s.cars) { const w = this.w(rc); w.delta = 1.5; w.below = 0; } }
    else if (st === 'sc') { for (const rc of s.cars) { const w = this.w(rc); w.delta = 1.5; w.below = 0; } }
    else if (st === 'green') { s.say('rc.green', 'good', undefined, 3); this.greenAt = now; void prev; }
  }

  // ------------------------------------------------------------------------------------------------------------------
  /** v59: the highest gear this car may use now (undefined = all 8) */
  gearCap(id: number): number | undefined { return this.gearCaps.get(id); }

  tick(dt: number) {
    const s = this.session, race = s.race;
    // (v61: the SC is in its pit spot from the start — parked there before the lights go out)
    if (race && !this.mirror) { this.ensureParkedSc(); this.syncScBody(); }
    if (!race || !race.started || race.phase === 'done') { this.flags.clear(); this.gearCaps.clear(); return; }
    const now = s.wallTime;
    if (!this.mirror && this.pendingNeutral) {
      if (this.pendingNeutral === 'sc') this.deploySc(now); else this.setState('vsc', now);
      this.pendingNeutral = null;
    }
    if (!this.mirror) {
      this.detect(dt, now);
      this.failures(now);
      this.decide(now);
    }
    this.ensureParkedSc();
    this.moveSc(dt, now);
    this.syncScBody();
    this.scContacts(now);
    this.assign(dt, now);
    this.playerRules(dt, now);
  }

  // ---------- 1. incidents and yellow flags ----------
  private detect(dt: number, now: number) {
    const s = this.session, t = s.track;
    for (const rc of s.cars) {
      if (rc.gone || rc.cleared || rc.finished || rc.scripted) continue;
      const c = rc.car, w = this.w(rc);
      const pit = inPitLane(t, c);
      const v = Math.hypot(c.u, c.v);
      const i = c.trackIdx;
      const onTrack = Math.abs(c.d) < t.hw[i] + 0.3;
      // stopped (the grid, the pit lane and a pit stop excluded; held up in a queue of cars is no incident)
      let queued = false;
      if (!pit && v < 4) for (const o of s.cars) {
        if (o === rc || o.gone || o.cleared) continue;
        const ds = wrapS(o.car.s - c.s, t.length);
        if (ds > 0.5 && ds < 22 && Math.abs(o.car.d - c.d) < 4 && !o.damage.retired) { queued = true; break; }
      }
      // a queue never stands still long, nor does a car on its way to the pits: after 20 s it counts as stopped
      if (!pit && v < 4 && (queued || rc.ai?.pit)) w.queueT = (w.queueT ?? 0) + dt; else w.queueT = 0;
      if (!pit && v < 4 && ((!rc.ai?.pit && !queued) || (w.queueT ?? 0) > 20)) w.stopT += dt; else w.stopT = 0;
      // spinning / sideways / facing the wrong way
      const beta = v > 5 ? Math.abs(Math.atan2(c.v, Math.abs(c.u))) : 0;
      const he = Math.abs(wrap(c.yaw - Math.atan2(t.tx[i], t.tz[i])));
      if (!pit && (beta > 0.8 || (he > 1.3 && v > 2))) w.spinT += dt; else w.spinT = 0;
      // heavy impact
      let impact = false;
      if (c.hitEvent !== w.hitSeq) { w.hitSeq = c.hitEvent; if ((c.hit ?? 0) > 12) impact = true; }
      const trouble = w.stopT > 2 || w.spinT > 0.2 || impact || rc.damage.retired || !!w.failure;
      if (trouble) {
        w.okT = 0;
        const kind: Incident['kind'] = w.failure ? 'failure' : w.stopT > 2 || rc.damage.retired ? 'stop' : impact ? 'impact' : 'spin';
        if (!w.inc) {
          w.inc = { id: ++this.incSeq, carId: rc.id, kind, s: c.s, onTrack: w.failure ? w.failure.onTrack : onTrack, since: now, seen: now, decided: false, clearAt: null, cleared: false };
          this.incidents.push(w.inc);
        } else {
          const inc = w.inc;
          inc.seen = now; inc.s = c.s; inc.onTrack = w.failure ? w.failure.onTrack : onTrack;
          if (kind === 'stop' || kind === 'failure') inc.kind = kind;
        }
      } else if (w.inc) {
        w.okT += dt;
        // back on its way for 4 s: the incident is over (the yellow goes); the car races on
        if (w.okT > 4) { w.inc.cleared = true; w.inc.clearAt = null; w.inc = null; }
      }
    }
    // v61: every car out of the race (crashed, broken, disqualified — the player's too) is taken off the track 40 s
    // after it retired, wherever it stopped
    for (const rc of s.cars) {
      if (!rc.damage.retired || rc.cleared || rc.kind === 'remote' || rc.finished) { this.retiredAt.delete(rc.id); continue; }
      const at = this.retiredAt.get(rc.id) ?? now;
      this.retiredAt.set(rc.id, at);
      if (now - at >= RETIRED_CLEAR_S) {
        const inc = this.incidents.find((x) => x.carId === rc.id && !x.cleared) ?? null;
        this.clearCar(rc, inc);
      }
    }
    // marshals: an incident whose car stays stopped is cleared after its time (car hidden, out of the physics)
    for (const inc of this.incidents) {
      if (inc.cleared) continue;
      const rc = s.cars.find((r) => r.id === inc.carId);
      if (!rc) { inc.cleared = true; continue; }
      if (inc.clearAt !== null && now >= inc.clearAt) {
        // the marshals take only a car that is out (retired, broken down, or still standing there)
        const w = this.watch.get(rc.id);
        if (rc.damage.retired || w?.failure || (w && w.stopT > 5)) this.clearCar(rc, inc);
        else { inc.cleared = true; if (w) w.inc = null; }
      }
    }
    this.incidents = this.incidents.filter((x) => !x.cleared || now - x.seen < 1);
    // yellow sectors
    this.yellow.fill(0);
    for (const inc of this.incidents) {
      if (inc.cleared) continue;
      const lvl = inc.onTrack && (inc.kind === 'stop' || inc.kind === 'failure' || inc.kind === 'spin') ? 2 : 1;
      const k = this.miniOf(inc.s), kb = (k - 1 + this.nMini) % this.nMini;
      this.yellow[k] = Math.max(this.yellow[k], lvl);
      this.yellow[kb] = Math.max(this.yellow[kb], 1);
    }
  }

  private clearCar(rc: RaceCar, inc: Incident | null) {
    if (inc) inc.cleared = true;
    const w = this.watch.get(rc.id); if (w) { w.inc = null; w.failure = null; }
    // (v61: the player's car too — it no longer stays on the track after a crash; remote cars are their owners')
    if (rc.kind === 'remote' || rc.cleared) return;
    rc.cleared = true;
    if (!rc.damage.retired) rc.damage.retired = true;
    if (rc.ai) rc.ai.retired = true;
    rc.scripted = true;
    const t = this.session.track, c = rc.car;
    this.session.world?.removeCar(c);
    c.u = 0; c.v = 0; c.r = 0;
    const side = Math.sign(c.d || 1), i = c.trackIdx;
    c.d = side * (t.hw[i] + 30);
    c.x = t.px[i] + t.nx[i] * c.d; c.z = t.pz[i] + t.nz[i] * c.d;
  }

  // ---------- mechanical failures (real / many) ----------
  private failures(now: number) {
    const s = this.session, race = s.race!, fp = this.failurePlan;
    if (!fp || fp.done) return;
    const leader = race.order[0];
    if (!leader || leader.timer.progress < fp.at || this.neutralised) return;
    const cand = s.cars.filter((rc) => rc.ai && !rc.finished && !rc.damage.retired && !rc.ai.pit && !inPitLane(s.track, rc.car) && rc.car.u > 20);
    if (!cand.length) return;
    fp.done = true;
    const rc = cand[Math.floor(this.rng() * cand.length)];
    const onTrack = this.rng() < (this.setting === 'many' ? 0.6 : 0.4);
    const w = this.w(rc);
    w.failure = { onTrack, side: Math.sign(rc.car.d || (this.rng() < 0.5 ? 1 : -1)), t0: now };
    rc.mods.power = 0.05;
    s.say('rc.failure', 'warn', rc.name, 4);
  }

  /** tests: a mechanical failure on this car now (pulls over, or stops on the track) */
  forceFailure(rc: RaceCar, onTrack: boolean) {
    const w = this.w(rc);
    w.failure = { onTrack, side: Math.sign(rc.car.d || 1), t0: this.session.wallTime };
    rc.mods.power = 0.05;
    if (this.failurePlan) this.failurePlan.done = true;
  }
  /** tests / HUD */
  get unlapping() { return this.unlap; }

  // ---------- 2 / 3. deciding VSC / SC, ending them ----------
  private decide(now: number) {
    const s = this.session, race = s.race!;
    // new incidents that persist (a car stopped 4 s, a failure that has come to a stop)
    for (const inc of this.incidents) {
      if (inc.cleared || inc.decided) continue;
      const stopped = (inc.kind === 'stop' || inc.kind === 'failure') && now - inc.since > 4;
      if (!stopped) continue;
      const rc = s.cars.find((r) => r.id === inc.carId);
      const w = rc && this.watch.get(rc.id);
      if (!rc || !w) continue;
      const crashed = !!rc.damage.last && rc.damage.last.g > 10 && now - rc.damage.last.at < 20;
      const he = Math.abs(wrap(rc.car.yaw - Math.atan2(s.track.tx[rc.car.trackIdx], s.track.tz[rc.car.trackIdx])));
      const real = rc.damage.retired || !!w.failure || crashed || rc.car.offTrack || he > 1.2 || w.stopT > 12;
      if (!real || w.stopT < 3) continue;
      if (inc.kind === 'failure' && w && w.stopT < 1.5) continue;     // still rolling to a stop
      inc.decided = true;
      if (rc?.ai && (inc.kind === 'failure' || rc.damage.retired)) { rc.ai.retired = true; rc.damage.retired = true; }
      if (this.setting === 'off') { inc.clearAt = now + 40; continue; }
      const prob = s.track.data.gameplay?.safetyCarProbability ?? 0.3;
      // a second car stopped within 300 m (a multi-car accident) → SC
      const multi = this.incidents.some((o) => o !== inc && !o.cleared && o.decided && (o.kind === 'stop' || o.kind === 'failure') && Math.abs(wrapS(o.s - inc.s, s.track.length)) < 300);
      const many = this.setting === 'many';
      if (this.state === 'sc' || this.state === 'scIn') { inc.clearAt = now + 45; continue; }
      if (inc.onTrack || multi) {
        if (many || this.rng() < 0.35 + 0.6 * prob) { this.deploySc(now); inc.clearAt = now + 55 + this.rng() * 20; continue; }
      }
      if (this.state === 'vsc' || this.state === 'vscEnd') { inc.clearAt = now + 30; this.setState('vsc', now); continue; }
      if (many || this.rng() < 0.3 + 0.5 * prob) { this.setState('vsc', now); inc.clearAt = now + 28 + this.rng() * 14; continue; }
      inc.clearAt = now + 40;
    }
    const open = this.incidents.some((x) => !x.cleared && x.decided);
    // VSC: ends 12 s after the last car is cleared
    if (this.state === 'vsc' && !open && now - this.since > 15) this.setState('vscEnd', now);
    if (this.state === 'vscEnd' && now - this.since > 12) {
      if (open) this.setState('vsc', now);
      else this.setState('green', now);
    }
    // SC: in this lap once the track is clear, the queue formed, the lapped cars through (or 2 laps max)
    if (this.state === 'sc' && this.sc) {
      const L = s.track.length;
      const queued = this.queueFormed();
      this.scQueued = queued;
      if (queued && !this.unlapDone && now - this.scDeployed > 20) this.startUnlap();
      const minT = Math.max(45, (L / 60) * 1.0);
      const ready = !open && queued && this.unlap.size === 0 && now - this.scDeployed > minT;
      const tooLong = now - this.scDeployed > (L / 40) * 2.2;
      if ((ready || (tooLong && !open)) && !this.scInAnnounced) {
        this.scInAnnounced = true;
        this.setState('scIn', now);
        this.sc.lights = false;
      }
    }
    // restart: SC gone → the leader sets the pace, green at the control line
    if (this.state === 'scIn' && this.sc?.phase === 'gone') {
      const leader = race.order.find((rc) => !rc.damage.retired && !rc.cleared);
      if (leader) {
        const w = this.w(leader);
        if (w.lapAtRestart === null) for (const rc of s.cars) this.w(rc).lapAtRestart = rc.timer.lap;
        if (leader.timer.lap > (w.lapAtRestart ?? leader.timer.lap)) { this.setState('green', now); if (!this.sc?.park) this.sc = null; this.restartLeaderGo = false; }
        else if (!this.restartLeaderGo && leader.car.s > s.track.length - 380 - this.rng() * 120) this.restartLeaderGo = true;
      }
    }
    void race;
  }

  /**
   * v61: where the Safety car waits — in the pit lane, 50 m past the last garage, on the garage side of the lane (the
   * fast lane stays free: the cars leaving their box drive past it). null without a pit lane.
   */
  scPark(): { s: number; d: number } | null {
    const t = this.session.track, p = t.pit;
    if (!p || !p.garages.length) return null;
    const L = t.length, inLane = (x: number) => wrapS(x - p.entryS, L);
    const last = p.garages.reduce((m, g) => (inLane(g.s) > inLane(m.s) ? g : m), p.garages[0]);
    const span = inLane(p.exitS);
    const sPark = p.entryS + Math.min(inLane(last.s) + 50, span - 25);
    const i = Math.floor(wrapS(sPark, L) / t.spacing) % t.n;
    return { s: wrapS(sPark, L), d: p.side * Math.max(p.center[i], p.outer[i] - 1.3) };
  }
  /** the SC parked in its spot (created once per race, kept for the whole race) */
  private ensureParkedSc() {
    const s = this.session;
    if (this.sc || this.mirror || this.setting === 'off' || !s.race) return;
    const pk = this.scPark();
    if (!pk) return;
    const car = createCarState(s.track, pk.s, pk.d);
    this.sc = { car, phase: 'gone', prog: 0, lights: false, v: 0, park: 'parked', gear: 1, rpm: 750 };
  }
  /** v61: the SC's body in the physics world (kinematic: the cars hit it, it does not move) */
  private scBody: CarState | null = null;
  /** v61: when each car went out of the race (taken off the track RETIRED_CLEAR_S later) */
  private retiredAt = new Map<number, number>();
  /** the field is queued behind the SC (it may then use its full straight-line speed) */
  private scQueued = false;
  private syncScBody() {
    const w = this.session.world, c = this.sc?.car ?? null;
    if (!w || c === this.scBody) return;
    if (this.scBody) w.removeCar(this.scBody);
    this.scBody = c;
    if (c) w.addCar(c, SC_SPEC as unknown as Parameters<typeof w.addCar>[1], true);
  }

  private deploySc(now: number) {
    const s = this.session, t = s.track, race = s.race!, L = t.length;
    if (this.state === 'sc' || this.state === 'scIn') return;
    const leader = race.order.find((rc) => !rc.damage.retired && !rc.cleared && !rc.finished);
    if (!leader) return;
    this.ensureParkedSc();
    if (this.sc && t.pit) {
      // v61: it always leaves from the pit lane (never appears on the track): lights on, it waits in its spot for the
      // moment it can come out ahead of the leader (moveSc)
      this.sc.phase = 'wait'; this.sc.lights = true; this.scQueued = false;
      if (this.sc.park === 'parked') this.sc.park = null;
    } else {
      // (a circuit without a pit lane: as before, 120 m ahead of the leader)
      const ls = leader.car.s, sPos = ls + 120;
      const jS = Math.floor((((sPos % L) + L) % L) / t.spacing) % t.n;
      const car = createCarState(t, sPos, t.racing.offset[jS]);
      this.sc = { car, phase: 'out', prog: 0, lights: true, v: Math.max(20, leader.car.u * 0.7) };
      car.u = this.sc.v;
    }
    this.scDeployed = now; this.scInAnnounced = false; this.unlap.clear(); this.unlapDone = false; this.restartLeaderGo = false;
    for (const rc of s.cars) this.w(rc).lapAtRestart = null;
    this.setState('sc', now);
  }

  /** every running car (not in the pit lane, not passing the queue) within ~3 s of the car ahead */
  private queueFormed() {
    // (cars physically just in front of the SC — lapped cars it came out behind — come round to the tail later;
    // the queue is the chain behind it within 60 % of a lap, with at least half of the running cars in it)
    const L = this.session.track.length;
    // (v61: only behind the SC on the track — not while it still waits in the pit lane)
    if (!this.sc || (this.sc.phase !== 'out' && this.sc.phase !== 'in')) return false;
    const q = this.queue().filter((rc) => this.sc && this.distBehind(rc.car, this.sc.car) < L * 0.6);
    if (!q.length || !this.sc) return false;
    let prev = this.sc.car;
    for (const rc of q) {
      const gap = this.distBehind(rc.car, prev);
      if (gap > Math.max(70, QUEUE_GAP * 3.5)) return false;
      prev = rc.car;
    }
    return q.length >= Math.ceil(this.queue().length / 2);
  }
  /** cars in the queue behind the SC, nearest first (physical order on the lap) */
  private queue(): RaceCar[] {
    const s = this.session;
    if (!this.sc) return [];
    const sc = this.sc.car;
    // (v58: not a car standing in its garage / moved by a script, nor one far off the track — nobody queues behind those)
    return s.cars.filter((rc) => !rc.gone && !rc.cleared && !rc.damage.retired && !rc.finished && !rc.scripted && !this.unlap.has(rc.id) && !inPitLane(s.track, rc.car) && !rc.ai?.pit && Math.abs(rc.car.d) < (s.track.hw[rc.car.trackIdx] ?? 6) + 8)
      .sort((a, b) => this.distBehind(a.car, sc) - this.distBehind(b.car, sc));
  }
  /** how far `car` is behind `ahead` along the lap (0 … L) */
  private distBehind(car: CarState, ahead: CarState) { return wrapS(ahead.s - car.s, this.session.track.length); }

  private startUnlap() {
    this.unlapDone = true;
    const s = this.session, race = s.race!, q = this.queue();
    const lead = race.order[0];
    if (!lead || !this.sc) return;
    // lapped cars physically between the SC and the last lead-lap car overtake the queue and the SC
    let lastLeadIdx = -1;
    q.forEach((rc, k) => { if (lead.timer.progress - rc.timer.progress < s.track.length * 0.5) lastLeadIdx = k; });
    const tail = q[lastLeadIdx];
    if (!tail) return;
    const dTail = this.distBehind(tail.car, this.sc.car);
    let any = false;
    for (let k = 0; k < lastLeadIdx; k++) {
      const rc = q[k];
      if (lead.timer.progress - rc.timer.progress < s.track.length * 0.5) continue;
      const dCar = this.distBehind(rc.car, this.sc.car);
      this.unlap.set(rc.id, rc.timer.progress + dCar + (s.track.length - dTail) - 25);
      any = true;
    }
    if (any) s.say('rc.unlap', 'info', undefined, 4);
  }

  // ---------- the Safety car itself ----------
  /**
   * v61 driving: the road car's own performance (535 PS, 8-speed, 21" tyres — docx table) instead of a share of the
   * F1 pace: flat out on the straights up to the end of 6th gear, corners at the speed its road tyres can hold,
   * braking planned ahead; 500 m before an incident it slows to pass it at ~80 km/h. Out of its pit spot it obeys
   * the pit speed limit, joins the track at the pit exit and goes back down the pit lane to its spot after the in-lap.
   */
  private moveSc(dt: number, now: number) {
    const sc = this.sc;
    if (!sc) return;
    if (sc.phase === 'gone' && sc.park !== 'driving' && sc.park !== 'parked') return;
    const s = this.session, t = s.track, L = t.length, race = s.race!, c = sc.car, pit = t.pit;
    // (the pose before this step: the scene draws between the two — the SC moved in 60 Hz steps and jerked)
    sc.prevPose ??= { x: c.x, y: c.y, z: c.z, yaw: c.yaw };
    sc.prevPose.x = c.x; sc.prevPose.y = c.y; sc.prevPose.z = c.z; sc.prevPose.yaw = c.yaw;
    const leader = race.order.find((rc) => !rc.damage.retired && !rc.cleared && !rc.finished && !this.unlap.has(rc.id));
    const pk = this.scPark();
    const laneSpan = pit ? wrapS(pit.exitS - pit.entryS, L) : 0;
    const inLaneAt = (ss: number) => !!pit && wrapS(ss - pit.entryS, L) <= laneSpan;
    const inLane = inLaneAt(c.s) && (sc.phase === 'wait' || sc.park != null || (sc.phase === 'out' && c.u < 60 && Math.abs(c.d) > (t.hw[c.trackIdx] ?? 6) - 0.5));
    // ---- the speed it wants
    let vT = Infinity;
    // (until the field has queued up behind it, it runs at ~60 % of the F1 pace — the cars held in 7th gear must be
    // able to catch it; then its own pace: corners at what its tyres hold, straights to the end of 6th gear)
    const catchK = this.scQueued ? Infinity : 0.6;
    for (let ahead = 0; ahead <= 260; ahead += 10) {
      const k = Math.floor(wrapS(c.s + ahead, L) / t.spacing) % t.n;
      const vk = Math.min(scCornerV(t, k), Math.max(12, t.racing.speed[k] * catchK));
      vT = Math.min(vT, Math.sqrt(vk * vk + 2 * SC_BRAKE * ahead));
    }
    // flat out to the end of 6th gear — once the field is queued behind it; before that the cars catching it are
    // held in 7th gear (v59 rule), so it stays at ~235 km/h on the straights or nobody could ever catch it
    vT = Math.min(vT, this.scQueued ? SC_V6 : SC_V_CATCH);
    // incidents: from 500 m before, down to ~80 km/h past it (a hazard on the track)
    for (const inc of this.incidents) {
      if (inc.cleared) continue;
      const dd = wrapS(inc.s - c.s, L);
      const past = wrapS(c.s - inc.s, L);
      if (dd <= 500) vT = Math.min(vT, Math.sqrt(SC_INC_V ** 2 + 2 * 2.5 * Math.max(0, dd - 60)));
      else if (past < 100) vT = Math.min(vT, SC_INC_V);
    }
    if (sc.phase === 'wait') {
      // in its spot until it can come out AHEAD of the leader: the leader still far enough from the pit exit for the
      // SC to get there first (pit limit + the run-out), and not just past it (it would come out behind the leader)
      vT = 0;
      if (sc.park === 'driving') vT = this.toSpotV(c, pk);
      else if (leader && pit) {
        // (its spot is past the speed-limit line: ~35 m/s on average to the exit, plus pulling away)
        const toExitSc = wrapS(pit.exitS - c.s, L);
        const [l0, l1] = pit.limitS;
        const inLimit = wrapS(c.s - l0, L) <= wrapS(l1 - l0, L) ? wrapS(l1 - c.s, L) : 0;
        const tOut = inLimit / PIT_LIMIT + (toExitSc - inLimit) / 35 + 3;
        const toExitL = wrapS(pit.exitS - leader.car.s, L);
        const need = tOut * Math.max(20, leader.car.u) + 60;
        // (the SC period's clocks — when to let the lapped cars by, when it may come in — run from here)
        if (toExitL > need && toExitL < need + Math.min(450, L * 0.15)) { sc.phase = 'out'; sc.park = null; this.scDeployed = now; }
      }
    } else if (sc.phase === 'gone' && sc.park === 'driving') {
      vT = this.toSpotV(c, pk);
      if (pk && wrapS(c.s - pk.s, L) < 2 && sc.v < 1) { sc.park = 'parked'; sc.v = 0; sc.a = 0; }
    } else if (sc.phase === 'gone' && sc.park === 'parked') {
      vT = 0;
    } else if (leader && sc.phase !== 'in') {
      // the leader far behind: wait for it (as a real SC slows to pick the field up) — eased in over 200 m, no step
      // (v61: the further back the leader, the slower it goes — down to ~60 km/h — so the pick-up takes seconds, not
      // a lap)
      const gap = this.distBehind(leader.car, c);
      if (gap > 250 && gap < L * 0.97) vT = Math.min(vT, Math.max(16, 55 - (gap - 250) / 35));
    }
    // the pit speed limit in the lane
    if (inLaneAt(c.s) && pit && (sc.park != null || sc.phase === 'wait' || sc.phase === 'out')) {
      const [l0, l1] = pit.limitS;
      if (wrapS(c.s - l0, L) <= wrapS(l1 - l0, L)) vT = Math.min(vT, PIT_LIMIT);
    }
    if (this.state === 'scIn' && sc.phase === 'out') sc.phase = 'in';
    // into the pit lane at the pit speed (braking for it before the entry)
    if (pit && sc.phase === 'in') { const toIn = wrapS(pit.entryS - c.s, L); if (toIn < 600) vT = Math.min(vT, Math.sqrt(PIT_LIMIT ** 2 + 2 * 4.5 * Math.max(0, toIn - 20))); }
    // v61: never into another car (any touch disqualifies the car it touches): a car ahead in its path — it follows
    // it (in the pit lane it waits behind it), a car standing on the track it passes on the side with room
    let dodge: number | null = null;
    if (sc.v > 0.1 || vT > 0) {
      for (const rc of s.cars) {
        if (rc.gone || rc.cleared || rc.scripted) continue;
        const o = rc.car, gap = wrapS(o.s - c.s, L);
        if (gap > 120 || gap < 0.5) continue;
        if (Math.abs(o.d - c.d) > 2.6) continue;
        const free = gap - 7.5;
        const laneHere = inLaneAt(c.s) && (sc.park != null || sc.phase === 'wait' || inLane);
        // (a car going nearly its speed: follow it; a car crawling — damaged, to the pits — or standing: go round it)
        const crawling = o.u < Math.max(5, 0.55 * Math.min(vT, 40));
        if (laneHere || !crawling) vT = Math.min(vT, Math.max(0, Math.max(0, o.u) + free * 0.6), Math.sqrt(2 * 5 * Math.max(0, free)) + Math.max(0, o.u));
        else {
          // standing on the track: round it — on the side with more room — at the incident speed
          const hw = t.hw[o.trackIdx] ?? 6;
          const left = hw - 1.2 - o.d, right = o.d + hw - 1.2;
          dodge = left > right ? Math.min(o.d + 2.8, hw - 1.2) : Math.max(o.d - 2.8, -hw + 1.2);
          vT = Math.min(vT, Math.max(SC_INC_V * 0.6, Math.max(0, o.u) + 12, Math.sqrt(SC_INC_V ** 2 + 2 * 3 * Math.max(0, gap - 40))));
        }
      }
    }
    // merging at the pit exit: the cars on the track have priority — it waits at the end of the lane until the
    // stretch behind the exit is clear (a car closing in on the exit within ~4 s)
    if (pit && sc.phase === 'out' && inLane) {
      const toExit = wrapS(pit.exitS - c.s, L);
      if (toExit < 90) {
        const busy = s.cars.some((rc) => !rc.gone && !rc.cleared && !rc.damage.retired && !inPitLane(t, rc.car) && Math.abs(rc.car.d) < (t.hw[rc.car.trackIdx] ?? 6) + 3
          && (() => { const back = wrapS(pit.exitS - rc.car.s, L), ahead = wrapS(rc.car.s - pit.exitS, L); return (back < Math.max(60, rc.car.u * 4.5)) || ahead < 25; })());
        if (busy) vT = Math.min(vT, Math.sqrt(2 * 4 * Math.max(0, toExit - 12)));
      }
    }
    // ---- longitudinal: what the car can do (power, drag, brakes), the acceleration changing smoothly (≤ 12 m/s³)
    const aPow = Math.min(8.5, (SC_POWER / Math.max(sc.v, 4)) / SC_MASS) - (0.5 * 1.2 * SC_CDA * sc.v * sc.v) / SC_MASS - 0.15;
    const aWant = Math.max(-SC_BRAKE * 1.3, Math.min(aPow, (vT - sc.v) * 1.5));
    sc.a = (sc.a ?? 0) + Math.max(-14 * dt, Math.min(14 * dt, aWant - (sc.a ?? 0)));
    sc.v = Math.max(0, sc.v + sc.a * dt);
    if (sc.v === 0 && sc.a < 0) sc.a = 0;
    // gearbox (sound): 8 speeds, up at 6 800 rpm, down at 3 000
    {
      const g = sc.gear ?? 1;
      let ng = g;
      const rpmAt = (gg: number) => (sc.v / SC_WHEEL_R) * SC_GEARS[gg - 1] * SC_FINAL * 60 / (2 * Math.PI);
      if (rpmAt(g) > 6800 && g < 8) ng = g + 1; else if (g > 1 && rpmAt(g - 1) < 4200 && rpmAt(g) < 3000) ng = g - 1;
      sc.gear = ng; sc.rpm = Math.max(750, rpmAt(ng));
    }
    sc.prog += sc.v * dt;
    const sNew = wrapS(c.s + sc.v * dt, L);
    // into the pit lane at the entry: off duty, down the lane to its spot (no pit lane: out of sight before the line)
    if (sc.phase === 'in') {
      const goneAt = pit ? pit.entryS : L - 300;
      if (wrapS(sNew - goneAt, L) < 30 && wrapS(c.s - goneAt, L) > L - 30) {
        sc.phase = 'gone'; sc.lights = false; if (pit) sc.park = 'driving';
        s.say('rc.scGone', 'info', undefined, 3);
      }
    }
    c.s = sNew;
    // ---- across the track: the racing line on the track, the lane centre in the pit lane, its spot when parked
    const lineAt = (ss: number) => {
      const f = wrapS(ss, L) / t.spacing, j0 = Math.floor(f) % t.n, j1 = (j0 + 1) % t.n, w = f - Math.floor(f);
      return { j0, j1, w, off: t.racing.offset[j0] * (1 - w) + t.racing.offset[j1] * w, hw: t.hw[j0] * (1 - w) + t.hw[j1] * w };
    };
    const here = lineAt(c.s);
    // (v62: on the racing line — aimed a little ahead, the way a driver looks ahead; it trailed the line by ~1 s)
    let dWant = lineAt(c.s + Math.max(4, sc.v * 0.35)).off;
    if (pit && (inLane || sc.phase === 'wait' || sc.park != null)) {
      const parked = sc.park === 'parked' || (sc.phase === 'wait' && sc.park !== 'driving');
      // (rolling into its spot it moves over to the garage side over the last 40 m — past the last box — standing, it cannot move sideways)
      const toSpot = pk ? wrapS(pk.s - c.s, L) : 1e9;
      dWant = parked && pk ? pk.d : pk && sc.park === 'driving' && toSpot < 40 && toSpot < L - 5 ? pk.d : pit.side * pit.center[here.j0];
    } else if (pit && sc.phase === 'in' && wrapS(pit.entryS - c.s, L) < 350) dWant = pit.side * (here.hw - 1.5);
    if (dodge !== null && !inLane) dWant = dodge;
    // a car alongside (a lapped car going by, a car in the lane next to it): never towards it — away from it
    for (const rc of s.cars) {
      if (rc.gone || rc.cleared || rc.scripted) continue;
      const o = rc.car, ds = Math.abs(((o.s - c.s + L / 2) % L + L) % L - L / 2);
      if (ds > 5.5 || Math.abs(o.d - c.d) > 4.2) continue;
      const side = o.d > c.d ? 1 : -1;                     // the other car is on this side
      const lim = inLane ? (pit ? pit.side * pit.outer[here.j0] - 1.1 * pit.side : 0) : here.hw - 1.2;
      if (side > 0) dWant = Math.min(dWant, c.d, o.d - 3.4); else dWant = Math.max(dWant, c.d, o.d + 3.4);
      if (!inLane) dWant = Math.max(-lim, Math.min(lim, dWant));
    }
    // (sideways never faster than a quarter of its forward speed — at a standstill it slid across the track; in the
    // lane to / from its spot a little quicker, still never on the spot)
    { const step = (dWant - c.d) * Math.min(1, dt * (inLane ? 2 : 3)), lim = (inLane ? 0.35 : 0.3) * sc.v * dt; c.d += Math.max(-lim, Math.min(lim, step)); }
    // a point on its path: the centre line interpolated between the samples (it snapped to the 2 m samples)
    const at = (ss: number, dd: number) => {
      const q = lineAt(ss), a = q.j0, b = q.j1, w = q.w;
      const nx = t.nx[a] * (1 - w) + t.nx[b] * w, nz = t.nz[a] * (1 - w) + t.nz[b] * w;
      return { x: t.px[a] * (1 - w) + t.px[b] * w + nx * dd, y: t.py[a] * (1 - w) + t.py[b] * w, z: t.pz[a] * (1 - w) + t.pz[b] * w + nz * dd };
    };
    const p = at(c.s, c.d);
    // the heading: along its own path (2.5 m ahead, with the lane it is moving to), not the centre line's tangent
    const look = Math.max(2.5, sc.v * 0.12);
    const dAhead = c.d + Math.max(-0.25 * look, Math.min(0.25 * look, (dWant - c.d) * Math.min(1, (look / Math.max(sc.v, 1)) * 0.8)));
    const pa = at(c.s + look, dAhead);
    c.x = p.x; c.y = p.y; c.z = p.z;
    if (sc.v > 0.05 || !Number.isFinite(c.yaw)) {
      // (at most ~100°/s: a lane change from the pit side to the racing line turned it on the spot)
      const want = Math.atan2(pa.x - p.x, pa.z - p.z);
      let dy = want - c.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
      const maxR = (100 * Math.PI / 180) * dt;
      c.yaw += Math.max(-maxR, Math.min(maxR, dy));
    }
    c.trackIdx = here.j0; c.u = sc.v; c.v = 0; c.r = 0;
    c.time = now;
  }
  /**
   * v61: touching the Safety car — any contact, however light, anywhere (track, pit lane, in front of the garages) —
   * disqualifies the car (player and AI alike). Two boxes (the cars' footprints + 5 cm) overlapping = a contact.
   */
  private scContacts(now: number) {
    const sc = this.sc, s = this.session;
    if (!sc || this.mirror || (sc.phase === 'gone' && !sc.park)) return;
    const a = sc.car;
    // (the physics' own contact points with the SC's body, and the footprints within 12 cm — the solver keeps two
    // touching bodies a hair apart)
    const touched = new Set(s.world && this.scBody === a ? s.world.touching(a) : []);
    for (const rc of s.cars) {
      if (rc.dsq || rc.gone || rc.cleared || rc.scripted || rc.damage.retired || rc.kind === 'remote') continue;
      const c = rc.car;
      if ((c.x - a.x) ** 2 + (c.z - a.z) ** 2 > 49) continue;
      if (!touched.has(c) && !boxesTouch(a.x, a.z, a.yaw, SC_SPEC.width / 2 + 0.12, SC_SPEC.length / 2 + 0.12, c.x, c.z, c.yaw, rc.spec.width / 2, rc.spec.length / 2)) continue;
      rc.dsq = true;
      rc.damage.retired = true;
      if (rc.ai) rc.ai.retired = true;
      s.say('rc.dsqSc', 'bad', `#${rc.id + 1} ${rc.short}`, 6);
      if (rc === s.player && !s.retire) s.retire = { reason: 'Diskvalifikatsiya: Safety car bilan to‘qnashuv', reasonEn: 'Disqualified: contact with the Safety car', at: now };
    }
  }

  /** speed to roll down the pit lane to the spot and stop there */
  private toSpotV(c: CarState, pk: { s: number; d: number } | null) {
    if (!pk) return 0;
    const L = this.session.track.length, dd = wrapS(pk.s - c.s, L);
    if (dd > L - 5) return 0;
    return Math.min(PIT_LIMIT, Math.sqrt(2 * 3 * Math.max(0, dd - 0.5)));
  }

  /** v60: the Safety car's pose to draw, between the last two steps (alpha 0…1) */
  scRenderPose(alpha: number) {
    const sc = this.sc;
    if (!sc) return null;
    const c = sc.car, p = sc.prevPose ?? { x: c.x, y: c.y, z: c.z, yaw: c.yaw };
    let dy = c.yaw - p.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
    return { x: p.x + (c.x - p.x) * alpha, y: p.y + (c.y - p.y) * alpha, z: p.z + (c.z - p.z) * alpha, yaw: p.yaw + dy * alpha, a: sc.a ?? 0, v: sc.v };
  }

  // ---------- what every AI car does ----------
  private assign(dt: number, now: number) {
    const s = this.session, t = s.track, L = t.length;
    this.flags.clear();
    const st = this.state;
    const q = st === 'sc' || st === 'scIn' ? this.queue() : [];
    this.gearCaps.clear();
    if (st !== 'sc' && st !== 'scIn') this.caughtSet.clear();
    // restart: before the line the queue follows the leader; the leader free once it "goes"
    for (const rc of s.cars) {
      if (rc.kind === 'remote' || rc.gone || rc.cleared) continue;
      const w = this.w(rc);
      // v59: the gear cap (every car, the player too): VSC → 3rd gear at most; Safety car → 7th until it has caught
      // the SC / the queue (then the queue's pace) — see gearCap()
      if (st === 'vsc' || st === 'vscEnd') this.gearCaps.set(rc.id, VSC_GEAR);
      else if ((st === 'sc' || st === 'scIn') && !this.unlap.has(rc.id) && !inPitLane(t, rc.car)) {
        const k = q.indexOf(rc);
        const ahead = k === 0 ? (this.sc && this.sc.phase !== 'gone' && this.sc.phase !== 'wait' ? this.sc.car : null) : k > 0 ? q[k - 1].car : null;
        const caught = ahead !== null && this.distBehind(rc.car, ahead) < CAUGHT_M;
        const restartLeader = st === 'scIn' && this.sc?.phase === 'gone' && k === 0;
        if (!caught && !restartLeader) this.gearCaps.set(rc.id, SC_GEAR);
        if (caught) this.caughtSet.add(rc.id);
      }
      const f: AIFlag = { capK: 1, noOvertake: false, follow: null, followGap: QUEUE_GAP, lane: null };
      // yellow at or just ahead of the car
      const y = this.yellowAhead(rc.car.s, 150);
      if (y) { f.capK = y === 2 ? 0.85 : 0.9; f.noOvertake = true; }
      if (st === 'vsc' || st === 'vscEnd') { f.capK = Math.min(f.capK, VSC_K * 0.96); f.noOvertake = true; }
      if (st === 'sc' || st === 'scIn') {
        f.noOvertake = true;
        const k = q.indexOf(rc);
        const ahead = k === 0 ? (this.sc && this.sc.phase !== 'gone' && this.sc.phase !== 'wait' ? this.sc.car : null) : k > 0 ? q[k - 1].car : null;
        const gapTo = ahead ? this.distBehind(rc.car, ahead) : Infinity;
        if (this.unlap.has(rc.id)) {
          // a lapped car passing the queue: brisk, overtaking allowed, past the SC on its outside
          f.capK = 0.82; f.noOvertake = false;
          if (this.sc && Math.abs(wrapS(this.sc.car.s - rc.car.s, L)) < 35) f.lane = this.sc.car.d + (this.sc.car.d > 0 ? -3.2 : 3.2);
          if (rc.timer.progress >= this.unlap.get(rc.id)!) this.unlap.delete(rc.id);
        } else if (ahead && gapTo < 260) {
          // (v62: the first car keeps a longer gap to the SC itself — the SC slows hard for an incident and swings its tail
          // round on the racing line in a hairpin)
          f.follow = ahead; f.followGap = k === 0 ? QUEUE_GAP + 10 : QUEUE_GAP; f.capK = 1;
        }
        // (v62: tyres cooling under the SC — the cars whose tyres are below their window + 6 °C weave to warm them; the
        // ones still warm drive straight)
        if (!this.unlap.has(rc.id) && rc.tyres.temp < TYRES[rc.tyres.compound].optTemp[0] + 6) f.weave = true;
        // (far behind the queue: a little quicker, so a short lap's queue forms before the SC's time is up)
        else f.capK = Math.min(f.capK, (gapTo > 600 ? 0.9 : SC_CATCH_K) * 0.96);
        // restart: the leader alone sets the pace; it "goes" near the line
        if (st === 'scIn' && this.sc?.phase === 'gone' && k === 0) { f.follow = null; f.capK = this.restartLeaderGo ? 1 : 0.62; }
      }
      // after the restart: no overtaking until this car has crossed the control line
      if (st === 'green' && w.lapAtRestart !== null) {
        if (rc.timer.lap > w.lapAtRestart) w.lapAtRestart = null; else f.noOvertake = true;
      }
      // a car with a failure: power gone, it pulls over (or stops where it is)
      if (w.failure) {
        // coasting to a stop over ~8 s (no power), then the car stays where it stopped
        const k = Math.max(0, 1 - (now - w.failure.t0) / 11);
        f.capK = Math.min(f.capK, 0.45 * k);
        if (k === 0 && rc.ai && Math.abs(rc.car.u) < 2) rc.ai.retired = true;
        f.noOvertake = true; f.follow = null;
        const i = rc.car.trackIdx;
        // (on the track: the driver still pulls over to the edge of the asphalt — the racing line stays free; off it:
        // into the run-off)
        f.lane = w.failure.side * (w.failure.onTrack ? Math.max(0, t.hw[i] - 1.4) : t.hw[i] + 2.5);
      }
      { const cap = this.gearCaps.get(rc.id); if (cap) { const sp = rc.spec; f.vMax = (sp.maxRpm * 2 * Math.PI / 60) * sp.wheelRadius / (sp.gearRatios[cap - 1] * sp.finalDrive) * 0.97; } }
      this.flags.set(rc.id, f);
      if (rc.ai) rc.ai.flag = f;
      // VSC / SC delta (every car; shown for the player)
      if (st === 'vsc' || st === 'vscEnd' || ((st === 'sc' || st === 'scIn') && !f.follow)) {
        const i = rc.car.trackIdx, vRef = Math.max(8, t.racing.speed[i] * (st === 'sc' || st === 'scIn' ? SC_CATCH_K : VSC_K));
        if (!inPitLane(t, rc.car)) w.delta = Math.max(-9, Math.min(9, w.delta + dt - (Math.max(0, rc.car.u) * dt) / vRef));
      } else w.delta = Math.min(2, w.delta + dt * 0.5);
      void now;
    }
    // mirrors also keep the SC car's last state; nothing to do
  }

  // ---------- the player: overtaking under yellow / VSC / SC, the VSC delta ----------
  private playerRules(_dt: number, now: number) {
    const s = this.session, race = s.race!, me = s.player;
    if (me.finished || me.damage.retired || s.spectator) { this.giveBack = null; return; }
    const order = race.order.map((rc) => rc.id);
    const myPos = order.indexOf(me.id);
    const w = this.w(me);
    const restricted = this.neutralised || this.yellowAt(me.car.s) > 0 || w.lapAtRestart !== null;
    if (this.lastOrder.length && restricted) {
      const before = this.lastOrder.indexOf(me.id);
      if (before > myPos) {
        // the cars the player has just passed (not in the pit lane, not stopped, not passing the queue)
        for (let k = myPos + 1; k <= before && k < order.length; k++) {
          const o = race.order[k];
          if (!o || o.damage.retired || o.cleared || inPitLane(s.track, o.car) || o.ai?.pit || this.unlap.has(o.id) || Math.hypot(o.car.u, o.car.v) < 6) continue;
          if (!this.giveBack) { this.giveBack = { id: o.id, until: now + 12, name: o.short }; s.say('rc.giveBack', 'bad', o.short, 5); this.radioSeq++; }
        }
      }
    }
    // passing the Safety car itself
    if (this.sc && (this.sc.phase === 'out' || this.sc.phase === 'in') && !this.unlap.has(me.id) && !this.giveBack) {
      const L = s.track.length, rel = wrapS(me.car.s - this.sc.car.s, L);
      if (rel > 0 && rel < 25 && Math.abs(me.car.d - this.sc.car.d) < 6 && (me.car.u > this.sc.car.u)) {
        this.giveBack = { id: -1, until: now + 10, name: 'SC' }; s.say('rc.giveBack', 'bad', 'SC', 5); this.radioSeq++;
      }
    }
    if (this.giveBack) {
      const gb = this.giveBack;
      const back = gb.id === -1 ? (this.sc && this.sc.phase !== 'gone' ? wrapS(this.sc.car.s - me.car.s, s.track.length) < s.track.length / 2 : true)
        : order.indexOf(gb.id) >= 0 && order.indexOf(gb.id) < myPos;
      if (back) { this.giveBack = null; s.say('rc.placeBack', 'good', undefined, 2.5); }
      else if (now > gb.until) { this.addPenalty(me, now); this.giveBack = null; }
    }
    // (v59: no delta penalty any more — under VSC / before the SC queue the gear cap (3rd / 7th) limits the speed,
    // and nobody can break it; the delta is still shown)
    if (!this.neutralised) w.below = 0;
    this.lastOrder = order;
  }

  addPenalty(rc: RaceCar, now: number, sec = PENALTY, key: StringKey = 'rc.penalty') {
    this.penalties.set(rc.id, this.penaltyOf(rc.id) + sec);
    if (rc === this.session.player) { this.session.say(key, 'bad', `+${sec} s`, 6); this.radioSeq++; }
    void now;
  }

  /** v59: a race saved during a VSC / Safety car period continues with one (it ends the usual way) */
  resumeNeutral(kind: 'vsc' | 'sc') { this.pendingNeutral = kind; }
  private pendingNeutral: 'vsc' | 'sc' | null = null;

  // ---------- multiplayer ----------
  snapshot(): RCSnapshot {
    const y: number[] = [];
    this.yellow.forEach((v, k) => { if (v) y.push(k * 4 + v); });
    const sc = this.sc && this.sc.phase !== 'gone' ? [this.sc.car.s, this.sc.car.d, this.sc.v, (this.sc.lights ? 1 : 0) + (this.sc.phase === 'wait' ? 2 : 0)] as [number, number, number, number] : null;
    const cl = this.session.cars.filter((rc) => rc.cleared && rc.netId).map((rc) => rc.id);
    return { st: this.state, y, sc, cl, inc: this.incidents.filter((x) => !x.cleared).map((x) => [x.carId, x.s]) };
  }
  applySnapshot(p: RCSnapshot) {
    const now = this.session.wallTime, t = this.session.track;
    if (p.st !== this.state) this.setState(p.st, now);
    this.yellow.fill(0);
    for (const v of p.y) this.yellow[Math.floor(v / 4) % this.nMini] = v % 4;
    if (p.sc) {
      if (!this.sc) this.sc = { car: createCarState(t, p.sc[0], p.sc[1]), phase: 'out', prog: 0, lights: true, v: p.sc[2] };
      this.sc.car.s = p.sc[0]; this.sc.car.d = p.sc[1]; this.sc.v = p.sc[2]; this.sc.lights = (p.sc[3] & 1) === 1;
      this.sc.phase = p.sc[3] & 2 ? 'wait' : this.state === 'scIn' ? 'in' : 'out';
    } else if (this.sc) this.sc.phase = 'gone';
    for (const id of p.cl) { const rc = this.session.cars.find((r) => r.id === id); if (rc) rc.cleared = true; }
  }
}

function wrap(a: number) { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; }
/** positive modulo L */
export function wrapS(x: number, L: number) { return ((x % L) + L) % L; }
