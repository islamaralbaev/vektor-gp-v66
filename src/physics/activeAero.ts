/**
 * Active aero decisions shared by the AI and the player's "Avto aero" assist: straight mode is opened when the
 * track ahead stays straight long enough. Zones are distances along the centre line (car.s is the projection of the
 * car on it), so they don't move when the racing line or the track width change.
 */
import { Pedal, type BuiltTrack } from '../tracks/buildTrack';
import { PHYSICS } from './carParams';

/** Lateral acceleration (m/s²) along the racing line above which a stretch counts as a corner. */
const CORNER_LAT = 1.4 * PHYSICS.gravity;

/** Metres of near-straight track ahead of lap distance s at speed v (looks at most `max` metres). */
export function straightAhead(t: BuiltTrack, s: number, v: number, max = 400) {
  const n = t.n, sp = t.spacing;
  const i0 = Math.floor(s / sp);
  const vv = Math.max(v, 30);
  for (let k = 0; k * sp < max; k++) {
    const i = (i0 + k) % n;
    if (vv * vv * Math.abs(t.racing.curv[i]) > CORNER_LAT || t.racing.pedal[i] === Pedal.Brake) return k * sp;
  }
  return max;
}

/**
 * Whether straight mode is worth opening here (the AI and the "Avto aero" assist): at least ~1.6 s of straight ahead.
 * (Called with open = true it answers whether ~0.55 s of straight is left — no longer used to close: once open, only
 * the zone's end line, the brakes, the driver's switch or a crash / spin close it.)
 */
export function autoAeroWant(t: BuiltTrack, s: number, v: number, open: boolean) {
  const ahead = straightAhead(t, s, v);
  return open ? ahead > v * 0.55 : ahead > v * 1.6;
}

/** Why straight mode closed (diagnostics: `AERO_LOG.on = true` records every close). */
export type AeroCloseReason = 'zone end' | 'brake' | 'manual' | 'assist' | 'ai' | 'collision' | 'spin' | 'gear' | 'other';
export interface AeroCloseEvent { reason: AeroCloseReason; s: number; zone: [number, number] | null; time: number; car: number }
export const AERO_LOG: { on: boolean; events: AeroCloseEvent[] } = { on: false, events: [] };
export function logAeroClose(t: BuiltTrack, car: { s: number; time: number }, reason: AeroCloseReason, id = 0) {
  if (!AERO_LOG.on) return;
  AERO_LOG.events.push({ reason, s: car.s, zone: zoneAt(t, car.s, 30), time: car.time, car: id });
}
/** The zone containing s (or ending within `slack` m before s). */
export function zoneAt(t: BuiltTrack, s: number, slack = 0): [number, number] | null {
  const L = t.length;
  for (const [a, b] of t.wingZones) {
    const len = (b - a + L) % L, d = (s - a + L) % L;
    if (d <= len + slack) return [a, b];
  }
  return null;
}
