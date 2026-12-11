/**
 * The circuit is 1 m wider than its 3D model: walls and fences move outward by the measured profile.shiftL/R
 * (0.5 m, less near buildings). Pure function shared by the scene (moves the model's vertices) and by
 * scripts/track-measure/colliders.mjs (builds the colliders from the moved geometry), so both always agree.
 */
import { profileAt, type BuiltTrack } from '../buildTrack';

export interface ShiftIndex { track: BuiltTrack; grid: Map<string, number[]>; G: number }

export function shiftIndex(track: BuiltTrack): ShiftIndex {
  const G = 20, grid = new Map<string, number[]>();
  for (let i = 0; i < track.n; i++) { const k = `${Math.floor(track.px[i] / G)},${Math.floor(track.pz[i] / G)}`; (grid.get(k) ?? grid.set(k, []).get(k)!).push(i); }
  return { track, grid, G };
}

/** Outward shift (dx, dz) of a wall/fence point at world (x, z), or null when it stays. */
export function wallShiftAt(ix: ShiftIndex, x: number, z: number): [number, number] | null {
  const { track: t, grid, G } = ix;
  const pr = t.data.profile;
  if (!pr?.shiftL || !pr.shiftR) return null;
  let best = -1, bd = Infinity;
  const gx = Math.floor(x / G), gz = Math.floor(z / G);
  for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const i of grid.get(`${gx + a},${gz + b}`) ?? []) {
    const d = (t.px[i] - x) ** 2 + (t.pz[i] - z) ** 2; if (d < bd) { bd = d; best = i; }
  }
  if (best < 0) return null;
  const d = (x - t.px[best]) * t.nx[best] + (z - t.pz[best]) * t.nz[best];
  // only this stretch's own barriers (not walls of other streets further away)
  if (Math.abs(d) < t.hw[best] - 1.5 || Math.abs(d) > t.hw[best] + 30) return null;
  const side = d >= 0 ? 1 : -1;
  const shift = profileAt(t, side > 0 ? pr.shiftL : pr.shiftR, best * t.spacing);
  if (shift <= 0.001) return null;
  return [t.nx[best] * side * shift, t.nz[best] * side * shift];
}
