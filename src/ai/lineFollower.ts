/**
 * Minimal racing-line follower. Used now for the demo "autopilot" and automated
 * physics tests; phase 2 builds the full AI driver (overtaking, defending,
 * mistakes, difficulty) on top of it.
 */
import type { BuiltTrack } from '../tracks/buildTrack';
import { maxSteerAt, type CarInput, type CarState } from '../physics/carPhysics';
import type { CarSpec } from '../data/carSpec';

export interface FollowerTuning {
  pace: number;        // multiplier on target speed (0.8 = easy … 1.0 = limit)
  lookahead: number;   // seconds
  lineOffset: number;  // metres added to the racing line (for overtakes later)
}

export function followLine(car: CarState, track: BuiltTrack, spec: CarSpec, tune: FollowerTuning, out: CarInput): CarInput {
  const rl = track.racing;
  const n = track.n;
  const ld = Math.max(9, Math.abs(car.u) * tune.lookahead);
  const k = (car.trackIdx + Math.round(ld / track.spacing)) % n;
  const tx = rl.x[k] + track.nx[k] * tune.lineOffset;
  const tz = rl.z[k] + track.nz[k] * tune.lineOffset;
  const dx = tx - car.x, dz = tz - car.z;
  const sy = Math.sin(car.yaw), cy = Math.cos(car.yaw);
  const fwd = dx * sy + dz * cy;
  const left = dx * cy - dz * sy;
  const alpha = Math.atan2(left, fwd);
  const dist = Math.hypot(dx, dz);
  const curvature = (2 * Math.sin(alpha)) / dist;
  const delta = Math.atan(curvature * spec.wheelbase) - car.r * 0.02;
  out.steer = Math.max(-1, Math.min(1, delta / maxSteerAt(spec, car.u)));

  const kv = (car.trackIdx + Math.round((Math.abs(car.u) * 0.3 + 4) / track.spacing)) % n;
  const target = rl.speed[kv] * tune.pace;
  const err = target - car.u;
  out.throttle = err > 0 ? Math.min(1, err * 0.5 + 0.35) : 0;
  // feed the throttle in gently while the rear is sliding
  if (car.slipR > 0.07) out.throttle *= Math.max(0, 1 - (car.slipR - 0.07) * 10);
  out.brake = err < -0.8 ? Math.min(1, -err * 0.18) : 0;
  out.shiftUp = false; out.shiftDown = false; out.wingBoost = false; out.hybrid = false;
  return out;
}
