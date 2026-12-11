/**
 * The player's race pit stop, step by step (npm run test:pitlog [track]): a driver who does what a player does —
 * presses P, drives into the pit lane on the limiter and lets the car stop at the box (no exact braking by hand).
 * Prints the session's pit log and checks: stopped in the box, the crew's steps, new tyres (0 % wear), release.
 */
import './shim-dom';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession, DT } from '../../src/game/session';
import { useGame } from '../../src/game/store';
import { AIDriver } from '../../src/ai/driver';
import { pushAction, type DriverControls } from '../../src/input/keyboard';
import { inPitLane } from '../../src/game/pit';
import { MY_TEAM } from '../../src/data/teams';
import type { CarInput } from '../../src/physics/carPhysics';

const trackId = process.argv[2] ?? 'shamolgoh';
await initPhysics();
useGame.getState().updateSettings({ damage: 'off', tyreAllocation: false, lang: 'uz', teamId: MY_TEAM, tyreWear: 'real' });
createSession(trackId, 'race', { race: { aiCount: 5, laps: 4, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed: 4 });
const s = getSession()!;
const ai = new AIDriver({ id: 0, car: s.car, spec: s.player.spec, track: s.track, difficulty: 'expert', personality: { brake: 0, consistency: 1, aggression: 0.4 }, aggression: 0.4, calib: 1 });
const inp: CarInput = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
let f = 0;
s.controller = (ss): DriverControls => {
  if (f++ % 3 === 0) ai.plan({ others: ss.cars.filter((o) => o !== ss.player).map((o) => ({ id: o.id, car: o.car, progress: o.timer.progress })), time: ss.wallTime, started: !ss.race || ss.race.started, far: false }, DT * 3);
  ai.control(DT, inp);
  // in the pit lane a player just keeps the throttle on (the limiter holds 80 km/h) and steers into the box lane
  if (inPitLane(ss.track, ss.car) && ss.pitPhase === 'track' && !ss.boxServed) return { throttle: 1, brake: 0, steer: inp.steer, hybrid: false };
  return { throttle: inp.throttle, brake: inp.brake, steer: inp.steer, hybrid: false };
};
const wear0: number[] = [];
let requested = false, served = false, before = '', after = '', exitKmh = -1;
for (let k = 0; k < 60 * 400; k++) {
  // P on the lap before (as the player would), then the AI's pit steering brings the car into the lane
  if (!requested && s.player.timer.completedLaps.length === 1 && s.car.s > s.track.length * 0.5) {
    requested = true; pushAction('pit');
    ai.pit = { box: s.pitBox!, phase: 'in' };
    // a worn set before the stop (so the change is visible); a different compound chosen in the P menu
    s.player.tyres.wear = 0.38;
    (s as unknown as { nextCompound: string }).nextCompound = s.player.tyres.compound === 'soft' ? 'hard' : 'soft';
    wear0.push(s.player.tyres.wear); before = `${s.player.tyres.compound} ${(s.player.tyres.wear * 100).toFixed(0)} %`;
  }
  s.step();
  if (s.pitPhase === 'service') served = true;
  if (ai.pit && s.boxServed && ai.pit.phase === 'in') { ai.pit.phase = 'out'; after = `${s.player.tyres.compound} ${(s.player.tyres.wear * 100).toFixed(1)} %`; }
  if (ai.pit?.phase === 'out' && !inPitLane(s.track, s.car)) { exitKmh = s.car.u * 3.6; ai.pit = null; }
  if (requested && s.player.timer.completedLaps.length >= 3) break;
}
console.log(`\nPit log (${s.track.data.name}):`);
for (const e of s.pitLog) console.log(`  ${e.t.toFixed(2).padStart(7)} s  ${e.step}${e.info ? ' — ' + e.info : ''}`);
const steps = s.pitLog.map((e) => e.step);
let fails = 0;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
check(steps.includes('pit entry'), 'pit-yo‘lakka kirdi');
check(steps.includes('limiter on'), 'limiter yoqildi');
check(served, 'boksda to‘xtadi (xizmat boshlandi)');
for (const st of ['jacks up', 'wheels off', 'new wheels on', 'jacks down']) check(steps.includes(st), `ekipaj: ${st}`);
check(steps.includes('release'), 'chiqarildi (yashil)');
console.log(`shinalar: pitdan oldin ${before} → chiqishda ${after}; pit chiqishida ${exitKmh.toFixed(0)} km/h`);
check(after.endsWith(' 0.0 %') && !after.startsWith(before.split(' ')[0]), 'yangi tanlangan tarkib, 0 % yeyilish');
check(exitKmh > 40, 'pit-yo‘lakdan limiter tezligida chiqdi');
check(served && s.player.tyres.wear < 0.15, `yangi shinalar: yeyilish ${(s.player.tyres.wear * 100).toFixed(0)} % (pit oldidan ${(wear0[0] * 100).toFixed(0)} %)`);
process.exitCode = fails ? 1 : 0;
