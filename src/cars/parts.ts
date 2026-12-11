/**
 * Car Builder parts catalogue. Every option changes BOTH the look (read by
 * carModel.ts through its id) and the physics (through the effect numbers
 * below). Effects are relative: the default build reproduces BASE_CAR exactly,
 * so handling tuned on the base car stays intact.
 *
 * Editable data: add an option to a category and it appears in the garage.
 */
import { BASE_CAR, type CarSpec } from '../data/carSpec';
import { ACTIVE_AERO, type AeroMechId } from '../physics/carParams';
import { aeroDrag, gripAccel, peakEnginePower, topSpeedEstimate } from '../physics/model';

export interface Effects {
  clA?: number;     // downforce, fraction (+0.05 = +5 %)
  cdA?: number;     // drag, fraction
  bal?: number;     // aero balance shift (front fraction, absolute)
  power?: number;   // engine power, fraction
  brake?: number;   // brake force, fraction
  grip?: number;    // mechanical grip, fraction
  wear?: number;    // tyre wear rate, fraction (+ = wears faster)
  fuel?: number;    // fuel use, fraction (+ = thirstier)
  rel?: number;     // reliability, points
  shift?: number;   // gear shift time, seconds (absolute delta)
}

export interface PartOption {
  id: string;
  name: { uz: string; en: string };
  /** short explanation shown under the option (active aero mechanisms) */
  desc?: { uz: string; en: string };
  /** kg added to the bare chassis */
  weight: number;
  /** budget points this part costs in a build */
  cost: number;
  /** career points needed to unlock (0 = available from the start) */
  unlock: number;
  fx: Effects;
}

export type CategoryId =
  | 'nose' | 'frontWing' | 'sidepods' | 'cover' | 'rearWing' | 'floor'
  | 'engine' | 'gearbox' | 'suspension' | 'brakes' | 'rims' | 'mirrors' | 'aeroMech';

export interface PartCategory {
  id: CategoryId;
  name: { uz: string; en: string };
  group: 'aero' | 'mech' | 'style';
  options: PartOption[];
}

const o = (id: string, uz: string, en: string, weight: number, cost: number, unlock: number, fx: Effects): PartOption =>
  ({ id, name: { uz, en }, weight, cost, unlock, fx });
const d = (p: PartOption, uz: string, en: string): PartOption => ({ ...p, desc: { uz, en } });

export const CATEGORIES: PartCategory[] = [
  {
    id: 'nose', group: 'aero', name: { uz: 'Burun', en: 'Nose' },
    options: [
      o('long', 'Uzun ingichka', 'Long thin', 6, 8, 0, { cdA: -0.015, clA: -0.01, bal: -0.006 }),
      o('stepped', 'Pog‘onali', 'Stepped', 7, 6, 0, { clA: 0.01 }),
      o('high', 'Keng baland', 'Wide high', 8.5, 10, 120, { clA: 0.025, cdA: 0.015, bal: 0.008 }),
    ],
  },
  {
    id: 'frontWing', group: 'aero', name: { uz: 'Old qanot', en: 'Front wing' },
    options: [
      o('high', 'Yuqori bosim', 'High downforce', 7.5, 14, 80, { clA: 0.055, cdA: 0.04, bal: 0.012, wear: -0.03 }),
      o('balanced', 'Muvozanatli', 'Balanced', 6.5, 10, 0, { clA: 0.03, cdA: 0.02 }),
      o('low', 'Kam qarshilik', 'Low drag', 6, 10, 60, { cdA: -0.005, bal: -0.01, wear: 0.03 }),
    ],
  },
  {
    id: 'sidepods', group: 'aero', name: { uz: 'Yon qutilar', en: 'Sidepods' },
    options: [
      o('slim', 'Ingichka', 'Slim', 15, 14, 150, { cdA: -0.035, rel: -7 }),
      o('undercut', 'Keng pastki kesik', 'Wide undercut', 17, 16, 220, { cdA: -0.015, clA: 0.03, rel: -3 }),
      o('bulky', 'Katta sovutish', 'Bulky cooling', 21, 6, 0, { cdA: 0.03, rel: 9 }),
    ],
  },
  {
    id: 'cover', group: 'aero', name: { uz: 'Dvigatel qopqog‘i', en: 'Engine cover' },
    options: [
      o('short', 'Qisqa', 'Short', 6, 4, 0, { cdA: -0.008, grip: -0.004 }),
      o('fin', 'Uzun akula suzgichi', 'Long shark fin', 7.5, 6, 40, { cdA: 0.004, grip: 0.006 }),
      o('louvre', 'Panjarali sovutish', 'Louvred cooling', 7, 7, 90, { cdA: 0.012, rel: 5 }),
    ],
  },
  {
    id: 'rearWing', group: 'aero', name: { uz: 'Orqa qanot', en: 'Rear wing' },
    options: [
      o('high', 'Yuqori', 'High', 8, 14, 80, { clA: 0.09, cdA: 0.09, bal: -0.016 }),
      o('medium', 'O‘rta', 'Medium', 7, 10, 0, { clA: 0.045, cdA: 0.045, bal: -0.008 }),
      o('low', 'Kam qarshilik (Monza)', 'Low drag (Monza)', 6, 12, 160, { clA: -0.02, cdA: -0.04 }),
    ],
  },
  {
    // 2026 active aero mechanism of the rear wing (Bolid 2026 v2); straight-mode drag / downforce and timing come from
    // physics/carParams.ts ACTIVE_AERO
    id: 'aeroMech', group: 'aero', name: { uz: 'Aktiv aero turi', en: 'Active aero type' },
    options: [
      d(o('top', 'Standart – TEPA', 'Standard – TOP', 3.2, 0, 0, {}),
        'Ilmoq qanot plastinkasining orqa chetida: oldingi cheti 28° yuqoriga ko‘tariladi, asosiy qanot bilan orada aniq tirqish ochiladi. 0.25 s.',
        'Hinge at the flap’s trailing edge: the leading edge lifts 28° and opens a clear slot to the main plane. 0.25 s.'),
      d(o('mid', 'Standart – O‘RTA', 'Standard – MID', 3.2, 0, 0, {}),
        'Ilmoq plastinkaning o‘rtasida: oldingi cheti yuqoriga, orqa cheti pastga buriladi, plastinka tekislanadi. 0.25 s.',
        'Hinge at mid-chord: the leading edge rises, the trailing edge drops and the flap goes flatter. 0.25 s.'),
      d(o('under', 'Standart – PAST', 'Standard – UNDER', 3.2, 0, 0, {}),
        'Ilmoq plastinkaning oldingi chetida: orqa cheti 28° pastga tushadi, plastinka tekislanadi. 0.25 s.',
        'Hinge at the leading edge: the trailing edge drops 28° and the flap goes flatter. 0.25 s.'),
      d(o('macIn', 'Macarena – ichkariga', 'Macarena – inner', 3.6, 2, 0, {}),
        'Macarena — ichkariga: qanot plastinkasi oldinga ag‘darilib, teskari holatga o‘tadi. Tezlik ko‘proq, lekin ochilish-yopilishi sekinroq (0.4 s).',
        'Macarena — inner: the flap flips forward and ends upside down. More top speed, but it opens and closes slower (0.4 s).'),
      d(o('macOut', 'Macarena – tashqariga', 'Macarena – outer', 3.6, 2, 0, {}),
        'Macarena — tashqariga: qanot plastinkasi orqaga ag‘darilib, teskari holatga o‘tadi. Tezlik ko‘proq, lekin ochilish-yopilishi sekinroq (0.4 s).',
        'Macarena — outer: the flap flips backward and ends upside down. More top speed, but it opens and closes slower (0.4 s).'),
    ],
  },
  {
    id: 'floor', group: 'aero', name: { uz: 'Pol va diffuzor', en: 'Floor & diffuser' },
    options: [
      o('standard', 'Standart', 'Standard', 12, 6, 0, {}),
      o('aggressive', 'Agressiv', 'Aggressive', 13, 20, 260, { clA: 0.07, cdA: 0.01, wear: 0.05, rel: -3 }),
      o('raised', 'Baland (notekis yo‘l)', 'Raised (bumpy)', 11.5, 7, 70, { clA: -0.025, grip: 0.015, wear: -0.04 }),
    ],
  },
  {
    id: 'engine', group: 'mech', name: { uz: 'Dvigatel', en: 'Engine' },
    options: [
      o('power', 'Quvvat', 'Power', 152, 25, 300, { power: 0.055, fuel: 0.12, rel: -10 }),
      o('balanced', 'Muvozanatli', 'Balanced', 148, 15, 0, { power: 0.025 }),
      o('eco', 'Tejamkor', 'Efficiency', 145, 12, 60, { fuel: -0.14, rel: 8 }),
    ],
  },
  {
    id: 'gearbox', group: 'mech', name: { uz: 'Uzatmalar qutisi', en: 'Gearbox' },
    options: [
      o('quick', 'Tez almashish', 'Quick shift', 38, 14, 140, { shift: -0.025, rel: -6 }),
      o('standard', 'Standart', 'Standard', 40, 9, 0, {}),
      o('durable', 'Chidamli', 'Durable', 43, 6, 30, { shift: 0.02, rel: 8 }),
    ],
  },
  {
    id: 'suspension', group: 'mech', name: { uz: 'Osma', en: 'Suspension' },
    options: [
      o('stiff', 'Qattiq', 'Stiff', 21, 10, 90, { clA: 0.02, grip: -0.01, wear: 0.06 }),
      o('medium', 'O‘rta', 'Medium', 21, 8, 0, {}),
      o('soft', 'Yumshoq', 'Soft', 22, 8, 50, { clA: -0.02, grip: 0.02, wear: -0.06 }),
    ],
  },
  {
    id: 'brakes', group: 'mech', name: { uz: 'Tormozlar', en: 'Brakes' },
    options: [
      o('standard', 'Standart', 'Standard', 18, 6, 0, {}),
      o('performance', 'Sport', 'Performance', 16.5, 14, 110, { brake: 0.12, wear: 0.02, rel: -2 }),
      o('endurance', 'Chidamli', 'Endurance', 19, 5, 30, { brake: -0.05, rel: 5 }),
    ],
  },
  {
    id: 'rims', group: 'style', name: { uz: 'Disklar', en: 'Rims' },
    options: [
      o('y5', 'Y-5 parrak', 'Y-spoke 5', 12, 2, 0, {}),
      o('s10', '10 parrakli', '10-spoke', 11.5, 3, 0, {}),
      o('classic', 'Klassik 6', 'Classic 6', 12.5, 1, 0, {}),
      o('turbine', 'Turbina', 'Turbine', 12, 3, 40, { cdA: -0.002 }),
      o('mesh', 'To‘r', 'Mesh', 11.8, 3, 40, {}),
      o('disc', 'Aero qopqoq', 'Aero cover', 13, 4, 80, { cdA: -0.004 }),
      o('model', 'Asl (model)', 'Original (model)', 12.2, 2, 0, {}),
    ],
  },
  {
    id: 'mirrors', group: 'style', name: { uz: 'Oynalar', en: 'Mirrors' },
    options: [
      o('stalk', 'Klassik oyoqcha', 'Classic stalk', 1.2, 1, 0, {}),
      o('halo', 'Halo ustida', 'Halo mounted', 1.1, 2, 0, { cdA: -0.002 }),
      o('winglet', 'Qanotchali', 'Winglet', 1.3, 2, 30, { clA: 0.002 }),
    ],
  },
];

export const CATEGORY = Object.fromEntries(CATEGORIES.map((c) => [c.id, c])) as Record<CategoryId, PartCategory>;
export type PartChoice = Record<CategoryId, string>;

export const DEFAULT_PARTS: PartChoice = {
  nose: 'stepped', frontWing: 'balanced', sidepods: 'bulky', cover: 'short', rearWing: 'medium', floor: 'standard',
  engine: 'balanced', gearbox: 'standard', suspension: 'medium', brakes: 'standard', rims: 'y5', mirrors: 'stalk',
  aeroMech: 'top',
};

/** Bare chassis (monocoque, driver, base fuel, electronics) in kg. */
export const CHASSIS_WEIGHT = 505;
/** Regulation minimum: lighter builds get ballast up to this. */
export const MIN_WEIGHT = 790;
/** Budget points available for one build. */
export const BUDGET = 120;

export function partOf(cat: CategoryId, id: string): PartOption {
  const c = CATEGORY[cat];
  return c.options.find((p) => p.id === id) ?? c.options.find((p) => p.id === DEFAULT_PARTS[cat]) ?? c.options[0];
}

/** Sanitise a part choice (unknown ids → defaults). */
export function normalizeParts(p: Partial<Record<string, string>> | undefined): PartChoice {
  const out = { ...DEFAULT_PARTS };
  for (const c of CATEGORIES) if (p && p[c.id] && c.options.some((x) => x.id === p[c.id])) out[c.id] = p[c.id]!;
  return out;
}

function sumFx(parts: PartChoice) {
  const t: Required<Effects> = { clA: 0, cdA: 0, bal: 0, power: 0, brake: 0, grip: 0, wear: 0, fuel: 0, rel: 0, shift: 0 };
  let weight = CHASSIS_WEIGHT, cost = 0;
  for (const c of CATEGORIES) {
    const p = partOf(c.id, parts[c.id]);
    weight += p.weight;
    cost += p.cost;
    for (const k of Object.keys(p.fx) as (keyof Effects)[]) t[k] += p.fx[k]!;
  }
  return { fx: t, weight, cost };
}

const REF = sumFx(DEFAULT_PARTS);

export interface BuildSummary {
  weight: number;       // kg incl. ballast
  partsWeight: number;  // kg before ballast
  ballast: number;
  cost: number;
  overBudget: boolean;
  spec: CarSpec;
  /** 1 = default; > 1 wears tyres faster (used by the tyre model in phase 4) */
  tyreWear: number;
  fuelUse: number;
  reliability: number;  // 0..100
  topSpeedKmh: number;
}

/** Straight-mode aero numbers of an active aero mechanism (carParams.ts ACTIVE_AERO). */
export function aeroMechSpec(id: string) {
  const m = ACTIVE_AERO.mechanisms[id as AeroMechId] ?? ACTIVE_AERO.mechanisms.top;
  return { straightDrag: m.drag, straightDown: m.down, aeroTime: m.time, aeroFlip: m.flip };
}

/** Turn a part choice into a full physics spec (default build === BASE_CAR). */
export function summarize(parts: PartChoice, base: CarSpec = BASE_CAR): BuildSummary {
  const s = sumFx(parts);
  const d = (k: keyof Effects) => s.fx[k] - REF.fx[k];
  const ballast = Math.max(0, MIN_WEIGHT - s.weight);
  const weight = s.weight + ballast;
  const refWeight = Math.max(MIN_WEIGHT, REF.weight);
  const power = 1 + d('power');
  const spec: CarSpec = {
    ...base,
    mass: base.mass + (weight - refWeight),
    clA: base.clA * (1 + d('clA')),
    cdA: base.cdA * (1 + d('cdA')),
    aeroBalance: base.aeroBalance + d('bal'),
    tyreMu: base.tyreMu * (1 + d('grip')),
    torqueCurve: base.torqueCurve.map(([r, t]) => [r, t * power] as [number, number]),
    hybridPower: base.hybridPower * power,
    maxBrakeForce: base.maxBrakeForce * (1 + d('brake')),
    shiftTime: Math.max(0.02, base.shiftTime + d('shift')),
    tyreWear: base.tyreWear * (1 + d('wear')),
    // active aero mechanism: straight-mode drag / downforce, travel time, Macarena flip
    ...aeroMechSpec(parts.aeroMech),
  };
  // top speed (straight-mode aero, full hybrid deployment) where power meets drag + rolling resistance
  const vmax = topSpeed(spec);
  return {
    weight, partsWeight: s.weight, ballast, cost: s.cost, overBudget: s.cost > BUDGET, spec,
    tyreWear: 1 + d('wear'), fuelUse: 1 + d('fuel'),
    reliability: Math.max(0, Math.min(100, 70 + d('rel'))),
    topSpeedKmh: vmax * 3.6,
  };
}

export type StatId = 'topSpeed' | 'accel' | 'cornering' | 'braking' | 'tyreWear' | 'fuel' | 'reliability' | 'weight';
export const STAT_IDS: StatId[] = ['topSpeed', 'accel', 'cornering', 'braking', 'tyreWear', 'fuel', 'reliability', 'weight'];
/** Stats where a smaller number is better (bar still grows with "goodness"). */
export const LOWER_BETTER: Partial<Record<StatId, true>> = { tyreWear: true, weight: true };

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Raw physical figures behind the stat bars. */
export function rawStats(sum: BuildSummary) {
  const sp = sum.spec;
  const pwr = (peakEnginePower(sp) + sp.hybridPower) / 1000; // kW, combustion + electric
  const accel = (pwr / sp.mass) * (1 - (sp.shiftTime - 0.05) * 0.8);
  const latG = gripAccel(sp, 200 / 3.6) / 9.81;
  // braking distance 300 → 80 km/h (brake force capped by tyre grip, plus drag) — same model as the physics
  let dist = 0;
  for (let u = 300 / 3.6; u > 80 / 3.6; u -= 0.5) {
    const a = Math.min(gripAccel(sp, u, sp.brakeGrip, true), (sp.maxBrakeForce * sp.brakePressure) / sp.mass) + aeroDrag(sp, u, false) / sp.mass;
    dist += (u * 0.5) / a;
  }
  return { pwr, accel, latG, brakeDist: dist };
}

/** Top speed (m/s) with the straight-mode aero open and the full hybrid deployment. */
/** Top speed (m/s) — same estimate as the physics test and the setup screen. */
export const topSpeed = (sp: CarSpec, straight = false) => topSpeedEstimate(sp, straight);

/** 0..100 rating per stat (higher = better) plus a display value. */
export function ratings(sum: BuildSummary): Record<StatId, { bar: number; label: string }> {
  const r = rawStats(sum);
  const pct = (x: number) => Math.round(clamp01(x) * 100);
  return {
    topSpeed: { bar: pct((sum.topSpeedKmh - 320) / 45), label: `${Math.round(sum.topSpeedKmh)} km/h` },
    accel: { bar: pct((r.accel - 0.9) / 0.23), label: `${Math.round((r.pwr / sum.spec.mass) * 1000)} W/kg` },
    cornering: { bar: pct((r.latG - 3.4) / 0.9), label: `${r.latG.toFixed(2)} g` },
    braking: { bar: pct((90 - r.brakeDist) / 28), label: `${r.brakeDist.toFixed(0)} m` },
    tyreWear: { bar: pct((1.18 - sum.tyreWear) / 0.36), label: `${Math.round(sum.tyreWear * 100)}%` },
    fuel: { bar: pct((1.2 - sum.fuelUse) / 0.4), label: `${Math.round(sum.fuelUse * 100)}%` },
    reliability: { bar: pct((sum.reliability - 45) / 45), label: `${Math.round(sum.reliability)}` },
    weight: { bar: pct((800 - sum.spec.mass) / 60), label: `${Math.round(sum.spec.mass)} kg` },
  };
}
