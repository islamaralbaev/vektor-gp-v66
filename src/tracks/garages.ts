/**
 * Garage row geometry beside the pit lane (procedural pits): each team garage is an open-fronted room from the
 * lane's outer edge to outer + depth, `width` wide along the lap, with a `door` wide opening onto the lane.
 * Used by the colliders, the visible garage shells and the pit logic.
 */
import type { BuiltTrack } from './buildTrack';

/**
 * A team garage: two bays (one per driver) behind two roller doors, split by a centre pillar.
 * `bay`: each bay's centre from the garage centre along the lap; `pillar`: the centre pillar's width.
 */
export const GARAGE = { width: 15.2, door: 13.2, depth: 14, height: 7.6, wall: 0.4, bay: 3.6, pillar: 0.7 } as const;
/** Along-lap offset of a bay from its garage's centre (bay 0 = the first driver's, upstream; bay 1 = the teammate's). */
export const bayOffset = (bay: 0 | 1) => (bay === 0 ? -GARAGE.bay : GARAGE.bay);

export const wrapS = (t: BuiltTrack, s: number) => ((s % t.length) + t.length) % t.length;
/** signed distance along the lap from a to b (−L/2 … L/2) */
export const dsAlong = (t: BuiltTrack, a: number, b: number) => { let d = b - a; if (d > t.length / 2) d -= t.length; if (d < -t.length / 2) d += t.length; return d; };

/** Interpolated centre-line frame at any distance s. */
export function frameAt(t: BuiltTrack, s: number) {
  const f = wrapS(t, s) / t.spacing;
  const i = Math.floor(f) % t.n, j = (i + 1) % t.n, u = f - Math.floor(f);
  const L = (a: Float32Array) => a[i] + (a[j] - a[i]) * u;
  const tx = L(t.tx), tz = L(t.tz), n = Math.hypot(tx, tz) || 1;
  return { x: L(t.px), y: L(t.py), z: L(t.pz), tx: tx / n, tz: tz / n, nx: -tz / n, nz: tx / n, i };
}
/** World point at distance s, signed lateral offset d (+ = left). */
export function pointAt(t: BuiltTrack, s: number, d: number) {
  const f = frameAt(t, s);
  // the track's own normal (nx, nz) is the left normal; recompute to stay consistent with the samples
  const nx = t.nx[f.i], nz = t.nz[f.i];
  return { x: f.x + nx * d, y: f.y, z: f.z + nz * d, yaw: Math.atan2(f.tx, f.tz), nx, nz };
}


/** Garage rooms of a procedural pit lane: centre distance s and the outer lane edge there (unsigned). */
export function garageRooms(t: BuiltTrack) {
  const p = t.pit;
  if (!p || t.data.pitLane) return [];
  return p.garages.map((g) => {
    const i = Math.round(g.s / t.spacing) % t.n;
    return { s: g.s, team: g.team, outer: p.outer[i] };
  });
}
/** Along-lap span [s0, s1] covered by the garage row (null without one); s1 may exceed the lap length. */
const rowCache = new WeakMap<BuiltTrack, [number, number] | null>();
export function garageRow(t: BuiltTrack): [number, number] | null {
  // (asked every physics step: computed once per track)
  if (rowCache.has(t)) return rowCache.get(t)!;
  const row = garageRowOf(t);
  rowCache.set(t, row);
  return row;
}
function garageRowOf(t: BuiltTrack): [number, number] | null {
  const r = garageRooms(t);
  if (!r.length) return null;
  const s0 = r[0].s - GARAGE.width / 2;
  let s1 = r[r.length - 1].s + GARAGE.width / 2;
  if (s1 < s0) s1 += t.length;
  return [s0, s1];
}
/** Is distance s inside the garage row (with an optional margin)? */
export function inGarageRow(t: BuiltTrack, s: number, margin = 0) {
  const row = garageRow(t);
  if (!row) return false;
  let x = s;
  while (x < row[0] - margin) x += t.length;
  return x <= row[1] + margin;
}
