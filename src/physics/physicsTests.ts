/**
 * Physics test bench on the proving ground: acceleration, top speed, braking and steady-state cornering with the
 * real vehicle model. Shared by `npm run test:physics` (node) and the in-game "Fizika sinovi" (Settings → Debug).
 */
import { buildTrack, type BuiltTrack } from '../tracks/buildTrack';
import type { CarSpec } from '../data/carSpec';
import { createCarState, driveCar, maxSteerAt, settleCar, DEFAULT_MODS, type CarInput, type CarModifiers, type CarState } from './carPhysics';
import { TEST_TRACK } from './testTrack';
import { applySetup, DEFAULT_SETUP, normalizeSetup } from './setup';
import { aeroAngleShare, peakSlip, topSpeedEstimate } from './model';

const DT = 1 / 60;
const G = 9.81;
const KMH = 3.6;
let DEBUG = false;
export const setPhysicsTestDebug = (d: boolean) => { DEBUG = d; };

export interface PhysicsTestResult {
  key: string;            // i18n-independent id
  label: string;          // Uzbek label
  value: number;
  unit: string;
  target: number;
  tolerance: number;      // ± allowed (same unit)
  pass: boolean;
}

let proving: BuiltTrack | null = null;
const track = () => (proving ??= buildTrack(TEST_TRACK));

function input(): CarInput { return { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false }; }
const ASSISTS = { steering: false, braking: true, traction: true, autoGear: true };

/** Straight-line car at the start of the long straight; integrates the pose directly (no walls needed here). */
function straightCar(t: BuiltTrack, s = 20) { return createCarState(t, s, 0); }
function tick(c: CarState, inp: CarInput, t: BuiltTrack, spec: CarSpec) {
  driveCar(c, inp, DT, t, spec, ASSISTS, DEFAULT_MODS);
  c.yaw += c.r * DT;
  const sy = Math.sin(c.yaw), cy = Math.cos(c.yaw);
  c.x += (c.u * sy + c.v * cy) * DT; c.z += (c.u * cy - c.v * sy) * DT;
  settleCar(c, t, DT);
}

/** 0–100 and 0–200 km/h with full throttle and Hybrid Boost. */
export function accelTest(spec: CarSpec) {
  const t = track(), c = straightCar(t), inp = input();
  inp.throttle = 1; inp.hybrid = true;
  let t100 = NaN, t200 = NaN, time = 0;
  while (time < 15 && isNaN(t200)) {
    tick(c, inp, t, spec); time += DT;
    const k = c.u * KMH;
    if (isNaN(t100) && k >= 100) t100 = time;
    if (isNaN(t200) && k >= 200) t200 = time;
  }
  return { t100, t200 };
}

/**
 * Wing level vs top speed: the car drives the 6 km straight (flying start, Hybrid Boost) with min / balanced / max
 * wings, closed and with the straight mode open. Also returns the setup screen's estimate for the same spec.
 */
export function wingTopSpeedTest(base: CarSpec) {
  const out: { wings: number; corner: number; straight: number; estCorner: number; estStraight: number }[] = [];
  for (const w of [0, 25, 50]) {
    const spec = applySetup(base, normalizeSetup({ ...DEFAULT_SETUP, frontWing: w, rearWing: w, autoGearing: false }));
    const run = (open: boolean) => {
      const t = track(), c = straightCar(t, 160), inp = input();
      c.u = 75; c.gear = 7; c.rpm = 11000;
      inp.throttle = 1; inp.hybrid = true;
      let opened = !open, top = 0;
      for (let time = 0; time < 120 && c.s < 5900; time += DT) {
        inp.wingBoost = !opened;
        if (inp.wingBoost) opened = true;
        c.battery = 1;
        tick(c, inp, t, spec);
        top = Math.max(top, c.u * KMH);
      }
      return top;
    };
    out.push({ wings: w, corner: run(false), straight: run(true), estCorner: topSpeedEstimate(spec) * KMH, estStraight: topSpeedEstimate(spec, true) * KMH });
  }
  return out;
}

/** Top speed with straight-mode aero open and Hybrid Boost, on the 6 km straight (km/h). */
export function topSpeedTest(spec: CarSpec, straight = true) {
  const t = track(), c = straightCar(t, 160), inp = input();
  inp.throttle = 1; inp.hybrid = true;
  let opened = !straight, top = 0;
  for (let time = 0; time < 120 && c.s < 5800; time += DT) {
    inp.wingBoost = !opened && c.u > 25;
    if (inp.wingBoost) opened = true;
    c.battery = 1; // the test measures the car, not the energy budget
    tick(c, inp, t, spec);
    top = Math.max(top, c.u * KMH);
  }
  return top;
}

/**
 * Full deployment from a full battery: flat out with Hybrid Boost (E) from 100 km/h on the 6 km straight until the
 * battery is empty. Returns the seconds it lasted, the distance and the speed reached. `overtake` = with
 * "Quvib o'tish rejimi"; `stopAt` metres ends the run early (one straight).
 */
export function fullBoostTest(spec: CarSpec, overtake = false, stopAt = Infinity, mode: 0 | 1 | 2 | 3 = 3) {
  const t = track(), c = straightCar(t, 1000), inp = input();
  c.u = 100 / KMH; c.gear = 3; c.rpm = 9000; c.battery = 1;
  inp.throttle = 1; inp.hybrid = mode === 3;
  if (mode < 3) c.energyMode = mode as 0 | 1 | 2;
  const mods = { ...DEFAULT_MODS, overtake };
  const idx = Math.floor(1000 / t.spacing);
  let time = 0, top = 0, dist = 0;
  // an endless flat straight: only the body velocities are integrated (the pose stays at the same track point)
  while (c.battery > 0.001 && time < 1800 && dist < stopAt) {
    driveCar(c, inp, DT, t, spec, ASSISTS, mods);
    c.trackIdx = idx; c.d = 0; c.r = 0; c.v = 0;
    time += DT; dist += c.u * DT; top = Math.max(top, c.u * KMH);
  }
  return { seconds: time, dist, top, battery: c.battery };
}

/**
 * Brake point with the flaps open: 300 km/h in straight mode, full brake. Returns how long the flaps take to close
 * and the average share of the corner-mode downforce over the first 0.4 s of braking.
 */
export function closeTest(spec: CarSpec) {
  const t = track(), c = straightCar(t, 400), inp = input();
  c.u = 300 / KMH; c.gear = 8; c.rpm = 11500; c.wingOpen = true; c.aeroT = 1;
  inp.brake = 1;
  let time = 0, closeMs = NaN, share = 0, n = 0;
  while (time < 0.6) {
    tick(c, inp, t, spec); time += DT;
    if (Number.isNaN(closeMs) && c.aeroT <= 0) closeMs = time * 1000;
    if (time <= 0.4) { share += 1 - (1 - spec.straightDown) * aeroAngleShare(spec.aeroFlip, c.aeroT); n++; }
  }
  return { closeMs, downShare: share / Math.max(1, n) };
}

/** One heavy braking zone 300 → 100 km/h (full pedal, ABS): battery recovered (share of the full store). */
export function brakeHarvestTest(spec: CarSpec) {
  const t = track(), c = straightCar(t, 400), inp = input();
  c.u = 300 / KMH; c.gear = 8; c.rpm = 11500; c.battery = 0.5;
  inp.brake = 1;
  let time = 0;
  while (c.u * KMH > 100 && time < 5) { tick(c, inp, t, spec); time += DT; }
  return { recovered: c.battery - 0.5, time };
}

/** 200 → 0 km/h at full brake (ABS on): time, distance and the peak deceleration (g). */
export function brakeTest(spec: CarSpec, from = 200) {
  const t = track(), c = straightCar(t, 400), inp = input();
  c.u = from / KMH; c.gear = 7; c.rpm = 11000;
  inp.brake = 1;
  let time = 0, peak = 0;
  const s0 = c.s;
  let last = c.u;
  while (c.u > 0.05 && time < 10) {
    tick(c, inp, t, spec); time += DT;
    peak = Math.max(peak, (last - c.u) / DT / G);
    last = c.u;
  }
  return { time, dist: c.s - s0, peakG: peak };
}

/**
 * Steady-state cornering on a virtual skid-pad of radius R (the car stays on the asphalt of the straight, the
 * pose is integrated freely): speed is raised slowly until the car can no longer hold the circle. Returns the
 * highest lateral acceleration (g) it held for a full second.
 */
export function corneringTest(spec: CarSpec, R: number, assists: typeof ASSISTS = ASSISTS) {
  const t = track(), inp = input();
  let bestG = 0;
  for (let v = 20; v < 100; v += 1) {
    const c = straightCar(t, 1000);
    c.u = v; c.gear = 5; c.rpm = 10000;
    let held = 0, ok = true, integ = 0, sInt = 0, got = 0;
    for (let k = 0; k < 60 * 4; k++) {
      // speed hold
      const ev = v - c.u;
      sInt += ev * DT;
      inp.throttle = Math.max(0, Math.min(1, 0.35 + ev * 0.6 + sInt * 0.3));
      inp.brake = ev < -1.5 ? Math.min(1, -ev * 0.1) : 0;
      // yaw-rate controller (left turn)
      const target = c.u / R;
      const e = target - c.r;
      integ += e * DT;
      const delta = spec.wheelbase / R + e * 0.12 + integ * 0.6;
      inp.steer = Math.max(-1, Math.min(1, delta / maxSteerAt(spec, c.u)));
      driveCar(c, inp, DT, t, spec, assists, DEFAULT_MODS);
      // keep the car on the straight's asphalt: only the body velocities matter here
      c.trackIdx = Math.floor(1000 / t.spacing); c.d = 0;
      if (k > 60 * 2) {
        const yawOk = Math.abs(c.r - target) < target * 0.06;
        const beta = Math.atan2(c.v, Math.abs(c.u));
        if (yawOk && Math.abs(beta) < 0.12 && Math.abs(c.u - v) < 3) { held += DT; got = Math.max(got, (c.u * c.r) / G); } else { if (DEBUG) console.log('fail', v, c.r.toFixed(3), target.toFixed(3), beta.toFixed(3), c.u.toFixed(1), c.steerAngle.toFixed(3), inp.steer.toFixed(2), c.wheelSlip.map((x) => x.toFixed(3)).join(' ')); ok = false; break; }
      }
    }
    if (!ok || held < 1) break;
    bestG = Math.max(bestG, got);
  }
  return bestG;
}

const NO_ASSISTS = { steering: false, braking: false, traction: false, autoGear: true };

/**
 * Highest steady cornering acceleration at a given speed (assists off): the speed is held and the circle is
 * tightened in 0.05 g steps; a step counts when the car holds the yaw rate with a small body slip angle for 2 s
 * (no slide). Returns the last g it held.
 */
export function cornerBandTest(spec: CarSpec, kmh: number, mods: CarModifiers = DEFAULT_MODS) {
  const t = track(), inp = input(), v = kmh / KMH, idx = Math.floor(1000 / t.spacing);
  let best = 0;
  for (let aG = 1.0; aG < 7; aG += 0.05) {
    const R = (v * v) / (aG * G);
    const c = straightCar(t, 1000);
    c.u = v; c.gear = 8; c.rpm = 10000;
    let integ = 0, sInt = 0, held = 0, ok = true;
    for (let k = 0; k < 60 * 4 && ok; k++) {
      const ev = v - c.u; sInt += ev * DT;
      inp.throttle = Math.max(0, Math.min(1, 0.4 + ev * 0.6 + sInt * 0.3));
      inp.brake = ev < -1.5 ? Math.min(1, -ev * 0.1) : 0;
      const target = c.u / R, e = target - c.r;
      integ += e * DT;
      inp.steer = Math.max(-1, Math.min(1, (spec.wheelbase / R + e * 0.12 + integ * 0.6) / maxSteerAt(spec, c.u)));
      driveCar(c, inp, DT, t, spec, NO_ASSISTS, mods);
      c.trackIdx = idx; c.d = 0;
      if (k > 60 * 2) {
        const beta = Math.atan2(c.v, Math.abs(c.u));
        if (Math.abs(c.r - target) < target * 0.05 && Math.abs(beta) < 0.1 && Math.abs(c.u - v) < 2.5) held += DT; else ok = false;
      }
    }
    if (!ok || held < 1.9) break;
    best = aG;
  }
  return { g: best, kmh };
}

export interface SpinRun { label: string; spun: boolean; maxBeta: number; maxRearSlip: number; maxYaw: number; trace: { t: number; beta: number; slipR: number; yaw: number; fy: number[] }[] }

/**
 * Spin scenarios, assists off unless `tc` is given. The car first holds a steady circle (speed + yaw-rate
 * controller), then at t = 3 s the scenario starts. A spin = body slip angle beyond 30° or the car going backwards.
 *
 *   full        corner exit in 2nd gear (R 25 m): throttle floored at once, the steering unwinds over 1.5 s
 *   instant     mid-corner in 2nd gear (R 25 m): throttle floored at once, the steering held for 1 s
 *   progressive corner exit in 2nd gear (R 25 m): throttle squeezed in over ~1 s while the steering unwinds
 *   careful     corner exit: throttle fed in and eased back as soon as the rear starts to slide
 *   lift        fast corner (≈ 90 % of the limit at 150 km/h): sudden lift-off, the driver catches the slide with
 *               a small counter-steer (proportional to the rear slip angle, max 15 % of the lock)
 *   brakeTurn   200 km/h near the limit: full brake while keeping all the steering (no ABS)
 *   rearBias    straight-line stop from 250 km/h at full brake with a 40 % front bias and a slight steer (no ABS)
 */
export type SpinScenario = 'full' | 'instant' | 'progressive' | 'careful' | 'lift' | 'brakeTurn' | 'rearBias';

export function spinTest(spec: CarSpec, scenario: SpinScenario, tc: 0 | 1 | 2 = 0, label = '', ramp = 1.0): SpinRun {
  const t = track(), inp = input();
  const fast = scenario === 'lift' || scenario === 'brakeTurn';
  const kmh = scenario === 'lift' ? 150 : scenario === 'brakeTurn' ? 200 : scenario === 'rearBias' ? 250 : 68;
  const v0 = kmh / KMH;
  const R = fast ? (v0 * v0) / (cornerBandTest(spec, kmh).g * 0.9 * G) : scenario === 'rearBias' ? 1e5 : 25;
  const sp = scenario === 'rearBias' ? { ...spec, brakeBias: 0.4 } : spec;
  const A = { steering: false, braking: false, traction: tc, autoGear: !(scenario === 'full' || scenario === 'instant' || scenario === 'progressive' || scenario === 'careful') };
  const c = straightCar(t, 1000);
  c.u = v0; c.gear = fast || scenario === 'rearBias' ? 6 : 2; c.rpm = 8000;
  const idx = Math.floor(1000 / t.spacing);
  let integ = 0, sInt = 0, maxBeta = 0, maxSlip = 0, maxYaw = 0, spun = false, steerHold = 0;
  const trace: SpinRun['trace'] = [];
  for (let k = 0; k < 60 * 6; k++) {
    const time = k * DT;
    if (time < 3) {
      const ev = v0 - c.u; sInt += ev * DT;
      inp.throttle = Math.max(0, Math.min(1, 0.3 + ev * 0.5 + sInt * 0.3)); inp.brake = 0;
      const target = c.u / R, e = target - c.r; integ += e * DT;
      inp.steer = Math.max(-1, Math.min(1, (sp.wheelbase / R + e * 0.12 + integ * 0.6) / maxSteerAt(sp, c.u)));
      steerHold = inp.steer;
    } else {
      const ts = time - 3;
      const unwind = steerHold * Math.max(0, 1 - ts / 1.5);
      switch (scenario) {
        case 'full': inp.steer = unwind; inp.throttle = 1; break;
        case 'instant': inp.steer = ts < 1 ? steerHold : unwind; inp.throttle = ramp < 1 ? Math.min(1, ts / ramp) : 1; break;
        case 'progressive': inp.steer = unwind; inp.throttle = Math.min(1, 0.3 + (ts / ramp) * 0.7); break;
        case 'careful':
          inp.steer = unwind;
          inp.throttle = c.slipR > peakSlip(sp) * 0.7 ? Math.max(0.2, inp.throttle - 0.6 * DT) : Math.min(1, inp.throttle + 0.35 * DT);
          break;
        case 'lift': {
          inp.throttle = 0;
          const betaR = Math.atan2(c.v - sp.wheelbase * (1 - sp.frontWeight) * c.r, Math.max(1, c.u));
          const counter = Math.max(-0.15, Math.min(0.15, betaR * 2.5));
          inp.steer = steerHold + counter;
          break;
        }
        case 'brakeTurn': inp.throttle = 0; inp.brake = 1; inp.steer = steerHold; break;
        case 'rearBias': inp.throttle = 0; inp.brake = c.u > 5 ? 1 : 0; inp.steer = 0.06; break;
      }
    }
    driveCar(c, inp, DT, t, sp, A, DEFAULT_MODS);
    c.trackIdx = idx; c.d = 0;
    if (time >= 3) {
      const beta = Math.atan2(c.v, Math.max(0.5, Math.abs(c.u)));
      maxBeta = Math.max(maxBeta, Math.abs(beta)); maxSlip = Math.max(maxSlip, c.slipR); maxYaw = Math.max(maxYaw, Math.abs(c.r));
      if (Math.abs(beta) > 0.52 && Math.hypot(c.u, c.v) > 3) spun = true;
      if (k % 6 === 0) trace.push({ t: +(time - 3).toFixed(2), beta, slipR: c.slipR, yaw: c.r, fy: [...c.wheelFy] });
    }
  }
  return { label, spun, maxBeta, maxRearSlip: maxSlip, maxYaw, trace };
}

export function runPhysicsTests(spec: CarSpec): PhysicsTestResult[] {
  const a = accelTest(spec);
  const top = topSpeedTest(spec);
  const b = brakeTest(spec);
  const bHigh = brakeTest(spec, 320);
  const gSlow = cornerBandTest(spec, 100).g;
  const gMed = cornerBandTest(spec, 175).g;
  const gFast = cornerBandTest(spec, 250).g;
  const r = (key: string, label: string, value: number, unit: string, target: number, tolerance: number): PhysicsTestResult =>
    ({ key, label, value, unit, target, tolerance, pass: Math.abs(value - target) <= tolerance });
  return [
    r('t100', '0–100 km/soat', a.t100, 's', 2.6, 0.2),
    r('t200', '0–200 km/soat', a.t200, 's', 4.8, 0.3),
    r('top', "Maksimal tezlik (to'g'ri yo'l rejimi)", top, 'km/soat', 345, 8),
    r('brake', '200→0 km/soat tormoz', b.time, 's', 1.8, 0.2),
    r('brakeG', 'Tormoz cho‘qqisi (320 km/soat)', bHigh.peakG, 'g', 5, 0.6),
    r('latSlow', 'Sekin burilish (100 km/soat)', gSlow, 'g', 2.25, 0.25),
    r('latMed', 'O‘rta burilish (175 km/soat)', gMed, 'g', 3.25, 0.25),
    r('latFast', 'Tez burilish (250 km/soat)', gFast, 'g', 4.25, 0.25),
  ];
}


/**
 * Tyre model v2 checks: hold a steady circle at `kmh` with `aG` lateral g (assists off) for `secs`, the tyres'
 * temperatures running from `tyres` (per-tyre model), and return the car (per-wheel telemetry) at the end.
 */
export function steadyCorner(spec: CarSpec, kmh: number, aG: number, secs = 4, mods: CarModifiers = DEFAULT_MODS,
  onTick?: (c: CarState) => void) {
  const t = track(), inp = input(), v = kmh / KMH, idx = Math.floor(1000 / t.spacing);
  const R = aG > 0 ? (v * v) / (aG * G) : Infinity;
  const c = straightCar(t, 1000);
  c.u = v; c.gear = 8; c.rpm = 10000;
  let integ = 0, sInt = 0;
  for (let k = 0; k < 60 * secs; k++) {
    const ev = v - c.u; sInt += ev * DT;
    inp.throttle = Math.max(0, Math.min(1, 0.4 + ev * 0.6 + sInt * 0.3));
    inp.brake = ev < -1.5 ? Math.min(1, -ev * 0.1) : 0;
    const target = Number.isFinite(R) ? c.u / R : 0, e = target - c.r;
    integ += e * DT;
    inp.steer = Math.max(-1, Math.min(1, ((Number.isFinite(R) ? spec.wheelbase / R : 0) + e * 0.12 + integ * 0.6) / maxSteerAt(spec, c.u)));
    driveCar(c, inp, DT, t, spec, NO_ASSISTS, mods);
    c.trackIdx = idx; c.d = 0;
    onTick?.(c);
  }
  return c;
}

/** Full braking in a straight line from `kmh` (ABS on) for `secs`: the car mid-stop (loads, pitch, Fx). */
export function brakeSnapshot(spec: CarSpec, kmh: number, secs: number) {
  const t = track(), inp = input(), c = straightCar(t, 1000), idx = Math.floor(1000 / t.spacing);
  c.u = kmh / KMH; c.gear = 8; c.rpm = 11000;
  for (let k = 0; k < 60 * 1.5; k++) { inp.throttle = 0.6; driveCar(c, inp, DT, t, spec, ASSISTS, DEFAULT_MODS); c.trackIdx = idx; c.d = 0; c.u = kmh / KMH; }
  inp.throttle = 0; inp.brake = 1;
  for (let k = 0; k < 60 * secs; k++) { driveCar(c, inp, DT, t, spec, ASSISTS, DEFAULT_MODS); c.trackIdx = idx; c.d = 0; }
  return c;
}

/** Low-speed full lock (hairpin): the car's actual turning radius (u / yaw rate) after it settles. */
export function hairpinRadius(spec: CarSpec, kmh: number) {
  const t = track(), inp = input(), c = straightCar(t, 1000), idx = Math.floor(1000 / t.spacing), v = kmh / KMH;
  c.u = v; c.gear = 2; c.rpm = 8000;
  let sInt = 0;
  for (let k = 0; k < 60 * 5; k++) {
    const ev = v - c.u; sInt += ev * DT;
    inp.throttle = Math.max(0, Math.min(1, 0.3 + ev * 0.5 + sInt * 0.3)); inp.brake = 0;
    inp.steer = 1;
    driveCar(c, inp, DT, t, spec, NO_ASSISTS, DEFAULT_MODS);
    c.trackIdx = idx; c.d = 0;
  }
  return { car: c, radius: c.u / Math.max(1e-3, c.r) };
}
