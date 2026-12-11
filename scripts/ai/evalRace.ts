/** v56 shared 10-car race evaluation (ai-eval, ai-calibrate, ai-robust). */
import { createSession, getSession, getBuiltTrack } from '../../src/game/session';
import { BASE_CAR } from '../../src/data/carSpec';
import { specWithSetup } from '../../src/game/setups';
import { recommendedSetup } from '../../src/physics/setup';
import { calibrate, fastestLap } from '../../src/ai/sim';
import type { Difficulty } from '../../src/ai/driver';

const idealCache = new Map<string, { ideal: number; calib: number }>();
export function trackRef(id: string) {
  let r = idealCache.get(id);
  if (!r) {
    const t = getBuiltTrack(id);
    const spec = specWithSetup(BASE_CAR, recommendedSetup(t.data), t);
    r = { ideal: fastestLap(t, spec).lap.time, calib: calibrate(t, spec, t.data.gameplay?.expertLapTarget ?? 0).calib };
    idealCache.set(id, r);
  }
  return r;
}

export interface RaceEval { id: string; level: Difficulty; best: number; avg: number; ideal: number; pct: number; avgPct: number; walls: number; overtakes: number; retired: number; offs: number; spins: number; secs: number; pitStops: number; pitExitErr: number; lapsDone: number }

export function evalRace(id: string, level: Difficulty, o: { laps?: number; seed?: number; pits?: boolean; aiCount?: number } = {}): RaceEval {
  const LAPS = o.laps ?? 3;
  const { ideal, calib } = trackRef(id);
  const t0 = Date.now();
  createSession(id, 'race', { race: { aiCount: o.aiCount ?? 9, laps: LAPS, difficulty: level, aggression: 0.5, start: 'last' }, seed: o.seed ?? 11, aiCalib: calib });
  const s = getSession()!;
  const me = s.player; me.scripted = true; me.car.d = 60; s.world?.removeCar(me.car); s.controller = () => ({ throttle: 0, brake: 0, steer: 0, hybrid: false });
  const hits = new Map<number, number>(), lastHit = new Map<number, number>();
  const wasOff = new Map<number, boolean>(), wasSpin = new Map<number, boolean>();
  const wasPit = new Map<number, boolean>(), pitExit = new Map<number, number>();
  let pitStops = 0, pitExitErr = 0;
  let overtakes = 0, order = '', offs = 0, spins = 0;
  const budget = LAPS * ideal * 1.9 + 60 + (o.pits ? 60 : 0);
  for (let k = 0; k < budget * 60; k++) {
    s.step();
    if (k % 30 === 0 && s.race?.started) {
      for (const rc of s.cars) {
        if (rc === me) continue;
        const h = rc.car.hitEvent ?? 0;
        const now = rc.car.time;
        const inPit = !!rc.timer.inPitNow;
        if (wasPit.get(rc.id) && !inPit) { pitStops++; pitExit.set(rc.id, now); }
        wasPit.set(rc.id, inPit);
        const afterPit = now - (pitExit.get(rc.id) ?? -1e9) < 40;   // the out-lap's first 40 s (cold tyres)
        if (lastHit.has(rc.id) && h !== lastHit.get(rc.id) && (rc.car.hit ?? 0) > 3) { hits.set(rc.id, (hits.get(rc.id) ?? 0) + 1); if (afterPit) pitExitErr++; }
        lastHit.set(rc.id, h);
        const off = !!rc.car.offTrack && !rc.timer.inPitNow;
        if (off && !wasOff.get(rc.id)) { offs++; if (afterPit) pitExitErr++; }
        wasOff.set(rc.id, off);
        const sp = Math.abs(rc.car.r ?? 0) > 1.6 && rc.car.u > 8;
        if (sp && !wasSpin.get(rc.id)) { spins++; if (afterPit) pitExitErr++; }
        wasSpin.set(rc.id, sp);
      }
      const ord = s.race.order.filter((rc) => rc !== me).map((rc) => rc.id).join(',');
      if (order && ord !== order) { const a = order.split(','), b = ord.split(','); for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) overtakes += 0.5; }
      order = ord;
    }
    if (s.race?.phase === 'done') break;
  }
  const ai = s.cars.filter((c) => c !== me);
  const laps = ai.flatMap((c) => c.timer.completedLaps.slice(1).filter((l) => l.valid).map((l) => l.time));
  const best = laps.length ? Math.min(...laps) : NaN;
  const avg = laps.length ? laps.reduce((a, b) => a + b, 0) / laps.length : NaN;
  return {
    id, level, best, avg, ideal, pct: (best / ideal - 1) * 100, avgPct: (avg / ideal - 1) * 100,
    walls: [...hits.values()].reduce((a, b) => a + b, 0), overtakes: Math.round(overtakes / 2),
    retired: ai.filter((c) => c.damage.retired).length, offs, spins, secs: (Date.now() - t0) / 1000,
    pitStops, pitExitErr, lapsDone: Math.min(...ai.map((c) => c.timer.completedLaps.length)),
  };
}
