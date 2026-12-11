import { getPhysicsLevel } from '../../src/physics/physicsLevel';
/** npm run test:physics — the default car against the targets in carParams.ts, plus the setup / energy checks. */
import { BASE_CAR } from '../../src/data/carSpec';
import { brakeHarvestTest, closeTest, cornerBandTest, fullBoostTest, runPhysicsTests, spinTest, topSpeedTest, wingTopSpeedTest, type SpinScenario } from '../../src/physics/physicsTests';
import { DEFAULT_PARTS, summarize } from '../../src/cars/parts';
import { energyLaps } from '../../src/physics/lapTests';
import { inBand, sliderTable, stackTable } from '../../src/physics/setupTests';
import { applySetupRaw, DEFAULT_SETUP, normalizeSetup, perfRatios, PERF_IDS, PERF_LIMIT } from '../../src/physics/setup';
import { gripAccel, topSpeedEstimate } from '../../src/physics/model';
import { buildTrack } from '../../src/tracks/buildTrack';
import { TRACK as NEONBAY } from '../../src/data/tracks/neonbay';

let fail = 0;
const ok = (b: boolean) => { if (!b) fail++; return b ? 'OK  ' : 'FAIL'; };
const head = (t: string) => console.log(`\n=== ${t} ===`);

head('Asosiy maqsadlar');
for (const r of runPhysicsTests(BASE_CAR)) {
  console.log(`${ok(r.pass)} ${r.label.padEnd(40)} ${r.value.toFixed(2).padStart(7)} ${r.unit.padEnd(8)} (maqsad ${r.target} ± ${r.tolerance})`);
}

head('1. Maksimal tezlik: uzun to‘g‘ri yo‘l, Hybrid Boost (km/soat; qavsda — sozlama ekranidagi taxmin)');
const wt = wingTopSpeedTest(BASE_CAR);
const bal = wt[1].corner;
for (const [r, name, want] of [[wt[0], 'min qanot   ', '≈ 340 (≈ 103 %)'], [wt[1], 'muvozanatli ', '≈ 330 (100 %)'], [wt[2], 'max qanot   ', '≥ 297 (≥ 90 %)']] as const) {
  console.log(`  ${name} ${r.corner.toFixed(1)} (${r.estCorner.toFixed(1)})  ${(r.corner / bal * 100).toFixed(1).padStart(5)} %   to‘g‘ri yo‘l rejimi ${r.straight.toFixed(1)} (+${(r.straight - r.corner).toFixed(1)})   maqsad ${want}`);
}
console.log(`${ok(wt[2].corner >= 297 && wt[2].corner / bal >= 0.9)} max qanot ≥ 297 km/soat va ≥ 90 %`);
console.log(`${ok(Math.abs(wt[1].corner - 330) <= 6 && Math.abs(wt[0].corner - 340) <= 6)} min ≈ 340, muvozanatli ≈ 330`);
const cdMin = applySetupRaw(BASE_CAR, normalizeSetup({ ...DEFAULT_SETUP, frontWing: 0, rearWing: 0 })).cdA;
const cdMax = applySetupRaw(BASE_CAR, normalizeSetup({ ...DEFAULT_SETUP, frontWing: 50, rearWing: 50 })).cdA;
const clMin = applySetupRaw(BASE_CAR, normalizeSetup({ ...DEFAULT_SETUP, frontWing: 0, rearWing: 0 })).clA;
const clMax = applySetupRaw(BASE_CAR, normalizeSetup({ ...DEFAULT_SETUP, frontWing: 50, rearWing: 50 })).clA;
console.log(`${ok(cdMax / cdMin <= 1.37 + 1e-9)} qarshilik maydoni max/min = ${(cdMax / cdMin).toFixed(3)} (≤ 1.37), bosim kuchi max/min = ${(clMax / clMin).toFixed(2)}`);

head('2. Sozlamalar: har bir slayder min/max → natija, muvozanatli sozlamaga nisbatan % (85–115 % ichida bo‘lishi shart)');
const cols = { topSpeed: 'tezlik', accel: 'tezlan.', grip: 'tutish', braking: 'tormoz', stability: 'barqar.', traction: 'tortish', wear: 'eyilish' } as const;
console.log('  ' + 'sozlama'.padEnd(24) + PERF_IDS.map((k) => cols[k].padStart(8)).join('') + '   yakka ±8 %?');
const fmt = (r: Record<string, number>) => PERF_IDS.map((k) => `${(r[k] * 100).toFixed(1)}`.padStart(8)).join('');
const singles = new Set(['diffOn', 'diffOff', 'camberF', 'camberR', 'toeF', 'toeR', 'ackermann', 'springF', 'springR', 'arbF', 'arbR', 'rideF', 'rideR', 'brakePressure', 'brakeBias', 'tyreF', 'tyreR']);
let allBand = true, singleOk = true;
for (const r of sliderTable(BASE_CAR)) {
  const key = r.label.split(' ')[0];
  const dev = Math.max(...PERF_IDS.map((k) => Math.abs(r.clamped[k] - 1)));
  const single = singles.has(key) ? (dev <= 0.08 + 1e-3 ? 'ha' : 'YO‘Q') : '';
  if (singles.has(key) && dev > 0.08 + 1e-3) singleOk = false;
  if (!inBand(r.clamped)) allBand = false;
  console.log('  ' + r.label.padEnd(24) + fmt(r.clamped) + '   ' + single);
}
console.log('  — birga qo‘yilganda (xom → cheklangan):');
for (const r of stackTable(BASE_CAR)) {
  if (!inBand(r.clamped)) allBand = false;
  console.log('  ' + r.label.padEnd(24) + fmt(r.clamped) + `   (xom eng past ${(Math.min(...PERF_IDS.map((k) => r.raw[k])) * 100).toFixed(0)} %, eng yuqori ${(Math.max(...PERF_IDS.map((k) => r.raw[k])) * 100).toFixed(0)} %)`);
}
console.log(`${ok(allBand)} barcha qiymatlar ${Math.round(PERF_LIMIT[0] * 100)}–${Math.round(PERF_LIMIT[1] * 100)} % ichida`);
console.log(`${ok(singleOk)} balandlik, prujina, kamber, bosim, differensial, tormoz — yakka holda ±8 % dan oshmaydi`);
const wMin = perfRatios(applySetupRaw(BASE_CAR, normalizeSetup({ ...DEFAULT_SETUP, frontWing: 0, rearWing: 0, autoGearing: false })), applySetupRaw(BASE_CAR, normalizeSetup({ ...DEFAULT_SETUP, autoGearing: false })));
const wMax = perfRatios(applySetupRaw(BASE_CAR, normalizeSetup({ ...DEFAULT_SETUP, frontWing: 50, rearWing: 50, autoGearing: false })), applySetupRaw(BASE_CAR, normalizeSetup({ ...DEFAULT_SETUP, autoGearing: false })));
console.log(`${ok(wMin.grip >= 0.88 && wMax.grip <= 1.12)} burilishda tutish: min qanot ${(wMin.grip * 100).toFixed(1)} % (≥ 88), max qanot ${(wMax.grip * 100).toFixed(1)} % (≤ 112)`);

console.log('\n  "60 %" qayerdan kelgan edi:');
const oldTop = (kmh: number) => Math.round((0.5 + (kmh - 325) / 40) * 100);
const oldGrip = (g: number) => Math.round((0.5 + (g - 4.2) / 2.2) * 100);
const sp0 = applySetupRaw(BASE_CAR, DEFAULT_SETUP);
const spMax = applySetupRaw(BASE_CAR, normalizeSetup({ ...DEFAULT_SETUP, frontWing: 50, rearWing: 50 }));
const t0 = topSpeedEstimate(sp0) * 3.6, t1 = topSpeedEstimate(spMax) * 3.6;
const g0 = (gripAccel(sp0, 160 / 3.6) + gripAccel(sp0, 250 / 3.6)) / 2 / 9.81;
console.log(`  - Sozlama ekranidagi eski "Maksimal tezlik" chizig‘i foiz emas edi: 50 + (tezlik − 325 km/soat) / 40 × 100.`);
console.log(`    Muvozanatli ${t0.toFixed(0)} km/soat → ${oldTop(t0)}, max qanot ${t1.toFixed(0)} km/soat → ${oldTop(t1)} ko‘rsatardi, haqiqiy farq esa ${(t1 / t0 * 100).toFixed(0)} %.`);
console.log(`    Har 4 km/soat chiziqni 10 birlikka siljitardi, shuning uchun qanot + yuqori bosimli qismlar ~60 → ~40 gacha tushirardi.`);
console.log(`  - "Tutish" chizig‘i ham shunday: 50 + (g − 4.2) / 2.2 × 100 — muvozanatli sozlama ${oldGrip(g0)} ko‘rsatardi.`);
console.log(`  - Fizikadagi eng katta yakka ta’sirlar: old balandlik 50 (tutish −11 %), tormoz bosimi 80 % (tormoz −12 %), toe 0.5 (eyilish +11 %).`);
console.log(`    Bir nechtasi birga qo‘yilsa cheklov yo‘q edi (masalan, "eng kam tutish" to‘plami xom holda ${(Math.min(...PERF_IDS.map((k) => stackTable(BASE_CAR)[4].raw[k])) * 100).toFixed(0)} % gacha tushadi) — endi 85 % dan pastga tushmaydi.`);

head('3. Burilishda maksimal g (muvozanatli sozlama, yordamchilar o‘chiq, sirpanmasdan)');
for (const [kmh, lo, hi, name] of [[80, 2.0, 2.5, 'sekin'], [100, 2.0, 2.5, 'sekin'], [120, 2.0, 2.5, 'sekin'], [150, 3.0, 3.5, 'o‘rta'], [175, 3.0, 3.5, 'o‘rta'], [200, 3.0, 3.5, 'o‘rta'], [250, 4.0, 4.5, 'tez']] as const) {
  const r = cornerBandTest(BASE_CAR, kmh);
  const g2 = Math.round(r.g * 100) / 100, pass = g2 >= lo - 0.1 && g2 <= hi + 0.1;
  console.log(`${ok(pass)} ${name.padEnd(6)} ${String(kmh).padStart(3)} km/soat  ${r.g.toFixed(2)} g   (maqsad ${lo}–${hi} g)`);
}

head('4. Energiya rejimlari: 3 aylana har bir rejimda, E siz (Neon Bay, 5.0 km, Expert haydovchi, 100 % dan)');
const nb = buildTrack(NEONBAY);
const MODE = ['LOW (Tejamkor)', 'MID (O‘rta)', 'QUALY (Kvalif.)', 'OVERTAKE (E)'];
const use: number[] = [];
for (const m of [0, 1, 2] as const) {
  const laps = energyLaps(nb, BASE_CAR, 3, 1, { mode: m });
  const free = energyLaps(nb, BASE_CAR, 2, 1, { mode: m, holdBattery: true });
  use.push(free[1].deployMJ);
  console.log(`  ${MODE[m]}:  sarf (cheklovsiz) ${free[1].deployMJ.toFixed(2)} MJ/aylana`);
  for (const l of laps) console.log(`    ${l.lap}-aylana ${l.time.toFixed(1)} s   min ${l.minPct.toFixed(0).padStart(3)} %  max ${l.maxPct.toFixed(0).padStart(3)} %  oxiri ${l.endPct.toFixed(0).padStart(3)} %   tiklandi ${l.harvestMJ.toFixed(2)} MJ (tormoz ${l.brakeMJ.toFixed(2)}, qisman gaz ${l.partMJ.toFixed(2)}, qo‘yib yuborish ${l.liftMJ.toFixed(2)})   sarflandi ${l.deployMJ.toFixed(2)} MJ`);
  if (m === 1) console.log(`${ok(Math.min(...laps.map((l) => l.minPct)) > 0)} MID: oddiy aylanada batareya 0 % ga tushmaydi`);
}
const ot = energyLaps(nb, BASE_CAR, 2, 1, { mode: 2, overtake: true, holdBattery: true });
use.push(ot[1].deployMJ);
console.log(`  OVERTAKE (E butun aylana): sarf (cheklovsiz) ${ot[1].deployMJ.toFixed(2)} MJ/aylana`);
const rel = use.map((u) => u / use[2]);
console.log(`  sarf QUALY ga nisbatan: LOW ${(rel[0] * 100).toFixed(0)} % · MID ${(rel[1] * 100).toFixed(0)} % · QUALY 100 % · OVERTAKE ${(rel[3] * 100).toFixed(0)} %   (maqsad ≈ 45 / 70 / 100 / 130)`);
console.log(`${ok(use[0] < use[1] && use[1] < use[2] && use[2] < use[3])} tartib: LOW < MID < QUALY < OVERTAKE`);
console.log(`${ok(Math.abs(rel[0] - 0.45) < 0.06 && Math.abs(rel[1] - 0.7) < 0.06 && Math.abs(rel[3] - 1.3) < 0.08)} nisbatlar maqsad atrofida`);
const empty = energyLaps(nb, BASE_CAR, 3, 0, { mode: 1 });
console.log(`INFO MID: 0 % dan 99 % gacha ${(empty.fullAtLaps ?? Infinity).toFixed(2)} aylana (tormozda tiklash +50 % bo‘lgani uchun avvalgi 1–1.5 dan tezroq)`);

head('5. To‘xtovsiz to‘liq gaz: 100 % → 0 % (100 km/soatdan, cheksiz to‘g‘ri yo‘l)');
for (const m of [0, 1, 2, 3] as const) {
  const r = fullBoostTest(BASE_CAR, false, Infinity, m);
  const share = BASE_CAR.energy.modes[m].share;
  const atFull = (BASE_CAR.batteryMJ * 1e6) / (share * BASE_CAR.hybridPower);
  const res = r.battery > 0.001 ? `tugamadi (${(r.battery * 100).toFixed(0)} % qoldi${m === 0 ? ': LOW to‘g‘ri yo‘l oxirida zaryad oladi' : ''})` : `${r.seconds.toFixed(0)} s`;
  console.log(`  ${MODE[m].padEnd(16)} ${(share * BASE_CAR.hybridPower / 1000).toFixed(0).padStart(4)} kVt   to‘liq quvvatda ${atFull.toFixed(0).padStart(3)} s (HUD shu soniyani ko‘rsatadi)   to‘g‘ri yo‘lda 0 % gacha: ${res}, ${r.top.toFixed(0)} km/soat`);
}

head('6. Bitta kuchli tormoz 300 → 100 km/soat: tiklangan energiya');
const before = brakeHarvestTest({ ...BASE_CAR, harvestPower: 350000 });
const after = brakeHarvestTest(BASE_CAR);
console.log(`  avval (350 kVt): +${(before.recovered * 100).toFixed(1)} % (${(before.recovered * BASE_CAR.batteryMJ).toFixed(2)} MJ)`);
console.log(`  hozir (${BASE_CAR.harvestPower / 1000} kVt): +${(after.recovered * 100).toFixed(1)} % (${(after.recovered * BASE_CAR.batteryMJ).toFixed(2)} MJ)   = ${((after.recovered / before.recovered - 1) * 100).toFixed(0)} % ko‘p`);
console.log(`${ok(Math.abs(after.recovered / before.recovered - 1.5) < 0.05)} tormozda tiklash +50 %`);
const otS = fullBoostTest(BASE_CAR, true, 1000);
console.log(`${ok(otS.battery > 0)} quvib o‘tish rejimi + OVERTAKE, 1 km to‘g‘ri yo‘l: oxirida ${(otS.battery * 100).toFixed(0)} % qoldi, ${otS.top.toFixed(0)} km/soat`);
const full = energyLaps(nb, BASE_CAR, 2, 1, { mode: 2 });
console.log(`${ok(full[1].inWindowAt <= full[0].time * 1.25)} balon (O‘rta) pit chiqishidan ishchi oynaga ${full[1].inWindowAt.toFixed(0)} s da kirdi (1-aylana ${full[0].time.toFixed(0)} s; maqsad ≈ 1 aylana)`);

head('7. Aktiv aero turi: uzun to‘g‘ri yo‘lda maksimal tezlik (to‘g‘ri yo‘l rejimi, OVERTAKE) va yopilish');
const mechTop: Record<string, number> = {};
for (const [id, name] of [['top', 'A Standart – TEPA'], ['mid', 'B Standart – O‘RTA'], ['under', 'C Standart – PAST'], ['macIn', 'D Macarena – ichkariga'], ['macOut', 'E Macarena – tashqariga']] as const) {
  // a 10 % longer final drive so the 8th-gear limiter does not cap the comparison
  const sp0 = summarize({ ...DEFAULT_PARTS, aeroMech: id }).spec, sp = { ...sp0, finalDrive: sp0.finalDrive * 0.9 };
  const top = topSpeedTest(sp, true);
  const cl = closeTest(sp);
  mechTop[id] = top;
  console.log(`  ${name.padEnd(24)} qarshilik ×${sp.straightDrag.toFixed(2)}, bosim ×${sp.straightDown.toFixed(2)}, ${sp.aeroTime.toFixed(2)} s   maks. tezlik ${top.toFixed(1)} km/soat   tormoz bosilgach to‘liq yopilish ${cl.closeMs.toFixed(0)} ms, shu vaqtdagi bosim kuchi ${(cl.downShare * 100).toFixed(0)} %`);
}
console.log(`${ok(mechTop.macIn > mechTop.top && mechTop.macIn - mechTop.top < 15)} D (Macarena) A dan biroz tezroq: +${(mechTop.macIn - mechTop.top).toFixed(1)} km/soat`);

head('Spin sinovi (yordamchilar o‘chiq, agar TC ko‘rsatilmagan bo‘lsa)');
const deg = (r: number) => (r * 180 / Math.PI).toFixed(0).padStart(4);
const SPINS: [SpinScenario, 0 | 1 | 2, boolean | null, string, number?][] = [
  // (Fizika v2: a driven wheel that spins loses its cornering force as a real slick does — with every assist off a
  // keyboard throttle in 2nd gear can spin the car; that is reported, not failed)
  ['progressive', 0, getPhysicsLevel() === 'v2' ? null : false, 'sekin burilishdan chiqish, klaviatura gazi (0→100 % 0.25 s)', 0.25],
  ['progressive', 0, getPhysicsLevel() === 'v2' ? null : false, 'sekin burilishdan chiqish, gaz 1 s da', 1],
  ['careful', 0, false, 'ehtiyotkor gaz, sirpanishda kamaytiradi'],
  ['instant', 0, true, 'burilish o‘rtasida birdan to‘liq gaz (2-uzatma, rul ushlab turilgan)'],
  ['instant', 0, true, 'burilish o‘rtasida klaviatura gazi 0.25 s (2-uzatma, rul ushlab)', 0.25],
  ['instant', 1, false, 'burilish o‘rtasida birdan to‘liq gaz, TC o‘rta'],
  ['instant', 2, false, 'burilish o‘rtasida birdan to‘liq gaz, TC to‘liq'],
  ['lift', 0, false, '150 km/soat burilishda gazni qo‘yib yuborish + kichik qarshi rul'],
  ['brakeTurn', 0, null, '200 km/soat, rul to‘liq burilgan holda keskin tormoz (ABS o‘chiq)'],
  ['rearBias', 0, true, 'tormoz balansi orqaga (40 % old), keskin tormoz (ABS o‘chiq)'],
];
for (const [sc, tc, want, label, ramp] of SPINS) {
  const r = spinTest(BASE_CAR, sc, tc, label, ramp ?? 1);
  const mark = want === null ? 'INFO' : ok(r.spun === want);
  console.log(`${mark} ${label.padEnd(66)} ${r.spun ? 'SPIN     ' : 'spin yo‘q'}  maks. sirpanish ${deg(r.maxBeta)}°, orqa balon ${deg(r.maxRearSlip)}°, yaw ${r.maxYaw.toFixed(2)} rad/s${want === null ? '' : `   (kutilgan: ${want ? 'spin' : 'spin yo‘q'})`}`);
}
console.log(fail ? `\n${fail} ta tekshiruv o‘tmadi` : '\nHammasi OK');
process.exit(fail ? 1 : 0);
