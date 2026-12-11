/**
 * v56 per-track AI level calibration. For every circuit and difficulty the effective pace multiplier k
 * (the AI speed profile × k) that puts the level's best race lap at the same distance from the ideal lap
 * on every track: Expert +3.5 %, Hard +5.5 %, Medium +8 %, Easy +12 % (targets: 3–4 / 5–6 / 7–9 / 11–13 %).
 * Found by `npm run ai:calibrate` (scripts/ai/ai-calibrate.ts) — 10-car 3-lap races with ai-eval, k corrected
 * by the measured % until every level is inside its band (2–3 iterations). Tracks without an entry
 * (generated / custom) fall back to the Expert lap-target calibration.
 */
import { DIFFICULTY, type Difficulty } from './driver';

export const LEVEL_TARGET_PCT: Record<Difficulty, [number, number]> = {
  expert: [3, 4], hard: [5, 6], medium: [7, 9], easy: [11, 13],
};

export type LevelCalib = Partial<Record<Difficulty, number>>;

// BEGIN-CALIB (written by scripts/ai/ai-calibrate.ts — with the trained genomes of src/data/ai)
export const AI_LEVEL_CALIB: Record<string, LevelCalib> = {
  lazurit: { easy: 0.9085, medium: 0.9367, hard: 0.9635, expert: 0.9918 },
  chimgan: { easy: 0.939, medium: 0.973, hard: 1.0018, expert: 1.0305 },
  greenwood: { easy: 0.9472, medium: 0.9845, hard: 1.0124, expert: 1.0381 },
  shamolgoh: { easy: 0.9343, medium: 0.9743, hard: 1.0037, expert: 1.0317 },
  neonbay: { easy: 0.9294, medium: 0.9537, hard: 0.981, expert: 1.0105 },
  moonlit_2026: { easy: 0.8661, medium: 0.9014, hard: 0.9298, expert: 0.9515 },
  chorsu: { easy: 0.9063, medium: 0.9439, hard: 0.9745, expert: 0.9981 },
  chorsu_v2: { easy: 0.9026, medium: 0.9444, hard: 0.9787, expert: 0.996 },
  alp_halqasi: { easy: 0.9012, medium: 0.9368, hard: 0.9752, expert: 1.0045 },
};
// END-CALIB

let override: Record<string, LevelCalib> | null = null;
/** tools only: calibrate with candidate values */
export function setLevelCalibOverride(o: Record<string, LevelCalib> | null) { override = o; }

/** effective pace multiplier for this track and level, or null when the track is not calibrated */
export function levelPace(trackId: string, level: Difficulty): number | null {
  const k = (override ?? AI_LEVEL_CALIB)[trackId]?.[level];
  return k && k > 0 ? k : null;
}

/** the AIDriver `calib` value (its pace = DIFFICULTY.pace × calib) for this track and level */
export function levelCalib(trackId: string, level: Difficulty): number | null {
  const k = levelPace(trackId, level);
  return k === null ? null : k / DIFFICULTY[level].pace;
}
