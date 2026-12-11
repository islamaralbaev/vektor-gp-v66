/**
 * Session test (npm run test:session [track]): the real Session class headless (Rapier, physics, timing, pit logic)
 * with an autopilot (the Expert AI driving the player's car, a pit-lane controller to come in).
 *
 *  1. Free practice starts in the garage → "Trassaga chiqish" → out-lap with ERS OFF → QUALY → 2 hot laps →
 *     into the pits during lap 4 → pushed back into the garage. Prints the lap list (in-lap / out-lap / best).
 *  2. Wall impacts at a shallow, a medium and a steep angle → the damage report.
 *  3. Tyres: no change outside the garage (fitTyres refuses on track), the P menu only plans the next stop.
 *  4. Race with 19 AI cars + the player's pit stop at the box (tyres changed there).
 */
import './shim-dom';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession, DT, type Session } from '../../src/game/session';
import { useGame } from '../../src/game/store';
import { AIDriver } from '../../src/ai/driver';
import { levelCalib } from '../../src/ai/levelCalib';
import { formatTime } from '../../src/game/lapTimer';
import { inPitLane, dsAlong, type PitBox } from '../../src/game/pit';
import { damageReport } from '../../src/physics/damage';
import type { CarInput } from '../../src/physics/carPhysics';

const trackId = process.argv[2] ?? 'chorsu';
await initPhysics();
// v56: GENOME=<trained json> — the trained genome on every AI (and the autopilot): pit exit, cold out-lap, race
if (process.env.GENOME) { const { saveTrained } = await import('../../src/ai/trainedGenome'); saveTrained(JSON.parse((await import('node:fs')).readFileSync(process.env.GENOME, 'utf8'))); console.log('genom:', process.env.GENOME); }
const st = useGame.getState();
st.updateSettings({ damage: 'full', tyreAllocation: false, lang: 'uz' });

let fails = 0;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };

/** Expert AI on the player's car; `pitIn()` switches to a pit-lane controller towards the own box. */
function autopilot(s: Session) {
  const ai = new AIDriver({ id: 0, car: s.car, spec: s.player.spec, track: s.track, difficulty: 'expert', personality: { brake: 0, consistency: 1, aggression: 0 }, aggression: 0, calib: levelCalib(trackId, 'expert') ?? 1 });
  ai.fixedEnergyMode = true;
  const inp: CarInput = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
  let pit = false, frame = 0;
  s.controller = (ss) => {
    const c = ss.car, t = ss.track;
    // (pit stops: the AI's own pit driving, see pitIn below)
    if (ai.pit?.phase === 'in' && ss.pitPhase === 'service') ai.pit.phase = 'stop';
    if (ai.pit?.phase === 'stop' && ss.pitPhase === 'track') ai.pit.phase = 'out';
    if (pit && t.pit && ss.pitBox && !ai.pit && false) {
      // pit lane: steer to the lane centre, then to the box line; speed down to the box
      const box = ss.pitBox as PitBox, p = t.pit;
      const ahead = 6 + c.u * 0.45, k = (c.trackIdx + Math.round(ahead / t.spacing)) % t.n;
      const toBox = dsAlong(t, c.s, box.s);
      const dWant = p.mode[k] ? (toBox > 0 && toBox < 40 ? box.boxD : p.side * p.center[k]) : p.side * (t.hw[k] - 2.6);
      const tx = t.px[k] + t.nx[k] * dWant, tz = t.pz[k] + t.nz[k] * dWant;
      const sy = Math.sin(c.yaw), cy = Math.cos(c.yaw), dx = tx - c.x, dz = tz - c.z;
      const fwd = dx * sy + dz * cy, left = dx * cy - dz * sy;
      const steer = Math.max(-1, Math.min(1, Math.atan2(left, Math.max(fwd, 1)) * 1.2));
      const vWant = inPitLane(t, c) ? (toBox > 0 && toBox < 60 ? Math.max(0, Math.sqrt(Math.max(0, toBox - 1) * 2 * 4)) : 21) : 24;
      return { throttle: c.u < vWant - 1 ? 0.7 : 0, brake: c.u > vWant + 0.5 ? Math.min(1, (c.u - vWant) / 6) : 0, steer, hybrid: false };
    }
    if (frame++ % 2 === 0) {
      // the other cars too (a race): the autopilot races them instead of driving into them
      const others = ss.cars.filter((o) => o !== ss.player).map((o) => ({ id: o.id, car: o.car, progress: o.timer.progress }));
      ai.plan({ others, time: ss.wallTime, started: !ss.race || ss.race.started, far: false }, DT * 2);
    }
    ai.control(DT, inp);
    return { throttle: inp.throttle, brake: inp.brake, steer: inp.steer, hybrid: false };
  };
  return { ai, pitIn: () => { pit = true; ai.pit = { box: s.pitBox as PitBox, phase: 'in' }; }, off: () => { s.controller = null; } };
}

function run(s: Session, until: () => boolean, maxSec: number) {
  for (let k = 0; k < maxSec * 60 && !until(); k++) s.step();
}

/* ------------------------------------------------------------------ 1. practice */
{
  createSession(trackId, 'practice');
  const s = getSession()!;
  check(s.pitPhase === 'garage' && useGame.getState().garageOpen, `practice starts in the garage (phase ${s.pitPhase}, menu ${useGame.getState().garageOpen})`);
  check(s.player.blankets === true && (s.player.lift ?? 0) > 0.05, 'car on stands with tyre blankets');
  const clock0 = s.sessionLeft;
  run(s, () => false, 3);
  check(s.sessionLeft < clock0 - 2.5, `session clock runs in the garage (${(clock0 - s.sessionLeft).toFixed(1)} s)`);
  // tyres only in the garage
  check(s.fitTyres('soft') && s.player.tyres.compound === 'soft', 'garage: tyres changed (soft fitted)');
  s.leaveGarage();
  run(s, () => s.pitPhase === 'track', 30);
  check(s.pitPhase === 'track', 'drove out of the garage into the pit lane');
  check(s.car.energyMode === 3, `out-lap ERS mode: ${['LOW', 'MID', 'QUALY', 'OFF'][s.car.energyMode]}`);
  check(s.limiter || inPitLane(s.track, s.car), 'pit limiter on in the lane');
  let vMax = 0;
  const ap = autopilot(s);
  run(s, () => { if (s.limiter) vMax = Math.max(vMax, s.car.u); return !inPitLane(s.track, s.car); }, 90);
  check(vMax < 80 / 3.6 + 1, `pit lane speed ≤ 80 km/h (max ${(vMax * 3.6).toFixed(1)})`);
  check(!s.fitTyres('hard') && s.player.tyres.compound === 'soft', 'on track: no tyre change (fitTyres refused)');
  // first crossing of the line → QUALY for the hot laps (the player presses Q)
  run(s, () => s.timer.lap >= 1, 200);
  while (s.car.energyMode !== 2) s.cycleEnergyMode();
  run(s, () => s.timer.lap >= 3, 260);
  // lap 3: come in (the in-lap) — before the pit entry switch to the pit controller
  const entry = s.track.pit!.entryS;
  run(s, () => dsAlong(s.track, s.car.s, entry) < 120 && dsAlong(s.track, s.car.s, entry) > 0 && s.timer.lap >= 3, 200);
  ap.pitIn();
  let dbg = 0;
  let wasValid = s.timer.valid;
  run(s, () => { if (wasValid && !s.timer.valid) { console.log('  invalidated at s', s.car.s.toFixed(0), 'd', s.car.d.toFixed(2), 'hw', s.track.hw[s.car.trackIdx].toFixed(1), 'mode', s.track.pit!.mode[s.car.trackIdx], 'inLane', inPitLane(s.track, s.car), 'off', s.car.offTrack); } wasValid = s.timer.valid; if (process.env.DBG && dbg++ % 60 === 0) console.log('  pit', s.car.s.toFixed(0), s.car.d.toFixed(1), 'mode', s.track.pit!.mode[s.car.trackIdx], 'u', s.car.u.toFixed(1), s.pitPhase, 'inLane', inPitLane(s.track, s.car), 'box', s.pitBox!.s.toFixed(0), s.pitBox!.boxD.toFixed(1)); return s.pitPhase === 'garage'; }, 120);
  check(s.pitPhase === 'garage', 'stopped in the pit box → pushed back into the garage');
  const laps = s.timer.completedLaps;
  console.log('\n  #  time        S1      S2      S3      tyre    kind   valid');
  laps.forEach((l, i) => console.log(`  ${i + 1}  ${(l.kind === 'out' && !l.sectors.length ? '—' : formatTime(l.time)).padEnd(10)}  ${l.sectors.map((x) => x.toFixed(3).padStart(6)).join('  ').padEnd(24)}  ${(l.tyre ?? '').padEnd(6)}  ${l.kind.padEnd(5)}  ${l.valid}${l.toBox ? '  (to the box)' : ''}`));
  const hot = laps.filter((l) => l.kind === 'hot');
  check(hot.length >= 2, `${hot.length} hot laps`);
  check(laps.some((l) => l.kind === 'in'), 'in-lap kept in the list');
  check(s.timer.bestLap !== null && hot.some((l) => l.valid && Math.abs(l.time - s.timer.bestLap!) < 1e-6), `best lap kept: ${formatTime(s.timer.bestLap)}`);
  (globalThis as Record<string, unknown>).__practice = { laps, best: s.timer.bestLap };
  ap.off();
}

/* ------------------------------------------------------------------ 2. wall impacts */
{
  createSession(trackId, 'timetrial');
  const s = getSession()!;
  const t = s.track;
  // a straight-ish place: drive the car into the wall at a given angle and speed, record the damage
  const tests: [string, number, number][] = [['shallow (8°, 160 km/h)', 8, 44], ['medium (30°, 120 km/h)', 30, 33], ['heavy (75°, 200 km/h)', 75, 56]];
  for (const [name, deg, v] of tests) {
    s.player.damage = (await import('../../src/physics/damage')).freshDamage();
    s.player.mods.power = 1;
    let best = 0;
    for (let i = 0; i < t.n; i += 5) if (Math.abs(t.curv[i]) < 1 / 800 && Math.abs(t.curv[(i + 40) % t.n]) < 1 / 800 && !t.pit?.mode[i] && t.wallL[i] < t.hw[i] + 4) { best = i; break; }
    const i = best, c = s.car;
    const a = (deg * Math.PI) / 180;
    const head = Math.atan2(t.tx[i], t.tz[i]);
    const dx = Math.sin(head) * Math.cos(a) + t.nx[i] * Math.sin(a), dz = Math.cos(head) * Math.cos(a) + t.nz[i] * Math.sin(a);
    // start so that the car reaches the left wall ~0.2 s later (lateral gap limited by the track width)
    const gap = Math.min(v * 0.2 * Math.sin(a), t.wallL[i] + t.wallR[i] - 4);
    const back = gap / Math.max(0.05, Math.sin(a));
    const d0 = t.wallL[i] - 1.3 - gap;
    c.x = t.px[i] + t.nx[i] * d0 - dx * 0 ; c.z = t.pz[i] + t.nz[i] * d0;
    // and `back` metres before the impact point along the path
    c.x -= Math.sin(head) * Math.cos(a) * back; c.z -= Math.cos(head) * Math.cos(a) * back;
    c.trackIdx = i;
    c.yaw = Math.atan2(dx, dz); c.u = v; c.v = 0; c.r = 0; c.gear = 6;
    Object.assign(s.prev, { x: c.x, y: c.y, z: c.z, yaw: c.yaw });
    (s.player as { safe?: unknown }).safe = undefined;
    s.controller = () => ({ throttle: 0.3, brake: 0, steer: 0, hybrid: false });
    const u0 = c.u;
    run(s, () => s.player.damage.last !== null && s.wallTime - s.player.damage.last.at > 0.6, 3);
    const dm = s.player.damage;
    const r = damageReport(dm);
    console.log(`\n${name}: impact ${dm.last ? `${dm.last.kind}, ${dm.last.g.toFixed(1)} G, dv ${dm.last.dv.toFixed(1)} m/s, angle ${dm.last.angle.toFixed(0)}°, corner ${['FL', 'FR', 'RL', 'RR'][dm.last.corner]}` : 'none'}; speed ${(u0 * 3.6).toFixed(0)} → ${(Math.hypot(c.u, c.v) * 3.6).toFixed(0)} km/h`);
    console.log(`  front wing ${r.frontWing} | rear wing ${r.rearWing} | floor ${r.floor} | suspension ${r.suspension} | punctures ${r.punctures} | wheels lost ${r.wheelsLost} | PU ${r.powerUnit} | retired ${r.retired}`);
    console.log(`  effects: downforce F ×${(s.player.mods.downF ?? 1).toFixed(2)} R ×${(s.player.mods.downR ?? 1).toFixed(2)}, steering offset ${(((s.player.mods.steerBias ?? 0) * 180) / Math.PI).toFixed(2)}°, grip ${(s.player.mods.damageGripW ?? [1, 1, 1, 1]).map((g) => g.toFixed(2)).join(' ')}, power ×${s.player.mods.power.toFixed(2)}`);
    (globalThis as Record<string, unknown>)['__impact_' + deg] = { kind: dm.last?.kind, g: dm.last?.g, report: r };
    check(!!dm.last, `${name}: impact registered`);
  }
}

/* ------------------------------------------------------------------ 3. race: 19 AI + pit stop at the box */
{
  useGame.getState().setRaceSetup({ aiCount: 19, laps: 2, difficulty: 'expert', start: 'last' });
  const t0 = performance.now();
  createSession(trackId, 'race', { race: { aiCount: 19, laps: 2, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed: 3 });
  const s = getSession()!;
  s.nextCompound = 'hard';
  const ap = autopilot(s);
  run(s, () => s.race!.started, 20);
  if (process.env.DBG) for (let k = 0; k < 60 * 220; k++) { s.step(); if (k % 300 === 0) console.log('t', s.wallTime.toFixed(0), 's', s.car.s.toFixed(0), 'u', s.car.u.toFixed(1), 'd', s.car.d.toFixed(1), 'mode', (ap.ai as any).mode, 'lane', (ap.ai as any).laneD?.toFixed?.(1), 'start', JSON.stringify((ap.ai as any).start), 'lap', s.timer.lap, 'retire', JSON.stringify(s.retire)); }
  run(s, () => s.timer.lap >= 1 && dsAlong(s.track, s.car.s, s.track.pit!.entryS) < 220 && dsAlong(s.track, s.car.s, s.track.pit!.entryS) > 0, 400);
  ap.pitIn();
  run(s, () => s.pitPhase === 'service', 90);
  check(s.pitPhase === 'service', `race: stopped at the pit box (service)${s.pitPhase !== 'service' ? ` — phase ${s.pitPhase}, lap ${s.timer.lap}, retired ${s.player.damage.retired} ${JSON.stringify(s.player.damage.last)} s=${s.car.s.toFixed(0)} d=${s.car.d.toFixed(1)} entry=${s.track.pit!.entryS.toFixed(0)} t=${s.wallTime.toFixed(1)}` : ''}`);
  run(s, () => s.pitPhase === 'track', 20);
  const tyre = s.player.tyres.compound;
  check(tyre === 'hard', `race pit stop fitted the planned tyres (${tyre}), stop ${s.pitService.total.toFixed(1)} s`);
  const ticks = s.frame;
  const ms = (performance.now() - t0) / ticks;
  console.log(`  race with ${s.cars.length} cars: ${ticks} ticks, ${ms.toFixed(2)} ms per tick (simulation only)`);
}

console.log(fails ? `\n${fails} FAIL` : '\nHammasi OK');
process.exitCode = fails ? 1 : 0;
