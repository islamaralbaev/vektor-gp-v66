/**
 * Per-car speed profiles along a track's racing line. The racing line itself
 * (minimum curvature inside the track edges minus a safety margin) is computed
 * once per track in buildTrack; the speeds depend on each car's grip, downforce,
 * power and brakes, so they are computed per car spec and cached.
 */
import { computeSpeedProfile, type BuiltTrack, type SpeedProfile } from '../tracks/buildTrack';
import type { CarSpec } from '../data/carSpec';
import { getPhysicsLevel } from '../physics/physicsLevel';

export interface BrakePoint { i: number; s: number; entry: number; min: number }
export interface AIProfile extends SpeedProfile { brakePoints: BrakePoint[] }

const cache = new WeakMap<BuiltTrack, Map<string, AIProfile>>();

/** Share of the tyres' real grip the AI's speed profile uses (pace 1.0 = Expert = this close to the limit). */
export let AI_GRIP = 0.98;
/** tests / tuning only */
export function setAiGrip(g: number) { AI_GRIP = g; }

export function getProfile(track: BuiltTrack, spec: CarSpec, grip = AI_GRIP): AIProfile {
  let profiles = cache.get(track);
  if (!profiles) cache.set(track, (profiles = new Map()));
  const key = grip + ':' + getPhysicsLevel() + ':' + JSON.stringify(spec);
  let profile = profiles.get(key);
  if (!profile) {
    const base = computeSpeedProfile(track, track.racing.curv, spec, grip, track.racing);
    profile = { ...base, brakePoints: brakePoints(track, base) };
    profiles.set(key, profile);
  }
  return profile;
}

/** Start of every heavy-braking zone (zone 2) with entry and minimum speed. */
export function brakePoints(t: BuiltTrack, p: SpeedProfile): BrakePoint[] {
  const out: BrakePoint[] = [];
  const n = t.n;
  for (let i = 0; i < n; i++) {
    if (p.zone[i] !== 2 || p.zone[(i - 1 + n) % n] === 2) continue;
    let mn = p.speed[i];
    for (let k = 0; k < 150; k++) mn = Math.min(mn, p.speed[(i + k) % n]);
    out.push({ i, s: i * t.spacing, entry: p.speed[i], min: mn });
  }
  return out;
}

/** Distance (m) along the track from index i to the next braking point, and that point. */
export function nextBrake(t: BuiltTrack, p: AIProfile, i: number): { dist: number; bp: BrakePoint | null } {
  let best: BrakePoint | null = null, bd = Infinity;
  for (const b of p.brakePoints) {
    let d = (b.i - i) * t.spacing;
    if (d < 0) d += t.length;
    if (d < bd) { bd = d; best = b; }
  }
  return { dist: bd, bp: best };
}
