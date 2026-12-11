/**
 * Damage model (Settings → Shikastlanish: "O'chiq" / "Faqat vizual" / "To'liq").
 *
 * Every impact from the collision world (velocity change dv, impact angle, contact point on the car) is sorted:
 *   - scrape  (angle < 15°): the car slides along the wall and loses speed; the side / wheel takes light damage,
 *     a wheel cover or a mirror may come off;
 *   - medium: front / rear wing damage on the struck end, suspension damage on the struck corner (steering offset,
 *     less grip), possibly a puncture;
 *   - heavy (high dv at a steep angle): big wing and suspension damage, a wheel can come off, the power unit is hurt
 *     by the biggest hits; the car may be out (retired).
 * Parts: front wing L / R, rear wing, floor, suspension per corner, tyre punctures, wheels lost, power unit.
 * Effects (full damage only): less front / rear downforce, a steering offset (the car pulls), less grip on a
 * corner, a punctured / lost wheel, less power. Repairs: the pit stop (front wing change ≈ 8 s) or the garage.
 */
import type { CarImpact, CarModifiers } from './carPhysics';

export type DamageSetting = 'off' | 'visual' | 'light' | 'full';
export type ImpactKind = 'scrape' | 'medium' | 'heavy';

export interface CarDamage {
  fwL: number; fwR: number; rw: number; floor: number;
  /** FL FR RL RR, 0 … 1 (1 = broken) */
  susp: number[];
  puncture: boolean[];
  wheelOff: boolean[];
  coverOff: boolean[];
  mirrorOff: [boolean, boolean];
  pu: number;
  retired: boolean;
  /** the last impact for the HUD / report */
  last: { kind: ImpactKind; g: number; dv: number; angle: number; corner: number; at: number; parts: string[] } | null;
  /** count of debris pieces to spawn (visual), read and cleared by the scene */
  debris: { x: number; z: number; nx: number; nz: number; n: number; speed: number }[];
  /** bumps on every change (repaint / hide parts) */
  version: number;
}

export const freshDamage = (): CarDamage => ({
  fwL: 0, fwR: 0, rw: 0, floor: 0, susp: [0, 0, 0, 0], puncture: [false, false, false, false],
  wheelOff: [false, false, false, false], coverOff: [false, false, false, false], mirrorOff: [false, false],
  pu: 0, retired: false, last: null, debris: [], version: 0,
});

/** Impact G: the velocity change over a typical ~0.1 s crash pulse (barriers and the car's crash structures give;
 *  dv in one 1/60 s physics tick would overstate it). */
export const impactG = (dv: number) => dv / 0.1 / 9.81;

/** Struck corner (FL FR RL RR) from the contact point. */
function cornerOf(fwd: number, left: number) {
  return (fwd >= 0 ? 0 : 2) + (left >= 0 ? 0 : 1);
}

/**
 * Apply one impact. `rand` = 0..1 random source (deterministic per car if wanted); `now` = session time.
 * Returns the impact class (or null below the damage threshold).
 */
export function applyImpact(d: CarDamage, im: CarImpact, now: number, rand: () => number, setting: DamageSetting = 'full'): ImpactKind | null {
  // severity from the velocity change ACROSS the struck surface (the friction of a scrape slows the car down a lot
  // along the wall without being a hard hit); the G figure uses the whole velocity change
  // v53 "Yengil": the car is treated as 1.6× tougher — a touch of the wall is a scrape, a real crash bends the wing
  const light = setting === 'light';
  const dvRaw = im.dvn ?? im.dv;
  const dv = light ? dvRaw / 1.6 : dvRaw;
  if (dv < 2.2 && im.dv < 6) return null;
  const corner = cornerOf(im.fwd, im.left);
  const front = corner < 2, left = corner % 2 === 0;
  const kind: ImpactKind = im.angle < 15 && dv < 9 ? 'scrape' : dv > 22 || (dv > 14 && im.angle > 50) ? 'heavy' : dv < 4 ? 'scrape' : 'medium';
  const parts: string[] = [];
  const add = (k: 'fwL' | 'fwR' | 'rw' | 'floor' | 'pu', v: number, name: string) => { if (v > 0.01) { d[k] = Math.min(1, d[k] + v); parts.push(name); } };
  const susp = (c: number, v: number) => { if (v > 0.01) { d.susp[c] = Math.min(1, d.susp[c] + v); parts.push(`susp:${c}`); } };
  // how square the hit is on the car's nose / tail (a side scrape barely touches the wings)
  const endOn = Math.min(1, Math.abs(im.fwd) / 2.2);
  if (kind === 'scrape') {
    susp(corner, dv * 0.012);
    if (front && endOn > 0.7) add(left ? 'fwL' : 'fwR', dv * 0.03, left ? 'fwL' : 'fwR');
    if (!d.coverOff[corner] && rand() < 0.12 + dv * 0.02) { d.coverOff[corner] = true; parts.push(`cover:${corner}`); }
    const m = left ? 0 : 1;
    if (front && !d.mirrorOff[m] && rand() < 0.05 + dv * 0.012) { d.mirrorOff[m] = true; parts.push(`mirror:${m}`); }
  } else if (kind === 'medium') {
    const k = (dv - 3) / 10;
    if (front) add(left ? 'fwL' : 'fwR', 0.25 + k * 0.6 * (0.4 + endOn), left ? 'fwL' : 'fwR');
    else add('rw', 0.2 + k * 0.5 * endOn, 'rw');
    susp(corner, 0.12 + k * 0.45);
    add('floor', 0.05 + k * 0.15, 'floor');
    if (!d.puncture[corner] && dv > 6.5 && rand() < 0.25 + k * 0.3) { d.puncture[corner] = true; parts.push(`puncture:${corner}`); }
    if (!d.coverOff[corner] && rand() < 0.4) { d.coverOff[corner] = true; parts.push(`cover:${corner}`); }
  } else {
    const k = Math.min(1.5, (dv - 10) / 12);
    if (front) { add('fwL', 0.5 + 0.5 * k, 'fwL'); add('fwR', (left ? 0.25 : 0.5) + 0.4 * k, 'fwR'); }
    else add('rw', 0.6 + 0.4 * k, 'rw');
    susp(corner, 0.45 + 0.5 * k);
    // the neighbouring corner on the same end takes some of it
    susp(front ? (left ? 1 : 0) : (left ? 3 : 2), 0.1 + 0.25 * k);
    add('floor', 0.2 + 0.3 * k, 'floor');
    if (dv > 24) add('pu', (dv - 22) / 18, 'pu');
    if (!d.puncture[corner] && (!light || rand() < 0.5)) { d.puncture[corner] = true; parts.push(`puncture:${corner}`); }
    d.coverOff[corner] = true;
    // v53: a wheel comes off only in a really big hit (≈ 90 km/h of speed lost into the barrier at a steep angle;
    // in "Yengil" ≈ 150 km/h) — before, 19 m/s (68 km/h) was enough
    const wheelDv = 25;
    if (!d.wheelOff[corner] && ((!light && d.susp[corner] >= 1 && dv > 14) || (dv > wheelDv && im.angle > 35))) { d.wheelOff[corner] = true; parts.push(`wheel:${corner}`); }
  }
  // "Yengil": damage piles up but never alone takes the car out — bent, slow, but it gets back to the pits
  if (light) { for (let c = 0; c < 4; c++) d.susp[c] = Math.min(0.85, d.susp[c]); d.pu = Math.min(0.6, d.pu); }
  // a hit under ~80 km/h of lost speed never ends the race (it is a bent wing / suspension, not a wrecked car)
  if (dvRaw < 22) { for (let c = 0; c < 4; c++) if (!d.wheelOff[c]) d.susp[c] = Math.min(0.92, d.susp[c]); }
  // out: a wheel gone, a corner's suspension broken, or the power unit badly hurt
  if (d.wheelOff.some(Boolean) || d.susp.some((v) => v >= 1) || d.pu >= 0.8) d.retired = true;
  const pieces = kind === 'scrape' ? (parts.length ? 3 : 0) : kind === 'medium' ? 10 : 26;
  // Rendering can be paused or absent (headless simulation): keep visual events bounded.
  if (pieces && d.debris.length >= 8) d.debris.shift();
  if (pieces) d.debris.push({ x: im.x, z: im.z, nx: im.nx, nz: im.nz, n: pieces, speed: im.speed });
  d.last = { kind, g: impactG(im.dv), dv: im.dv, angle: im.angle, corner, at: now, parts };
  d.version++;
  return kind;
}

/** Physics effects of the damage (setting "To'liq"); written into the car's modifiers every tick. */
export function damageMods(d: CarDamage, mods: CarModifiers, setting: DamageSetting) {
  if (setting !== 'full' && setting !== 'light') { mods.downF = 1; mods.downR = 1; mods.steerBias = 0; mods.damageGripW = undefined; mods.damagePower = 1; return; }
  // front wing: up to ~45 % of the front downforce; floor: both ends; rear wing: up to ~40 % at the rear
  // ("Yengil": the effects at 55 % — the car is slower and pulls a little, but stays drivable)
  const k = setting === 'light' ? 0.55 : 1;
  const fw = (d.fwL + d.fwR) / 2;
  mods.downF = Math.max(0.35, 1 - k * (0.45 * fw + 0.15 * d.floor));
  mods.downR = Math.max(0.35, 1 - k * (0.4 * d.rw + 0.2 * d.floor));
  // bent front suspension / steering arm: a toe offset, the car pulls to the damaged side
  mods.steerBias = (d.susp[0] - d.susp[1]) * 0.035 * k;
  const g = mods.damageGripW ?? (mods.damageGripW = [1, 1, 1, 1]);
  for (let w = 0; w < 4; w++) g[w] = d.wheelOff[w] ? 0.05 : (d.puncture[w] ? (light2(k) ? 0.6 : 0.35) : 1) * (1 - 0.35 * k * d.susp[w]);
  mods.damagePower = d.retired ? 0 : 1 - 0.6 * k * d.pu;
}

const light2 = (k: number) => k < 1;

/** Pit stop repair: a new front wing (≈ 8 s) and new tyres fix the wing and the punctures; the rest needs the garage. */
export function pitRepair(d: CarDamage) {
  const wing = d.fwL > 0.05 || d.fwR > 0.05;
  d.fwL = 0; d.fwR = 0;
  d.puncture = [false, false, false, false];
  d.coverOff = [false, false, false, false];
  d.version++;
  return wing ? 8 : 0;
}
/** Garage: everything repaired. */
export function garageRepair(d: CarDamage) {
  const v = d.version + 1;
  Object.assign(d, freshDamage(), { version: v });
}

/** Short damage report lines (HUD / check). */
export function damageReport(d: CarDamage) {
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const C = ['FL', 'FR', 'RL', 'RR'];
  return {
    frontWing: `L ${pct(d.fwL)} · R ${pct(d.fwR)}`, rearWing: pct(d.rw), floor: pct(d.floor),
    suspension: d.susp.map((v, k) => `${C[k]} ${pct(v)}`).join(' · '),
    punctures: C.filter((_, k) => d.puncture[k]).join(', ') || '—',
    wheelsLost: C.filter((_, k) => d.wheelOff[k]).join(', ') || '—',
    powerUnit: pct(d.pu), retired: d.retired,
  };
}
