/** Shared by the worker and the main-thread fallback. */
import { buildTrack } from '../tracks/buildTrack';
import type { TrackData } from '../tracks/types';
import type { CarSpec } from '../data/carSpec';
import { calibrate, fastestLap } from './sim';
import { initPhysics } from '../physics/world';
import { setPhysicsLevel, type PhysicsLevel } from '../physics/physicsLevel';

export interface SimRequest { data: TrackData; spec: CarSpec; target: number; ghost: boolean; physicsLevel?: PhysicsLevel }
export interface SimResult {
  calib: number;          // Expert pace multiplier (≈ track's Expert lap target)
  expertLap: number;
  ideal: { time: number; calib: number; sectors: number[]; profile: number[]; speeds: number[]; samples: number[] } | null;
  ms: number;
}

export async function runTrackSim(req: SimRequest): Promise<SimResult> {
  await initPhysics();
  // (a worker has its own copy of the physics level: the same as the game's)
  if (req.physicsLevel) setPhysicsLevel(req.physicsLevel);
  const t0 = Date.now();
  const track = buildTrack(req.data);
  const cal = calibrate(track, req.spec, req.target);
  let ideal: SimResult['ideal'] = null;
  if (req.ghost) {
    const f = fastestLap(track, req.spec);
    ideal = { time: f.lap.time, calib: f.calib, sectors: f.lap.sectors, profile: f.lap.profile, speeds: f.lap.speeds, samples: f.lap.samples };
  }
  return { calib: cal.calib, expertLap: cal.lap.time, ideal, ms: Date.now() - t0 };
}
