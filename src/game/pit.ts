/**
 * Pit lane, pit boxes and garages.
 *
 *  - Every team has a garage beside the pit lane (track.pit.garages) and a pit box in front of it in the lane.
 *  - The pit limiter (80 km/h) works between the speed-limit lines while the car is in the lane.
 *  - Free practice starts with the car in its garage (on stands, tyre blankets on); "Trassaga chiqish" lowers it,
 *    a mechanic waves it out and it drives into the lane (scripted, no collisions) with the limiter on.
 *  - Coming back: stopping in the own pit box → in practice the car is pushed back into the garage and the garage
 *    menu opens again; in a race the crew changes the tyres (and a damaged front wing) at the box.
 *
 * Geometry (unsigned distances from the centre line, `side` = +1 left / −1 right):
 *   lane: center ± 5.5 (fast lane on the inner half, working lane / boxes on the outer half)
 *   garage: from the lane's outer edge (outer) to outer + GARAGE.depth, GARAGE.width wide along the track.
 */
import * as THREE from 'three';
import type { BuiltTrack } from '../tracks/buildTrack';
import type { CarState } from '../physics/carPhysics';

export const PIT_LIMIT = 80 / 3.6;
export { GARAGE, frameAt, pointAt, dsAlong } from '../tracks/garages';
import { GARAGE, pointAt, dsAlong, bayOffset } from '../tracks/garages';
/** how far (along the track) from its box the car counts as "in the box", and the speed to stop in it */
export const BOX_LEN = 4.0, BOX_SPEED = 3.0;

/**
 * A pit box: in the working lane right in front of one bay's door (two per garage: bay 0 for the team's first car,
 * bay 1 for its teammate). `s` = the box's own position along the lap, `gs` = its garage's centre.
 */
export interface PitBox { k: number; team: number; bay: 0 | 1; s: number; gs: number; i: number; boxD: number; garageD: number; side: 1 | -1 }

/** The pit boxes (two per garage), cached per track. */
const boxCache = new WeakMap<BuiltTrack, PitBox[]>();
export function pitBoxes(t: BuiltTrack): PitBox[] {
  let b = boxCache.get(t);
  if (b) return b;
  const p = t.pit;
  b = [];
  if (p) p.garages.forEach((g, k) => {
    for (const bay of [0, 1] as const) {
      const s = (g.s + bayOffset(bay) + t.length) % t.length;
      const i = Math.round(s / t.spacing) % t.n;
      b!.push({ k, team: g.team, bay, s, gs: g.s, i, side: p.side, boxD: p.side * (p.center[i] + 2.6), garageD: p.side * (p.outer[i] + GARAGE.depth / 2 - 0.4) });
    }
  });
  boxCache.set(t, b);
  return b;
}

/** A team's box (by index in TEAMS) for its first car (bay 0) or its teammate (bay 1); the first garage if none. */
export function teamBox(t: BuiltTrack, teamIndex: number, bay: 0 | 1 = 0): PitBox | null {
  const all = pitBoxes(t);
  return all.find((b) => b.team === teamIndex && b.bay === bay) ?? all.find((b) => b.bay === bay) ?? null;
}

/** Car in the pit lane (behind the pit wall, or on the entry / exit ramp beyond the track edge). */
export function inPitLane(t: BuiltTrack, c: CarState) {
  const p = t.pit;
  if (!p) return false;
  const i = c.trackIdx;
  if (!p.mode[i] || Math.sign(c.d) !== p.side) return false;
  const ad = Math.abs(c.d);
  if (t.data.roadUpgrade && ad > p.outer[i] + 0.2) return false;
  // on the ramps the lane starts at the track's white line (the pit entry / exit lines are not track limits)
  return p.mode[i] === 2 ? ad > p.inner[i] + 0.2 : ad > t.hw[i] + 0.3;
}
/** In the lane between the speed-limit lines: the 80 km/h limiter applies. */
export function inLimiterZone(t: BuiltTrack, c: CarState) {
  const p = t.pit;
  if (!p || !inPitLane(t, c)) return false;
  const [a, b] = p.limitS;
  const s = c.s;
  return a < b ? s >= a && s <= b : s >= a || s <= b;
}
/** Car stopped (or nearly) in this box. */
export function atBox(t: BuiltTrack, c: CarState, box: PitBox) {
  return inPitLane(t, c) && Math.abs(dsAlong(t, box.s, c.s)) < BOX_LEN && Math.abs(c.d - box.boxD) < 3.2 && Math.abs(c.u) < BOX_SPEED;
}

/* ------------------------------------------------------------------ scripted moves */

export interface PoseYaw { x: number; z: number; yaw: number }
/** Garage pose: in the middle of one of the garage's two bays (0 = the player's), nose towards the lane. */
export function garagePose(t: BuiltTrack, box: PitBox, bay: 0 | 1 = box.bay): PoseYaw {
  const p = pointAt(t, box.gs + bayOffset(bay), box.garageD);
  const toLane = -box.side;   // the lane is towards the track centre
  return { x: p.x, z: p.z, yaw: Math.atan2(p.nx * toLane, p.nz * toLane) };
}
/** Box pose: in the working lane in front of the garage, heading along the lap. */
export function boxPose(t: BuiltTrack, box: PitBox): PoseYaw {
  const p = pointAt(t, box.s, box.boxD);
  return { x: p.x, z: p.z, yaw: p.yaw };
}

/** A cubic Bézier between two poses (tangents along their headings); `at(u)` → position + heading. */
export function posePath(a: PoseYaw, b: PoseYaw, handle: number) {
  const p0 = new THREE.Vector2(a.x, a.z), p3 = new THREE.Vector2(b.x, b.z);
  const p1 = p0.clone().add(new THREE.Vector2(Math.sin(a.yaw), Math.cos(a.yaw)).multiplyScalar(handle));
  const p2 = p3.clone().sub(new THREE.Vector2(Math.sin(b.yaw), Math.cos(b.yaw)).multiplyScalar(handle));
  const curve = new THREE.CubicBezierCurve(p0, p1, p2, p3);
  const length = curve.getLength();
  return {
    length,
    at(u: number): PoseYaw {
      const q = curve.getPointAt(Math.min(1, Math.max(0, u)));
      const tg = curve.getTangentAt(Math.min(1, Math.max(0, u)));
      return { x: q.x, z: q.y, yaw: Math.atan2(tg.x, tg.y) };
    },
  };
}

/* ------------------------------------------------------------------ the stop itself */

/**
 * A pit stop's timeline (seconds from the car stopping): tyres only takes `tyreT` (2.3–3.0 s), a front wing change
 * adds `wingT` (≈ 8 s) before the car comes down. Steps:
 *   jacks up → wheel nuts off → old wheels off → new wheels on (the new set is fitted here) → nuts on
 *   → [front wing] → jacks down → release (green light / lollipop up).
 */
export const SERVICE_STEPS = ['jacks up', 'nuts off', 'wheels off', 'new wheels on', 'nuts on', 'front wing', 'jacks down', 'release'] as const;
export type ServiceStep = (typeof SERVICE_STEPS)[number];
export interface ServiceState { step: ServiceStep; lift: number; off: number; green: boolean; fitted: boolean; done: boolean }
export function serviceAt(t: number, tyreT: number, wingT: number): ServiceState {
  const total = tyreT + wingT;
  const ramp = (a: number, b: number) => Math.max(0, Math.min(1, (t - a) / (b - a)));
  const down0 = total - 0.42, down1 = total - 0.18;
  const lift = t < down0 ? ramp(0, 0.28) : 1 - ramp(down0, down1);
  const off = t < 0.95 ? ramp(0.62, 0.95) : 1 - ramp(0.95, 1.32);
  const step: ServiceStep = t < 0.28 ? 'jacks up' : t < 0.62 ? 'nuts off' : t < 0.95 ? 'wheels off' : t < 1.32 ? 'new wheels on'
    : t < 1.72 ? 'nuts on' : wingT > 0 && t < 1.72 + wingT ? 'front wing' : t < down0 ? 'nuts on' : t < down1 ? 'jacks down' : 'release';
  return { step, lift, off, green: t >= down1, fitted: t >= 0.95, done: t >= total };
}
