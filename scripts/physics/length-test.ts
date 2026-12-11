/**
 * v58 race length test: laps per circuit and length (305 km rule), full 25 % races on 8 circuits, a 100 % race on
 * one (pit stops, retirements, time per tick, memory), and save → resume mid-race.
 *   node scripts/physics/build-node.mjs scripts/physics/length-test.ts scripts/physics/.work/length-test.mjs
 *   node scripts/physics/.work/length-test.mjs [table|p25|p50|p100|resume] [tracks]
 */
import '../physics/shim-dom';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession, getBuiltTrack } from '../../src/game/session';
import { useGame } from '../../src/game/store';
import { levelCalib } from '../../src/ai/levelCalib';
import { RACE_LENGTHS, lapsFor, raceKm, lengthLabel, type RaceLength } from '../../src/game/raceLength';
import { saveRace, loadRace, applyResume } from '../../src/game/raceSave';

const what = (process.argv[2] ?? 'table,p25,p100,resume').split(',');
const ALL = ['lazurit', 'chimgan', 'greenwood', 'shamolgoh', 'neonbay', 'moonlit_2026', 'chorsu', 'chorsu_v2', 'alp_halqasi'];
const ids = (process.argv[3] ?? ALL.slice(0, 8).join(',')).split(',');
await initPhysics();
let fails = 0;
const ok = (c: boolean, m: string) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) fails++; };

if (what.includes('table')) {
  console.log('\nTrassa         uzunlik  ' + RACE_LENGTHS.map((l) => lengthLabel(l).padStart(16)).join(''));
  for (const id of ALL) {
    const L = getBuiltTrack(id).length;
    const cells = RACE_LENGTHS.map((len) => { const n = lapsFor(len, L); return `${n} (${raceKm(n, L).toFixed(1)} km)`.padStart(16); });
    console.log(`${id.padEnd(14)} ${(L / 1000).toFixed(3)} km ${cells.join('')}`);
    for (const [len, f] of [['p25', 0.25], ['p50', 0.5], ['p100', 1]] as [RaceLength, number][]) {
      const n = lapsFor(len, L), km = raceKm(n, L);
      // the rule: at least 304·f km, and one lap less would be short of it
      ok(km >= 304 * f - 1e-6 && raceKm(n - 1, L) < 304 * f, `${id} ${lengthLabel(len)}: ${n} aylana, ${km.toFixed(2)} km (≥ ${(304 * f).toFixed(1)}, ${n - 1} aylana ${raceKm(n - 1, L).toFixed(1)} km)`);
    }
  }
}

function runRace(id: string, len: RaceLength, opts: { resumeAt?: number; maxMin?: number } = {}) {
  useGame.getState().updateSettings({ tyreAllocation: false, lang: 'uz', safetyCar: 'real', tyreWear: 'real', damage: 'light' });
  const L = getBuiltTrack(id).length, laps = lapsFor(len, L);
  const mk = (seed: number) => {
    createSession(id, 'race', { race: { aiCount: 9, laps, length: len, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed, aiCalib: levelCalib(id, 'expert') ?? 1 });
    const s = getSession()!;
    const me = s.player; me.scripted = true; me.car.d = 60; s.world?.removeCar(me.car); s.controller = () => ({ throttle: 0, brake: 0, steer: 0, hybrid: false });
    return s;
  };
  let s = mk(33);
  const t0 = Date.now();
  const heap0 = process.memoryUsage().heapUsed;
  let resumed = false, ticks = 0, states = new Set<string>();
  const limit = (opts.maxMin ?? 200) * 60 * 60;
  for (let k = 0; k < limit && s.race!.phase !== 'done'; k++) {
    s.step(); ticks++;
    if (s.rc) states.add(s.rc.state);
    if (s.race!.cars.filter((rc) => rc !== s.player).every((rc) => rc.finished || rc.damage.retired)) break;
    if (opts.resumeAt && !resumed && (s.race!.order[0]?.timer.completedLaps.length ?? 0) >= opts.resumeAt) {
      // the player "left": the race is saved, a new session is built and put back into that state
      (s.player as { finished: boolean }).finished = false;
      const before = s.race!.order.filter((rc) => rc !== s.player).map((rc) => `${rc.id}:${rc.timer.completedLaps.length}`).join(' ');
      const savedOk = saveRace(s, id, s.seed);
      const r = loadRace()!;
      s = mk(r.seed);
      applyResume(s, r);
      s.race!.update(s.wallTime);
      const after = s.race!.order.filter((rc) => rc !== s.player).map((rc) => `${rc.id}:${rc.timer.completedLaps.length}`).join(' ');
      ok(savedOk && before === after, `${id}: saqlash → davom ettirish: tartib va aylanalar bir xil (${after.slice(0, 60)}…)`);
      resumed = true;
    }
  }
  const race = s.race!;
  const ai = race.cars.filter((rc) => rc !== s.player);
  const stops = ai.map((rc) => rc.pitStops ?? 0);
  const fin = ai.filter((rc) => rc.finished).length, ret = ai.filter((rc) => rc.damage.retired).length;
  return { laps, km: raceKm(laps, L), fin, ret, stops, secs: (Date.now() - t0) / 1000, msPerTick: (Date.now() - t0) / ticks, heapMB: (process.memoryUsage().heapUsed - heap0) / 1e6, states: [...states].join(','), raceMin: race.raceTime(ai[0].car) / 60 };
}

if (what.includes('p25')) for (const id of ids) {
  const r = runRace(id, 'p25', { maxMin: 60 });
  console.log(`${id} 25 %: ${r.laps} aylana ${r.km.toFixed(1)} km — marra ${r.fin}/9, chiqib ketgan ${r.ret}, pit-stoplar ${r.stops.join(',')} (o'rtacha ${(r.stops.reduce((a, b) => a + b, 0) / r.stops.length).toFixed(1)}), poyga ${r.raceMin.toFixed(1)} daq, holatlar ${r.states}, [${r.secs.toFixed(0)} s, ${r.msPerTick.toFixed(2)} ms/tick]`);
  ok(r.fin + r.ret === 9 && r.ret <= 1, `${id} 25 %: hamma marraga yetdi (chiqib ketgan ${r.ret})`);
  // 25 % ≈ 76 km (a sprint distance): one set lasts it, as in real sprints — 0 stops (1 after damage / a cheap SC stop)
  ok(Math.max(...r.stops) <= 1, `${id} 25 %: pit-stoplar 0–1 (${r.stops.join(',')})`);
}
if (what.includes('p50')) for (const id of ids.slice(0, 2)) {
  const r = runRace(id, 'p50', { maxMin: 100 });
  console.log(`${id} 50 %: ${r.laps} aylana ${r.km.toFixed(1)} km — marra ${r.fin}/9, chiqib ketgan ${r.ret}, pit-stoplar ${r.stops.join(',')}, poyga ${r.raceMin.toFixed(1)} daq, holatlar ${r.states}, [${r.secs.toFixed(0)} s, ${r.msPerTick.toFixed(2)} ms/tick]`);
  ok(r.fin + r.ret === 9 && r.ret <= 1, `${id} 50 %: hamma marraga yetdi`);
  ok(Math.max(...r.stops) <= 2 && r.stops.filter((x) => x >= 1).length >= 5, `${id} 50 %: pit-stoplar 1–2 (${r.stops.join(',')})`);
}
if (what.includes('p100')) {
  const id = ids[0];
  const r = runRace(id, 'p100', { maxMin: 200 });
  console.log(`${id} 100 %: ${r.laps} aylana ${r.km.toFixed(1)} km — marra ${r.fin}/9, chiqib ketgan ${r.ret}, pit-stoplar ${r.stops.join(',')}, poyga ${r.raceMin.toFixed(1)} daq, holatlar ${r.states}, [${r.secs.toFixed(0)} s, ${r.msPerTick.toFixed(2)} ms/tick, xotira +${r.heapMB.toFixed(0)} MB]`);
  ok(r.fin + r.ret === 9 && r.ret <= 1, `${id} 100 %: hamma marraga yetdi`);
  ok(Math.min(...r.stops) >= 1 && Math.max(...r.stops) <= 3, `${id} 100 %: pit-stoplar 1–3 (${r.stops.join(',')})`);
  ok(r.heapMB < 150, `${id} 100 %: xotira o'sishi ${r.heapMB.toFixed(0)} MB`);
}
if (what.includes('resume')) {
  const id = ids[0];
  const r = runRace(id, 'l10', { resumeAt: 4, maxMin: 30 });
  ok(r.fin + r.ret === 9, `${id}: davom ettirilgan poyga marragacha (${r.fin} marra, ${r.ret} chiqib ketgan)`);
}
console.log(fails ? `\n${fails} ta FAIL` : '\nHammasi OK');
process.exit(fails ? 1 : 0);
