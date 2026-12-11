/**
 * Saved results of the "AI mashg'ulot" training, per track: the best genome, the pace it was trained at and the lap
 * history. Kept in local storage (and exported / imported as a .json file). When one exists for a track (same track
 * geometry), every race AI there drives with it — Expert at exactly the trained pace, the other levels slower by
 * their usual factors. Without one the AI is unchanged.
 */
import type { BuiltTrack } from '../tracks/buildTrack';
import type { AIProfile } from './profile';
import { applyGenome, genomeLayout, type AppliedGenome } from './genome';
import { hashTrack, hashTrackGeometry } from '../game/ghost';
import { load, save, remove } from '../save/storage';
import { getPhysicsLevel, PHYSICS_VERSION } from '../physics/physicsLevel';
import type { TrackData } from '../tracks/types';

export const TRAINED_FORMAT = 'vektor-gp-ai-training';

export interface TrainingHistoryRow { gen: number; best: number; avg: number; bestClean: number; t: number }
export interface TrainedResult {
  format: typeof TRAINED_FORMAT;
  version: 1;
  trackId: string;
  trackHash: string;
  /** v56: the trainer's all-condition check found no genome clean everywhere — never used in races */
  unsafe?: boolean;
  trackName: string;
  /** genome layout signature (corner positions) — a result only fits the same layout */
  signature: string;
  physicsLevel: string;
  /** physics version it was trained with (PHYSICS_VERSION; missing = v49) */
  physicsVersion?: number;
  /** Expert pace multiplier the bots drove with (the old Expert's calibration) */
  calib: number;
  genes: number[];
  bestLap: number;
  bestSectors: number[];
  oldExpertLap: number;
  targetLap: number;
  generations: number;
  minutes: number;
  seed: number;
  history: TrainingHistoryRow[];
  date: string;
}

const key = (trackId: string) => `ai-trained:${trackId}`;
const mem = new Map<string, TrainedResult | null>();

/**
 * v55: genomes trained for every circuit ship with the game (src/data/ai/trained-<track>.json); a result the player
 * trained or imported (local storage) takes precedence.
 */
const bundledFiles = import.meta.glob('../data/ai/trained-*.json', { eager: true });
const BUNDLED = new Map<string, TrainedResult>();
for (const m of Object.values(bundledFiles)) {
  const r = ((m as { default?: TrainedResult }).default ?? m) as TrainedResult;
  if (r && r.format === TRAINED_FORMAT && Array.isArray(r.genes)) BUNDLED.set(r.trackId, r);
}
export const bundledTrained = (trackId: string) => BUNDLED.get(trackId) ?? null;

export function loadTrained(trackId: string): TrainedResult | null {
  if (mem.has(trackId)) return mem.get(trackId)!;
  const r = load<TrainedResult | null>(key(trackId), null);
  const ok = r && r.format === TRAINED_FORMAT && Array.isArray(r.genes) ? r : BUNDLED.get(trackId) ?? null;
  mem.set(trackId, ok);
  return ok;
}
/** v59: the player's own training result (trained or imported here) — not the one that ships with the game */
export function ownTrained(trackId: string): TrainedResult | null {
  const r = load<TrainedResult | null>(key(trackId), null);
  return r && r.format === TRAINED_FORMAT && Array.isArray(r.genes) ? r : null;
}
export function saveTrained(r: TrainedResult) { mem.set(r.trackId, r); applied = new WeakMap(); save(key(r.trackId), r); }
// (v59: back to the genome that ships with the game — it was "none" until the app was restarted)
export function clearTrained(trackId: string) { mem.delete(trackId); applied = new WeakMap(); remove(key(trackId)); }

/** Validate an imported file; returns the problem (Uzbek) or the result. */
export function parseTrained(text: string): TrainedResult | string {
  let r: TrainedResult;
  try { r = JSON.parse(text); } catch { return 'Fayl JSON emas'; }
  if (!r || r.format !== TRAINED_FORMAT || !Array.isArray(r.genes) || !r.genes.every((x) => Number.isFinite(x))) return 'Bu AI mashg‘ulot fayli emas';
  if (typeof r.trackId !== 'string' || typeof r.trackHash !== 'string' || typeof r.signature !== 'string') return 'Fayl buzilgan';
  return r;
}

/** Why a saved result is not used ('' = it is): another track version, physics level or physics version. */
export function trainedProblem(r: TrainedResult, data: TrackData): string {
  if (r.trackHash !== hashTrack(data) && r.trackHash !== hashTrackGeometry(data)) return 'trek o‘zgargan';
  if ((r.physicsVersion ?? 49) !== PHYSICS_VERSION) return `fizika o‘zgargan (v${r.physicsVersion ?? 49} → v${PHYSICS_VERSION}) — qayta o‘rgating`;
  if (r.physicsLevel !== getPhysicsLevel()) return `boshqa fizika darajasi uchun (${r.physicsLevel})`;
  if (r.unsafe) return 'xavfsizlik tekshiruvidan o‘tmagan';
  return '';
}

/** The trained result that fits this track (same geometry and genome layout, same physics), or null. */
export function trainedFor(t: BuiltTrack, base: AIProfile): TrainedResult | null {
  const r = loadTrained(t.data.id);
  if (!r || trainedProblem(r, t.data)) return null;
  void base;
  const L = genomeLayout(t);
  if (L.signature !== r.signature || L.size !== r.genes.length) return null;
  return r;
}

let applied = new WeakMap<AIProfile, AppliedGenome | null>();
/** The trained genome applied on top of this driver's own profile (cached per profile). */
export function trainedGenomeFor(t: BuiltTrack, base: AIProfile): AppliedGenome | null {
  if (applied.has(base)) return applied.get(base)!;
  const r = trainedFor(t, base);
  const a = r ? applyGenome(t, base, genomeLayout(t), r.genes) : null;
  applied.set(base, a);
  return a;
}
