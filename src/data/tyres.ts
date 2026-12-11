/**
 * Tyre compounds: gameplay numbers (tweak here) and how they look.
 * Brand on the sidewalls is the invented "TURON"; compound names are Uzbek.
 */
export type Compound = 'soft' | 'medium' | 'hard' | 'inter' | 'wet';
export const COMPOUNDS: Compound[] = ['soft', 'medium', 'hard', 'inter', 'wet'];

export interface CompoundSpec {
  id: Compound;
  nameUz: string;          // on the sidewall and in menus
  nameEn: string;
  short: string;           // letter for the tower
  color: string;           // sidewall ring / UI colour
  dryGrip: number;         // grip multiplier on a dry track
  wetGrip: number;         // grip multiplier on a fully wet track
  wearDry?: number;        // × base wear on a dry track (rain tyres overheat and shred)
  designWet?: number;      // rain tyres: the wetness they are made for (life target there; drier → faster wear)
  wearAdj?: number;        // × wear rate, calibration against the Expert AI's laps (life target)
  optTemp: [number, number];  // °C window with full grip
  tread: 'slick' | 'inter' | 'wet';
}

export const TYRES: Record<Compound, CompoundSpec> = {
  soft:   { id: 'soft',   nameUz: 'YUMSHOQ', nameEn: 'SOFT',         short: 'Y', color: '#E1251B', dryGrip: 1.00, wetGrip: 0.55, optTemp: [90, 110],  tread: 'slick' },
  medium: { id: 'medium', nameUz: 'O‘RTA',   nameEn: 'MEDIUM',       short: 'O', color: '#F6CE0A', dryGrip: 0.97, wetGrip: 0.55, optTemp: [95, 115],  tread: 'slick' },
  hard:   { id: 'hard',   nameUz: 'QATTIQ',  nameEn: 'HARD',         short: 'Q', color: '#EEEEEE', dryGrip: 0.94, wetGrip: 0.50, optTemp: [100, 120], tread: 'slick' },
  inter:  { id: 'inter',  nameUz: 'ORALIQ',  nameEn: 'INTERMEDIATE', short: 'I', color: '#2FA84F', dryGrip: 0.85, wetGrip: 0.92, wearDry: 3, designWet: 0.5, wearAdj: 0.88, optTemp: [60, 80], tread: 'inter' },
  wet:    { id: 'wet',    nameUz: 'YOMG‘IR', nameEn: 'WET',          short: 'W', color: '#1E6FD9', dryGrip: 0.78, wetGrip: 1.00, wearDry: 4, designWet: 1, optTemp: [50, 70],  tread: 'wet' },
};

/** Tyre sizes in car units (the whole car is scaled by CAR_SCALE in game). */
export const TYRE_SIZE = {
  radius: 0.3635,
  front: { width: 0.355, bead: 0.236 },
  rear: { width: 0.41, bead: 0.244 },
};

/** Wear and temperature model: the numbers live in physics/carParams.ts (TYRE_MODEL). */
import { TYRE_MODEL } from '../physics/carParams';
export { TYRE_MODEL };

/**
 * One tyre set. Every tyre has its own wear and temperature (FL FR RL RR); `wear` (the most worn tyre) and `temp`
 * (the average) summarise the set for the HUD tower, the AI and older code.
 */
export interface TyreState {
  compound: Compound; wear: number; temp: number;
  wearW: number[]; tempW: number[];
  /** flat spots 0..1 from big lock-ups and spins */ flat?: number;
}
export const freshTyres = (compound: Compound): TyreState => ({
  compound, wear: 0, temp: TYRE_MODEL.startTemp, flat: 0,
  wearW: [0, 0, 0, 0], tempW: [TYRE_MODEL.startTemp, TYRE_MODEL.startTemp, TYRE_MODEL.startTemp, TYRE_MODEL.startTemp],
});

/** Wear rate of a compound (× medium), from its target life: shorter life = faster wear. */
export function compoundWearRate(c: Compound) {
  const life = (k: string) => { const [a, b] = TYRE_MODEL.lifeLaps[k]; return (a + b) / 2; };
  return life('medium') / life(c);
}

/** Grip lost by wear (0..1): 0–60 % → 0–5 %, 60–80 % → 10 %, then the cliff to 25 % at 100 %. */
export function wearGripLoss(w: number) {
  const pts = TYRE_MODEL.wearGrip;
  const x = Math.max(0, Math.min(1, w));
  for (let k = 1; k < pts.length; k++) {
    const [x0, y0] = pts[k - 1], [x1, y1] = pts[k];
    if (x <= x1) {
      const f = (x - x0) / (x1 - x0);
      // the cliff bends down (slow start, then steep)
      return y0 + (y1 - y0) * (k === pts.length - 1 ? f * f : f);
    }
  }
  return pts[pts.length - 1][1];
}

/** Grip factor of a temperature for this compound: at most `tempPenalty` (10 %) lost outside the window. */
function tempGrip(c: CompoundSpec, temp: number) {
  const [lo, hi] = c.optTemp;
  const out = temp < lo ? lo - temp : temp > hi ? temp - hi : 0;
  return 1 - TYRE_MODEL.tempPenalty * Math.min(1, out / TYRE_MODEL.tempFalloff);
}

/**
 * How well the tyre holds on past its peak slip (1 = warm, fresh, dry). Cold or overheated, worn and wet tyres
 * drop more grip once they slide — that is where spins come from.
 */
export function slideCondition(t: TyreState, wetness: number) {
  const c = TYRES[t.compound];
  const [lo, hi] = c.optTemp;
  const out = t.temp < lo ? lo - t.temp : t.temp > hi ? t.temp - hi : 0;
  const temp = Math.min(1, out / TYRE_MODEL.tempFalloff);
  const wet = c.tread === 'slick' ? wetness : wetness * 0.4;
  return Math.max(0, 1 - 0.4 * temp - 0.35 * Math.max(0, t.wear - 0.6) / 0.4 - 0.6 * wet);
}

/** Lock-ups and big slides flat-spot the tyres (a little grip and a vibration). */
export function flatSpotTyres(t: TyreState, dt: number, speed: number, lock: number, sideslip: number) {
  if (speed < 12) return;
  let r = 0;
  if (lock > 0.8) r += 0.25;
  if (Math.abs(sideslip) > 0.5) r += 0.15;
  t.flat = Math.min(1, (t.flat ?? 0) + r * dt);
}

/** Compound grip on this track (wetness 0..1): the set's base; each tyre's condition is `tyreGripW`. */
export function tyreBaseGrip(t: TyreState, wetness: number) {
  const c = TYRES[t.compound];
  return c.dryGrip + (c.wetGrip - c.dryGrip) * wetness;
}

/** Per-tyre grip multipliers (temperature, wear, flat spots), written into `out` (FL FR RL RR). */
export function tyreGripW(t: TyreState, out: number[]) {
  const c = TYRES[t.compound];
  for (let w = 0; w < 4; w++) out[w] = tempGrip(c, t.tempW[w]) * (1 - wearGripLoss(t.wearW[w])) * (1 - 0.04 * (t.flat ?? 0));
  return out;
}

/** Whole-set grip multiplier (compound, wetness, average condition) — summaries and older callers. */
export function tyreGrip(t: TyreState, wetness: number) {
  const g = tyreGripW(t, [0, 0, 0, 0]);
  return tyreBaseGrip(t, wetness) * (g[0] + g[1] + g[2] + g[3]) / 4;
}

/** What the tyre model needs from the car each tick (CarState has all of it). */
export interface TyreInputs { u: number; brake: number; wheelWork: number[]; wheelSpeed: number[] }

/**
 * Advance each tyre's wear and temperature by dt.
 * Wear comes from the tyre's work: a small base per km plus the energy it dissipates sliding (lateral slip × force,
 * longitudinal slip × force): smooth driving wears little, slides, wheelspin and lock-ups a lot.
 * Temperature heads for a target (speed, sliding power, brakes) but rises at most `maxRise` °C/s.
 * `wearMul` = parts × setup × the "Shina yeyilishi" setting.
 */
export function updateTyres(t: TyreState, dt: number, car: TyreInputs, wetness: number, wearMul = 1) {
  const c = TYRES[t.compound];
  const M = TYRE_MODEL;
  // rain tyres wear at their target rate in the conditions they are made for and shred as the track dries
  const dry = c.wearDry && c.designWet ? Math.max(0, (c.designWet - wetness) / c.designWet) : 0;
  const rate = compoundWearRate(t.compound) * (c.wearAdj ?? 1) * (1 + ((c.wearDry ?? 1) - 1) * dry) * wearMul;
  const speed = Math.abs(car.u);
  const km = (speed * dt) / 1000;
  let maxW = 0, sumT = 0;
  for (let w = 0; w < 4; w++) {
    const P = car.wheelWork[w] || 0;               // W
    t.wearW[w] = Math.min(1, t.wearW[w] + rate * (km * M.baseWearPerKm + (P * dt / 1e6) * M.workWear));
    // rain tyres run much cooler on a wet track; slicks cool down in the wet; front brakes heat the front tyres more
    const target = M.ambient + M.heatSpeed * Math.min(1.2, speed / 69) + Math.min(M.heatWorkMax, M.heatWork * P / 1000)
      + M.heatBrake * car.brake * (w < 2 ? 1.15 : 0.85) - wetness * (c.tread === 'slick' ? 35 : 45);
    const T = t.tempW[w];
    const k = target > T ? M.heatRate : M.coolRate;
    let dT = (target - T) * Math.min(1, k * dt);
    if (dT > M.maxRise * dt) dT = M.maxRise * dt;
    t.tempW[w] = T + dT;
    maxW = Math.max(maxW, t.wearW[w]); sumT += t.tempW[w];
  }
  t.wear = maxW; t.temp = sumT / 4;
}

/** Laps a compound lasts (to 100 % wear) at a wear multiplier ("Shina yeyilishi"), normal driving. */
export function tyreLifeLaps(c: Compound, mul = 1) {
  const [a, b] = TYRE_MODEL.lifeLaps[c];
  return (a + b) / 2 / mul;
}

/**
 * AI and default choice for the conditions: the softest dry compound that reaches the flag before the wear cliff
 * (80 %); the hard one when none does. `mul` = wear multiplier (setting).
 */
export function compoundFor(wetness: number, laps: number, seed = 0, mul = 1): Compound {
  if (wetness > 0.6) return 'wet';
  if (wetness > 0.2) return 'inter';
  const r = ((seed * 9301 + 49297) % 233280) / 233280;
  const lasts = (c: Compound) => tyreLifeLaps(c, mul) * 0.8 >= laps;
  // a little variety: a quarter of the field gambles one step softer when that still nearly lasts
  const order: Compound[] = ['soft', 'medium', 'hard'];
  let pick = order.find(lasts) ?? 'hard';
  const i = order.indexOf(pick);
  if (i > 0 && r < 0.25 && tyreLifeLaps(order[i - 1], mul) * 0.95 >= laps) pick = order[i - 1];
  return pick;
}
