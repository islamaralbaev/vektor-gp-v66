import type { TrackData } from '../../tracks/types';
import type { CarSpec } from '../../data/carSpec';
import type { PhysicsLevel } from '../../physics/physicsLevel';
import type { BotResult } from './ghostRun';

export type WorkerIn =
  | { type: 'init'; data: TrackData; spec: CarSpec; calib: number; physicsLevel: PhysicsLevel }
  | { type: 'run'; gen: number; genomes: Float32Array[] }
  | { type: 'speed'; speed: number }
  | { type: 'pause'; paused: boolean }
  | { type: 'stop' };

export type WorkerOut =
  | { type: 'ready' }
  | { type: 'pos'; gen: number; pos: Float32Array; time: number; running: number; busyMs: number }
  | { type: 'done'; gen: number; results: BotResult[]; time: number; busyMs: number }
  | { type: 'error'; error: string };
