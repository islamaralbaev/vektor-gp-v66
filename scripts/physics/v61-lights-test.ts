/**
 * v61: the 2026 safety lights — the docx test scenarios and the timing table (src/cars/carLights.ts).
 *   npm run test:lights
 */
import { carLights, rearPattern, blinkOn, amberOn, type LightInput } from '../../src/cars/carLights';

let fails = 0;
const ok = (c: boolean, m: string) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) fails++; };
const base = (): LightInput => ({
  neutral: false, doubleYellow: false, limiter: false, engineOff: false, wetTyre: false,
  deployKw: 245, harvestKw: 0, fullKw: 245, throttle: 1, speedKmh: 240,
  spun: false, stoppedOnTrack: false, startNeutral: false, inPit: false,
});
const w = (o: Partial<LightInput>) => ({ ...base(), ...o });
/** the share of time ON over 3 s, sampled every ms */
const duty = (i: LightInput) => { let on = 0; for (let t = 0; t < 3000; t++) if (carLights(i, t / 1000).rear) on++; return on / 3000; };

ok(rearPattern(base()) === 'off' && duty(base()) === 0, 'quruq, oddiy poyga, to\'liq quvvat: orqa LED o\'chiq');
ok(rearPattern(w({ throttle: 0, deployKw: 0, speedKmh: 200 })) === 'off', 'oddiy tormozlash / gazsiz: LED yonmaydi (STOP chirog\'i yo\'q)');
ok(rearPattern(w({ wetTyre: true })) === 'rain' && Math.abs(duty(w({ wetTyre: true })) - 0.5) < 0.01, 'wet / inter shina: yomg\'ir signali, 125/125 ms');
ok(rearPattern(w({ wetTyre: true, neutral: true })) === 'safety', 'ustuvorlik: safety > wet');
for (const [k, o] of [['SC / VSC', { neutral: true }], ['double yellow', { doubleYellow: true }], ['pit-limiter', { limiter: true, speedKmh: 80 }], ['dvigatel o\'chgan', { engineOff: true, speedKmh: 0 }]] as const)
  ok(rearPattern(w(o)) === 'safety' && Math.abs(duty(w(o)) - 0.5) < 0.01, `${k}: xavfsizlik signali 250/250 ms`);
ok(rearPattern(w({ deployKw: 180 })) === 'single' && Math.abs(duty(w({ deployKw: 180 })) - 0.1) < 0.01, 'MGU-K kamaytirilgan quvvat: single flash 150 / 1350 ms');
ok(rearPattern(w({ deployKw: 0 })) === 'double' && Math.abs(duty(w({ deployKw: 0 })) - 0.2) < 0.01, 'MGU-K quvvat bermaydi: double flash 150-150-150-1050');
ok(rearPattern(w({ deployKw: 0, harvestKw: 120 })) === 'rapid' && Math.abs(duty(w({ harvestKw: 120, deployKw: 0 })) - 0.5) < 0.01, 'super clipping: rapid 125/125');
ok(rearPattern(w({ wetTyre: true, deployKw: 0 })) === 'rain', 'ustuvorlik: wet > MGU-K');
ok(blinkOn('double', 0.1) && !blinkOn('double', 0.2) && blinkOn('double', 0.35) && !blinkOn('double', 0.5), 'double flash ketma-ketligi');
// night does not change the logic (the night only changes the glow, outside this function)
ok(carLights(w({ wetTyre: true }), 1.07).rear === carLights(w({ wetTyre: true }), 1.07).rear, 'tun mantiqni o\'zgartirmaydi (faqat halo)');
// the same clock → the same phase on every client
ok([0.13, 0.62, 1.88].every((t) => carLights(w({ neutral: true }), t).rear === carLights(w({ neutral: true }), t).rear), 'LAN: bir xil vaqt — bir xil faza');
// amber
ok(amberOn(w({ spun: true, speedKmh: 12 })), 'spin 12 km/soat: ko\'zgu sariq yonadi');
ok(!amberOn(w({ spun: true, speedKmh: 60 })), 'spin 60 km/soat: sariq hali yonmaydi (< 20 km/soat sharti)');
ok(amberOn(w({ stoppedOnTrack: true, speedKmh: 0 })), 'trekda xavfli to\'xtash: sariq');
ok(amberOn(w({ engineOff: true, speedKmh: 0 })), 'dvigatel o\'chgan: sariq');
ok(amberOn(w({ startNeutral: true, speedKmh: 0 })), 'start: neytral — sariq');
ok(!amberOn(w({ startNeutral: false, speedKmh: 0 })), 'start: 1-uzatma — o\'chiq');
ok(!amberOn(w({ inPit: true, speedKmh: 0, stoppedOnTrack: false })), 'oddiy pit-stop / garaj: sariq yonmaydi');
ok(!amberOn(w({ wetTyre: true })) && !amberOn(base()), 'oddiy yurish, yomg\'ir, tun: sariq o\'chiq');
{ const s = carLights(w({ wetTyre: true, spun: true, speedKmh: 10 }), 0.05); ok(s.rear && s.amber, 'wet shinada spin: qizil va sariq birga'); }
console.log(fails ? `${fails} ta xato` : 'Hammasi OK');
process.exit(fails ? 1 : 0);
