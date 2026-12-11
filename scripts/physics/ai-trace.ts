import './shim-dom';
import { initPhysics, PhysicsWorld } from '../../src/physics/world';
import { getBuiltTrack } from '../../src/game/session';
import { BASE_CAR } from '../../src/data/carSpec';
import { specWithSetup } from '../../src/game/setups';
import { recommendedSetup } from '../../src/physics/setup';
import { setAiGrip, getProfile } from '../../src/ai/profile';
import { AIDriver } from '../../src/ai/driver';
import { createCarState, stepCar, DEFAULT_MODS, type CarInput } from '../../src/physics/carPhysics';
await initPhysics();
const id = process.argv[2] ?? 'chorsu';
setAiGrip(+(process.argv[3] ?? 1));
const t = getBuiltTrack(id);
const spec = specWithSetup(BASE_CAR, recommendedSetup(t.data), t);
const prof = getProfile(t, spec);
const car = createCarState(t, 0, t.racing.offset[0]);
car.u = t.racing.speed[0] * 0.9; car.gear = 6; car.rpm = 10000;
const ai = new AIDriver({ id: 0, car, spec, track: t, difficulty: 'expert', personality: { brake: 0, consistency: 1, aggression: 0 }, aggression: 0, calib: 1 });
car.energyMode = 1;
const input: CarInput = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
const world = new PhysicsWorld(t); world.addCar(car, spec);
const rec: { s: number; u: number; tg: number; th: number; br: number; st: number; ay: number; d: number; ld: number }[] = [];
let laps = 0, prevS = 0;
for (let f = 0; f < 60 * 300 && laps < 2; f++) {
  if (f % 2 === 0) ai.plan({ others: [], time: car.time, started: true, far: false }, 2 / 60);
  ai.control(1 / 60, input);
  stepCar(car, input, 1 / 60, t, spec, { steering: true, braking: true, traction: true, autoGear: true }, { ...DEFAULT_MODS }, world);
  if (car.s < prevS - t.length / 2) laps++;
  prevS = car.s;
  if (laps === 1) rec.push({ s: car.s, u: car.u, tg: prof.speed[car.trackIdx], th: input.throttle, br: input.brake, st: input.steer, ay: car.u * car.r, d: car.d, ld: t.racing.offset[car.trackIdx] });
}
// biggest braking zones by speed drop
const bps = process.env.AT ? process.env.AT.split(',').map((x) => prof.brakePoints.reduce((b, p) => Math.abs(p.s - +x) < Math.abs(b.s - +x) ? p : b)) : [...prof.brakePoints].sort((a, b) => (b.entry - b.min) - (a.entry - a.min)).slice(0, +(process.argv[4] ?? 3));
for (const bp of bps) {
  console.log(`\n== brake point s=${bp.s.toFixed(0)} entry ${(bp.entry * 3.6).toFixed(0)} → min ${(bp.min * 3.6).toFixed(0)} km/h`);
  for (const r of rec) {
    let ds = r.s - bp.s; if (ds < -t.length / 2) ds += t.length; if (ds > t.length / 2) ds -= t.length;
    if (ds < -120 || ds > 260) continue;
    if (Math.round(r.s) % 10 > 1) continue;
    console.log(`${ds.toFixed(0).padStart(5)}  v ${(r.u * 3.6).toFixed(0).padStart(4)} prof ${(r.tg * 3.6).toFixed(0).padStart(4)}  th ${r.th.toFixed(2)} br ${r.br.toFixed(2)} st ${r.st.toFixed(2).padStart(5)}  ay ${(r.ay / 9.81).toFixed(1).padStart(4)}g  d ${r.d.toFixed(1).padStart(5)} line ${r.ld.toFixed(1).padStart(5)}`);
  }
}
