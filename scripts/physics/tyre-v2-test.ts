import { LEVEL } from '../../src/physics/physicsLevel';
/**
 * npm run test:tyres — Tyre model v2 checks (2026 dimensions, Ackermann, slip angle per wheel, load transfer, wear,
 * temperature). Prints the results; `--json <file>` also writes per-wheel snapshots for the screenshot script.
 */
import { writeFileSync } from 'node:fs';
import { BASE_CAR } from '../../src/data/carSpec';
import { ackermannAngles, DEFAULT_MODS, type CarState } from '../../src/physics/carPhysics';
import { brakeSnapshot, cornerBandTest, hairpinRadius, steadyCorner, wingTopSpeedTest } from '../../src/physics/physicsTests';
import { applySetup, DEFAULT_SETUP, normalizeSetup } from '../../src/physics/setup';
import { tyreLaps } from '../../src/physics/lapTests';
import { freshTyres, slideCondition, tyreGripW, TYRE_MODEL, TYRES, updateTyres, wearGripLoss, type Compound } from '../../src/data/tyres';
import { buildTrack } from '../../src/tracks/buildTrack';
import { TRACK as NEONBAY } from '../../src/data/tracks/neonbay';
import { magic, peakSlip, peakSlipRear } from '../../src/physics/model';

const DEG = 180 / Math.PI, G = 9.81;
let fail = 0;
const ok = (b: boolean) => { if (!b) fail++; return b ? 'OK  ' : 'FAIL'; };
const head = (t: string) => console.log(`\n=== ${t} ===`);
const W = ['FL', 'FR', 'RL', 'RR'];
const row = (label: string, v: number[], d = 1, unit = '') => console.log(`  ${label.padEnd(22)}${v.map((x) => x.toFixed(d).padStart(9)).join('')}  ${unit}`);
const spec = (s: Partial<typeof DEFAULT_SETUP> = {}) => applySetup(BASE_CAR, normalizeSetup({ ...DEFAULT_SETUP, ...s }));

head('0. 2026 o‘lchamlari va balon egri chiziqlari');
const B = BASE_CAR;
console.log(`  baza ${B.wheelbase} m · old iz ${B.trackFront} m · orqa iz ${B.trackRear} m · massa ${B.mass} kg (+ yoqilg‘i) · eni ${B.width} m`);
console.log(`  balonlar: old ${B.tyreWidthF * 1000} mm, Ø ${(B.wheelRadiusF * 2000).toFixed(0)} mm · orqa ${B.tyreWidthR * 1000} mm, Ø ${(B.wheelRadiusR * 2000).toFixed(0)} mm · 18"`);
for (const [name, b, c, e, pk] of [['old', B.tyreB, B.tyreC, B.tyreE, peakSlip(B)], ['orqa', B.tyreBR, B.tyreCR, B.tyreER, peakSlipRear(B)]] as const) {
  const at = (deg: number) => magic(deg / DEG, b, c, e) / magic(pk, b, c, e);
  const p = pk * DEG, a12 = at(12), a20 = at(20);
  const pass = (name === 'old' ? p >= 7 && p <= 9 : p >= 6 && p <= 8) && a12 >= 0.92 && a20 >= 0.85;
  console.log(`${ok(pass)} ${name.padEnd(5)} cho‘qqi ${p.toFixed(1)}°   12° da ${(a12 * 100).toFixed(0)} %   20° da ${(a20 * 100).toFixed(0)} %   (maqsad ${name === 'old' ? '7–9' : '6–8'}°, ≥ 92 %, ≥ 85 %)`);
}
const mu1 = B.tyreMu * Math.pow(1, -B.loadSens), mu2 = B.tyreMu * Math.pow(2, -B.loadSens);
console.log(`${ok(mu2 / mu1 >= 0.85 && mu2 / mu1 <= 0.9)} yuk sezgirligi: yuk 2 baravar → μ ${((1 - mu2 / mu1) * 100).toFixed(1)} % kamayadi (maqsad 10–15 %)`);
console.log(`  bo‘shashish uzunligi ${B.relaxLength} m (maqsad 0.4–0.6)`);

head('1. Shpilka: Akkerman 0 / 40 / 100 % (to‘liq rul, past tezlik)');
console.log('  Akkerman   δ_ichki   δ_tashqi   geometrik R   haqiqiy R (50 km/soat)   ichki/tashqi old balon α');
for (const ack of [0, 40, 100]) {
  const sp = spec({ ackermann: ack });
  const g = ackermannAngles(sp, sp.maxSteer);
  const h = hairpinRadius(sp, 50);
  console.log(`  ${String(ack).padStart(4)} %   ${(g.inner * DEG).toFixed(2).padStart(7)}°  ${(g.outer * DEG).toFixed(2).padStart(7)}°   ${g.radius.toFixed(2).padStart(8)} m   ${h.radius.toFixed(2).padStart(10)} m              ${(Math.abs(h.car.wheelSlip[0]) * DEG).toFixed(2)}° / ${(Math.abs(h.car.wheelSlip[1]) * DEG).toFixed(2)}°`);
}
const g100 = ackermannAngles(spec({ ackermann: 100 }), BASE_CAR.maxSteer);
const R100 = g100.radius;
const tanIn = Math.tan(g100.inner), want = B.wheelbase / (R100 - B.trackFront / 2);
console.log(`${ok(Math.abs(tanIn - want) < 1e-6 || g100.outer >= B.maxLockDeg / DEG - 1e-6)} 100 %: tan δ_ichki = L / (R − t/2) (yoki tashqi g‘ildirak ${B.maxLockDeg}° cheklovida)`);
console.log(`${ok(ackermannAngles(spec({ ackermann: 40 }), 1).outer <= B.maxLockDeg / DEG + 1e-9)} tashqi g‘ildirak ±${B.maxLockDeg}° dan oshmaydi`);

head('2. 200 km/soat burilish (≈ 3.2 g, 15 s, balonlar ishchi oynadan): har bir balon');
const ty = freshTyres('medium');
ty.tempW.fill(100);
const c200 = steadyCorner(B, 200, 3.2, 15, DEFAULT_MODS, (c) => updateTyres(ty, 1 / 60, c, 0));
console.log(`  ${''.padEnd(22)}${W.map((w) => w.padStart(9)).join('')}`);
row('sirpanish burchagi α', c200.wheelSlip.map((a) => a * DEG), 2, '°');
row('vertikal yuk', c200.wheelLoad.map((f) => f / G), 0, 'kg');
row('yon kuch Fy', c200.wheelFy.map((f) => f / 1000), 2, 'kN');
row('harorat', ty.tempW, 1, '°C');
row('ishqalanish quvvati', c200.wheelWork.map((p) => p / 1000), 1, 'kW');
console.log(`  burilish chapga: tashqi = o‘ng balonlar (FR, RR). Kuzov og‘ishi ${c200.rollDeg.toFixed(2)}°`);
console.log(`${ok(c200.wheelLoad[1] > c200.wheelLoad[0] * 1.3 && c200.wheelLoad[3] > c200.wheelLoad[2] * 1.3)} tashqi balonlar aniq ko‘proq yuklangan`);

head('3. Maksimal g: yangi balonlar va 70 % yeyilgan balonlar (yordamchilar o‘chiq, sirpanmasdan)');
const worn = freshTyres('medium'); worn.wearW.fill(0.7); worn.wear = 0.7; worn.tempW.fill(105); worn.temp = 105;
const wornMods = { ...DEFAULT_MODS, gripW: tyreGripW(worn, [0, 0, 0, 0]), slideCond: slideCondition(worn, 0) };
console.log(`  70 % yeyilishda tutish ${(100 - wearGripLoss(0.7) * 100).toFixed(1)} % (0–60 % → −5 %, 60–80 % → −10 %, 80 % dan keyin jarlik)`);
for (const [name, kmh, lo, hi] of [['sekin', 100, 2.0, 2.5], ['o‘rta', 175, 3.0, 3.5], ['tez', 250, 4.0, 4.5]] as const) {
  const f = cornerBandTest(B, kmh).g, w = cornerBandTest(B, kmh, wornMods).g;
  console.log(`${ok(f >= lo - 0.1 && f <= hi + 0.1)} ${name.padEnd(6)} ${String(kmh).padStart(3)} km/soat   yangi ${f.toFixed(2)} g   70 % yeyilgan ${w.toFixed(2)} g (${((w / f - 1) * 100).toFixed(1)} %)   maqsad ${lo}–${hi} g`);
}

head('4. Yeyilish: Medium, Neon Bay (5.0 km) 10 aylana, 100 % poyga masofasi — ehtiyotkor va agressiv haydash');
const nb = buildTrack(NEONBAY);
const runs: [string, Parameters<typeof tyreLaps>[4]][] = [
  ['ehtiyotkor (Expert AI, silliq pedal)', {}],
  ['agressiv (klaviatura pedali, kech tormoz, TC o‘rta)', { calib: 1.03, brake: 1, digital: true, assists: { steering: true, braking: true, traction: 1, autoGear: true } }],
];
const perLap: number[] = [];
for (const [name, o] of runs) {
  const laps = tyreLaps(nb, B, 10, 'medium', o);
  console.log(`  ${name}`);
  let prev = [0, 0, 0, 0];
  for (const l of laps) {
    const d = l.wearW.map((w, i) => (w - prev[i]) * 100); prev = l.wearW;
    if (l.lap <= 3 || l.lap === 10) console.log(`    ${String(l.lap).padStart(2)}-aylana ${l.time.toFixed(1)} s   yeyilish/aylana ${d.map((x) => x.toFixed(2).padStart(5)).join(' ')} %   jami ${l.wearW.map((x) => (x * 100).toFixed(1).padStart(5)).join(' ')} %   harorat ${l.tempW.map((x) => x.toFixed(0)).join('/')} °C${l.spins ? `   spin ${l.spins}` : ''}`);
  }
  const last = laps[laps.length - 1];
  perLap.push(Math.max(...last.wearW) / laps.length);
  console.log(`    o‘rtacha: eng ko‘p yeyilgan balon ${(perLap[perLap.length - 1] * 100).toFixed(2)} %/aylana → 100 % gacha ≈ ${(1 / perLap[perLap.length - 1]).toFixed(1)} aylana`);
}
console.log(`${ok(1 / perLap[0] >= 25 && 1 / perLap[0] <= 30)} Medium ehtiyotkor: ${(1 / perLap[0]).toFixed(1)} aylana (maqsad 25–30)`);
// (v50: traction control now keeps a lateral reserve on the rear (O'rta / Arkada) or holds the slip ratio (v2), so the
// "aggressive" run — keyboard pedals, TC Medium — slides less than before: more wear, but not +10 % any more)
const aggrMin = LEVEL.tcRearKeep > 0 || LEVEL.model === 2 ? 1.05 : 1.1;
console.log(`${ok(perLap[1] > perLap[0] * aggrMin)} agressiv haydash ko‘proq yeyadi: ×${(perLap[1] / perLap[0]).toFixed(2)} (kamida ×${aggrMin})`);
console.log('  boshqa aralashmalar (ehtiyotkor, 3 aylana o‘rtachasi; yomg‘ir balonlari ho‘l trekda):');
for (const [comp, wet] of [['soft', 0], ['hard', 0], ['inter', 0.5], ['wet', 1]] as [Compound, number][]) {
  const l = tyreLaps(nb, B, 3, comp, { wet });
  const per = (Math.max(...l[2].wearW) - Math.max(...l[0].wearW)) / 2;
  const [a, b] = TYRE_MODEL.lifeLaps[comp];
  const life = 1 / per;
  console.log(`${ok(life >= a * 0.93 && life <= b * 1.07)}   ${TYRES[comp].nameEn.padEnd(13)} ${life.toFixed(1)} aylana (maqsad ${a === b ? '≈ ' + a : a + '–' + b})${wet ? `, namlik ${wet * 100} %` : ''}`);
}
console.log('  "Shina yeyilishi": Real ×1 har qanday poyga uzunligida (O‘chiq ×0, ×2, ×3 — sozlamadan)');

head('5. Maksimal tezlik: min / muvozanatli / max qanot');
const wt = wingTopSpeedTest(BASE_CAR);
for (const [r, name] of [[wt[0], 'min qanot   '], [wt[1], 'muvozanatli '], [wt[2], 'max qanot   ']] as const) {
  console.log(`  ${name} ${r.corner.toFixed(1)} km/soat  ${(r.corner / wt[1].corner * 100).toFixed(1).padStart(5)} %   to‘g‘ri yo‘l rejimi ${r.straight.toFixed(1)}`);
}
console.log(`${ok(wt[2].corner / wt[1].corner >= 0.9)} max qanot ≥ 90 %`);

head('6. Snapshotlar (skrinshotlar uchun)');
const snap = (c: CarState) => ({
  u: c.u, v: c.v, r: c.r, ax: c.ax, ay: c.ay, steerAngle: c.steerAngle, rollDeg: c.rollDeg, pitchDeg: c.pitchDeg, turnRadius: Number.isFinite(c.turnRadius) ? c.turnRadius : 1e9,
  wheelLoad: c.wheelLoad, wheelSlip: c.wheelSlip, wheelFy: c.wheelFy, wheelFx: c.wheelFx, wheelCap: c.wheelCap, wheelCapLong: c.wheelCapLong, wheelSteer: c.wheelSteer,
  wheelMove: c.wheelMove, wheelSpeed: c.wheelSpeed, wheelRatio: c.wheelRatio, lockF: c.lockF, lockR: c.lockR, spin: c.spin, gear: c.gear, rpm: c.rpm, brake: c.brake, throttle: c.throttle,
});
const shots = {
  fast: snap(steadyCorner(B, 250, 4.2, 4)),
  straight: snap(steadyCorner(B, 250, 0, 3)),
  slow: snap(steadyCorner(B, 80, 2.1, 4)),
  c200: snap(c200),
  braking: snap(brakeSnapshot(B, 300, 0.5)),
};
for (const [k, s] of Object.entries(shots)) console.log(`  ${k.padEnd(9)} ${(s.u * 3.6).toFixed(0)} km/soat  ay ${(s.ay / G).toFixed(2)} g  ax ${(s.ax / G).toFixed(2)} g  yuk ${s.wheelLoad.map((f) => (f / G).toFixed(0)).join('/')} kg  α ${s.wheelSlip.map((a) => (a * DEG).toFixed(1)).join('/')}°  og‘ish ${s.rollDeg.toFixed(2)}°  pitch ${s.pitchDeg.toFixed(2)}°`);
const j = process.argv.indexOf('--json');
if (j > 0) writeFileSync(process.argv[j + 1], JSON.stringify(shots));

console.log(fail ? `\n${fail} ta tekshiruv o‘tmadi` : '\nHammasi OK');
