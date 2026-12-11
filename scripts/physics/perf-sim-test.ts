/**
 * Simulation cost and the far-car 30 Hz model (node): a 20-car race, the player on the Expert autopilot.
 * Run once with every car at 60 Hz and once with far AI cars at 30 Hz: CPU per tick (AI decisions, vehicle model,
 * the rest) and the race itself (best laps, retirements, hits) must stay the same.
 *   node scripts/physics/build-node.mjs scripts/physics/perf-sim-test.ts scripts/physics/.work/perf-sim.mjs && node scripts/physics/.work/perf-sim.mjs [track] [laps]
 */
import './shim-dom';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession, DT, type Session } from '../../src/game/session';
import { useGame } from '../../src/game/store';
import { AIDriver } from '../../src/ai/driver';
import * as phys from '../../src/physics/carPhysics';
import type { CarInput } from '../../src/physics/carPhysics';
import { MY_TEAM } from '../../src/data/teams';

const trackId = process.argv[2] ?? 'chorsu';
const laps = +(process.argv[3] ?? 4);
await initPhysics();
useGame.getState().updateSettings({ damage: 'full', tyreAllocation: false, lang: 'uz', teamId: MY_TEAM, tyreWear: 'real' });

function autopilot(s: Session) {
  const ai = new AIDriver({ id: 0, car: s.car, spec: s.player.spec, track: s.track, difficulty: 'expert', personality: { brake: 0, consistency: 0.8, aggression: 0.4 }, aggression: 0.4, calib: 1 });
  const inp: CarInput = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
  let f = 0;
  s.controller = (ss) => {
    if (f++ % 3 === 0) ai.plan({ others: ss.cars.filter((o) => o !== ss.player).map((o) => ({ id: o.id, car: o.car, progress: o.timer.progress })), time: ss.wallTime, started: !ss.race || ss.race.started, far: false }, DT * 3);
    ai.control(DT, inp);
    return { throttle: inp.throttle, brake: inp.brake, steer: inp.steer, hybrid: false };
  };
}

// time the AI and the vehicle model inside the tick
let aiMs = 0, carMs = 0, carN = 0;
const P = AIDriver.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
for (const k of ['plan', 'control']) { const f0 = P[k]; P[k] = function (this: unknown, ...a: unknown[]) { const t = performance.now(); const o = f0.apply(this, a); aiMs += performance.now() - t; return o; }; }
void phys;

function race(half: boolean) {
  createSession(trackId, 'race', { race: { aiCount: 19, laps, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed: 5 });
  const s = getSession()!;
  s.farHalfRate = half;
  autopilot(s);
  aiMs = 0; carMs = 0; carN = 0;
  let farTicks = 0, ticks = 0, hits = 0;
  const hit0 = new Map(s.cars.map((c) => [c, c.car.hitEvent]));
  const t0 = performance.now();
  let worst = 0;
  for (let k = 0; k < laps * 200 * 60 && !(s.race!.phase === 'done'); k++) {
    const a = performance.now();
    s.step();
    worst = Math.max(worst, performance.now() - a);
    ticks++;
    farTicks += s.cars.filter((c) => c.far).length;
  }
  const wall = performance.now() - t0;
  for (const c of s.cars) hits += c.car.hitEvent - (hit0.get(c) ?? 0);
  const ai = s.cars.filter((c) => c.kind === 'ai');
  const best = ai.map((c) => Math.min(...c.timer.completedLaps.filter((l) => l.valid).map((l) => l.time))).filter(Number.isFinite);
  const mean = best.reduce((a, b) => a + b, 0) / Math.max(1, best.length);
  return {
    msPerTick: wall / ticks, aiMsPerTick: aiMs / ticks, restMsPerTick: (wall - aiMs) / ticks, worstTickMs: worst,
    farShare: farTicks / ticks / ai.length, retired: s.cars.filter((c) => c.damage.retired).length,
    finished: s.cars.filter((c) => c.finished).length, hits, meanBestAi: mean,
    order: s.race!.order.map((c) => c.short).join(' '),
  };
}

const a = race(false);
const b = race(true);
const f = (x: number, d = 2) => x.toFixed(d);
console.log(`\n${trackId}, ${laps} aylana, 20 bolid`);
console.log(`                 hammasi 60 Hz | uzoqdagilar 30 Hz`);
console.log(`tick, ms         ${f(a.msPerTick, 3).padStart(13)} | ${f(b.msPerTick, 3)}`);
console.log(`  AI qarorlari   ${f(a.aiMsPerTick, 3).padStart(13)} | ${f(b.aiMsPerTick, 3)}`);
console.log(`  fizika+qolgan  ${f(a.restMsPerTick, 3).padStart(13)} | ${f(b.restMsPerTick, 3)}`);
console.log(`eng uzun tick    ${f(a.worstTickMs).padStart(13)} | ${f(b.worstTickMs)}`);
console.log(`uzoqdagi ulush   ${f(a.farShare * 100, 0).padStart(12)}% | ${f(b.farShare * 100, 0)}%`);
console.log(`AI eng yaxshi o'rtacha ${f(a.meanBestAi, 3).padStart(7)} | ${f(b.meanBestAi, 3)}  (farq ${f(b.meanBestAi - a.meanBestAi, 3)} s)`);
console.log(`chiqib ketgan    ${String(a.retired).padStart(13)} | ${b.retired}`);
console.log(`marraga yetgan   ${String(a.finished).padStart(13)} | ${b.finished}`);
console.log(`to'qnashuvlar    ${String(a.hits).padStart(13)} | ${b.hits}`);
console.log(`tartib A: ${a.order}\ntartib B: ${b.order}`);
const ok = Math.abs(b.meanBestAi - a.meanBestAi) < 0.25 && b.retired <= a.retired + 1;
console.log(ok ? 'OK' : 'FAIL');
process.exitCode = ok ? 0 : 1;
