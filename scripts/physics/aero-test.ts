/**
 * npm run test:aero — active aero zones: every close of straight mode with its reason over 3 laps of Oydin Ko'rfaz
 * (Expert AI = the same "Avto aero" rules as the player's assist), and the zones of every circuit.
 */
import { buildTrack, type BuiltTrack } from '../../src/tracks/buildTrack';
import { createCarState, stepCar, DEFAULT_MODS, type CarInput } from '../../src/physics/carPhysics';
import { AIDriver } from '../../src/ai/driver';
import { AERO_LOG } from '../../src/physics/activeAero';
import { BASE_CAR } from '../../src/data/carSpec';
import type { TrackData } from '../../src/tracks/types';
import { TRACK as lazurit } from '../../src/data/tracks/lazurit';
import { TRACK as chimgan } from '../../src/data/tracks/chimgan';
import { TRACK as neonbay } from '../../src/data/tracks/neonbay';
import { TRACK as moonlit } from '../../src/data/tracks/moonlit_2026';
import { TRACK as greenwood } from '../../src/data/tracks/greenwood';
import { TRACK as shamolgoh } from '../../src/data/tracks/shamolgoh';
import { TRACK as chorsu } from '../../src/data/tracks/chorsu';
import { LINE_OPTS } from '../../src/tracks/racingLine';

const DT = 1 / 60;
const m = (x: number) => `${x.toFixed(0)} m`;

function drive(t: BuiltTrack, laps: number, disturb?: 'lift' | 'brake') {
  const car = createCarState(t, 5, t.racing.offset[2]);
  car.energyMode = 1;
  const ai = new AIDriver({ id: 0, car, spec: BASE_CAR, track: t, difficulty: 'expert', personality: { brake: 0, consistency: 1, aggression: 0 }, aggression: 0, calib: 1 });
  const inp: CarInput = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
  const mods = { ...DEFAULT_MODS, wingAllowed: true };
  AERO_LOG.on = true; AERO_LOG.events = [];
  const opens: { s: number }[] = [];
  let f = 0;
  for (let k = 0; k < 60 * 400 * laps && car.odometer < laps * t.length; k++) {
    if (f++ % 2 === 0) ai.plan({ others: [], time: car.time, started: true, far: false }, DT * 2);
    ai.control(DT, inp);
    // in the middle of each zone: lift completely and wiggle the wheel (must NOT close) — or brake 20 % (must close)
    if (disturb) {
      for (const [a, b] of t.wingZones) {
        const len = (b - a + t.length) % t.length, dd = (car.s - a + t.length) % t.length;
        if (dd > len * 0.4 && dd < len * 0.4 + 30) {
          if (disturb === 'lift') { inp.throttle = 0; inp.steer += 0.06 * Math.sin(car.time * 20); }
          else { inp.brake = 0.2; inp.throttle = 0; }
        }
      }
    }
    const was = car.wingOpen;
    stepCar(car, inp, DT, t, BASE_CAR, { steering: true, braking: true, traction: true, autoGear: true }, mods);
    if (!was && car.wingOpen) opens.push({ s: car.s });
  }
  AERO_LOG.on = false;
  return { closes: AERO_LOG.events.slice(), opens };
}

const id = process.argv.find((a) => a.startsWith('--track='))?.slice(8) ?? 'moonlit_2026';
const all: TrackData[] = [lazurit, chimgan, neonbay, moonlit, greenwood, shamolgoh, chorsu];
if (process.argv.includes('--zones')) {
  console.log('=== Zones (centre-line metres) on every circuit; also with the old racing line, to show they no longer move ===');
  for (const d of all) {
    LINE_OPTS.legacy = true; const o = buildTrack({ ...d }); LINE_OPTS.legacy = false;
    const t = buildTrack({ ...d });
    const z = t.wingZones.map(([a, b]) => {
      const len = (b - a + t.length) % t.length;
      let maxK = 0; for (let s = 0; s <= len; s += t.spacing) maxK = Math.max(maxK, Math.abs(t.curv[Math.floor(((a + s) % t.length) / t.spacing) % t.n]));
      // first braking point (racing line, heavy brake) after the zone start
      let brakeAt = -1; for (let s = 0; s < len + 300; s += t.spacing) { const i = Math.floor(((a + s) % t.length) / t.spacing) % t.n; if (t.racing.zone[i] === 2) { brakeAt = s; break; } }
      return `${m(a)}→${m(b)} (${m(len)}, R min ${maxK > 0 ? (1 / maxK).toFixed(0) : '∞'} m, braking ${brakeAt < 0 ? '-' : brakeAt <= len ? `${m(len - brakeAt)} before the end` : `${m(brakeAt - len)} after the end`})`;
    });
    const same = JSON.stringify(o.wingZones.map((q) => q.map(Math.round))) === JSON.stringify(t.wingZones.map((q) => q.map(Math.round)));
    console.log(`${d.name.padEnd(28)} ${same ? 'same with the old line' : 'MOVED with the line'}\n   ${z.join('\n   ')}`);
  }
}
const d = all.find((x) => x.id === id)!;
const t = buildTrack(d);
console.log(`\n=== ${d.name}: 3 laps, Expert AI (= "Avto aero"), zones ${t.wingZones.map(([a, b]) => `${m(a)}→${m(b)}`).join(', ')} ===`);
const r = drive(t, 3);
const L = t.length;
let early = 0;
for (const e of r.closes) {
  const toEnd = e.zone ? (e.zone[1] - e.s + L) % L : NaN;
  const before = e.zone && toEnd < L / 2 && toEnd > 5;
  if (before && e.reason !== 'brake' && e.reason !== 'collision') early++;
  console.log(`  close: ${e.reason.padEnd(9)} at ${m(e.s).padStart(7)}  zone ${e.zone ? `${m(e.zone[0])}→${m(e.zone[1])}` : '-'}  ${e.zone ? (before ? `${m(toEnd)} BEFORE the end line` : 'at / after the end line') : ''}`);
}
console.log(`opens ${r.opens.length}, closes ${r.closes.length}, closed early without braking: ${early}`);

for (const dist of ['lift', 'brake'] as const) {
  const q = drive(t, 1, dist);
  console.log(`\n${dist === 'lift' ? 'Mid-zone: throttle off 30 m + steering wiggle' : 'Mid-zone: brake 20 %'} (1 lap): ` + q.closes.map((e) => `${e.reason} at ${m(e.s)}`).join(', '));
}
