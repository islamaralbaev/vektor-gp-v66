/**
 * Work done on the loading screen before a session starts: Expert AI pace
 * calibration for races and the chosen Time Trial ghost (Claude's ideal lap is
 * simulated in a Web Worker and cached per track).
 */
import { lapsFor, lengthFromLaps } from './raceLength';
import { raceCalib as levelCalib } from '../ai/racePace';
import { getTrackData } from '../tracks/registry';
import { BASE_CAR } from '../data/carSpec';
import { summarize } from '../cars/parts';
import { playerBuild } from '../cars/garageSave';
import { requestTrackSim } from '../ai/trackSim';
import { loadTrained, trainedProblem } from '../ai/trainedGenome';
import { GHOST_FORMAT, hashTrack, loadGhosts, type GhostData } from './ghost';
import { getBuiltTrack, type SessionOptions } from './session';
import { currentSetup, specWithSetup } from './setups';
import { recommendedSetup } from '../physics/setup';
import { useGame, type GameMode } from './store';
import { useNet } from '../net/client';
import { mpSetup } from '../net/mpSession';
import { loadTrackModel } from '../tracks/model/trackModel';
import { initPhysics } from '../physics/world';
import { getPhysicsLevel, setPhysicsLevel } from '../physics/physicsLevel';

/** The AI's reference car on a track: the base car with the track's recommended setup (pace calibration). */
export const aiSpec = (trackId: string) => specWithSetup(BASE_CAR, recommendedSetup(getTrackData(trackId)), getBuiltTrack(trackId));

let prepared: { key: string; opts: SessionOptions } | null = null;

/**
 * The race AI's pace multiplier: with a trained genome for this track (AI mashg'ulot) exactly the pace the bots were
 * trained at — Expert = the trained best, the other levels slower by their usual factors; otherwise calibrated to the
 * track's Expert lap target as before.
 */
async function aiPace(trackId: string): Promise<number> {
  const data = getTrackData(trackId);
  const tr = loadTrained(trackId);
  if (tr && !trainedProblem(tr, data) && tr.calib > 0) return tr.calib;
  try { return (await requestTrackSim(data, aiSpec(trackId), false)).calib; } catch { return 1; }
}

export async function claudeGhost(trackId: string): Promise<GhostData> {
  const data = getTrackData(trackId);
  const spec = specWithSetup(summarize(playerBuild(useGame.getState().settings.teamId).parts).spec, currentSetup(data), getBuiltTrack(trackId));
  const res = await requestTrackSim(data, spec, true);
  const g = res.ideal!;
  return {
    format: GHOST_FORMAT, v: 2, kind: 'claude', trackId, trackHash: hashTrack(data), trackName: data.name,
    driver: 'Claude', car: 'Vektor (ideal)', time: g.time, sectors: g.sectors, profile: g.profile, speeds: g.speeds, samples: g.samples,
    date: new Date().toISOString(),
  };
}

export async function prepareSession(trackId: string, mode: GameMode, signal?: AbortSignal): Promise<SessionOptions> {
  const st = useGame.getState();
  const opts: SessionOptions = {};
  const data = getTrackData(trackId);
  // the physics level first: the AI pace calibration and the ghost below are simulated with it
  setPhysicsLevel(mode === 'mp' ? useNet.getState().room?.settings.physicsLevel ?? 'mid' : st.settings.physicsLevel);
  // Catch immediately while AI calibration is running, then report failure before declaring a LAN client loaded.
  let resourceError: unknown = null;
  const modelConfig = data.model ?? data.landmarksModel;
  const resources = Promise.all([initPhysics(), modelConfig ? loadTrackModel(modelConfig.url) : null])
    .catch((error) => { resourceError = error; console.error('session resources', error); });
  if (mode === 'race') {
    opts.race = { ...(st.pendingResume?.setup ?? st.raceSetup) };
    if (st.pendingResume) opts.seed = st.pendingResume.seed;
    // v58: the race distance on this circuit (5 / 10 laps, 25 / 50 / 100 % of 305 km)
    if (!st.pendingResume) opts.race.laps = lapsFor(opts.race.length ?? lengthFromLaps(opts.race.laps), getBuiltTrack(trackId).length);
    // v56: calibrated tracks carry a per-level pace table — no lap simulation while loading
    if (levelCalib(trackId, opts.race.difficulty) === null) opts.aiCalib = await aiPace(trackId);
  }
  if (mode === 'mp') {
    const { room, myId } = useNet.getState();
    if (room && myId) {
      opts.multiplayer = mpSetup(room, myId);
      if (opts.multiplayer.cars.some((c) => c.local && c.kind === 'ai') && levelCalib(trackId, opts.multiplayer.difficulty) === null) {
        opts.aiCalib = await aiPace(trackId);
      }
    }
  }
  if (mode === 'timetrial') {
    const choice = st.ttGhost;
    const hash = hashTrack(data);
    if (choice === 'claude') {
      try { opts.ghost = await claudeGhost(trackId); } catch { opts.ghost = null; }
    } else if (choice === 'best') {
      opts.ghost = loadGhosts(hash).find((g) => g.kind === 'player') ?? null;
    } else if (choice.startsWith('imp:')) {
      opts.ghost = loadGhosts(hash).filter((g) => g.kind === 'imported')[+choice.slice(4)] ?? null;
    }
  }
  await resources;
  if (mode === 'mp' && resourceError) throw resourceError;
  if (!signal?.aborted) prepared = { key: trackId + '|' + mode + '|' + getPhysicsLevel(), opts };
  return opts;
}

/** Options for the session about to be created (kept for restarts). */
export function preparedOptions(trackId: string, mode: GameMode): SessionOptions {
  return prepared && prepared.key === trackId + '|' + mode + '|' + getPhysicsLevel() ? prepared.opts : {};
}
