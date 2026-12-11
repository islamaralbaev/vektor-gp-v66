/** Simulyator = v48 exactly: deterministic driving scenarios → a fingerprint of every state (compare two builds). */
import './shim-dom';
import { BASE_CAR } from '../../src/data/carSpec';
import { createCarState, driveCar, rpmForSpeed, type CarInput } from '../../src/physics/carPhysics';
import { applySetup, DEFAULT_SETUP } from '../../src/physics/setup';
import { buildTrack } from '../../src/tracks/buildTrack';
import { TEST_TRACK } from '../../src/physics/testTrack';
import { setPhysicsLevel } from '../../src/physics/physicsLevel'; setPhysicsLevel(process.env.LVL ?? 'sim');
const t = buildTrack(TEST_TRACK), dt = 1 / 60;
let h = 0;
const mix = (x: number) => { h = (h * 31 + Math.round(x * 1e6)) % 2147483647; };
for (const bias of [50, 58, 64]) for (const abs of [false, true]) for (const kmh of [80, 160, 260]) for (const st of [0, 0.4, 1]) {
  const spec = applySetup(BASE_CAR, { ...DEFAULT_SETUP, brakeBias: bias });
  const c = createCarState(t, 1200, 0); c.u = kmh / 3.6; c.gear = 5; c.rpm = rpmForSpeed(spec, c.u, 5);
  const inp: CarInput = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
  for (let k = 0; k < 240; k++) {
    inp.brake = k < 150 ? Math.min(1, k / 10) : 0; inp.steer = k > 40 ? st : 0; inp.throttle = k > 170 ? 0.6 : 0;
    driveCar(c, inp, dt, t, spec, { steering: abs, braking: abs, traction: abs ? 2 : 0, autoGear: true } as never);
    c.yaw += c.r * dt;
    mix(c.u); mix(c.v); mix(c.r); mix(c.rpm); mix(c.gear); for (const f of c.wheelFx) mix(f); for (const f of c.wheelFy) mix(f);
  }
}
console.log('FINGERPRINT', h);
// v50: throttle exits with worn / hot tyres and TC 0 / 1 / 2 (the new on-throttle levels must leave Sim untouched)
import { DEFAULT_MODS } from '../../src/physics/carPhysics';
let h2 = 0;
const mix2 = (x: number) => { h2 = (h2 * 31 + Math.round(x * 1e6)) % 2147483647; };
for (const tc of [0, 1, 2]) for (const kmh of [80, 150, 220]) for (const st of [0.4, 1]) {
  const spec = applySetup(BASE_CAR, DEFAULT_SETUP);
  const mods = { ...DEFAULT_MODS, gripW: [0.97, 0.97, 0.9, 0.9], slideCond: 0.7 };
  const c = createCarState(t, 1200, 0); c.u = kmh / 3.6; c.gear = 4; c.rpm = rpmForSpeed(spec, c.u, 4);
  const inp: CarInput = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
  for (let k = 0; k < 240; k++) {
    inp.steer = st; inp.throttle = k < 60 ? 0.3 : Math.min(1, (k - 60) / 15); inp.brake = k > 200 ? 1 : 0;
    driveCar(c, inp, dt, t, spec, { steering: true, braking: true, traction: tc, autoGear: true } as never, mods);
    c.yaw += c.r * dt;
    mix2(c.u); mix2(c.v); mix2(c.r); mix2(c.rpm); mix2(c.battery * 1e3); for (const f of c.wheelFx) mix2(f); for (const f of c.wheelFy) mix2(f);
  }
}
console.log('FINGERPRINT2', h2);
