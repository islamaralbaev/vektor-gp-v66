/**
 * Pure building blocks of the vehicle model (no track, no state): tyre curves, load sensitivity, aero with
 * ground effect, engine torque. Shared by the per-tick physics (carPhysics.ts), the AI speed profile
 * (buildTrack.computeSpeedProfile) and the Car Setup screen's summary bars.
 */
import type { CarParams } from './carParams';
import { ACTIVE_AERO, PHYSICS } from './carParams';

const G = PHYSICS.gravity, RHO = PHYSICS.airDensity;

export function torqueAt(spec: CarParams, rpm: number) {
  const c = spec.torqueCurve;
  if (rpm <= c[0][0]) return c[0][1];
  for (let k = 1; k < c.length; k++) {
    if (rpm <= c[k][0]) {
      const f = (rpm - c[k - 1][0]) / (c[k][0] - c[k - 1][0]);
      return c[k - 1][1] + (c[k][1] - c[k - 1][1]) * f;
    }
  }
  return c[c.length - 1][1];
}

/** Peak combustion power at the crank (W). */
export const peakEnginePower = (spec: CarParams) => Math.max(...spec.torqueCurve.map(([r, tq]) => (tq * r * Math.PI) / 30));

/** Magic Formula, normalised (peak ≈ 1). */
export function magic(x: number, B: number, C: number, E: number) {
  const bx = B * x;
  return Math.sin(C * Math.atan(bx - E * (bx - Math.atan(bx))));
}

const peakCache = new Map<string, number>();
/** the last few lookups (the same tyres every call): no key string built per wheel and substep */
const recent: { B: number; C: number; E: number; p: number }[] = [];
function peakOf(B: number, C: number, E: number, max: number) {
  for (let i = 0; i < recent.length; i++) { const r = recent[i]; if (r.B === B && r.C === C && r.E === E) return r.p; }
  const k = `${B}|${C}|${E}`;
  let p = peakCache.get(k);
  if (p !== undefined) { remember(B, C, E, p); return p; }
  let best = 0, bv = 0;
  for (let a = 0.002; a < max; a += 0.001) { const v = magic(a, B, C, E); if (v > bv) { bv = v; best = a; } }
  peakCache.set(k, best);
  remember(B, C, E, best);
  return best;
}
function remember(B: number, C: number, E: number, p: number) {
  if (recent.length >= 8) recent.shift();
  recent.push({ B, C, E, p });
}
/** Slip angle (rad) of the lateral force peak. */
export const peakSlip = (spec: CarParams) => peakOf(spec.tyreB, spec.tyreC, spec.tyreE, 0.4);
/** Slip angle (rad) of the rear tyres' lateral force peak. */
export const peakSlipRear = (spec: CarParams) => peakOf(spec.tyreBR, spec.tyreCR, spec.tyreER, 0.4);
/** Slip ratio of the longitudinal force peak. */
export const peakRatio = (spec: CarParams) => peakOf(spec.longB, spec.longC, spec.longE, 0.5);

/**
 * Load-sensitive friction coefficient: μ falls as a tyre is pressed harder (power law, μ ∝ (Fz/Fn)^−loadSens), so
 * downforce still adds grip (the force keeps growing with load) but less than in proportion.
 */
export function muAt(mu0: number, spec: CarParams, Fz: number) {
  return mu0 * Math.min(1.15, Math.pow(Math.max(Fz, 1) / spec.nominalLoad, -spec.loadSens));
}

/**
 * Total downforce (N) at speed u for an aero mode, with the floor's ride-height sensitivity (ground effect).
 * `mul` = setup/part multiplier, `kerbLift` mm the car is lifted (kerbs, bumps).
 */
export function aeroDownforce(spec: CarParams, u: number, straight: boolean | number, mul = 1, kerbLift = 0) {
  const q = 0.5 * RHO * u * u;
  const raw = q * spec.clA * mul * (1 - (1 - spec.straightDown) * Number(straight));
  const ride = spec.rideHeightMm - (raw / 1000) * spec.heaveMmPerKN + kerbLift;
  let floor = 1 - Math.max(0, ride - spec.groundOptMm) * spec.groundLossPerMm;
  const bottoming = ride < spec.bottomMm;
  if (bottoming) floor *= 0.6;
  floor = Math.max(0.3, Math.min(1.05, floor));
  const df = raw * (1 - spec.groundShare + spec.groundShare * floor);
  return { df, ride, bottoming };
}

/** Drag force (N) at speed u. */
export const aeroDrag = (spec: CarParams, u: number, straight: boolean | number, mul = 1) =>
  0.5 * RHO * u * u * spec.cdA * mul * (1 - (1 - spec.straightDrag) * Number(straight));

const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
/**
 * Active aero travel → share of the full flap angle (0 closed … 1 open). `p` = linear progress of the 0.25 / 0.4 s
 * travel. Standard flaps (`flip` 0) ease in and out; a Macarena flap eases up to the vertical (angle share `flip`),
 * pauses there and eases over.
 * The physics (drag / downforce) and the visual flap use the same curve.
 */
export function aeroAngleShare(flip: number, p: number) {
  if (!flip) return smooth(p);
  // `flip` = angle share where the flap is vertical: ease up to it, pause, ease over to the end
  const a = ACTIVE_AERO.flipToVertical, b = a + ACTIVE_AERO.flipPause;
  if (p <= a) return flip * smooth(p / a);
  if (p <= b) return flip;
  return flip + (1 - flip) * smooth((p - b) / (1 - b));
}

/**
 * Quasi-static grip: the largest lateral (or braking) acceleration the four tyres can give at speed v, including
 * load sensitivity, rear-tyre width and the floor. Used by the AI speed profile and the setup summary.
 */
export function gripAccel(spec: CarParams, v: number, scale = 1, long = false, straight = false) {
  const { df, bottoming } = aeroDownforce(spec, v, straight);
  const N = spec.mass * G + df;
  const front = spec.frontWeight * spec.mass * G + spec.aeroBalance * df;
  const rear = N - front;
  const mu0 = (long ? spec.tyreMuLong : spec.tyreMu) * scale * (bottoming ? 1 - spec.bottomGripLoss : 1);
  if (long) return (muAt(mu0, spec, front / 2) * front + muAt(mu0, spec, rear / 2) * rear * spec.rearGrip) / spec.mass;
  // cornering: each axle must carry its share of the lateral force; lateral load transfer loads the outer tyre
  // (load sensitivity), so iterate on the acceleration
  let a = (mu0 * N) / spec.mass;
  for (let it = 0; it < 6; it++) {
    const dF = (spec.mass * a * spec.cgHeight * spec.rollShareFront) / spec.trackFront;
    const dR = (spec.mass * a * spec.cgHeight * (1 - spec.rollShareFront)) / spec.trackRear;
    const axle = (load: number, d: number) => {
      const o = load / 2 + d, i = Math.max(60, load / 2 - d);
      return muAt(mu0, spec, o) * o + muAt(mu0, spec, i) * i;
    };
    const capF = axle(front, dF), capR = axle(rear, dR) * spec.rearGrip;
    const an = Math.min(capF / spec.frontWeight, capR / (1 - spec.frontWeight)) / spec.mass;
    a = a * 0.4 + an * 0.6;
  }
  return a;
}

/** Speed-sensitive steering lock (rad). */
export function maxSteerAt(spec: CarParams, speed: number) {
  return spec.maxSteer / (1 + Math.pow(Math.abs(speed) / spec.steerSpeedFalloff, 1.3));
}

/** Share of the electric power still available at speed v (2026-style derate at high speed). */
export function hybridTaper(spec: CarParams, v: number, from = spec.hybridTaperFrom, to = spec.hybridTaperTo) {
  return Math.max(0, Math.min(1, (to - v) / Math.max(0.1, to - from)));
}

/**
 * Top speed (m/s) where power meets drag + rolling resistance: engine at its peak (gearing losses included) plus
 * the derated electric power. `straight` = active aero open, `share` = electric deployment (default: OVERTAKE).
 * The Car Setup screen and the Car Builder stats use exactly this; npm run test:physics checks it by driving.
 */
export function topSpeedEstimate(spec: CarParams, straight = false, share = spec.energy.modes[3]?.share ?? 1, mul = 1) {
  const Pc = peakEnginePower(spec) * spec.driveEfficiency * 0.97;
  let lo = 20, hi = 120;
  for (let it = 0; it < 40; it++) {
    const v = (lo + hi) / 2;
    const P = Pc + spec.hybridPower * share * hybridTaper(spec, v);
    if ((aeroDrag(spec, v, straight, mul) + spec.mass * G * 0.012) * v < P) lo = v; else hi = v;
  }
  // the gearbox caps it: limiter in top gear
  const vGear = (spec.maxRpm * 2 * Math.PI / 60) * spec.wheelRadius / (spec.gearRatios[spec.gearRatios.length - 1] * spec.finalDrive);
  return Math.min(lo, vGear);
}
