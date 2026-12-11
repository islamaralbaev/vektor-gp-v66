/** v56.1: the player car's rpm / gear at full throttle from a standing start (what the engine sound has to follow) */
import '../physics/shim-dom';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession } from '../../src/game/session';
import { AIDriver } from '../../src/ai/driver';
await initPhysics();
createSession(process.argv[2] ?? 'chorsu', 'race', { race: { aiCount: 0, laps: 2, difficulty: 'expert', aggression: 0, start: 'pole' }, seed: 1 });
const s = getSession()!;
const ai = new AIDriver({ id: 0, car: s.car, spec: s.player.spec, track: s.track, difficulty: 'expert', personality: { brake: 0, consistency: 1, aggression: 0 }, aggression: 0, calib: 1 });
ai.fixedEnergyMode = true;
const inp = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
let fr = 0;
s.controller = (ss) => { if (fr++ % 2 === 0) ai.plan({ others: [], time: ss.wallTime, started: !ss.race || ss.race.started, far: false }, 2 / 60); ai.control(1 / 60, inp as never); return { throttle: inp.throttle, brake: inp.brake, steer: inp.steer, hybrid: false }; };
let lastG = -1, out: string[] = [];
const trace: number[][] = []; let t0 = -1;
for (let k = 0; k < 60 * 75; k++) {
  s.step();
  const c = s.car;
  if (!s.race?.started) continue;
  if (t0 < 0) t0 = c.time;
  if (k % 2 === 0) trace.push([+(c.time - t0).toFixed(3), Math.round(c.rpm), +inp.throttle.toFixed(2), +c.u.toFixed(1), c.gear]);
  if (c.gear !== lastG) { out.push(`t ${c.time.toFixed(2)} gear ${lastG}→${c.gear} rpm ${c.rpm.toFixed(0)} v ${(c.u * 3.6).toFixed(0)}`); lastG = c.gear; }
  if (k % 30 === 0 && k > 0) out.push(`   t ${c.time.toFixed(2)} g${c.gear} rpm ${c.rpm.toFixed(0)} thr ${inp.throttle.toFixed(2)} v ${(c.u * 3.6).toFixed(0)}`);
}
console.log(out.slice(0, 160).join('\n'));
if (process.env.OUT) (await import('node:fs')).writeFileSync(process.env.OUT, JSON.stringify(trace));
