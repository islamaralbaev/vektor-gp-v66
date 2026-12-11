import assert from 'node:assert/strict';
import { BASE_CAR, type CarSpec } from '../../src/data/carSpec';
import { ackermannAngles, createCarState, driveCar, stepCar, type CarInput } from '../../src/physics/carPhysics';
import { applySetup, DEFAULT_SETUP } from '../../src/physics/setup';
import { buildTrack } from '../../src/tracks/buildTrack';
import { spinTest } from '../../src/physics/physicsTests';
import { TEST_TRACK } from '../../src/physics/testTrack';
import { PhysicsWorld, initPhysics } from '../../src/physics/world';

const track = buildTrack(TEST_TRACK), dt = 1 / 60;
const spec = applySetup(BASE_CAR, DEFAULT_SETUP);
const noAssist = { steering: false, braking: false, traction: false, autoGear: true };
const controls = (steer = 0, brake = 0): CarInput =>
  ({ steer, brake, throttle: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false });
const baseline = process.argv.includes('--baseline');
const check = (ok: boolean, label: string) => { if (!baseline) assert(ok, label); };
const deg = 180 / Math.PI, start = 1200;
function straight(kmh: number, world?: PhysicsWorld, abs = false) {
  const c = createCarState(track, start, 0);
  c.u = kmh / 3.6; c.gear = 5;
  world?.addCar(c, spec);
  const d0 = c.d, x0 = c.x, z0 = c.z;
  let yaw = 0, lateral = 0, forceDelta = 0, frontLoadGain = 0;
  const loadFrontAtStart = (() => {
    const fresh = createCarState(track, start, 0);
    fresh.u = c.u; fresh.gear = c.gear;
    driveCar(fresh, controls(), dt, track, spec, noAssist);
    return fresh.wheelLoad[0] + fresh.wheelLoad[1];
  })();
  for (let k = 0; k < 600 && c.u > 0.05; k++) {
    stepCar(c, controls(0, 1), dt, track, spec, { ...noAssist, braking: abs }, undefined, world);
    yaw = Math.max(yaw, Math.abs(c.r));
    lateral = Math.max(lateral, Math.abs(c.d - d0));
    forceDelta = Math.max(forceDelta, Math.abs(c.wheelFx[0] - c.wheelFx[1]), Math.abs(c.wheelFx[2] - c.wheelFx[3]));
    if (k < 12) frontLoadGain = Math.max(frontLoadGain, c.wheelLoad[0] + c.wheelLoad[1] - loadFrontAtStart);
  }
  check(c.u <= 0.05 && yaw < 0.002 && lateral < 0.02 && forceDelta < 15 && frontLoadGain > 0, 'straight stop symmetry and forward load transfer');
  return { kmh, abs, rapier: !!world, metres: +Math.hypot(c.x - x0, c.z - z0).toFixed(3), yaw, lateral, forceDelta, frontLoadGain: Math.round(frontLoadGain) };
}
function turn(kmh: number, steer: number, brake: number, sp: CarSpec = spec, frames = 120) {
  const c = createCarState(track, start, 0);
  c.u = kmh / 3.6; c.gear = 4;
  let maxYaw = 0, beta = 0, rear = 0;
  for (let k = 0; k < frames; k++) {
    const loadUp = k < 40;
    driveCar(c, controls(steer, loadUp ? 0 : brake), dt, track, sp, noAssist);
    maxYaw = Math.max(maxYaw, Math.abs(c.r));
    if (Math.hypot(c.u, c.v) > 3) beta = Math.max(beta, Math.abs(Math.atan2(c.v, Math.abs(c.u))));
    rear = Math.max(rear, c.slipR);
  }
  return { c, maxYaw, beta, rear };
}
async function main() {
  await initPhysics();
  for (const kmh of [50, 100, 200]) {
    const world = new PhysicsWorld(track);
    try { console.log('STOP', straight(kmh, world, true)); } finally { world.free(); }
    console.log('STOP', straight(kmh));
  }
  for (const dir of [-1, 1]) {
    const parked = turn(0, dir, 0, spec, 8).c;
    check((parked.wheelCommand?.[0] ?? 0) * dir > 0 && parked.wheelCommand.slice(2).every(v => v === 0), 'parked front-only steering');
    console.log('PARKED', dir, parked.wheelSteer.map(a => +(a * deg).toFixed(3)));
  }
  for (const ackermann of [100, 0, -75]) {
    const sp = applySetup(BASE_CAR, {...DEFAULT_SETUP, ackermann});
    const a = ackermannAngles(sp, 0.2);
    check(Math.sign(a.inner - a.outer) === Math.sign(ackermann), 'setup changes inner/outer steering correctly');
    console.log('ACKERMANN', ackermann, +(a.inner * deg).toFixed(3), +(a.outer * deg).toFixed(3));
  }
  for (const [kmh, steer, brake] of [[45, 0.25, 0], [200, 0.12, 0], [150, 0.12, 0.25], [150, 0.12, 0.85], [200, 0.30, 1]]) {
    const l = turn(kmh, steer, brake), r = turn(kmh, -steer, brake);
    check(Math.abs(l.maxYaw - r.maxYaw) < 1e-8 && Math.abs(l.rear - r.rear) < 1e-8, 'mirror yaw and rear slip');
    if (brake <= 0.25) check(l.beta < 0.35, 'ordinary steering/braking stays below spin threshold');
    for (const [a,b] of [[0,1],[1,0],[2,3],[3,2]]) {
      check(Math.abs(l.c.wheelFx[a] - r.c.wheelFx[b]) < 1e-6 && Math.abs(l.c.wheelFy[a] + r.c.wheelFy[b]) < 1e-6, 'mirrored tyre forces');
    }
    console.log('TURN', kmh, steer, brake, {yaw: +l.maxYaw.toFixed(4), betaDeg: +(l.beta*deg).toFixed(2), rearSlipDeg: +(l.rear*deg).toFixed(2)});
  }
  // A spinning car has wheels rolling in opposite directions despite a near-zero CG forward speed.
  // No engine braking here (u < 1 m/s), so each tyre's longitudinal force must oppose its tread motion.
  const rotating = createCarState(track, start, 0);
  rotating.u = 0.01; rotating.v = 10; rotating.r = 3;
  driveCar(rotating, controls(0, 0.7), dt, track, spec, noAssist);
  const drivingTyres = rotating.wheelRatio.filter(k => k > 0.001).length;
  const forces = rotating.wheelFx.map(Math.round);
  check(drivingTyres === 0 && forces.some(v => v > 0) && forces.some(v => v < 0), 'service brake opposes each wheel in a spin');
  console.log('ROTATING BRAKE', { drivingTyres, forces });

  const backing = createCarState(track, start, 0);
  backing.gear = -1; backing.u = -4;
  driveCar(backing, {...controls(), throttle: 1}, dt, track, spec, noAssist);
  check(backing.wheelRatio.every(k => k <= 0) && backing.wheelFx.every(f => f >= 0), 'reverse braking opposes motion and reports negative slip');
  console.log('REVERSE BRAKE', backing.wheelRatio.map(k => +k.toFixed(3)));

  const skid = createCarState(track, start, 0);
  skid.v = 12;
  let reverse = false;
  for (let k = 0; k < 30; k++) {
    driveCar(skid, controls(0, 1), dt, track, spec, noAssist);
    reverse ||= skid.gear < 0;
  }
  check(!reverse, 'no automatic reverse while sliding sideways');
  console.log('SIDEWAYS BRAKE', { reverse, u: skid.u, v: skid.v });

  const severe = spinTest(spec, 'rearBias');
  check(severe.spun, 'severe rear-biased braking can still spin with assists off');
  console.log('REAR-BIAS LIMIT', { spun: severe.spun, betaDeg: +(severe.maxBeta * deg).toFixed(2) });

  // Drive the same fixed-step input sequence through several simulated render cadences.
  function frameCadence(hz: number) {
    const c = createCarState(track, start, 0);
    c.u = 150 / 3.6;
    let acc = 0, ticks = 0;
    for (let frame = 0; frame < hz * 2; frame++) {
      acc += 1 / hz;
      for (let n = 0; n < 4 && acc >= dt - 1e-12; n++) {
        stepCar(c, controls(ticks < 40 ? 0.12 : -0.08, ticks < 40 ? 0 : 0.3), dt, track, spec, noAssist);
        ticks++; acc -= dt;
      }
    }
    check(ticks === 120, 'exactly 120 simulation ticks in two seconds');
    return [c.x, c.z, c.r, c.u, c.v];
  }
  const runs = [30,60,144].map(frameCadence);
  if (!baseline) for (const run of runs) assert.deepEqual(run, runs[0]);
  console.log('FIXED TICKS 30/60/144 FPS: identical pose and velocity');
}
void main();
