/**
 * Vehicle model ("sim-arcade"): four tyres with a simplified Pacejka Magic Formula, load sensitivity, combined
 * slip (friction circle), longitudinal + lateral weight transfer, aero with active-aero modes and ground effect,
 * combustion engine + Hybrid Boost, 8-speed seamless gearbox, brakes with bias and lock-up, a limited-slip
 * differential, surfaces, and the driving assists on top. Every number comes from the car spec
 * (src/physics/carParams.ts → parts → setup).
 *
 * Tyre model v2: each wheel has its own steering angle (Ackermann), its own slip angle (the angle between where the
 * wheel points and where its contact patch moves, with a relaxation length), its own load (static + aero + longitudinal
 * and lateral transfer split by the roll stiffness), its own camber (body roll) and its own grip (wear, temperature).
 *
 * Fixed 60 Hz tick, 4 tyre sub-steps. This file only computes forces and updates the body velocities; moving the
 * body and resolving wall / car contacts is Rapier's job (physics/world.ts). Same code for the player and the AI.
 *
 * Frame conventions (world = three.js):
 *   yaw ψ: forward = (sin ψ, 0, cos ψ), left = (cos ψ, 0, −sin ψ)
 *   body velocities: u forward, v left, r yaw rate (positive = turning left)
 *   wheels: 0 FL, 1 FR, 2 RL, 3 RR
 */
import { SURFACES, type CarSpec } from '../data/carSpec';
import { CAR_PARAMS, LINE_WET_GRIP, PHYSICS } from './carParams';
import { projectOnTrack, surfaceAt, inWingZone, SURFACE_IDS, type BuiltTrack, type TrackProjection } from '../tracks/buildTrack';
import { logAeroClose } from './activeAero';
import type { PhysicsWorld } from './world';
import { LEVEL } from './physicsLevel';
import { CAR_2026 as V2 } from './v2/car2026';
import { alphaMax, fxAndSlope, kappaMax, simpleCombined, type TyreForce } from './v2/tyreMF';
const KM = new Float64Array(4), AM = new Float64Array(4), CS = new Float64Array(4), SN = new Float64Array(4);
const FXS = { fx: 0, slope: 0 };
const TF: TyreForce = { fx: 0, fy: 0, rho: 0, latShare: 1 };
import { aeroAngleShare, aeroDownforce, hybridTaper, magic, maxSteerAt, muAt, peakRatio, peakSlip, peakSlipRear, torqueAt } from './model';
export { aeroDownforce, magic, maxSteerAt, muAt, peakSlip, torqueAt } from './model';

export interface CarInput {
  throttle: number;   // 0..1
  brake: number;      // 0..1
  steer: number;      // −1..1, positive = left
  shiftUp: boolean;   // edge-triggered
  shiftDown: boolean; // edge-triggered
  wingBoost: boolean; // edge-triggered request (active aero: straight mode)
  /** who sent a wingBoost request (diagnostics): the driver's key, the "Avto aero" assist or the AI */
  wingSource?: 'manual' | 'assist' | 'ai';
  hybrid: boolean;    // held (Hybrid Boost)
}

export interface Assists {
  steering: boolean;
  braking: boolean;   // ABS
  traction: boolean | number;  // TC: 0/false off · 1 medium · 2/true full
  spinAssist?: boolean;        // "Spin yordamchisi" (beginners)
  autoGear: boolean;
}

/** Multipliers set by tyres (compound, temperature, wear), team stats, slipstream and the session. */
/** ERS deployment mode: 0 LOW · 1 MID · 2 QUALY · 3 OFF (O'CHIQ: no deployment, maximum harvesting). */
export type EnergyMode = 0 | 1 | 2 | 3;
export const ERS_OFF = 3 as const;
/** Q / the mode button: OFF → LOW → MID → QUALY → OFF. */
export const nextEnergyMode = (m: EnergyMode): EnergyMode => (m === ERS_OFF ? 0 : m === 2 ? ERS_OFF : ((m + 1) as EnergyMode));

/** One impact: dv (m/s), the angle between the car's path and the struck surface (deg), the speed before (m/s),
 *  the estimated contact point in car coordinates (forward, left; m), the push direction (world x, z), wall / car. */
export interface CarImpact { seq: number; dv: number; /** velocity change across the struck surface (m/s) */ dvn: number; angle: number; speed: number; fwd: number; left: number; nx: number; nz: number; wall: boolean; x: number; z: number }

export interface CarModifiers {
  power: number;
  grip: number;
  drag: number;
  downforce: number;
  extraMass: number;
  slipstream: number;   // 0..1 drag reduction from a car ahead
  wingAllowed: boolean; // active aero straight mode allowed here
  wet: number;          // 0..1 local wetness (painted lines lose grip)
  overtake: boolean;    // "Quvib o'tish rejimi" active (extra hybrid power with E)
  /** v59 race control: highest gear allowed (VSC 3, Safety car before the queue 7); undefined = all 8 */
  maxGear?: number;
  /** tyre condition past the peak: 1 = warm, fresh, dry … 0 = cold, worn, wet (bigger drop after the peak) */
  slideCond: number;
  /** flat-spotted tyres 0..1 (vibration) */
  flatSpot: number;
  /** per-wheel grip FL FR RL RR (wear, temperature, flat spots of that tyre); × grip */
  gripW?: number[];
  /** damage: front / rear downforce shares (wings, floor), steering offset (rad, bent suspension: the car pulls),
   *  per-wheel grip (suspension, puncture) — × gripW, a lost wheel = no grip at that corner */
  downF?: number; downR?: number; steerBias?: number; damageGripW?: number[];
  /** damage: power unit (× power; 0 = retired) */
  damagePower?: number;
}

export const DEFAULT_MODS: CarModifiers = { power: 1, grip: 1, drag: 1, downforce: 1, extraMass: 0, slipstream: 0, wingAllowed: true, wet: 0, overtake: false, slideCond: 1, flatSpot: 0 };

export interface CarState {
  x: number; y: number; z: number; yaw: number;
  u: number; v: number; r: number;
  ax: number; ay: number;
  steerAngle: number;
  throttle: number; brake: number;
  gear: number;        // −1 = reverse, 1..8
  rpm: number;
  shiftTimer: number;
  shiftEvent: number;  // increments each shift (for sounds)
  battery: number;     // 0..1
  hybridActive: boolean;  // OVERTAKE deploying now
  energyMode: EnergyMode;  // LOW / MID / QUALY / OFF (Q cycles OFF → LOW → MID → QUALY)
  overtakeOn: boolean;     // OVERTAKE (E) requested and allowed (battery > 0, not braking)
  deployKw: number;    // MGU-K power going to the wheels now
  harvestKw: number;   // power recovered into the battery now
  wingOpen: boolean;   // active aero straight mode (requested / allowed)
  aeroT: number;       // flap travel 0 closed … 1 open (linear; the angle follows aeroAngleShare)
  wingAvailable: boolean;
  spin: number;        // 0..1 rear wheelspin
  lockF: number;       // 0..1 front lock-up
  lockR: number;
  slipF: number; slipR: number; // |slip angle| rad (axle max)
  tcActive: boolean; absActive: boolean;
  surface: number[];   // per wheel FL, FR, RL, RR (SURFACE_IDS)
  offTrack: boolean;   // all four wheels beyond the white lines
  trackIdx: number; s: number; d: number;
  wheelRotF: number; wheelRotR: number;
  gravelTimer: number; beached: boolean;
  reverseTimer: number;
  lastFyR: number;     // rear lateral force of the previous step (assists)
  lastFyF: number;     // front lateral force of the previous step
  hit: number;         // last impact (m/s of velocity change), decays
  /** last impact (set by the collision world): velocity change, impact angle, car-local contact point, other car */
  impact?: CarImpact;
  hitEvent: number;
  bump: number;        // vertical kerb/gravel vibration (render only)
  time: number;
  odometer: number;
  /** telemetry, per wheel FL FR RL RR */
  wheelLoad: number[];      // N
  wheelSlip: number[];      // slip angle, rad
  wheelRatio: number[];     // slip ratio (−1 locked … +1 spinning)
  wheelFy: number[];        // lateral force per tyre, N
  wheelFx: number[];        // longitudinal force per tyre, N
  wheelCap: number[];       // lateral grip of each tyre now (μ·Fz), N — friction circle radius
  wheelCapLong: number[];   // longitudinal grip now (braking or driving, as used), N
  wheelCommand: number[];   // active steering (excluding static toe), rad, front only
  wheelOmega: number[];     // estimated angular speed using the model's tread speed and axle rolling radius, rad/s
  brakeBiasFront: number;   // front share of service brake demand after ABS, excluding engine braking
  engBrakeN: number;        // engine-braking force on the rear axle this tick, N (after the physics level's ramp / ABS)
  engBrakeK: number;        // engine-braking build-up 0…1 (physics level ramp after a lift / downshift)
  rearLatKeep: number;      // share of the rear tyres' lateral grip left by the longitudinal force (friction circle), 0…1
  pedalK: number;           // drive pedal after the physics level's torque ramp (0…1)
  deployK: number;          // MGU-K build-up 0…1 (physics level ramp)
  /** Fizika v2 states: wheel speeds are in wheelOmega (rad/s); ABS / TC modulation; set up on the first v2 tick */
  v2Ready: boolean;
  v2Abs: number[];
  v2Tc: number;
  wheelSteer: number[];     // road-wheel angle per wheel incl. Ackermann and toe, rad (+ = left)
  wheelMove: number[];      // direction the contact patch moves, rad in the body frame (+ = left of straight ahead)
  wheelSpeed: number[];     // tread surface speed (rolling; spinning / locked wheels differ from the road), m/s
  wheelWork: number[];      // sliding power in the contact patch, W (wear and heat)
  turnRadius: number;       // m, from the steering (Ackermann geometry); Infinity straight
  rollDeg: number;          // body roll (+ = leaning to the right, i.e. a left-hand corner)
  pitchDeg: number;         // body pitch (+ = nose down)
  downforce: number;        // N
  rideMm: number;           // dynamic ride height
  bottoming: boolean;
}

const G = PHYSICS.gravity;
const RHO = PHYSICS.airDensity;
const SUBSTEPS = PHYSICS.substeps;
const proj: TrackProjection = { i: 0, f: 0, s: 0, d: 0, y: 0 };

export function createCarState(track: BuiltTrack, sOffset: number, lateral = 0): CarState {
  const L = track.length;
  const s = ((sOffset % L) + L) % L;
  const i = Math.floor(s / track.spacing) % track.n;
  const yaw = Math.atan2(track.tx[i], track.tz[i]);
  return {
    x: track.px[i] + track.nx[i] * lateral, y: track.py[i], z: track.pz[i] + track.nz[i] * lateral, yaw,
    u: 0, v: 0, r: 0, ax: 0, ay: 0, steerAngle: 0, throttle: 0, brake: 0,
    gear: 1, rpm: 4000, shiftTimer: 0, shiftEvent: 0,
    battery: 1, hybridActive: false, energyMode: 1, overtakeOn: false, deployKw: 0, harvestKw: 0, wingOpen: false, aeroT: 0, wingAvailable: false,
    spin: 0, lockF: 0, lockR: 0, slipF: 0, slipR: 0, tcActive: false, absActive: false,
    surface: [0, 0, 0, 0], offTrack: false, trackIdx: i, s, d: lateral,
    wheelRotF: 0, wheelRotR: 0, gravelTimer: 0, beached: false, reverseTimer: 0,
    lastFyR: 0, lastFyF: 0, hit: 0, hitEvent: 0, bump: 0, time: 0, odometer: 0,
    wheelLoad: [0, 0, 0, 0], wheelSlip: [0, 0, 0, 0], wheelRatio: [0, 0, 0, 0], wheelFy: [0, 0, 0, 0], downforce: 0, rideMm: 0, bottoming: false,
    wheelFx: [0, 0, 0, 0], wheelCap: [0, 0, 0, 0], wheelCapLong: [0, 0, 0, 0], wheelSteer: [0, 0, 0, 0], wheelMove: [0, 0, 0, 0], wheelSpeed: [0, 0, 0, 0], wheelWork: [0, 0, 0, 0],
    wheelCommand: [0, 0, 0, 0], wheelOmega: [0, 0, 0, 0], brakeBiasFront: 0, engBrakeN: 0, engBrakeK: 0, rearLatKeep: 1, pedalK: 0, deployK: 0, v2Ready: false, v2Abs: [1, 1, 1, 1], v2Tc: 1,
    turnRadius: Infinity, rollDeg: 0, pitchDeg: 0,
  };
}

/** Put the car back on the centre of the track at its current position (R key / beached). */
export function resetToTrack(car: CarState, track: BuiltTrack) {
  const fresh = createCarState(track, car.s);
  const keep = { battery: car.battery, energyMode: car.energyMode, shiftEvent: car.shiftEvent, hitEvent: car.hitEvent, time: car.time, odometer: car.odometer };
  Object.assign(car, fresh, keep);
}


export function rpmForSpeed(spec: CarSpec, speed: number, gear: number) {
  if (gear < 1) return Math.abs(speed) / spec.wheelRadius * 4.5 * 60 / (2 * Math.PI);
  return (Math.abs(speed) / spec.wheelRadius) * spec.gearRatios[gear - 1] * spec.finalDrive * 60 / (2 * Math.PI);
}

const CAP_LAT = [0, 0, 0, 0], CAP_LONG = [0, 0, 0, 0], WORK = [0, 0, 0, 0];

/**
 * Ackermann: road-wheel angles of the inner and outer front wheel. The driver's steering sets the turn radius R (at
 * the car's centre line) so that the outer wheel points at a turning centre on the rear axle line:
 *   tan δ_out = L / (R + t/2),   100 %: tan δ_in = L / (R − t/2)
 * `ack` blends the inner wheel between parallel steering (0: δ_in = δ_out) and that (1). So more Ackermann turns the
 * inner wheel further for the same steering (sharper turn-in in slow corners, more front scrub); at speed the angles
 * are small and the difference fades. Negative values reverse the inner/outer split (anti-Ackermann).
 * The outer wheel never turns more than `maxLockDeg`.
 * Returns |angles| (rad) and R (m).
 */
export function ackermannAngles(spec: Pick<CarSpec, 'wheelbase' | 'trackFront' | 'ackermann' | 'maxLockDeg'>, delta: number) {
  const L = spec.wheelbase, t = spec.trackFront;
  const lock = ((spec.maxLockDeg ?? 90) * Math.PI) / 180;
  const outer = Math.min(Math.abs(delta), lock);
  if (outer < 1e-5) return { inner: 0, outer: 0, radius: Infinity };
  const R = L / Math.tan(outer) - t / 2;
  const in100 = Math.atan(L / Math.max(0.2, R - t / 2));
  const inner = Math.max(0, outer + (spec.ackermann ?? 0) * (in100 - outer));
  return { inner, outer, radius: R };
}
const WX = [0, 0, 0, 0], WY = [0, 0, 0, 0], FZ = [0, 0, 0, 0], GRIP = [1, 1, 1, 1];

/**
 * Forces → body velocities for one 1/60 s tick. Does not move the car (Rapier does, see world.ts). Without a world
 * (unit tests) call stepCar instead.
 */
/** (scratch, reused every call: the physics step allocates nothing — no garbage, no collector pauses) */
const DRIVE_DEMAND = [0, 0, 0, 0], BRAKE_DEMAND = [0, 0, 0, 0];
/** the last gear change each car's engine braking has seen (a downshift restarts the build-up) */
const shiftSeen = new WeakMap<CarState, number>();
const lastShiftSeen = (c: CarState) => shiftSeen.get(c) ?? c.shiftEvent;
const rememberShift = (c: CarState) => { shiftSeen.set(c, c.shiftEvent); };
const usefulCamber = (c: number) => Math.min(3.5, Math.max(0, -c)) - 1;

/** v57 body attitude limits (deg) */
export const PITCH_MAX = 1.2, ROLL_MAX = 2;
const AXSIGN = 1;   // (checked: this sign keeps a spinning car within its tyre forces, ≤ 2.3 g; −1 gave ±7 g swings)
export function driveCar(
  car: CarState, input: CarInput, dt: number, track: BuiltTrack,
  spec: CarSpec, assists: Assists, mods: CarModifiers = DEFAULT_MODS,
) {
  car.time += dt;
  const m = spec.mass + mods.extraMass;
  const L = spec.wheelbase;
  const b = spec.frontWeight * L;   // CG → rear axle
  const a = L - b;                  // CG → front axle
  const R = spec.wheelRadius;
  const h = spec.cgHeight;
  WX[0] = WX[1] = a; WX[2] = WX[3] = -b;
  WY[0] = spec.trackFront / 2; WY[1] = -spec.trackFront / 2; WY[2] = spec.trackRear / 2; WY[3] = -spec.trackRear / 2;

  /* ---------------- gearbox & reverse ---------------- */
  const speed = Math.abs(car.u);
  let throttle = input.throttle, brake = input.brake;
  // Longitudinal speed alone can be almost zero in a high-speed sideways slide.
  const stopped = Math.hypot(car.u, car.v) < 0.6 && Math.abs(car.r) * L < 0.6;
  if (car.gear === -1) {
    // in reverse the pedals swap: brake key drives backwards, throttle key brakes
    if (stopped && car.u > -0.3 && input.throttle > 0.3) { car.gear = 1; car.shiftEvent++; }
    else { const t = throttle; throttle = brake; brake = t; }
  } else if (stopped && input.brake > 0.5 && input.throttle < 0.05) {
    car.reverseTimer += dt;
    if (car.reverseTimer > 0.45) { car.gear = -1; car.reverseTimer = 0; car.shiftEvent++; }
  } else car.reverseTimer = 0;

  if (car.shiftTimer > 0) car.shiftTimer -= dt;
  // v59: race control's gear cap — no shift above it (manual or automatic); a car above it changes down as soon as
  // the lower gear's revs allow (until then the power is cut, below)
  const gCap = mods.maxGear ?? 8;
  if (car.gear > gCap && car.shiftTimer <= 0 && rpmForSpeed(spec, speed, car.gear - 1) < spec.maxRpm + 300) { car.gear--; car.shiftTimer = spec.shiftTime * 0.6; car.shiftEvent++; }
  if (car.gear >= 1) {
    const g = car.gear;
    if (!assists.autoGear) {
      if (input.shiftUp && g < Math.min(8, gCap)) { car.gear++; car.shiftTimer = spec.shiftTime; car.shiftEvent++; }
      if (input.shiftDown && g > 1 && rpmForSpeed(spec, speed, g - 1) < spec.maxRpm + 300) { car.gear--; car.shiftTimer = spec.shiftTime; car.shiftEvent++; }
    } else if (car.shiftTimer <= 0 && !(Math.hypot(car.u, car.v) > 8 && Math.abs(Math.atan2(car.v, Math.abs(car.u))) > 0.3)) {
      // (v57: no automatic shifts while the car slides more than ~17° or spins — the wheel speed then is not the car's
      // speed and the box hunted 8-3-2-4-5-1; afterwards the gear for the real speed is found within a few shifts)
      const rpmLower = g > 1 ? rpmForSpeed(spec, speed, g - 1) : Infinity;
      if (car.rpm > spec.upshiftRpm && g < Math.min(8, gCap) && car.spin < 0.3 && throttle > 0.2) { car.gear++; car.shiftTimer = spec.shiftTime; car.shiftEvent++; }
      else if (g > 1 && rpmLower < spec.upshiftRpm - 900 && (car.rpm < spec.downshiftRpm || (brake > 0.25 && rpmLower < spec.upshiftRpm - 1400))) {
        car.gear--; car.shiftTimer = spec.shiftTime * 0.6; car.shiftEvent++;
      } else if (g > 1 && throttle > 0.8 && car.spin < 0.1 && rpmLower < spec.upshiftRpm - 400 &&
        torqueAt(spec, rpmLower) * spec.gearRatios[g - 2] > torqueAt(spec, car.rpm) * spec.gearRatios[g - 1] * 1.04) {
        // kick-down: full throttle and the lower gear pulls harder (a climb, a long sweeper)
        car.gear--; car.shiftTimer = spec.shiftTime; car.shiftEvent++;
      }
    }
  }

  /* ---------------- active aero (straight mode in the marked zones) ---------------- */
  const inZone = inWingZone(track, car.s);
  car.wingAvailable = inZone && mods.wingAllowed && car.gear >= 1;
  if (input.wingBoost) {
    if (car.wingOpen) { car.wingOpen = false; logAeroClose(track, car, input.wingSource ?? 'manual'); }
    else if (car.wingAvailable && speed > 20 && input.brake <= 0.1) car.wingOpen = true;
  }
  // 2026 rules: once open in a zone it stays open until the zone's end line, the brakes (> 10 %), the driver's
  // switch, or a crash / spin. Lifting the throttle, steering on the straight, energy or OVERTAKE don't close it.
  const spun = speed > 5 && Math.abs(Math.atan2(car.v, Math.abs(car.u))) > 0.35;
  if (car.wingOpen && (!inZone || input.brake > 0.1 || spun)) {
    car.wingOpen = false;
    logAeroClose(track, car, !inZone ? 'zone end' : input.brake > 0.1 ? 'brake' : 'spin');
  }
  // the flaps travel (0.25 s standard, 0.4 s Macarena); drag and downforce follow the actual flap angle
  car.aeroT = Math.min(1, Math.max(0, car.aeroT + ((car.wingOpen ? 1 : -1) * dt) / Math.max(0.05, spec.aeroTime)));
  const aeroOpen = aeroAngleShare(spec.aeroFlip, car.aeroT);

  /* ---------------- surfaces under each wheel ---------------- */
  const hT = Math.atan2(track.tx[car.trackIdx], track.tz[car.trackIdx]);
  const rel = car.yaw - hT;
  const sr = Math.sin(rel), cr = Math.cos(rel);
  let roll = 0, sDrag = 0, bump = 0, offCount = 0, gravelRear = 0, lift = 0;
  const wheelSurfaces = !!(track.data.roadUpgrade || track.data.landmarksModel);
  const sy = wheelSurfaces ? Math.sin(car.yaw) : 0, cy = wheelSurfaces ? Math.cos(car.yaw) : 0;
  for (let w = 0; w < 4; w++) {
    let dw = car.d + WX[w] * sr + WY[w] * cr;
    let sample = car.trackIdx;
    if (wheelSurfaces) {
      const along = car.s + WX[w] * cr - WY[w] * sr;
      sample = ((Math.floor(along / track.spacing) % track.n) + track.n) % track.n;
      const wx = car.x + WX[w] * sy + WY[w] * cy;
      const wz = car.z + WX[w] * cy - WY[w] * sy;
      dw = (wx - track.px[sample]) * track.nx[sample] + (wz - track.pz[sample]) * track.nz[sample];
    }
    const sid = surfaceAt(track, sample, dw);
    car.surface[w] = sid;
    const name = SURFACE_IDS[sid];
    const sf = SURFACES[name];
    GRIP[w] = name === 'line' ? sf.grip + (LINE_WET_GRIP - sf.grip) * mods.wet : sf.grip;
    roll += sf.rollDrag * 0.25;
    sDrag += sf.speedDrag * 0.25;
    bump = Math.max(bump, sf.bump);
    lift = Math.max(lift, sf.lift * spec.kerbRideMm);
    if (Math.abs(dw) > track.hw[sample] + 0.2) offCount++;
    if (w >= 2 && (name === 'gravel' || name === 'sand')) gravelRear++;
  }
  car.offTrack = offCount === 4;
  car.bump = bump * Math.min(1, speed / 15) * Math.sin(car.time * 70) + mods.flatSpot * 0.008 * Math.min(1, speed / 10) * Math.sin(car.wheelRotF);
  if (gravelRear === 2 && speed < 3) car.gravelTimer += dt; else car.gravelTimer = Math.max(0, car.gravelTimer - dt * 2);
  car.beached = car.gravelTimer > 2.5;

  /* ---------------- aero ---------------- */
  const q = 0.5 * RHO * car.u * car.u;
  const aero = aeroDownforce(spec, car.u, aeroOpen, mods.downforce, lift * Math.min(1, speed / 10));
  const down = aero.df;
  car.downforce = down; car.rideMm = aero.ride; car.bottoming = aero.bottoming;
  const drag = q * spec.cdA * mods.drag * (1 - (1 - spec.straightDrag) * aeroOpen) * (1 - 0.3 * mods.slipstream);

  /* ---------------- vertical loads per wheel (weight transfer from the last tick's accelerations) ---------------- */
  const ti = car.trackIdx;
  const vert = Math.max(0.25, Math.min(1.8, 1 - (car.u * car.u * track.vcurv[ti]) / G)) * Math.cos(track.bank[ti]);
  const W = m * G * vert;
  const bal = spec.aeroBalance;
  const dLong = ((m * car.ax * h) / L) * LEVEL.longTransfer;   // + = rear heavier (accelerating)
  const latF = (m * car.ay * h * spec.rollShareFront) / spec.trackFront;     // + ay (left) → right wheels heavier
  const latR = (m * car.ay * h * (1 - spec.rollShareFront)) / spec.trackRear;
  const dnF = down * bal * (mods.downF ?? 1), dnR = down * (1 - bal) * (mods.downR ?? 1);
  FZ[0] = W * spec.frontWeight / 2 + dnF / 2 - dLong / 2 - latF;
  FZ[1] = W * spec.frontWeight / 2 + dnF / 2 - dLong / 2 + latF;
  FZ[2] = W * (1 - spec.frontWeight) / 2 + dnR / 2 + dLong / 2 - latR;
  FZ[3] = W * (1 - spec.frontWeight) / 2 + dnR / 2 + dLong / 2 + latR;
  for (let w = 0; w < 4; w++) { FZ[w] = Math.max(60, FZ[w]); car.wheelLoad[w] = FZ[w]; }

  // friction capacity per wheel (track grip × tyre condition × surface × camber)
  // camber: more negative = more cornering grip, less traction / braking (relative to the default setup)
  // camber per wheel: body roll tilts the outer wheel towards positive camber and the inner one further negative, so
  // a car with more static negative camber keeps its loaded outer tyre flatter on the road in corners (more lateral grip)
  // and stands on the tyre's edge in a straight line (a little less traction / braking)
  const base = mods.grip * (track.data.surfaceGrip ?? 1) * (aero.bottoming ? 1 - spec.bottomGripLoss : 1);
  const capLat = CAP_LAT, capLong = CAP_LONG;
  const rollCam = car.rollDeg * (spec.camberRollGain ?? 0);
  for (let w = 0; w < 4; w++) {
    const rear = w >= 2, side = w % 2 === 0 ? 1 : -1;   // +1 left wheel
    const stat = rear ? spec.camberRearDeg : spec.camberFrontDeg, stat0 = rear ? CAR_PARAMS.camberRearDeg : CAR_PARAMS.camberFrontDeg;
    // left-hand corner: the body leans right (rollDeg > 0), the right (outer, side −1) wheel's camber goes towards
    // positive, the left (inner) one further negative; eff0 = the same with the default static camber
    const eff = stat - side * rollCam, eff0 = stat0 - side * rollCam;
    // physics level: the share of the tyre-condition loss (temperature, wear, flat spot) the car feels
    const gW = mods.gripW ? (LEVEL.tyreCond === 1 ? mods.gripW[w] : 1 - (1 - mods.gripW[w]) * LEVEL.tyreCond) : 1;
    const kW = base * GRIP[w] * (rear ? spec.rearGrip : 1) * gW * (mods.damageGripW ? mods.damageGripW[w] : 1);
    capLat[w] = muAt(spec.tyreMu * (1 + spec.camberLatGain * (usefulCamber(eff) - usefulCamber(eff0))), spec, FZ[w]) * FZ[w] * kW;
    capLong[w] = muAt(spec.tyreMuLong * (1 - spec.camberLongLoss * ((-stat - 1) - (-stat0 - 1))), spec, FZ[w]) * FZ[w] * kW;
    car.wheelCap[w] = capLat[w];
  }

  /* ---------------- power unit ---------------- */
  const gear = car.gear;
  const ratio = gear >= 1 ? spec.gearRatios[gear - 1] * spec.finalDrive : 4.5 * 3;
  let rpm = (speed / R) * ratio * 60 / (2 * Math.PI);
  if (gear === 1 || gear === -1) rpm = Math.max(rpm, spec.idleRpm + throttle * 4500); // launch clutch slip
  rpm = Math.max(rpm, spec.idleRpm);
  const rpmRoad = rpm;
  if (car.spin > 0.05) rpm = rpm + (spec.maxRpm + 200 - rpm) * Math.min(1, car.spin * 1.4);
  // progressive pedal map: the first part of the travel is gentle (keyboard / touch feathering)
  let pedal = Math.pow(throttle, spec.throttleGamma);
  // physics level: the torque follows a sudden pedal over driveRamp seconds (lifting is immediate)
  if (LEVEL.driveRamp > 0) { car.pedalK = pedal > car.pedalK ? Math.min(pedal, car.pedalK + dt / LEVEL.driveRamp) : pedal; pedal = car.pedalK; }
  else car.pedalK = pedal;
  let torque = torqueAt(spec, rpm) * pedal * mods.power * (mods.damagePower ?? 1);
  if (rpm >= spec.maxRpm) torque *= 0.15;     // limiter
  // (v59: above race control's gear cap: no drive until it is down; in the top allowed gear a hard limiter)
  if (gear > (mods.maxGear ?? 8) || (mods.maxGear !== undefined && gear === mods.maxGear && rpm >= spec.maxRpm - 150)) torque = 0;
  if (car.shiftTimer > 0) torque *= 0.15;     // seamless shift: short torque cut
  if (car.beached) torque = 0;
  let drive = (torque * ratio * spec.driveEfficiency) / R;
  // MGU-K: deploys on full throttle with the selected energy mode (LOW / MID / QUALY, fading out as the charge runs
  // low); OVERTAKE (E) uses the strongest mode on top of it until the battery is empty, never under braking. Above
  // 290 km/h the power derates (2026 rules); the "Quvib o'tish rejimi" (within 1 s at the detection point) keeps
  // OVERTAKE stronger to 310 km/h plus a little extra. All of it comes from the battery.
  car.hybridActive = false;
  car.deployKw = 0; car.harvestKw = 0;
  const overtake = input.hybrid && car.battery > 0 && brake < 0.1;
  car.overtakeOn = overtake;
  if (gear >= 1 && throttle > 0.85 && car.battery > 0 && !car.beached && speed > 0.5) {
    const [lo, hi] = spec.deployTaper;
    const charge = Math.max(0, Math.min(1, (car.battery - lo) / Math.max(1e-3, hi - lo)));
    const modes = spec.energy.modes;
    const share = overtake ? modes[3].share : car.energyMode === ERS_OFF ? 0 : modes[car.energyMode]?.share * charge || 0;
    const ot = overtake && mods.overtake;
    const taper = ot ? hybridTaper(spec, speed, spec.overtakeTaperFrom, spec.overtakeTaperTo) : hybridTaper(spec, speed);
    let pElec = spec.hybridPower * share * taper + (ot ? spec.overtakePower : 0);
    pElec = Math.min(pElec * pedal * mods.power * (mods.damagePower ?? 1), spec.hybridForceMax * Math.max(speed, 1));
    if (rpmRoad >= spec.maxRpm) pElec *= 0.15;   // on the rev limiter (by road speed) the motor clips too
    if (gear > (mods.maxGear ?? 8) || (mods.maxGear !== undefined && gear === mods.maxGear && rpmRoad >= spec.maxRpm - 150)) pElec = 0;
    // physics level: the MGU-K builds up over deployRamp seconds instead of one step at the 85 % pedal point
    if (LEVEL.deployRamp > 0) { car.deployK = Math.min(1, car.deployK + dt / LEVEL.deployRamp); pElec *= car.deployK; }
    pElec = Math.min(pElec, (car.battery * spec.batteryMJ * 1e6) / dt);
    drive += pElec / Math.max(speed, 1);
    car.battery = Math.max(0, car.battery - (pElec * dt) / (spec.batteryMJ * 1e6));
    car.deployKw = pElec / 1000;
    car.hybridActive = overtake && pElec > 0;
  } else car.deployK = 0;
  if (gear === -1) drive = -Math.min(drive, 3200) * (speed < 9 ? 1 : 0);
  let engBrake = 0;
  if (throttle < 0.05 && gear >= 1 && speed > 1) {
    // physics level: scale, and a build-up after a lift / downshift (rev-matched: no torque step on the rear)
    const ramp = LEVEL.engBrakeRamp;
    if (ramp > 0) {
      if (car.shiftEvent !== lastShiftSeen(car) && car.engBrakeK > 0.35) car.engBrakeK = 0.35;
      car.engBrakeK = Math.min(1, car.engBrakeK + dt / ramp);
    } else car.engBrakeK = 1;
    engBrake = (250 + 0.05 * rpm) * Math.sqrt(ratio / 4.4) * LEVEL.engBrake * car.engBrakeK;
    drive -= Math.sign(car.u) * engBrake;
  } else car.engBrakeK = 0;
  rememberShift(car);
  car.rpm += (Math.min(rpm, spec.maxRpm + 250) - car.rpm) * Math.min(1, dt * 25);

  /* ---------------- longitudinal force demand per wheel ---------------- */
  const dir = car.u >= 0 ? 1 : -1;
  const fade = Math.min(1, 0.35 + speed / 6) * spec.lowSpeedBrake + (1 - spec.lowSpeedBrake);
  const brakeTotal = brake * spec.maxBrakeForce * spec.brakePressure * fade;
  const dem = DRIVE_DEMAND, brakes = BRAKE_DEMAND;
  dem[0] = dem[1] = dem[2] = dem[3] = 0;
  brakes[0] = brakes[1] = brakeTotal * spec.brakeBias / 2;
  brakes[2] = brakes[3] = brakeTotal * (1 - spec.brakeBias) / 2;
  // physics level: brake-by-wire — the rear calipers give way to the engine braking, so the rear axle's TOTAL
  // braking stays at the balance's rear share (no extra rear braking on a lift or a downshift while braking)
  if (LEVEL.brakeByWire && engBrake > 0 && brakeTotal > 0) {
    const cut = Math.min(engBrake / 2, brakes[2]);
    brakes[2] -= cut; brakes[3] -= cut;
  }
  // lateral usage of the last tick (friction circle) for the assists
  const latUseR = Math.min(0.98, Math.abs(car.lastFyR) / Math.max(capLat[2] + capLat[3], 1));
  car.absActive = false;
  // physics level: ABS sees the rear's engine braking too, and keeps a cornering reserve on the rear as soon as the
  // wheel is turned (decided from the steering, so a tyre that has no lateral force left is not taken as "straight")
  const steerUse = Math.min(1, Math.abs(input.steer) * 2.5);
  const ebWheel = LEVEL.engBrakeAbs ? engBrake / 2 : 0;
  let ebClip = 1;
  if (assists.braking && (brake > 0.02 || ebWheel > 0)) {
    for (let w = 0; w < 4; w++) {
      // Outside and inside tyres can have very different lateral headroom during trail braking.
      let latUse = Math.min(0.98, Math.abs(car.wheelFy[w]) / Math.max(1, capLat[w]));
      if (w >= 2 && LEVEL.absRearReserve > 0) latUse = Math.max(latUse, LEVEL.absRearReserve * steerUse);
      const avail = capLong[w] * spec.brakeGrip * 0.97 * Math.sqrt(Math.max(0.05, 1 - (latUse * spec.comboShape) ** 2));
      if (w >= 2 && ebWheel > 0) {
        if (ebWheel > avail) ebClip = Math.min(ebClip, avail / ebWheel);
        const left = Math.max(0, avail - ebWheel);
        if (brakes[w] > left) { brakes[w] = left; if (brake > 0.02) car.absActive = true; }
      } else if (brakes[w] > avail) { brakes[w] = avail; car.absActive = true; }
    }
  }
  if (ebClip < 1) { drive += Math.sign(car.u) * engBrake * (1 - ebClip); engBrake *= ebClip; }
  car.engBrakeN = engBrake;
  const requestedFront = brakes[0] + brakes[1];
  const requestedTotal = requestedFront + brakes[2] + brakes[3];
  car.brakeBiasFront = requestedTotal > 0 ? requestedFront / requestedTotal : spec.brakeBias;
  // differential: torque splits equally; when the lighter wheel reaches its grip the locking part of the excess
  // goes across to the loaded wheel (the rest spins the light wheel). The lock also resists yaw (see Mz below).
  // a little more traction at low speed (corner exits in 1st–3rd gear)
  const driveGrip = spec.driveGrip * (1 + spec.lowSpeedTraction * Math.max(0, 1 - speed / spec.lowSpeedTractionTo));
  const onThrottle = throttle > 0.1 && drive > 0;
  const lock = onThrottle ? spec.diffOn : spec.diffOff;
  car.tcActive = false;
  if (drive !== 0) {
    let D = drive;
    // TC keeps a lateral reserve so the rear never gives all its grip to traction
    const tc = assists.traction === true ? 2 : Number(assists.traction) || 0;
    let lu = tc ? Math.max(latUseR, tc >= 2 ? spec.tcLatReserve : spec.tcLatReserveMedium) : latUseR;
    // physics level: keep the lateral grip the rear needs for this corner (+10 %, at most `keep` of it) — the
    // need from the car's own motion (rear axle's share of m·u·r), not from the tyre's force, which drops as it
    // saturates (friction circle: longitudinal ≤ √(1 − keep²)); Medium TC keeps 90 % of it; TC off: noTcRearKeep
    const keepK = tc ? LEVEL.tcRearKeep * (tc >= 2 ? 1 : 0.9) : LEVEL.noTcRearKeep;
    const needR = Math.abs(m * car.u * car.r * (a / L)) / Math.max(1, capLat[2] + capLat[3]);
    const lvlKeep = keepK > 0 && D > 0 ? Math.min(keepK, needR * 1.1 + 0.05) : 0;
    if (lvlKeep > lu) lu = lvlKeep;
    const cL = capLong[2] * driveGrip * Math.sqrt(Math.max(0.05, 1 - lu ** 2)), cR = capLong[3] * driveGrip * Math.sqrt(Math.max(0.05, 1 - lu ** 2));
    const weak = Math.min(cL, cR), strong = Math.max(cL, cR);
    const avail = 2 * weak + lock * (strong - weak);
    // (Medium TC lets the rear slip a little past the limit — not with the physics level's rear reserve)
    const tcCap = tc >= 2 ? 0.98 : lvlKeep > 0 ? 1.0 : 1.06;
    if (tc && D > 0 && D > avail * tcCap) { D = avail * tcCap; car.tcActive = throttle > 0.1; }
    else if (!tc && lvlKeep > 0 && D > avail) D = avail;
    let dL = D / 2, dR = D / 2;
    const excess = Math.abs(D / 2) - weak;
    if (excess > 0) {
      const move = Math.min(excess * lock, strong - weak) * Math.sign(D);
      if (cL < cR) { dL -= move; dR += move; } else { dR -= move; dL += move; }
    }
    dem[2] += dL; dem[3] += dR;
  }

  // "Spin yordamchisi": when the rear slides past its peak the throttle is cut (and yaw damped below)
  const betaR0 = Math.atan2(car.v - b * car.r, Math.max(Math.abs(car.u), 1));
  const spinAid = !!assists.spinAssist && speed > 6 && Math.abs(betaR0) > peakSlip(spec) * 1.3;
  if (spinAid && drive > 0) { dem[2] *= 0.3; dem[3] *= 0.3; }

  /* ---------------- steering (speed-sensitive, smoothed, self-centring) ---------------- */
  const maxSteer = maxSteerAt(spec, speed);
  let target = input.steer * maxSteer;
  const pk = peakSlip(spec), pkR = peakSlipRear(spec);
  if (assists.steering && car.u > 8) {
    // keep the front tyres near their peak slip angle; shifts towards counter-steer when the rear slides
    const betaF = Math.atan2(car.v + a * car.r, car.u);
    target = Math.max(betaF - pk * 1.05, Math.min(betaF + pk * 1.05, target));
    if (Math.abs(input.steer) < 0.05) {
      const betaR = Math.atan2(car.v - b * car.r, car.u);
      if (Math.abs(betaR) > pk) target += betaR * 0.5; // gentle auto-catch
    }
  }
  if (Math.abs(input.steer) < 0.05 && !assists.steering) target = car.steerAngle * (1 - spec.selfCentre);
  const maxD = spec.steerRate * dt;
  const delta = car.steerAngle + Math.max(-maxD, Math.min(maxD, target - car.steerAngle));
  car.steerAngle = delta;
  // damage: a bent steering arm / suspension turns the wheels a little even with the wheel straight (the car pulls)
  const deltaW = delta + (mods.steerBias ?? 0);
  // each front wheel its own angle (Ackermann), then the static toe
  const toeF = (spec.toeFrontDeg * Math.PI) / 180, toeR = (spec.toeRearDeg * Math.PI) / 180;
  const ack = ackermannAngles(spec, deltaW);
  const sgn = deltaW >= 0 ? 1 : -1;
  // turning left (δ > 0) the left wheel is the inner one
  const dL = sgn * (deltaW >= 0 ? ack.inner : ack.outer), dR = sgn * (deltaW >= 0 ? ack.outer : ack.inner);
  const command = car.wheelCommand;
  command[0] = dL; command[1] = dR;
  command[2] = command[3] = 0;
  const steerW = car.wheelSteer;
  steerW[0] = dL + toeF; steerW[1] = dR - toeF; steerW[2] = -toeR; steerW[3] = toeR;
  car.turnRadius = ack.radius;

  /* ---------------- resistances, slope, banking ---------------- */
  const resist = m * G * roll + m * sDrag * speed + drag;
  const slopeF = -m * G * track.grade[ti] * Math.cos(rel);
  const bankN = -m * G * Math.sin(track.bank[ti]);
  const bankFx = bankN * Math.sin(rel), bankFy = bankN * Math.cos(rel);

  /* ---------------- integrate the tyre forces (sub-steps) ---------------- */
  const h2 = dt / SUBSTEPS;
  const u0 = car.u;
  const pr = peakRatio(spec);
  let FyRlast = 0, FyFlast = 0, sumFy = 0, spin = 0, lockFront = 0, lockRear = 0;
  const A = car.wheelSlip;          // slip angle per wheel: the lagged state (relaxation length)
  const relax = spec.relaxLength ?? 0;
  WORK[0] = WORK[1] = WORK[2] = WORK[3] = 0;
  let rearKeep = 1;
  if (LEVEL.model === 2) {
    /* ---------------- Fizika v2: wheel speeds + Magic Formula combined slip (src/physics/v2) ---------------- */
    const RF = spec.wheelRadiusF ?? R, RR = spec.wheelRadiusR ?? R;
    const om = car.wheelOmega;
    if (!car.v2Ready) {
      // first v2 tick (spawn, level switch): each wheel rolls with its own contact patch
      for (let w = 0; w < 4; w++) {
        const vx = car.u - car.r * WY[w], vy = car.v + car.r * WX[w];
        om[w] = (vx * Math.cos(steerW[w]) + vy * Math.sin(steerW[w])) / (w < 2 ? RF : RR);
      }
      car.v2Abs[0] = car.v2Abs[1] = car.v2Abs[2] = car.v2Abs[3] = 1; car.v2Tc = 1; car.v2Ready = true;
    }
    const sub = V2.substeps, hh = dt / sub;
    const tcLvl = assists.traction === true ? 2 : Number(assists.traction) || 0;
    // rear axle input torque (engine + MGU-K + engine braking, through the gearbox), spin assist cuts it
    const Tin0 = drive * RR * (spinAid && drive > 0 ? 0.3 : 1);
    // brakes: front hydraulic, rear brake-by-wire (the calipers give way to the engine braking)
    const TbF = brakeTotal * spec.brakeBias / 2 * RF;
    let TbR = brakeTotal * (1 - spec.brakeBias) / 2;
    if (LEVEL.brakeByWire && engBrake > 0) TbR = Math.max(0, TbR - engBrake / 2);
    TbR *= RR;
    // rotating inertia: wheel (+ the engine's, felt through the gearbox, on the driven wheels)
    const engI = gear !== 0 && car.shiftTimer <= 0 ? V2.engineInertia * ratio * ratio / 2 : 0;
    const lockD = onThrottle ? spec.diffOn : spec.diffOff;
    let absAny = false, tcAny = false, gykMinR = 1;
    // peak slip ratio / angle per wheel: the loads are fixed for this tick
    for (let w = 0; w < 4; w++) { KM[w] = kappaMax(FZ[w]); AM[w] = alphaMax(FZ[w], w >= 2); CS[w] = Math.cos(steerW[w]); SN[w] = Math.sin(steerW[w]); }
    for (let k = 0; k < sub; k++) {
      const u = car.u, v = car.v, rr = car.r;
      let Fx = 0, Fy = 0, Mz = 0;
      FyRlast = 0; FyFlast = 0;
      // traction control on the slip ratio of the driven wheels (cuts / restores the input torque)
      let Tin = Tin0;
      if (tcLvl && Tin > 0) Tin *= car.v2Tc;
      // limited-slip diff: equal split + a locking torque from the faster to the slower wheel, up to preload + lock·|T|
      const IR = V2.wheelInertiaR + engI;
      const cap = V2.diffPreload + lockD * Math.abs(Tin);
      const dT = Math.max(-cap, Math.min(cap, (0.5 * IR / hh) * (om[3] - om[2]) * 0.5));
      for (let w = 0; w < 4; w++) {
        const rear = w >= 2, Rw = rear ? RR : RF;
        const vx = u - rr * WY[w], vy = v + rr * WX[w];
        const d = steerW[w], cd = CS[w], sd = SN[w];
        const vl = vx * cd + vy * sd, vt = -vx * sd + vy * cd;
        const alphaKin = Math.atan2(vt, Math.max(Math.abs(vl), 0.5));
        const kRel = relax > 0 ? Math.min(1, (Math.max(Math.abs(vl), 1) * hh) / relax) : 1;
        A[w] += (alphaKin - A[w]) * kRel;
        const alpha = A[w];
        const Fz = FZ[w];
        const muY = capLat[w] / Fz, muL = capLong[w] / Fz;
        const vden = Math.max(Math.abs(vl), 3);
        const k0 = (om[w] * Rw - vl) / vden;
        const braking = (vl < 0 ? -k0 : k0) < 0;
        const muX = muL * (braking ? V2.muXbrake : V2.muXdrive);
        // torques on this wheel
        const Td = rear ? (w === 2 ? Tin / 2 + dT : Tin / 2 - dT) : 0;
        const Tb = (rear ? TbR : TbF) * car.v2Abs[w];
        const I = rear ? IR : V2.wheelInertiaF;
        // implicit Euler for the wheel speed with Fx linearised around the current slip (stable at any speed)
        // (value and exact slope of fx(κ) in one evaluation — v52; was the full model twice, value + finite difference)
        const kPk = KM[w], amW = AM[w], an = alpha / amW;
        fxAndSlope(k0, kPk, an, Fz, muX, FXS);
        const F0 = FXS.fx;
        const slope = Math.max(0.05 * muX * Fz, FXS.slope);
        const dirW = om[w] !== 0 ? Math.sign(om[w]) : vl !== 0 ? Math.sign(vl) : dir;
        let o2 = (I / hh * om[w] + Td - dirW * Tb - Rw * F0 + Rw * slope * k0 + Rw * slope * vl / vden) / (I / hh + Rw * Rw * slope / vden);
        // brakes can stop the wheel, not turn it backwards
        if (Tb > 0 && Math.sign(o2) !== dirW && Math.abs(Td) < Tb) o2 = 0;
        om[w] = o2;
        const kap = Math.max(-3, Math.min(3, (o2 * Rw - vl) / vden));
        // slip ratio relative to the direction this tread moves (− = braking / locked, + = driving / spinning)
        const kd = vl < 0 ? -kap : kap;
        // ABS / TC on the combined slip: ABS holds the braking wheel at its peak; TC keeps the driven wheels inside
        // the combined peak (ρ ≤ target), so the slip ratio it allows shrinks as the tyre works sideways
        // (rear: as soon as the wheel is turned ABS also leaves room for cornering — decided from the steering, not
        // from the slip angle a saturated tyre cannot build yet)
        const anAbs = rear ? Math.max(Math.abs(an), V2.absRearSteer * Math.min(1, Math.abs(input.steer) * 2.5)) : an;
        if (assists.braking && brake > 0.02 && kd < -kPk * V2.absTarget * Math.sqrt(Math.max(0.04, 1 - anAbs * anAbs))) { car.v2Abs[w] *= 0.82; absAny = true; }
        else car.v2Abs[w] = Math.min(1, car.v2Abs[w] + hh * 12);
        const tgt = tcLvl >= 2 ? V2.tcTargetFull : V2.tcTargetMedium;
        const tcT = kPk * Math.sqrt(Math.max(0.0225, tgt * tgt - an * an));
        if (rear && tcLvl && kd > tcT) { car.v2Tc = Math.max(0.05, car.v2Tc * 0.88); tcAny = true; }
        // combined forces
        const muXk = muL * (kd < 0 ? V2.muXbrake : V2.muXdrive);
        simpleCombined(kap, alpha, Fz, muXk, muY, rear, TF);
        let fx = TF.fx;
        if (rear) gykMinR = Math.min(gykMinR, TF.latShare);
        let fy = -TF.fy;
        // past the peak a cold / worn / wet tyre lets go further
        const aa = Math.abs(alpha), pkW = amW;
        if (aa > pkW) fy *= 1 - spec.slideLoss * (1 - mods.slideCond * GRIP[w]) * LEVEL.tyreCond * Math.min(1, (aa - pkW) / pkW);
        if (!isFinite(fx) || !isFinite(fy)) { fx = 0; fy = 0; om[w] = vl / Rw; }
        // sliding power in the contact patch (wear, heat)
        WORK[w] += (Math.abs(fy * vt) + Math.abs(fx * (o2 * Rw - vl))) * V2.workScale * (1 + V2.workScaleWet * mods.wet) / sub;
        if (k === sub - 1) {
          car.wheelRatio[w] = Math.max(-1, Math.min(1, kd)); car.wheelFy[w] = fy; car.wheelFx[w] = fx; car.wheelCapLong[w] = muXk * Fz;
          car.wheelMove[w] = vx * vx + vy * vy > 0.09 ? Math.atan2(vy, vx) : d;
          car.wheelSpeed[w] = o2 * Rw;
          if (kd > kPk * 1.5 && rear) spin = Math.max(spin, Math.min(1, (kd - kPk) * 3));
          if (kd < -kPk * 1.5) { const l = Math.min(1, (-kd - kPk) * 2.5); if (rear) lockRear = Math.max(lockRear, l); else lockFront = Math.max(lockFront, l); }
        }
        const fxb = fx * cd - fy * sd, fyb = fx * sd + fy * cd;
        Fx += fxb; Fy += fyb;
        Mz += WX[w] * fyb - WY[w] * fxb;
        if (rear) FyRlast += fy; else FyFlast += fy;
      }
      if (tcLvl && !tcAny) car.v2Tc = Math.min(1, car.v2Tc + hh * 4);
      if (spinAid) Mz -= spec.spinAssistYaw * rr;
      const res = Math.abs(u) > 0.05 ? -Math.sign(u) * resist : 0;
      const moving = Math.abs(u) > 0.3 || Math.abs(drive) > 1;
      Fx += res + (moving ? slopeF + bankFx : 0);
      Fy += bankFy;
      sumFy = Fy;
      let nu = u + (Fx / m + v * rr) * hh;
      if (u !== 0 && Math.sign(nu) !== Math.sign(u) && !(Math.abs(drive) > 1 && Math.sign(drive) === Math.sign(nu))) nu = 0;
      if (Math.abs(u) < 0.05 && Math.abs(drive) < 1 && brake > 0) nu = 0;
      let nv = v + (Fy / m - u * rr) * hh;
      let nr = rr + (Mz / spec.yawInertia) * hh;
      const blend = Math.min(1, Math.max(0, (Math.hypot(nu, nv) - spec.relaxSpeed + 1) / 3));
      if (blend < 1) {
        const rKin = (nu * Math.tan(delta)) / L;
        const vKin = rKin * b;
        nr = rKin + (nr - rKin) * blend;
        nv = vKin + (nv - vKin) * blend;
        // the wheels follow the road at walking pace (the tyre model is ill-defined near 0)
        for (let w = 0; w < 4; w++) om[w] = om[w] * blend + (nu / (w < 2 ? RF : RR)) * (1 - blend);
        if (blend <= 0) for (let w = 0; w < 4; w++) A[w] = 0;
      }
      car.u = nu; car.v = nv; car.r = nr;
    }
    rearKeep = gykMinR;
    car.absActive = absAny;
    car.tcActive = tcAny && throttle > 0.1;
    // the engine turns with the driven wheels (wheelspin shows on the rev counter)
    if (gear >= 1) {
      const wr = Math.max(0, (om[2] + om[3]) / 2) * ratio * 60 / (2 * Math.PI);
      car.rpm += (Math.max(spec.idleRpm, Math.min(wr, spec.maxRpm + 250)) - car.rpm) * Math.min(1, dt * 25);
    }
  } else {
  for (let k = 0; k < SUBSTEPS; k++) {
    const u = car.u, v = car.v, rr = car.r;
    rearKeep = 1;
    let Fx = 0, Fy = 0, Mz = 0;
    FyRlast = 0; FyFlast = 0;
    for (let w = 0; w < 4; w++) {
      const vx = u - rr * WY[w], vy = v + rr * WX[w];
      const d = steerW[w], cd = Math.cos(d), sd = Math.sin(d);
      const vl = vx * cd + vy * sd, vt = -vx * sd + vy * cd;
      // slip angle: between where the wheel points and where its contact patch moves; the tyre needs to roll about
      // `relaxLength` before its force follows (first-order lag), so a steering change builds up the force naturally
      const alphaKin = Math.atan2(vt, Math.max(Math.abs(vl), 0.5));
      const kRel = relax > 0 ? Math.min(1, (Math.max(Math.abs(vl), 1) * h2) / relax) : 1;
      A[w] += (alphaKin - A[w]) * kRel;
      const alpha = A[w];
      // longitudinal: demand limited by the tyre; beyond it the wheel spins / locks
      // Brake torque opposes the motion of this contact patch, not the CG's forward velocity.
      // Fade continuously through zero so it cannot accelerate a stationary tread in either direction.
      const rollingDir = vl === 0 ? dir : Math.sign(vl);
      const service = brakes[w] * (vl / Math.max(0.5, Math.abs(vl)));
      let fx = dem[w] - service;
      const driving = fx * rollingDir > 0;
      const cx = capLong[w] * (driving ? driveGrip : spec.brakeGrip);
      let ratioW = cx > 0 ? (fx * rollingDir / cx) * pr : 0;
      let lockW = 0;
      if (Math.abs(fx) > cx) {
        const over = (Math.abs(fx) - cx) / Math.max(cx, 1);
        if (!driving) lockW = Math.min(1, over * 3);
        fx = Math.sign(fx) * cx * spec.slideMu;
        ratioW = driving ? Math.min(1, pr + over) : -Math.min(1, pr + over);
        if (driving) spin = Math.max(spin, Math.min(1, 0.35 + over)); // driving
        else if (w < 2) lockFront = Math.max(lockFront, Math.min(1, 0.4 + over)); else lockRear = Math.max(lockRear, Math.min(1, 0.4 + over));
      }
      // lateral (Magic Formula), reduced by the longitudinal use (friction circle)
      const use = Math.min(1, Math.abs(fx) / Math.max(cx, 1));
      const rearW = w >= 2;
      let latKeep = Math.sqrt(Math.max(0, 1 - (use * spec.comboShape) ** 2));
      // physics level: a braking (or engine-braking) rear tyre that still rolls keeps this much of its cornering grip
      if (rearW && !driving && lockW === 0 && latKeep < LEVEL.rearBrakeKeep) latKeep = LEVEL.rearBrakeKeep;
      if (rearW) rearKeep = Math.min(rearKeep, latKeep);
      let fy = -capLat[w] * (rearW ? magic(alpha, spec.tyreBR, spec.tyreCR, spec.tyreER) : magic(alpha, spec.tyreB, spec.tyreC, spec.tyreE)) * latKeep;
      // past the peak a cold / worn / wet tyre lets go further (wet: by surface wetness, painted lines, grass)
      const aa = Math.abs(alpha);
      const pkW = rearW ? pkR : pk;
      if (aa > pkW) fy *= 1 - spec.slideLoss * (1 - mods.slideCond * GRIP[w]) * LEVEL.tyreCond * Math.min(1, (aa - pkW) / pkW);
      // a locked wheel slides: its friction force points against the sliding velocity, which is almost all
      // longitudinal, so only a little of it is left sideways (a locked rear axle can't hold the car straight)
      if (lockW > 0) fy = fy * (1 - lockW) - lockW * capLat[w] * spec.slideMu * (vt / Math.max(0.5, Math.hypot(vl, vt)));
      // sliding power in the contact patch (wear, heat): lateral slip velocity × lateral force + longitudinal slip × Fx
      const vSlipLong = Math.abs(ratioW) * Math.max(Math.abs(vl), ratioW > 0 ? 6 : 0);
      WORK[w] += (Math.abs(fy * vt) + Math.abs(fx) * vSlipLong) / SUBSTEPS;
      if (k === SUBSTEPS - 1) {
        car.wheelRatio[w] = ratioW; car.wheelFy[w] = fy; car.wheelFx[w] = fx; car.wheelCapLong[w] = cx;
        car.wheelMove[w] = vx * vx + vy * vy > 0.09 ? Math.atan2(vy, vx) : d;
        // tread speed: rolling + the slip ratio (locked → 0, spinning → faster than the road)
        car.wheelSpeed[w] = ratioW > 0 ? vl + ratioW * (12 + 0.3 * Math.abs(vl)) * rollingDir : vl * (1 + Math.max(-1, ratioW));
        car.wheelOmega[w] = car.wheelSpeed[w] / ((rearW ? spec.wheelRadiusR : spec.wheelRadiusF) ?? R);
      }
      // wheel → body
      const fxb = fx * cd - fy * sd, fyb = fx * sd + fy * cd;
      Fx += fxb; Fy += fyb;
      Mz += WX[w] * fyb - WY[w] * fxb;
      if (w >= 2) FyRlast += fy; else FyFlast += fy;
    }
    // no artificial yaw damping: rotation is resisted only by the tyres (the optional spin assist excepted)
    if (spinAid) Mz -= spec.spinAssistYaw * rr;
    const res = Math.abs(u) > 0.05 ? -Math.sign(u) * resist : 0;
    const moving = Math.abs(u) > 0.3 || Math.abs(drive) > 1;
    Fx += res + (moving ? slopeF + bankFx : 0);
    Fy += bankFy;
    sumFy = Fy;

    let nu = u + (Fx / m + v * rr) * h2;
    // brakes / resistance must not reverse the direction of travel
    if (u !== 0 && Math.sign(nu) !== Math.sign(u) && !(Math.abs(drive) > 1 && Math.sign(drive) === Math.sign(nu))) nu = 0;
    if (Math.abs(u) < 0.05 && Math.abs(drive) < 1 && brake > 0) nu = 0;
    let nv = v + (Fy / m - u * rr) * h2;
    let nr = rr + (Mz / spec.yawInertia) * h2;
    // low-speed blend to the kinematic model (the tyre model is ill-defined near 0)
    // (by total speed, so a car sliding sideways keeps rotating until it has really stopped)
    const blend = Math.min(1, Math.max(0, (Math.hypot(nu, nv) - spec.relaxSpeed + 1) / 3));
    if (blend < 1) {
      const rKin = (nu * Math.tan(delta)) / L;
      const vKin = rKin * b;
      nr = rKin + (nr - rKin) * blend;
      nv = vKin + (nv - vKin) * blend;
      if (blend <= 0) for (let w = 0; w < 4; w++) A[w] = 0;
    }
    car.u = nu; car.v = nv; car.r = nr;
  }
  }
  if (LEVEL.model !== 2) car.v2Ready = false;
  car.rearLatKeep = rearKeep;
  car.spin += (spin - car.spin) * Math.min(1, dt * 12);
  car.lockF += (lockFront - car.lockF) * Math.min(1, dt * 15);
  car.lockR += (lockRear - car.lockR) * Math.min(1, dt * 15);
  car.slipF = Math.max(Math.abs(car.wheelSlip[0]), Math.abs(car.wheelSlip[1]));
  car.slipR = Math.max(Math.abs(car.wheelSlip[2]), Math.abs(car.wheelSlip[3]));
  // v57: the longitudinal acceleration of the body = du/dt − r·v (body frame). Without the r·v term a spinning car's
  // forward velocity turning into sideways velocity read as ±40 g "braking" — weight transfer and the body pitch
  // jumped with it. (In normal driving r·v is a few hundredths of a g.)
  const axBody = (car.u - u0) / dt - AXSIGN * car.r * car.v;
  car.ax += (Math.max(-7 * G, Math.min(7 * G, axBody)) - car.ax) * Math.min(1, dt * 10);
  car.ay += (sumFy / m - car.ay) * Math.min(1, dt * 12);
  car.lastFyR = FyRlast; car.lastFyF = FyFlast;
  car.odometer += speed * dt;
  for (let w = 0; w < 4; w++) car.wheelWork[w] = WORK[w];
  // body roll and pitch from the springs and anti-roll bars (visible on the car, and the camber above)
  // (v57: limited like real suspension travel — a few tenths of a degree in normal driving, never the ±6° swing)
  car.rollDeg = Math.max(-ROLL_MAX, Math.min(ROLL_MAX, (spec.rollGradDeg ?? 0) * (car.ay / G)));
  car.pitchDeg = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, -(spec.pitchGradDeg ?? 0) * (car.ax / G)));

  /* ---------------- energy recovery (MGU-K as a generator) ---------------- */
  if (car.gear >= 1 && speed > 5) {
    let p = 0;
    if (brake > 0.05) p = Math.min(spec.harvestPower * Math.min(1, brake) * Math.min(1, speed / spec.harvestFullSpeed), brakeTotal * speed);
    else if (throttle < 0.05) p = spec.liftHarvestPower;
    else if (throttle <= 0.85) p = spec.partHarvestPower * Math.min(1, (0.95 - throttle) / 0.35);
    else if (throttle > 0.9 && car.energyMode === ERS_OFF && !car.overtakeOn) {
      // OFF (O'CHIQ): no deployment, maximum harvesting — the generator takes engine power everywhere on throttle
      // (less at low speed, where the engine has little to spare)
      p = spec.clipPower * Math.min(1, speed / 50);
      car.u -= (p / Math.max(speed, 1) / m) * dt;
    }
    else if (throttle > 0.9 && car.energyMode === 0 && !car.overtakeOn && speed > spec.hybridTaperFrom && car.ax < 1) {
      // LOW (Tejamkor): "super-clipping" at the end of long straights — part of the engine's power charges the battery
      p = spec.clipPower;
      car.u -= (p / Math.max(speed, 1) / m) * dt;
    }
    if (car.battery >= 1) p = 0;
    car.battery = Math.min(1, car.battery + (p * dt) / (spec.batteryMJ * 1e6));
    car.harvestKw = p / 1000;
  }
  car.throttle = throttle; car.brake = brake;

  /* ---------------- wheel rotation (render) ---------------- */
  car.wheelRotF += ((car.wheelSpeed[0] + car.wheelSpeed[1]) / 2 / (spec.wheelRadiusF ?? R)) * dt;
  car.wheelRotR += ((car.wheelSpeed[2] + car.wheelSpeed[3]) / 2 / (spec.wheelRadiusR ?? R)) * dt;
}

/** After the body moved: track-relative position and height. */
export function settleCar(car: CarState, track: BuiltTrack, dt: number) {
  projectOnTrack(track, car.x, car.z, car.trackIdx, proj);
  car.trackIdx = proj.i; car.s = proj.s; car.d = proj.d; car.y = proj.y;
  car.hit = Math.max(0, car.hit - dt * 20);
}

/**
 * One tick for a single car: forces, then movement + collisions through `world` (Rapier). Without a world the
 * body is integrated directly (no wall contacts) — only for quick unit tests.
 */
export function stepCar(
  car: CarState, input: CarInput, dt: number, track: BuiltTrack,
  spec: CarSpec, assists: Assists, mods: CarModifiers = DEFAULT_MODS, world?: PhysicsWorld,
) {
  driveCar(car, input, dt, track, spec, assists, mods);
  if (world) world.step();
  else {
    car.yaw += car.r * dt;
    const sy = Math.sin(car.yaw), cy = Math.cos(car.yaw);
    car.x += (car.u * sy + car.v * cy) * dt;
    car.z += (car.u * cy - car.v * sy) * dt;
  }
  settleCar(car, track, dt);
}
