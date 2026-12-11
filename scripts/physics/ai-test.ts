/**
 * AI test (npm run test:ai [tracks] [laps]):
 *  1. Expert AI alone vs the track's Expert lap target (±1 %), with the pace calibration the game uses.
 *  2. 20-car Expert race: average lap (laps 2…N) of the top 5 vs the same drivers alone (same car, setup,
 *     personality, tyres and fuel model — the other cars removed); must be within 2 %.
 *  3. Speed traces (ideal lap of the player's car = "Claude" ghost vs the Expert AI's race lap) through the 3
 *     heaviest braking zones → scripts/physics/.work/ai-trace-<track>.json (charted by ai-chart.py).
 */
import './shim-dom';
import fs from 'node:fs';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession, getBuiltTrack, DT, type Session } from '../../src/game/session';
import { useGame } from '../../src/game/store';
import { BASE_CAR } from '../../src/data/carSpec';
import { specWithSetup } from '../../src/game/setups';
import { recommendedSetup } from '../../src/physics/setup';
import { calibrate, fastestLap } from '../../src/ai/sim';
import { getProfile } from '../../src/ai/profile';
import { AIDriver } from '../../src/ai/driver';
import { PROFILE_STEP } from '../../src/game/lapTimer';
import type { CarInput } from '../../src/physics/carPhysics';

const ids = (process.argv[2] ?? 'chorsu,marina_bay,chimgan').split(',');
const LAPS = +(process.argv[3] ?? 6);
await initPhysics();
useGame.getState().updateSettings({ tyreAllocation: false, lang: 'uz' });

let fails = 0;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(3).padStart(6, '0')}`;

/** The player's car driven by an Expert AI that sees the other cars (so it races, not just laps). */
function autopilot(s: Session) {
  const ai = new AIDriver({ id: 0, car: s.car, spec: s.player.spec, track: s.track, difficulty: 'expert', personality: { brake: 0, consistency: 0.7, aggression: 0.5 }, aggression: 0.5, calib: 1 });
  const inp: CarInput = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
  let frame = 0;
  s.controller = (ss) => {
    if (frame++ % 2 === 0) {
      const others = ss.cars.filter((o) => o !== ss.player).map((o) => ({ id: o.id, car: o.car, progress: o.timer.progress }));
      ai.plan({ others, time: ss.wallTime, started: !ss.race || ss.race.started, far: false }, DT * 2);
    }
    ai.control(DT, inp);
    return { throttle: inp.throttle, brake: inp.brake, steer: inp.steer, hybrid: inp.hybrid };
  };
}

function raceSession(id: string, calib: number) {
  createSession(id, 'race', { race: { aiCount: 19, laps: LAPS, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed: 7, aiCalib: calib });
  const s = getSession()!;
  autopilot(s);
  return s;
}

const run = (s: Session, maxSec: number) => {
  for (let k = 0; k < maxSec * 60; k++) { s.step(); if (s.race?.phase === 'done') break; }
};
/** laps 2…N (lap 1 starts from the grid) */
const lapsOf = (s: Session, id: number) => {
  const rc = s.cars.find((c) => c.id === id)!;
  return rc.timer.completedLaps.slice(1).map((l) => l.time);
};
const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);

for (const id of ids) {
  const t = getBuiltTrack(id);
  console.log(`\n======== ${t.data.name.en ?? id} (${id})`);
  const spec = specWithSetup(BASE_CAR, recommendedSetup(t.data), t);
  const target = t.data.gameplay?.expertLapTarget ?? 0;
  const cal = calibrate(t, spec, target);
  if (target > 0) {
    check(Math.abs(cal.lap.time / target - 1) <= 0.01 && cal.lap.valid,
      `Expert alone ${fmt(cal.lap.time)} vs target ${fmt(target)} (${((cal.lap.time / target - 1) * 100).toFixed(2)} %, pace calib ${cal.calib.toFixed(3)}, clean lap ${cal.lap.valid})`);
  } else {
    check(Number.isFinite(cal.lap.time) && cal.lap.valid, `Expert alone ${fmt(cal.lap.time)}, clean lap ${cal.lap.valid} (no configured target)`);
  }

  // A track without a published target still gets the full race, timed against its simulated lap.
  const raceBudget = LAPS * (target || (Number.isFinite(cal.lap.time) ? cal.lap.time : 400)) * 1.6 + 60;
  const t0 = Date.now();
  const s = raceSession(id, cal.calib);
  run(s, raceBudget);
  const ai = s.cars.filter((c) => c.kind === 'ai' && !c.damage.retired && c.timer.completedLaps.length >= 3);
  const rows = ai.map((c) => ({ id: c.id, name: c.name, laps: lapsOf(s, c.id) })).map((r) => ({ ...r, avg: avg(r.laps) }))
    .sort((a, b) => a.avg - b.avg);
  const top = rows.slice(0, 5);
  const retired = s.cars.filter((c) => c.damage.retired).length;
  console.log(`race: ${s.cars.length} cars, ${LAPS} laps, ${retired} retired, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  const contacts = s.cars.reduce((n, c) => n + (c.car.hitEvent ?? 0), 0);
  void contacts;
  for (const r of top) {
    // ---- the same driver alone: every other car (and the player) taken off the track
    const so = raceSession(id, cal.calib);
    const keep = so.cars.find((c) => c.id === r.id)!;
    for (const o of [...so.cars]) {
      if (o === keep) continue;
      so.world?.removeCar(o.car);
      if (o === so.player) { o.scripted = true; o.car.d = 60; so.controller = () => ({ throttle: 0, brake: 0, steer: 0, hybrid: false }); continue; }
      so.cars.splice(so.cars.indexOf(o), 1);
    }
    run(so, raceBudget);
    const solo = avg(lapsOf(so, r.id));
    const d = (r.avg / solo - 1) * 100;
    check(Math.abs(d) <= 2, `${r.name.padEnd(18)} race ${fmt(r.avg)} (laps ${r.laps.map((x) => x.toFixed(1)).join(' ')})  alone ${fmt(solo)}  → ${d >= 0 ? '+' : ''}${d.toFixed(2)} %`);
  }

  // ---- speed traces: ideal lap (player's car, Claude ghost) vs the Expert AI's race-pace lap
  const ideal = fastestLap(t, spec);
  const prof = getProfile(t, spec);
  const bps = [...prof.brakePoints].sort((a, b) => (b.entry - b.min) - (a.entry - a.min)).slice(0, 3).sort((a, b) => a.s - b.s);
  const lapStart = (cal.lap.profile.length ? 0 : 0);
  void lapStart;
  const corners = bps.map((bp) => {
    const from = Math.max(0, bp.s - 250), to = Math.min(t.length, bp.s + 350);
    const k0 = Math.floor(from / PROFILE_STEP), k1 = Math.floor(to / PROFILE_STEP);
    const pts = [];
    for (let k = k0; k <= k1; k++) pts.push({ s: k * PROFILE_STEP - bp.s, ideal: ideal.lap.speeds[k] * 3.6, ai: cal.lap.speeds[k] * 3.6 });
    const minI = Math.min(...pts.map((p) => p.ideal).filter((x) => x > 0)), minA = Math.min(...pts.map((p) => p.ai).filter((x) => x > 0));
    console.log(`corner @${bp.s.toFixed(0)} m: min speed ideal ${minI.toFixed(0)} km/h, AI ${minA.toFixed(0)} km/h; ideal lap ${fmt(ideal.lap.time)} vs AI ${fmt(cal.lap.time)}`);
    return { s: bp.s, pts };
  });
  fs.mkdirSync('scripts/physics/.work', { recursive: true });
  fs.writeFileSync(`scripts/physics/.work/ai-trace-${id}.json`, JSON.stringify({ id, name: t.data.name, idealTime: ideal.lap.time, aiTime: cal.lap.time, corners }));
}
console.log(fails ? `\n${fails} FAIL` : '\nHammasi OK');
process.exit(fails ? 1 : 0);
