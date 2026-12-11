/**
 * Car Setup in the game: which setup the player's car uses on a track, the spec it produces, and the practice lap
 * analysis behind the balance hints and the before/after comparison on the setup screen.
 */
import type { CarSpec } from '../data/carSpec';
import type { TrackData } from '../tracks/types';
import type { BuiltTrack } from '../tracks/buildTrack';
import type { CarState } from '../physics/carPhysics';
import type { StringKey } from '../i18n/strings';
import { applySetup, loadTrackSetups, type CarSetup, type SetupContext } from '../physics/setup';
import { loadActiveCarId } from '../cars/garageSave';
import { useGame } from './store';

/** Setups are kept per track and per car (a saved garage car, or the team car). */
export function setupCarKey(): string {
  const id = loadActiveCarId();
  return (id ? 'car-' + id : 'team-' + useGame.getState().settings.teamId).replace(/:/g, '_');
}

export function setupContext(track: BuiltTrack): SetupContext {
  let vTop = 0;
  for (let i = 0; i < track.n; i++) vTop = Math.max(vTop, track.racing.speed[i]);
  return { lapKm: track.length / 1000, vTopTrack: vTop };
}

/** The player's current setup for a track. */
export const currentSetup = (data: TrackData): CarSetup => loadTrackSetups(data.id, setupCarKey(), data).current;

/** Parts spec + setup → the spec the physics drives. */
export const specWithSetup = (partsSpec: CarSpec, setup: CarSetup, track: BuiltTrack) => applySetup(partsSpec, setup, setupContext(track));

/* ------------------------------------------------------------------ lap analysis */

export interface LapStats {
  version: number;          // setup version the lap was driven with
  time: number; valid: boolean;
  sectors: number[];
  topSpeed: number;         // km/h
  minCorner: number;        // km/h, average of the slowest point of every corner
  hints: StringKey[];
}

/** Accumulates handling symptoms over a practice lap (player only). */
export class LapAnalyzer {
  private t = { entryUnder: 0, midUnder: 0, midOver: 0, exitOver: 0, spin: 0, lockF: 0, lockR: 0, bottom: 0, limiter: 0, corner: 0, total: 0 };
  private top = 0;
  private cornerMin: number[] = [];
  constructor(private track: BuiltTrack) { this.reset(); }

  reset() {
    for (const k of Object.keys(this.t) as (keyof typeof this.t)[]) this.t[k] = 0;
    this.top = 0;
    this.cornerMin = this.track.corners.map(() => Infinity);
  }

  sample(c: CarState, steer: number, dt: number, maxRpm: number) {
    const t = this.t;
    t.total += dt;
    const speed = c.u;
    if (speed < 15) return;
    this.top = Math.max(this.top, speed);
    const bal = c.slipF - c.slipR; // + front slides more (understeer), − rear slides more (oversteer)
    const turning = Math.abs(steer) > 0.2 || Math.abs(c.ay) > 12;
    if (turning) t.corner += dt;
    if (turning && (c.brake > 0.1 || c.throttle < 0.25) && bal > 0.025) t.entryUnder += dt;
    if (turning && c.throttle >= 0.25 && c.throttle < 0.7 && bal > 0.025) t.midUnder += dt;
    if (turning && c.throttle < 0.7 && bal < -0.03) t.midOver += dt;
    if (turning && c.throttle >= 0.7 && (bal < -0.025 || c.spin > 0.25)) t.exitOver += dt;
    if (c.spin > 0.3) t.spin += dt;
    if (c.lockF > 0.5) t.lockF += dt;
    if (c.lockR > 0.5) t.lockR += dt;
    if (c.bottoming) t.bottom += dt;
    if (c.gear === 8 && c.rpm > maxRpm - 150) t.limiter += dt;
    const L = this.track.length;
    this.track.corners.forEach((cn, k) => {
      let ds = c.s - cn.s;
      if (ds > L / 2) ds -= L;
      if (ds < -L / 2) ds += L;
      if (Math.abs(ds) < 45) this.cornerMin[k] = Math.min(this.cornerMin[k], speed);
    });
  }

  /** Close the lap: stats + up to two setup hints (worst symptoms first). */
  finish(version: number, time: number, valid: boolean, sectors: number[]): LapStats {
    const t = this.t, corner = Math.max(1, t.corner);
    const mins = this.cornerMin.filter((v) => Number.isFinite(v));
    const scored: [StringKey, number][] = [
      ['hint.entryUnder', t.entryUnder / corner],
      ['hint.midUnder', t.midUnder / corner],
      ['hint.midOver', t.midOver / corner * 1.2],
      ['hint.exitOver', t.exitOver / corner * 1.1],
      ['hint.traction', t.spin / corner],
      ['hint.lockF', t.lockF / corner * 2],
      ['hint.lockR', t.lockR / corner * 2.5],
      ['hint.bottoming', t.bottom / Math.max(1, t.total) * 3],
      ['hint.limiter', t.limiter / Math.max(1, t.total) * 4],
    ];
    const hints = scored.filter(([, v]) => v > 0.08).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => k);
    const stats: LapStats = {
      version, time, valid, sectors,
      topSpeed: this.top * 3.6,
      minCorner: mins.length ? (mins.reduce((a, b) => a + b, 0) / mins.length) * 3.6 : 0,
      hints: hints.length ? hints : ['hint.balanced'],
    };
    this.reset();
    return stats;
  }
}
