/**
 * v58 a race in progress is kept (localStorage) when the player leaves it from the pause menu — and every 30 s while
 * it runs (a 100 % race is ~1.5 h; a phone may close the app) — and can be continued from the main menu: every car
 * where it was (position, speed, lap, timing, tyres, fuel, damage, pit stops), the race clock and the penalties.
 * Single-player races only.
 */
import type { Session } from './session';
import type { RaceSetup } from './race';
import type { CompletedLap } from './lapTimer';
import type { TyreState } from '../data/tyres';
import type { CarDamage } from '../physics/damage';

const KEY = 'vgp-race-resume-v1';

interface SavedCar {
  id: number;
  pose: [number, number, number, number, number, number, number, number, number, number, number, number];   // x y z yaw u v r s d gear rpm battery
  energyMode: number;
  timer: { progress: number; lap: number; lapStart: number; sector: number; sectorStart: number; sectorTimes: number[]; valid: boolean; lastLap: number | null; lastLapValid: boolean; sessionBest: number | null; completedLaps: CompletedLap[]; sessionSectors: (number | null)[] };
  tyres: TyreState; fuel: number; pitStops: number; stintFrom: number; damage: CarDamage;
  finished: boolean; finishTime: number | null; bestLap: number | null; lastLap: number | null; gap: number; cpk: number; cleared: boolean;
}
export interface SavedRace {
  v: 1; trackId: string; trackName: string; setup: RaceSetup; seed: number; savedAt: number;
  raceTime: number; leaderLap: number; playerPos: number;
  fastest: { id: number; time: number } | null; firstReach: number[]; penalties: [number, number][];
  wet: number; dryLine: number;
  /** v59: race control's state when saved (a VSC / SC goes on after the resume) */
  rc?: string;
  /** v59: dry compounds the player has used (the two-compound rule) */
  compounds?: string[];
  cars: SavedCar[];
}

export function saveRace(s: Session, trackId: string, seed: number) {
  const race = s.race;
  if (!race || s.mode !== 'race' || !race.started || race.phase === 'done' || s.player.finished || s.retire) return false;
  const T = s.car.time;
  const cars: SavedCar[] = s.cars.map((rc) => {
    const c = rc.car, tm = rc.timer;
    return {
      id: rc.id,
      pose: [c.x, c.y, c.z, c.yaw, c.u, c.v, c.r, c.s, c.d, c.gear, c.rpm, c.battery],
      energyMode: c.energyMode,
      timer: { progress: tm.progress, lap: tm.lap, lapStart: tm.lapStart - T, sector: tm.sector, sectorStart: tm.sectorStart - T, sectorTimes: [...tm.sectorTimes], valid: tm.valid, lastLap: tm.lastLap, lastLapValid: tm.lastLapValid, sessionBest: tm.sessionBest, completedLaps: tm.completedLaps.map((l) => ({ ...l })), sessionSectors: [...tm.sessionSectors] },
      tyres: JSON.parse(JSON.stringify(rc.tyres)), fuel: rc.fuel, pitStops: rc.pitStops ?? 0, stintFrom: rc.stintFrom ?? 0, damage: JSON.parse(JSON.stringify(rc.damage)),
      finished: rc.finished, finishTime: rc.finishTime, bestLap: rc.bestLap, lastLap: rc.lastLap, gap: rc.gap, cpk: rc.cpk, cleared: !!rc.cleared,
    };
  });
  const saved: SavedRace = {
    v: 1, trackId, trackName: s.track.data.name, setup: { ...race.setup }, seed, savedAt: Date.now(),
    raceTime: race.raceTime(s.car), leaderLap: Math.min(race.setup.laps, (race.order[0]?.timer.completedLaps.length ?? 0) + 1), playerPos: s.player.position,
    fastest: race.fastest, firstReach: [...((race as unknown as { firstReach: number[] }).firstReach ?? [])].map((x) => (x === undefined || x === null ? -1e9 : x - T)),
    penalties: s.rc ? [...s.rc.penalties.entries()] : [], wet: s.wet, dryLine: s.dryLine, cars,
    rc: s.rc?.state, compounds: [...s.playerCompounds],
  };
  try { localStorage.setItem(KEY, JSON.stringify(saved)); return true; } catch { return false; }
}

export function loadRace(): SavedRace | null {
  try { const r = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return r && r.v === 1 ? r : null; } catch { return null; }
}
export function clearRace() { try { localStorage.removeItem(KEY); } catch { /* */ } }

/** put a freshly created session (same circuit, setup and seed) into the saved state */
export function applyResume(s: Session, r: SavedRace) {
  const race = s.race;
  if (!race) return;
  const T = 1000;   // a common clock for every car
  for (const sc of r.cars) {
    const rc = s.cars.find((x) => x.id === sc.id);
    if (!rc) continue;
    const c = rc.car, p = sc.pose;
    c.x = p[0]; c.y = p[1]; c.z = p[2]; c.yaw = p[3]; c.u = p[4]; c.v = p[5]; c.r = p[6]; c.s = p[7]; c.d = p[8]; c.gear = p[9]; c.rpm = p[10]; c.battery = p[11];
    c.energyMode = sc.energyMode as typeof c.energyMode;
    c.trackIdx = Math.floor(c.s / s.track.spacing) % s.track.n;
    c.time = T;
    Object.assign(rc.prev, { x: c.x, y: c.y, z: c.z, yaw: c.yaw });
    Object.assign(rc.render, { x: c.x, y: c.y, z: c.z, yaw: c.yaw });
    const tm = rc.timer, st = sc.timer;
    tm.progress = st.progress; tm.lap = st.lap; tm.lapStart = T + st.lapStart; tm.sector = st.sector; tm.sectorStart = T + st.sectorStart;
    tm.sectorTimes = st.sectorTimes; tm.valid = st.valid; tm.lastLap = st.lastLap; tm.lastLapValid = st.lastLapValid; tm.sessionBest = st.sessionBest;
    tm.completedLaps = st.completedLaps; tm.sessionSectors = st.sessionSectors;
    rc.tyres = sc.tyres; rc.fuel = sc.fuel; rc.mods.extraMass = sc.fuel; rc.pitStops = sc.pitStops; rc.stintFrom = sc.stintFrom;
    rc.damage = sc.damage;
    rc.finished = sc.finished; rc.finishTime = sc.finishTime; rc.bestLap = sc.bestLap; rc.lastLap = sc.lastLap; rc.gap = sc.gap; rc.cpk = sc.cpk;
    if (rc.ai) { rc.ai.startTime = -1000; rc.ai.retired = rc.damage.retired; }
    if (sc.cleared) { rc.cleared = true; rc.scripted = true; s.world?.removeCar(c); }
  }
  race.phase = 'racing'; race.litCount = 0;
  race.startClock = T - r.raceTime;
  race.fastest = r.fastest;
  (race as unknown as { firstReach: number[] }).firstReach = r.firstReach.map((x) => T + x);
  if (s.rc) for (const [id, sec] of r.penalties) s.rc.penalties.set(id, sec);
  // v59: a VSC / Safety car in progress when it was saved goes on; the compounds the player has used
  if (s.rc && (r.rc === 'vsc' || r.rc === 'vscEnd')) s.rc.resumeNeutral('vsc');
  if (s.rc && (r.rc === 'sc' || r.rc === 'scIn')) s.rc.resumeNeutral('sc');
  for (const c of r.compounds ?? []) s.playerCompounds.add(c);
  s.wet = r.wet; s.dryLine = r.dryLine;
  s.say('resume.title', 'good', `${r.leaderLap}/${r.setup.laps}`, 3);
}
