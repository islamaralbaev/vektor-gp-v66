/**
 * Car Setup ("Mashina sozlamalari"): every setting maps onto real numbers of the vehicle model (carParams.ts),
 * through `applySetup`. Saved per track and per car in localStorage (current setup + up to 5 named ones).
 *
 * Neutral setup (DEFAULT_SETUP) reproduces CAR_PARAMS exactly, so the physics tuning targets hold for it.
 */
import type { CarSpec } from '../data/carSpec';
import type { TrackData } from '../tracks/types';
import { CAR_PARAMS, SETUP_LIMITS } from './carParams';
import { aeroDownforce, aeroDrag, gripAccel, hybridTaper, muAt, topSpeedEstimate, torqueAt } from './model';
import { load, save } from '../save/storage';

export interface CarSetup {
  /** 1. aerodynamics: wing angles 0–50 */
  frontWing: number; rearWing: number;
  /** 2. transmission: differential lock % (10–100), gear ratio 0 = short … 1 = long, or automatic for the track */
  diffOn: number; diffOff: number; gearing: number; autoGearing: boolean;
  /** 3. suspension geometry: camber (°, −3.5 … −1.0), toe (° front toe-out 0–0.5, rear toe-in 0–0.5), Ackermann % (0–100) */
  camberF: number; camberR: number; toeF: number; toeR: number; ackermann: number;
  /** 4. suspension: springs 1–41, anti-roll bars 1–21, ride height 1–50 */
  springF: number; springR: number; arbF: number; arbR: number; rideF: number; rideR: number;
  /** 5. brakes: pressure 80–100 %, bias 50–70 % front */
  brakePressure: number; brakeBias: number;
  /** 6. tyre pressures 19.5–25 psi */
  tyreF: number; tyreR: number;
  /** 7. fuel and hybrid (race only): fuel kg, deploy mode 0 economy · 1 balanced · 2 attack */
  fuelKg: number; deploy: 0 | 1 | 2 | 3;
}

export const DEFAULT_SETUP: CarSetup = {
  frontWing: 25, rearWing: 25,
  diffOn: 55, diffOff: 45, gearing: 0.5, autoGearing: true,
  camberF: -2.8, camberR: -1.8, toeF: 0.05, toeR: 0.25, ackermann: 40,
  springF: 21, springR: 21, arbF: 11, arbR: 11, rideF: 10, rideR: 10,
  brakePressure: 100, brakeBias: 58,
  tyreF: 22.5, tyreR: 21.5,
  fuelKg: 70, deploy: 1,
};

/** Slider ranges (min, max, step) — also used to clamp loaded setups. */
export const SETUP_RANGES: Record<Exclude<keyof CarSetup, 'autoGearing' | 'deploy'>, [number, number, number]> = {
  frontWing: [0, 50, 1], rearWing: [0, 50, 1],
  diffOn: [10, 100, 5], diffOff: [10, 100, 5], gearing: [0, 1, 0.05],
  camberF: [-3.5, -1.0, 0.1], camberR: [-3.5, -1.0, 0.1], toeF: [0, 0.5, 0.01], toeR: [0, 0.5, 0.01], ackermann: [-75, 100, 5],
  springF: [1, 41, 1], springR: [1, 41, 1], arbF: [1, 21, 1], arbR: [1, 21, 1], rideF: [1, 50, 1], rideR: [1, 50, 1],
  brakePressure: [80, 100, 1], brakeBias: [50, 70, 0.5],
  tyreF: [19.5, 25, 0.1], tyreR: [19.5, 25, 0.1],
  fuelKg: [5, 110, 1],
};

export type PresetId = 'balanced' | 'highDownforce' | 'lowDrag' | 'wet';
export const PRESET_IDS: PresetId[] = ['balanced', 'highDownforce', 'lowDrag', 'wet'];

export const PRESETS: Record<PresetId, Partial<CarSetup>> = {
  balanced: {},
  highDownforce: { frontWing: 39, rearWing: 41, springF: 17, springR: 15, rideF: 8, rideR: 12, camberF: -3.1, camberR: -2.0, diffOn: 50, gearing: 0.35 },
  lowDrag: { frontWing: 10, rearWing: 8, springF: 27, springR: 25, rideF: 9, rideR: 10, camberF: -2.4, camberR: -1.5, diffOn: 65, gearing: 0.75, toeR: 0.18 },
  wet: { frontWing: 44, rearWing: 46, springF: 9, springR: 8, arbF: 6, arbR: 5, rideF: 20, rideR: 22, camberF: -2.2, camberR: -1.3, diffOn: 40, diffOff: 35, brakeBias: 56, brakePressure: 90, tyreF: 23.5, tyreR: 22.5 },
};

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Fill missing fields and clamp everything to the slider ranges. */
export function normalizeSetup(s: Partial<CarSetup> | null | undefined): CarSetup {
  const out = { ...DEFAULT_SETUP, ...(s ?? {}) } as CarSetup;
  for (const k of Object.keys(SETUP_RANGES) as (keyof typeof SETUP_RANGES)[]) {
    const [a, b] = SETUP_RANGES[k];
    const v = Number(out[k]);
    out[k] = Number.isFinite(v) ? clamp(v, a, b) : DEFAULT_SETUP[k];
  }
  out.autoGearing = out.autoGearing !== false;
  out.deploy = ([0, 1, 2, 3] as const).includes(out.deploy) ? out.deploy : 1;
  return out;
}

export const presetSetup = (id: PresetId): CarSetup => normalizeSetup({ ...DEFAULT_SETUP, ...PRESETS[id] });

/** The track's recommended setup (its data names a preset; the gearing is automatic). */
export function recommendedSetup(track: TrackData): CarSetup {
  return presetSetup(track.gameplay?.recommendedSetup ?? 'balanced');
}

/** Small per-team variation of the recommended setup for the AI (deterministic). */
export function teamSetup(track: TrackData, teamId: string): CarSetup {
  let h = 2166136261;
  for (const ch of teamId + track.id) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  const r = () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 1000) / 1000 - 0.5; };
  const base = recommendedSetup(track);
  return normalizeSetup({
    ...base,
    frontWing: base.frontWing + Math.round(r() * 4), rearWing: base.rearWing + Math.round(r() * 4),
    diffOn: base.diffOn + Math.round(r() * 2) * 5, brakeBias: base.brakeBias + Math.round(r() * 2) * 0.5,
    springF: base.springF + Math.round(r() * 4), springR: base.springR + Math.round(r() * 4),
  });
}

/** Downforce / drag change per unit of front / rear wing (−1 … +1 around the neutral 25). */
export const WING_CL: [number, number] = [0.095, 0.145];
export const WING_CD: [number, number] = [0.045, 0.11];

/** Lap distance (km) and top speed (m/s) used for automatic gearing and the fuel estimate. */
export interface SetupContext { lapKm: number; vTopTrack?: number; wet?: boolean }

/** Fuel burned per km at the default fuel use (kg). */
export const FUEL_PER_KM = 0.23;

/**
 * Map a setup onto the vehicle spec. `spec` already includes the Car Builder parts. Every performance value of
 * the result stays within PERF_LIMIT of the balanced setup on the same car (see clampSetupSpec).
 */
export function applySetup(spec: CarSpec, s: CarSetup, ctx?: SetupContext): CarSpec {
  const raw = applySetupRaw(spec, s, ctx);
  const base = applySetupRaw(spec, { ...DEFAULT_SETUP, autoGearing: s.autoGearing, deploy: s.deploy, fuelKg: s.fuelKg }, ctx);
  return clampSetupSpec(raw, base, s);
}

/** The setup's mapping onto the spec without the 85–115 % safety clamp (tests and the clamp itself). */
export function applySetupRaw(spec: CarSpec, s: CarSetup, ctx?: SetupContext): CarSpec {
  const d = DEFAULT_SETUP, P = CAR_PARAMS;
  // 1. aero: wing angles → downforce, drag, balance
  const aeroF = (s.frontWing - d.frontWing) / 25, aeroR = (s.rearWing - d.rearWing) / 25; // −1 … +1
  // wings 0 → 50 (both): downforce ×0.72 … ×1.28 (+78 %), drag area ×0.845 … ×1.155 (+37 %, so the top speed
  // only falls to ~90–95 % — it is power-limited, v ∝ CdA^(-1/3), and the hybrid derates at high speed)
  const clMul = 1 + WING_CL[0] * aeroF + WING_CL[1] * aeroR;
  const cdMul = 1 + WING_CD[0] * aeroF + WING_CD[1] * aeroR;
  let bal = spec.aeroBalance + 0.02 * aeroF - 0.02 * aeroR;
  // 4. ride height: rake (rear higher) pushes the balance forward; overall height feeds the ground effect
  const rideMm = 25 + ((s.rideF + s.rideR) / 2) * 0.5;      // 1 → 25.5 mm … 50 → 50 mm, default 30 mm
  bal += (s.rideR - s.rideF) * 0.0012;
  // springs: stiffer → the car sinks less under load (keeps the floor working), but less mechanical grip and
  // more kerb kick; front/rear split shifts the lateral load transfer
  const kAvg = (s.springF + s.springR) / 2;
  const heave = P.heaveMmPerKN * Math.pow(d.springF / Math.max(1, kAvg), 0.55);
  const springGrip = 1 + 0.03 * ((d.springF - kAvg) / 20);
  const kerb = P.kerbRideMm * (0.7 + 0.3 * (kAvg / d.springF));
  const roll = P.rollShareFront + 0.06 * ((s.arbF - s.arbR) / 20) + 0.04 * ((s.springF - s.springR) / 40);
  const arbGrip = 1 - 0.01 * (((s.arbF + s.arbR) / 2 - d.arbF) / 10);
  // body roll / pitch per g: stiffer springs and bars → less (the camber follows the roll, see carPhysics)
  const rollK = (s.springF + s.springR + 1.5 * (s.arbF + s.arbR)) / (d.springF + d.springR + 1.5 * (d.arbF + d.arbR));
  const pitchK = (s.springF + s.springR) / (d.springF + d.springR);
  // 6. tyre pressure: lower → bigger contact patch (grip) but more wear / heat; F/R split moves the balance
  const pAvg = (s.tyreF + s.tyreR) / 2, pAvg0 = (d.tyreF + d.tyreR) / 2;
  const pressGrip = 1 - 0.012 * (pAvg - pAvg0);
  const rearPress = 1 - 0.012 * ((s.tyreR - d.tyreR) - (s.tyreF - d.tyreF)) / 2;
  // 2. gearing: short ↔ long, or automatic so 8th gear reaches the limiter just past the track's top speed
  let finalDrive = spec.finalDrive * (1.08 - 0.16 * s.gearing);
  if (s.autoGearing && ctx?.vTopTrack) {
    const v = ctx.vTopTrack * 1.08; // room above the profile for Hybrid Boost and the straight mode
    finalDrive = (spec.maxRpm * 2 * Math.PI / 60) * spec.wheelRadius / (v * spec.gearRatios[7]);
    finalDrive = clamp(finalDrive, spec.finalDrive * 0.9, spec.finalDrive * 1.1);
  }
  return {
    ...spec,
    clA: spec.clA * clMul,
    cdA: spec.cdA * cdMul * (1 + 0.004 * (s.toeF + s.toeR - d.toeF - d.toeR) * 10),
    aeroBalance: clamp(bal, 0.3, 0.6),
    rideHeightMm: rideMm,
    heaveMmPerKN: heave,
    kerbRideMm: kerb,
    rollShareFront: clamp(roll, 0.35, 0.7),
    tyreMu: spec.tyreMu * springGrip * arbGrip * pressGrip,
    tyreMuLong: spec.tyreMuLong * springGrip * pressGrip,
    rearGrip: spec.rearGrip * rearPress,
    diffOn: s.diffOn / 100, diffOff: s.diffOff / 100,
    finalDrive,
    camberFrontDeg: s.camberF, camberRearDeg: s.camberR,
    toeFrontDeg: s.toeF, toeRearDeg: s.toeR,
    ackermann: clamp(s.ackermann, -75, 100) / 100,
    rollGradDeg: P.rollGradDeg * Math.pow(Math.max(0.2, rollK), -0.8),
    pitchGradDeg: P.pitchGradDeg * Math.pow(Math.max(0.2, pitchK), -0.8),
    // pressure 80–100 % and bias 50–70 % act on a gentler physical range (each alone ≤ ±8 % braking)
    brakePressure: 1 - (100 - s.brakePressure) * 0.0035,
    brakeBias: CAR_PARAMS.brakeBias + (s.brakeBias - d.brakeBias) * 0.006,
    deployMode: s.deploy,
    tyreWear: spec.tyreWear * setupWear(s),
  };
}

/** Tyre wear multiplier of a setup (camber, toe, pressures, downforce). */
export function setupWear(s: CarSetup) {
  const d = DEFAULT_SETUP;
  return 1
    + 0.035 * ((d.camberF - s.camberF) + (d.camberR - s.camberR))     // more negative camber wears the inside
    + 0.15 * ((s.toeF + s.toeR) - (d.toeF + d.toeR))                  // toe scrubs
    + 0.0006 * (s.ackermann - d.ackermann)                            // Ackermann scrubs the front tyres in slow corners
    + 0.03 * (((d.tyreF + d.tyreR) - (s.tyreF + s.tyreR)) / 2)        // low pressure runs hot
    - 0.0015 * ((s.frontWing + s.rearWing) - (d.frontWing + d.rearWing)); // downforce stops sliding
}

/** Laps the fuel load lasts on this track. */
export const fuelLaps = (s: CarSetup, lapKm: number, fuelUse = 1) => s.fuelKg / Math.max(0.1, lapKm * FUEL_PER_KM * fuelUse);

/* ------------------------------------------------------------------ performance values (85–115 % clamp) */

/**
 * The performance values a setup changes. Each is a ratio to the same car with the balanced setup (1 = 100 %);
 * "wear" is the tyre wear rate (above 1 = the tyres wear faster).
 */
export type PerfId = 'topSpeed' | 'accel' | 'grip' | 'braking' | 'stability' | 'traction' | 'wear';
export const PERF_IDS: PerfId[] = ['topSpeed', 'accel', 'grip', 'braking', 'stability', 'traction', 'wear'];
/** No combination of settings may take a value outside this band (× the balanced setup). */
export const PERF_LIMIT: [number, number] = [SETUP_LIMITS.perfMin, SETUP_LIMITS.perfMax];

const KMH = 3.6, G = 9.81;

/** Driving force (N) flat out at speed v in the best gear (engine + full electric deployment), traction-limited. */
function driveForce(sp: CarSpec, v: number) {
  let best = 0;
  for (const g of sp.gearRatios) {
    const rpm = (v / sp.wheelRadius) * g * sp.finalDrive * 60 / (2 * Math.PI);
    if (rpm > sp.maxRpm) continue;
    best = Math.max(best, (torqueAt(sp, Math.max(rpm, sp.idleRpm)) * g * sp.finalDrive * sp.driveEfficiency) / sp.wheelRadius);
  }
  const elec = Math.min(sp.hybridPower * hybridTaper(sp, v), sp.hybridForceMax * v) / v;
  const traction = gripAccel(sp, v, sp.driveGrip, true) * sp.mass * (1 - sp.frontWeight) * 1.1;
  return Math.min(best + elec, traction);
}

/** Stability index (1 = default): rear grip margin, off-throttle diff lock, rear toe-in, roll split, aero balance. */
const stabilityIndex = (sp: CarSpec) => 1 + 0.3 * ((sp.rearGrip - CAR_PARAMS.rearGrip) * 2 + (sp.diffOff - CAR_PARAMS.diffOff) * 0.42
  + (sp.toeRearDeg - CAR_PARAMS.toeRearDeg) * 0.8 + (sp.rollShareFront - CAR_PARAMS.rollShareFront) * 2 - (sp.aeroBalance - CAR_PARAMS.aeroBalance) * 3
  - ((sp.ackermann ?? CAR_PARAMS.ackermann) - CAR_PARAMS.ackermann) * 0.12);   // more Ackermann: livelier, less calm at speed

/** Traction index (1 = default): driven-axle grip and the on-throttle diff lock. */
const tractionIndex = (sp: CarSpec) => (gripAccel(sp, 25, sp.driveGrip, true) / gripAccel(CAR_PARAMS, 25, CAR_PARAMS.driveGrip, true))
  * (1 + 0.16 * (sp.diffOn - CAR_PARAMS.diffOn)) * (sp.rearGrip / CAR_PARAMS.rearGrip);

/** Raw performance figures of a spec (bigger = better, except wear). */
export function perfRaw(sp: CarSpec): Record<PerfId, number> {
  // acceleration: time from 80 to 250 km/h, flat out (gearbox, traction, drag)
  let t = 0;
  for (let v = 80 / KMH; v < 250 / KMH; v += 0.5) {
    const a = (driveForce(sp, v) - aeroDrag(sp, v, false) - sp.mass * G * 0.012) / sp.mass;
    t += 0.5 / Math.max(0.3, a);
  }
  // braking: mean deceleration 300 → 100 km/h (tyres per axle with the bias, brake force, drag)
  let dec = 0, n = 0;
  for (let v = 100 / KMH; v <= 300 / KMH; v += 2) {
    const { df } = aeroDownforce(sp, v, false);
    const Nf = sp.frontWeight * sp.mass * G + sp.aeroBalance * df, Nr = sp.mass * G + df - Nf;
    const capF = muAt(sp.tyreMuLong, sp, Nf / 2) * Nf * sp.brakeGrip, capR = muAt(sp.tyreMuLong, sp, Nr / 2) * Nr * sp.brakeGrip * sp.rearGrip;
    const B = Math.min(sp.maxBrakeForce * sp.brakePressure, capF / sp.brakeBias, capR / (1 - sp.brakeBias));
    dec += (B + aeroDrag(sp, v, false)) / sp.mass; n++;
  }
  return {
    topSpeed: topSpeedEstimate(sp),
    accel: 1 / t,
    grip: (gripAccel(sp, 100 / KMH) + gripAccel(sp, 175 / KMH) + gripAccel(sp, 250 / KMH)) / 3,
    braking: dec / n,
    stability: stabilityIndex(sp),
    traction: tractionIndex(sp),
    wear: sp.tyreWear,
  };
}

/** Performance of `sp` as ratios to `base` (the same car with the balanced setup). */
export function perfRatios(sp: CarSpec, base: CarSpec): Record<PerfId, number> {
  const a = perfRaw(sp), b = perfRaw(base);
  const out = {} as Record<PerfId, number>;
  for (const k of PERF_IDS) out[k] = a[k] / b[k];
  return out;
}

/** Spec fields each performance value is pulled back with when it leaves the band. */
const CLAMP_GROUPS: Record<PerfId, (keyof CarSpec)[]> = {
  topSpeed: ['cdA', 'finalDrive'],
  accel: ['finalDrive', 'cdA'],
  grip: ['clA', 'tyreMu', 'rideHeightMm', 'heaveMmPerKN', 'rollShareFront', 'aeroBalance', 'rearGrip'],
  braking: ['brakePressure', 'brakeBias', 'tyreMuLong'],
  stability: ['diffOff', 'toeRearDeg', 'rollShareFront', 'aeroBalance', 'rearGrip', 'ackermann'],
  traction: ['diffOn', 'rearGrip', 'tyreMuLong'],
  wear: ['tyreWear'],
};

/**
 * Combined clamp: when settings stack so a performance value leaves PERF_LIMIT, the fields behind that value are
 * pulled back towards the balanced setup just far enough (bisection), so no combination goes below 85 % or above 115 %.
 */
export function clampSetupSpec(raw: CarSpec, base: CarSpec, _s?: CarSetup): CarSpec {
  const [lo, hi] = PERF_LIMIT;
  const b = perfRaw(base);
  let cur: CarSpec = { ...raw };
  const ok = (sp: CarSpec, k: PerfId) => { const r = perfRaw(sp)[k] / b[k]; return r >= lo - 1e-4 && r <= hi + 1e-4; };
  for (let pass = 0; pass < 2; pass++) {
    for (const k of PERF_IDS) {
      if (ok(cur, k)) continue;
      const from = cur, keys = CLAMP_GROUPS[k];
      const at = (f: number) => {
        const o = { ...from } as Record<string, unknown>;
        for (const key of keys) o[key] = (base[key] as number) + ((from[key] as number) - (base[key] as number)) * f;
        return o as unknown as CarSpec;
      };
      let fLo = 0, fHi = 1;
      for (let it = 0; it < 14; it++) { const m = (fLo + fHi) / 2; if (ok(at(m), k)) fLo = m; else fHi = m; }
      cur = at(fLo);
    }
  }
  return cur;
}

export type SummaryId = 'topSpeed' | 'grip' | 'stability' | 'wear' | 'traction';
export const SUMMARY_IDS: SummaryId[] = ['topSpeed', 'grip', 'stability', 'wear', 'traction'];

/**
 * Live summary for the setup screen: each value as % of the balanced setup on this car (100 = balanced) and a bar
 * where the middle is 100 % and the ends are the 85 % / 115 % limits. "wear" shows tyre life (inverse of the rate).
 */
export function setupSummary(spec: CarSpec, base: CarSpec): Record<SummaryId, { pct: number; bar: number }> {
  const r = perfRatios(spec, base);
  const val = (k: SummaryId) => (k === 'wear' ? 1 / r.wear : r[k]);
  const out = {} as Record<SummaryId, { pct: number; bar: number }>;
  for (const k of SUMMARY_IDS) {
    const v = val(k);
    out[k] = { pct: Math.round(v * 100), bar: Math.round(clamp(0.5 + (v - 1) / 0.3, 0, 1) * 100) };
  }
  return out;
}

/* ------------------------------------------------------------------ saving */

export interface NamedSetup { name: string; setup: CarSetup; date: string }
export interface TrackSetups { current: CarSetup; saved: NamedSetup[] }
export const MAX_NAMED = 5;
const key = (trackId: string, carKey: string) => `setup:${trackId}:${carKey}`;

export function loadTrackSetups(trackId: string, carKey: string, track?: TrackData): TrackSetups {
  const raw = load<Partial<TrackSetups> | null>(key(trackId, carKey), null);
  return {
    current: raw?.current ? normalizeSetup(raw.current) : track ? recommendedSetup(track) : normalizeSetup(null),
    saved: (raw?.saved ?? []).slice(0, MAX_NAMED).map((n) => ({ name: String(n.name).slice(0, 24), setup: normalizeSetup(n.setup), date: n.date })),
  };
}
export function saveTrackSetups(trackId: string, carKey: string, v: TrackSetups) {
  return save(key(trackId, carKey), { current: v.current, saved: v.saved.slice(0, MAX_NAMED) });
}
/** Tracks that already have a stored setup for this car (for "copy from another track"). */
export function tracksWithSetups(carKey: string): string[] {
  const out: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) ?? '';
      const m = /^vektor-gp:v1:setup:(.+):([^:]+)$/.exec(k);
      if (m && m[2] === carKey) out.push(m[1]);
    }
  } catch { /* storage blocked */ }
  return out;
}

/** Estimated top speeds (km/h) of a setup: corner mode and with the straight mode open (same formula as the test). */
export const setupTopSpeeds = (spec: CarSpec) => ({ corner: topSpeedEstimate(spec) * 3.6, straight: topSpeedEstimate(spec, true) * 3.6 });
