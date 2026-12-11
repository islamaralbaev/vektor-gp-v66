/**
 * npm run test:physics-v2 — Fizika v2 against v1 (O'rta, Simulyator) and published 2026 reference values:
 * 0–100 / 0–200, 300→80 km/h braking distance, 200→0, peak braking g, steady lateral g (slow / medium / fast),
 * top speed with and without the straight mode, trail-braking / throttle-exit spins with the player's assists,
 * and the mass / dimensions in the spec (FIA 2026). Exit code 1 if a v2 check fails.
 */
import './shim-dom';
import { BASE_CAR } from '../../src/data/carSpec';
import { accelTest, brakeTest, cornerBandTest, topSpeedTest, spinTest } from '../../src/physics/physicsTests';
import { applySetup, DEFAULT_SETUP } from '../../src/physics/setup';
import { setPhysicsLevel, type PhysicsLevel } from '../../src/physics/physicsLevel';
import { CAR_2026 } from '../../src/physics/v2/car2026';
import { simpleCombined, kappaMax, alphaMax } from '../../src/physics/v2/tyreMF';

const spec = applySetup(BASE_CAR, DEFAULT_SETUP);
const levels: PhysicsLevel[] = ['sim', 'mid', 'v2'];
type Row = { name: string; ref: string; vals: Record<string, number>; unit: string; ok?: (v: number) => boolean };
const rows: Row[] = [];
const add = (name: string, unit: string, ref: string, f: () => number, ok?: (v: number) => boolean) => {
  const vals: Record<string, number> = {};
  for (const lv of levels) { setPhysicsLevel(lv); vals[lv] = f(); }
  rows.push({ name, ref, vals, unit, ok });
};
let a: ReturnType<typeof accelTest> | null = null;
add('0–100 km/soat', 's', '≈ 2.5–2.7 (2026 F1, taxmin)', () => (a = accelTest(spec)).t100, (v) => v > 2.3 && v < 2.9);
add('0–200 km/soat', 's', '≈ 4.6–5.2', () => accelTest(spec).t200, (v) => v > 4.4 && v < 5.4);
add('300→80 km/soat tormoz masofasi', 'm', '≈ 75–100 m (o‘rtacha 3.3–4.4 g dan hisob, taxmin)', () => {
  const r = brakeTest(spec, 300);
  // distance until 80 km/h: re-run with a stop at 80
  void r;
  return brake300to80();
}, (v) => v > 70 && v < 105);
add('200→0 km/soat', 's', '≈ 1.8', () => brakeTest(spec, 200).time, (v) => v > 1.5 && v < 2.1);
add('Tormoz cho‘qqisi (320 km/soat)', 'g', '≈ 4.5–5.5', () => brakeTest(spec, 320).peakG, (v) => v > 4.2 && v < 5.8);
add('Yon g, 100 km/soat', 'g', '≈ 2.2–2.6', () => cornerBandTest(spec, 100).g, (v) => v > 1.9 && v < 2.8);
add('Yon g, 175 km/soat', 'g', '≈ 3.0–3.5', () => cornerBandTest(spec, 175).g, (v) => v > 2.8 && v < 3.7);
add('Yon g, 250 km/soat', 'g', '≈ 4.0–4.8', () => cornerBandTest(spec, 250).g, (v) => v > 3.8 && v < 5.0);
add('Maks. tezlik (to‘g‘ri yo‘l rejimisiz)', 'km/soat', '≈ 320–335', () => topSpeedTest(spec, false), (v) => v > 315 && v < 345);
add('Maks. tezlik (to‘g‘ri yo‘l rejimi)', 'km/soat', '≈ 340–355', () => topSpeedTest(spec, true), (v) => v > 335 && v < 360);
add('Burilish o‘rtasida to‘liq gaz, TC to‘liq: β maks', '°', 'spin yo‘q (< 30°)', () => spinTest(spec, 'instant', 2).maxBeta * 57.3, (v) => v < 30);
add('Burilish o‘rtasida to‘liq gaz, TC o‘rta: β maks', '°', 'spin yo‘q (< 30°)', () => spinTest(spec, 'instant', 1).maxBeta * 57.3, (v) => v < 30);
add('Orqa balans 40 %, ABS o‘chiq, keskin tormoz: β maks', '°', 'spin bo‘lishi kerak (> 30°)', () => spinTest(spec, 'rearBias', 0).maxBeta * 57.3, (v) => v > 30);

function brake300to80() {
  // the physics test's straight car, braked from 300 km/h, distance to 80 km/h
  return brakeTo(300, 80);
}
import { createCarState, stepCar, DEFAULT_MODS, type CarInput } from '../../src/physics/carPhysics';
import { buildTrack } from '../../src/tracks/buildTrack';
import { TEST_TRACK } from '../../src/physics/testTrack';
let flat: ReturnType<typeof buildTrack> | null = null;
function brakeTo(from: number, to: number) {
  flat ??= buildTrack(TEST_TRACK);
  const c = createCarState(flat!, 400, 0);
  c.u = from / 3.6; c.gear = 8; c.rpm = 11500;
  const inp: CarInput = { throttle: 0, brake: 1, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
  let dist = 0;
  for (let k = 0; k < 600 && c.u > to / 3.6; k++) { const u0 = c.u; stepCar(c, inp, 1 / 60, flat!, spec, { steering: true, braking: true, traction: 2, autoGear: true }, DEFAULT_MODS); dist += (u0 + c.u) / 2 / 60; }
  return dist;
}
void a;

console.log('\n=== Fizika v2 va v1: o‘lchangan qiymatlar ===');
console.log('sinov'.padEnd(52), 'Simulyator'.padStart(11), "O'rta".padStart(9), 'v2'.padStart(9), '  haqiqiy 2026 (taxminiy)');
let fails = 0;
for (const r of rows) {
  const ok = r.ok ? r.ok(r.vals.v2) : true;
  if (!ok) fails++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${r.name.padEnd(47)} ${levels.map((l) => r.vals[l].toFixed(2).padStart(l === 'sim' ? 11 : 9)).join('')}  ${r.unit}   ${r.ref}`);
}
// FIA 2026 numbers in the spec
console.log('\n=== Spec (FIA 2026) ===');
const chk = (c: boolean, m: string) => { console.log(`${c ? 'OK  ' : 'FAIL'} ${m}`); if (!c) fails++; };
chk(BASE_CAR.mass === 768, `massa ${BASE_CAR.mass} kg (768 = 722 + ≈46 balon)`);
chk(BASE_CAR.wheelbase <= 3.4, `baza ${BASE_CAR.wheelbase} m (≤ 3.40)`);
chk(BASE_CAR.width <= 1.9, `kenglik ${BASE_CAR.width} m (≤ 1.90)`);
chk(BASE_CAR.hybridPower === 350000, `MGU-K ${BASE_CAR.hybridPower / 1000} kW`);
chk(CAR_2026.discF >= 0.325 && CAR_2026.discF <= 0.345 && CAR_2026.discR >= 0.26 && CAR_2026.discR <= 0.28, `disklar ${CAR_2026.discF * 1000} / ${CAR_2026.discR * 1000} mm (325–345 / 260–280)`);
// tyre curve sanity: peak where it should be, falls gently past it, combined slip inside the ellipse
const T = { fx: 0, fy: 0, rho: 0, latShare: 1 };
const Fz = 4000, mu = 2.0;
let pk = 0, pkK = 0; for (let k = 0; k < 0.4; k += 0.002) { const f = simpleCombined(k, 0, Fz, mu, mu, false, T).fx; if (f > pk) { pk = f; pkK = k; } }
chk(Math.abs(pkK - kappaMax(Fz)) < 0.01, `bo‘ylama cho‘qqi κ = ${pkK.toFixed(3)} (kutilgan ${kappaMax(Fz).toFixed(3)})`);
const late = simpleCombined(1, 0, Fz, mu, mu, false, T).fx / pk;
chk(late > 0.5 && late < 0.85, `qulflangan / to‘liq aylanayotgan balon cho‘qqining ${(late * 100).toFixed(0)} % ini beradi`);
const comb = simpleCombined(kappaMax(Fz) * 0.7, alphaMax(Fz, true) * 0.7, Fz, mu, mu, true, T);
chk(Math.hypot(comb.fx, comb.fy) <= mu * Fz * 1.001, `kombinatsiyalangan kuch ellips ichida (${(Math.hypot(comb.fx, comb.fy) / (mu * Fz) * 100).toFixed(0)} % μFz)`);
console.log(fails ? `\n${fails} ta tekshiruv o‘tmadi` : '\nHammasi OK');
process.exit(fails ? 1 : 0);
