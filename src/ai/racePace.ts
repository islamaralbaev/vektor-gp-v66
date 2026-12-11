/**
 * v59: the race AI's pace multiplier for a track and level.
 * With the player's own training result for this track (AI mashg'ulot, usable with this physics): Expert drives at
 * exactly the pace the bots were trained at and the other levels keep the calibrated gaps to Expert. Until v58 the
 * per-level table (calibrated with the genomes shipped with the game) always won — after a training the AI drove the
 * new line at the old pace.
 * Otherwise: the per-level table, or (tracks without one) null → the Expert lap-target calibration.
 */
import { DIFFICULTY, type Difficulty } from './driver';
import { levelCalib, levelPace } from './levelCalib';
import { ownTrained, trainedProblem } from './trainedGenome';
import { getTrackData } from '../tracks/registry';

export function raceCalib(trackId: string, level: Difficulty): number | null {
  const own = ownTrained(trackId);
  if (own && own.calib > 0) {
    let data; try { data = getTrackData(trackId); } catch { data = null; }
    if (data && !trainedProblem(own, data)) {
      const kE = levelPace(trackId, 'expert'), kL = levelPace(trackId, level);
      const gap = kE && kL ? kL / kE : DIFFICULTY[level].pace / DIFFICULTY.expert.pace;
      return (own.calib * gap * DIFFICULTY.expert.pace) / DIFFICULTY[level].pace;
    }
  }
  return levelCalib(trackId, level);
}
