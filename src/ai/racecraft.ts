/**
 * AI racecraft helpers: perception of the cars around (150 m ahead, 30 m behind), their predicted positions over the
 * next seconds, and the free lateral corridors across the track. Pure functions over track coordinates (lap
 * distance s, lateral offset d, + left of the centre line), used by AIDriver.plan().
 */
import type { BuiltTrack } from '../tracks/buildTrack';
import type { CarState } from '../physics/carPhysics';
import { inPitLane } from '../game/pit';

export const SEE_AHEAD = 150, SEE_BEHIND = 30;
/** prediction horizon (s) and step */
export const HORIZON = 2.4, H_STEP = 0.3;

/** One car as this driver sees it. */
export interface Seen {
  id: number;
  car: CarState;
  /** along the track, + ahead (m, centre to centre) */
  ds: number;
  /** lateral position now */
  d: number;
  /** lateral speed across the track (m/s, + to the left) */
  vd: number;
  /** its lateral speed apart from following the racing line (the line itself crosses the track), m/s */
  vdOff: number;
  /** speed along the track */
  vs: number;
  /** closing speed (ours − theirs along the track, > 0 = we are catching it) */
  closing: number;
  /** time to collision if both keep their current accelerations and it is in our path (s; Infinity otherwise) */
  ttc: number;
  /** its half width across the track: a car at an angle (sliding, spinning) takes up to half its length */
  halfW: number;
  /** out of control: spinning (yaw rate well beyond what its path needs) or far sideways */
  spinning: boolean;
}

/** A car's yaw rate beyond what following its path needs, and its slip angle: spinning / sideways (not cornering). */
export function outOfControl(t: BuiltTrack, c: CarState): boolean {
  // (going backwards / sideways at speed: out of control)
  if (c.u < -2) return true;
  const beta = Math.atan2(c.v, Math.max(1, c.u));
  const need = Math.abs(c.u * t.racing.curv[c.trackIdx]);
  return Math.abs(beta) > 0.45 || (Math.abs(c.r) > 0.8 && Math.abs(c.r) > need * 1.7 + 0.5 && Math.abs(beta) > 0.12);
}

const wrapAngle = (a: number) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

/** Speed along the track and across it (from the car's heading relative to the track and its body velocities). */
const tvA = { vs: 0, vd: 0 }, tvB = { vs: 0, vd: 0 };
export function trackVelocity(t: BuiltTrack, c: CarState, out = { vs: 0, vd: 0 }): { vs: number; vd: number } {
  const i = c.trackIdx;
  const he = wrapAngle(c.yaw - Math.atan2(t.tx[i], t.tz[i]));
  // body: u forward, v to the left; the track's left normal is +d
  const ch = Math.cos(he), sh = Math.sin(he);
  out.vs = c.u * ch - c.v * sh; out.vd = c.u * sh + c.v * ch;
  return out;
}

/**
 * The cars around: within SEE_AHEAD ahead and SEE_BEHIND behind (centre distance along the lap), with relative speed,
 * lateral position / speed and time-to-collision (for a car whose predicted lateral position comes within a car
 * width + `margin` of ours while we close on it).
 */
/** reused Seen records (one pool per output array): perception runs ~20× a second for every AI car, and fresh
 *  objects each time were most of the garbage the race made (garbage-collector pauses) */
const pools = new WeakMap<Seen[], Seen[]>();

export function perceive(t: BuiltTrack, me: CarState, others: { id: number; car: CarState }[], carLen: number, carW: number, out: Seen[]): Seen[] {
  out.length = 0;
  let pool = pools.get(out);
  if (!pool) { pool = []; pools.set(out, pool); }
  const L = t.length;
  const my = trackVelocity(t, me, tvA);
  // (the pit lane is walled off from the track: cars in it are not traffic for cars on the track, and back)
  const myPit = !!t.pit && inPitLane(t, me);
  for (const o of others) {
    if (t.pit && inPitLane(t, o.car) !== myPit) continue;
    // (beyond the walls — off the circuit altogether, e.g. a car taken off the track — is no traffic)
    { const q = o.car.trackIdx; if (Math.abs(o.car.d) > Math.max(t.wallL[q], t.wallR[q], t.hw[q]) + 3) continue; }
    let ds = o.car.s - me.s;
    if (ds > L / 2) ds -= L;
    if (ds < -L / 2) ds += L;
    if (ds > SEE_AHEAD || ds < -SEE_BEHIND) continue;
    const ov = trackVelocity(t, o.car, tvB);
    const closing = my.vs - ov.vs;
    let ttc = Infinity;
    const spinning = outOfControl(t, o.car);
    // relative acceleration along the track: both braking the same → no threat (a braking zone, not an emergency)
    const accel = (me.ax ?? 0) - (o.car.ax ?? 0);
    if (ds > 0 && (closing > 0.3 || accel > 2)) {
      const gap = Math.max(0, ds - carLen);
      // gap = closing·t + ½·accel·t²  (the first time the gap is used up; none = Infinity)
      let tc = Infinity;
      if (Math.abs(accel) < 1e-3) tc = closing > 0 ? gap / closing : Infinity;
      else {
        const disc = closing * closing + 2 * accel * gap;
        if (disc >= 0) { const r = (-closing + Math.sqrt(disc)) / accel; if (r >= 0) tc = r; }
      }
      if (tc < 4) {
        // lateral positions at that moment (the other car's drift is damped: drivers correct)
        const dO = o.car.d + ov.vd * tc * 0.7, dM = me.d + my.vd * tc * 0.5;
        const reach = carW / 2 + 0.35 + (spinning ? carLen / 2 : carW / 2);
        if (Math.abs(dO - dM) < reach || Math.abs(o.car.d - me.d) < reach) ttc = tc;
      }
    }
    const he = wrapAngle(o.car.yaw - Math.atan2(t.tx[o.car.trackIdx], t.tz[o.car.trackIdx]));
    // spinning: its tail sweeps a circle — the whole half length on every side
    // (a car cornering normally points along its path, not along the centre line: only its slip angle widens it)
    const beta = Math.atan2(o.car.v, Math.max(1, o.car.u));
    void he;
    const halfW = spinning ? carLen / 2 : (Math.abs(Math.sin(beta)) * carLen + Math.abs(Math.cos(beta)) * carW) / 2;
    const q = o.car.trackIdx, slope = (t.racing.offset[(q + 1) % t.n] - t.racing.offset[q]) / t.spacing;
    let e = pool[out.length];
    if (!e) { e = { id: 0, car: o.car, ds: 0, d: 0, vd: 0, vdOff: 0, vs: 0, closing: 0, ttc: 0, halfW: 0, spinning: false }; pool.push(e); }
    e.id = o.id; e.car = o.car; e.ds = ds; e.d = o.car.d; e.vd = ov.vd; e.vdOff = Math.max(-6, Math.min(6, ov.vd - slope * ov.vs));
    e.vs = ov.vs; e.closing = closing; e.ttc = ttc; e.halfW = halfW; e.spinning = spinning;
    out.push(e);
  }
  return out;
}

/**
 * The other car's lateral position τ s from now: it keeps following the racing line's movement across the track
 * (from where it is now) plus its own drift away from it, damped (drivers correct); kept on the track.
 */
export function predictD(t: BuiltTrack, o: Seen, tau: number): number {
  const i = o.car.trackIdx;
  const j = (i + Math.round((Math.max(0, o.vs) * tau) / t.spacing)) % t.n;
  const lim = Math.max(t.wallL[j], t.wallR[j], t.hw[j] + 3);
  const d = o.d + (t.racing.offset[j] - t.racing.offset[i]) + o.vdOff * tau * Math.max(0.3, 1 - tau * 0.3);
  return Math.max(-lim, Math.min(lim, d));
}

/**
 * Clearance of a planned lateral move: our car goes from `d0` towards `dGoal` at `rate` m/s across the track while
 * running at `vs` along it; each other car keeps its speed and drifts as predicted. Returns the smallest lateral gap
 * (m, side to side — negative = the cars would overlap) to any car that overlaps us along the track at that moment,
 * over the horizon; Infinity when nothing is ever alongside.
 */
/** (debug) the car that set the last corridorClearance() result */
export let lastWorst: { id: number; tau: number; rel: number; dO: number; dMe: number } | null = null;

export function corridorClearance(t: BuiltTrack, seen: Seen[], d0: number, dGoal: number, rate: number, vs: number, carLen: number, carW: number, horizon = HORIZON, ignoreId = -1, holdId = -1): number {
  let worst = Infinity;
  lastWorst = null;
  for (let tau = 0; tau <= horizon + 1e-6; tau += H_STEP) {
    const step = rate * tau;
    const dMe = d0 + Math.max(-step, Math.min(step, dGoal - d0));
    for (const o of seen) {
      if (o.id === ignoreId) continue;
      // along the track at τ: our nose / tail against theirs (+ a reaction margin growing with the closing speed)
      const rel = o.ds + (o.vs - vs) * tau;
      const along = carLen + 0.8 + Math.max(0, vs - o.vs) * 0.25;
      if (rel > along || rel < -carLen - 0.8) continue;
      // (`holdId`: a car we are alongside / about to be — it must leave us a car's width: its line as it is now)
      const dO = o.id === holdId ? o.d : predictD(t, o, tau);
      const gap = Math.abs(dO - dMe) - carW / 2 - o.halfW;
      if (gap < worst) { worst = gap; lastWorst = { id: o.id, tau, rel, dO, dMe }; }
    }
  }
  return worst;
}

/** How far to that side (+1 left, −1 right) the car's centre may go over the next `metres`: asphalt / wall − half a car − margin. */
export function sideLimit(t: BuiltTrack, i: number, side: number, metres = 60, carW = 1.9) {
  let m = Infinity;
  for (let j = 0; j <= metres / t.spacing; j += 2) {
    const q = (i + j) % t.n;
    m = Math.min(m, Math.min(t.hw[q], (side > 0 ? t.wallL[q] : t.wallR[q]) - 1.1) - carW / 2 - 0.5);
  }
  return Math.max(0, m);
}

/**
 * The free lateral corridors across the track ahead (left / centre / right thirds): for each, the best clearance a
 * move there would keep over the horizon. Used to choose between the racing line, the inside and the outside line.
 */
export function corridors(t: BuiltTrack, seen: Seen[], me: CarState, vs: number, rate: number, carLen: number, carW: number) {
  const i = me.trackIdx;
  const limL = sideLimit(t, i, 1, 60, carW), limR = sideLimit(t, i, -1, 60, carW);
  const out: { side: 'left' | 'centre' | 'right'; d: number; clear: number }[] = [];
  for (const [side, d] of [['left', limL * 0.85], ['centre', (limL - limR) / 2], ['right', -limR * 0.85]] as const) {
    out.push({ side, d, clear: corridorClearance(t, seen, me.d, d, rate, vs, carLen, carW) });
  }
  return out;
}
