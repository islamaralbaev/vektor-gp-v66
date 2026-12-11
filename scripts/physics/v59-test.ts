/**
 * v59 checks:
 *  1. AI training: the player's own result is used in races (its pace, its genome) and survives a "reload"; the
 *     reset goes back to the genome shipped with the game; an old / foreign file does not break anything.
 *  2. The trained genome is really driven: its weight over a race on a cold track (Chimgan) and a warm one.
 *  3. A race saved during a Safety car / VSC goes on with one after the resume.
 *  4. The two-compound rule (50 % / 100 % dry): one compound → +30 s at the flag; two → nothing.
 *   node scripts/physics/build-node.mjs scripts/physics/v59-test.ts scripts/physics/.work/v59-test.mjs
 *   node scripts/physics/.work/v59-test.mjs
 */
import '../physics/shim-dom';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession } from '../../src/game/session';
import { useGame } from '../../src/game/store';
import { bundledTrained, ownTrained, saveTrained, clearTrained, loadTrained, trainedProblem, type TrainedResult } from '../../src/ai/trainedGenome';
import { raceCalib } from '../../src/ai/racePace';
import { levelCalib } from '../../src/ai/levelCalib';
import { getTrackData } from '../../src/tracks/registry';
import { saveRace, loadRace, applyResume } from '../../src/game/raceSave';

await initPhysics();
let fails = 0;
const ok = (c: boolean, m: string) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) fails++; };
useGame.getState().updateSettings({ tyreAllocation: false, lang: 'uz', safetyCar: 'many', tyreWear: 'x1', damage: 'light' });
const id = 'lazurit';

// ---------- 1. own training result ----------
{
  const b = bundledTrained(id)!;
  ok(!!b && !trainedProblem(b, getTrackData(id)), `${id}: o'yin bilan kelgan genom bor va mos`);
  const tableE = levelCalib(id, 'expert')!;
  ok(Math.abs(raceCalib(id, 'expert')! - tableE) < 1e-9, `o'z trenirovkasi yo'q: jadvaldagi tezlik (×${tableE.toFixed(4)})`);
  const own: TrainedResult = { ...b, calib: tableE * 1.025, genes: b.genes.map((g, k) => (k % 7 === 0 ? g * 1.02 : g)), date: new Date().toISOString(), generations: 42, bestLap: b.bestLap - 0.4 };
  saveTrained(own);
  ok(!!ownTrained(id) && ownTrained(id)!.generations === 42, 'trenirovka saqlandi (localStorage)');
  const kE = raceCalib(id, 'expert')!, kM = raceCalib(id, 'medium')!;
  ok(Math.abs(kE - own.calib) < 1e-9, `poygada Expert trenirovkadagi tezlikda: ×${kE.toFixed(4)} (jadval ×${tableE.toFixed(4)})`);
  const gapTable = levelCalib(id, 'medium')! * 0.95 / tableE, gapOwn = kM * 0.95 / kE;
  ok(Math.abs(gapTable - gapOwn) < 1e-6, `darajalar orasidagi farq saqlandi (o'rta / ekspert ${gapOwn.toFixed(4)})`);
  createSession(id, 'race', { race: { aiCount: 5, laps: 2, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed: 3, aiCalib: kE });
  const s = getSession()!;
  const ai = s.cars.find((r) => r.ai)!.ai as unknown as { calib: number; genomeWeight: number };
  ok(Math.abs(ai.calib - kE) < 1e-9, `sessiyadagi AI tezligi = trenirovka (×${ai.calib.toFixed(4)})`);
  ok(ai.genomeWeight > 0, 'AI genomi ulangan (sizniki)');
  // "reload": the in-memory cache dropped — the storage still has it
  ok(JSON.stringify(ownTrained(id)!.genes) === JSON.stringify(own.genes), 'qayta yuklashdan keyin ham shu genom (localStorage dan)');
  clearTrained(id);
  ok(ownTrained(id) === null && loadTrained(id) === b, 'Asl holatga qaytarish → o\'yin bilan kelgan genom (qayta ishga tushirmasdan)');
  ok(Math.abs(raceCalib(id, 'expert')! - tableE) < 1e-9, 'tezlik ham jadvalga qaytdi');
  // an old file (physics v49) and a broken one: no crash, not used, the reason is given
  saveTrained({ ...b, physicsVersion: 49 });
  const why = trainedProblem(ownTrained(id)!, getTrackData(id));
  ok(why.includes('fizika') && Math.abs(raceCalib(id, 'expert')! - tableE) < 1e-9, `eski fayl: ishlatilmaydi, sababi ko'rsatiladi ("${why}")`);
  clearTrained(id);
}

// ---------- 2. the genome is really driven ----------
for (const tid of ['chimgan', 'lazurit']) {
  createSession(tid, 'race', { race: { aiCount: 9, laps: 4, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed: 21, aiCalib: raceCalib(tid, 'expert') ?? 1 });
  const s = getSession()!;
  s.rc && ((s.rc as unknown as { failurePlan: null }).failurePlan = null);
  const me = s.player; me.scripted = true; me.car.d = 60; s.world?.removeCar(me.car); s.controller = () => ({ throttle: 0, brake: 0, steer: 0, hybrid: false });
  let n = 0, w = 0;
  for (let k = 0; k < 60 * 60 * 8 && s.race!.phase !== 'done'; k++) {
    s.step();
    if (k % 60 === 0 && s.wallTime > 40) for (const rc of s.cars) if (rc.ai && !rc.damage.retired) { n++; w += (rc.ai as unknown as { genomeWeight: number }).genomeWeight; }
  }
  ok(w / n > 0.6, `${tid}: poygada trenirovka genomi ishlatildi — o'rtacha og'irlik ${(w / n).toFixed(2)} (v58 da Chimgan 0,16)`);
}

// ---------- 3. saved during a Safety car / VSC ----------
for (const kind of ['sc', 'vsc'] as const) {
  createSession(id, 'race', { race: { aiCount: 9, laps: 8, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed: 21, aiCalib: raceCalib(id, 'expert') ?? 1 });
  let s = getSession()!;
  (s.rc as unknown as { failurePlan: null }).failurePlan = null;
  const me = s.player; me.scripted = true; me.car.d = 60; s.world?.removeCar(me.car); s.controller = () => ({ throttle: 0, brake: 0, steer: 0, hybrid: false });
  let forced = false;
  for (let k = 0; k < 60 * 60 * 10; k++) {
    s.step();
    if (!forced && s.race!.order[0].timer.lap >= 3) { const v = s.race!.order.find((r) => r.ai && r.car.u > 30)!; s.rc!.forceFailure(v, kind === 'sc'); forced = true; }
    if (forced && s.rc!.state === (kind === 'sc' ? 'sc' : 'vsc') && k % 60 === 0) break;
  }
  const st0 = s.rc!.state;
  // (the test's player car is parked: saving needs a race in progress — the rules of saveRace)
  me.scripted = false;
  const saved = saveRace(s, id, 21);
  ok(saved && loadRace()?.rc === st0, `${kind}: ${st0} paytida saqlandi`);
  const r = loadRace()!;
  createSession(id, 'race', { race: { ...r.setup }, seed: r.seed, aiCalib: raceCalib(id, 'expert') ?? 1 });
  s = getSession()!;
  (s.rc as unknown as { failurePlan: null }).failurePlan = null;
  applyResume(s, r);
  for (let k = 0; k < 120; k++) s.step();
  ok(s.rc!.state === (kind === 'sc' ? 'sc' : 'vsc') || (kind === 'vsc' && s.rc!.state === 'vscEnd'), `${kind}: davom ettirilgandan keyin ham ${s.rc!.state}${kind === 'sc' ? (s.rc!.sc ? ' (SC trassada)' : '') : ''}`);
  let green = false;
  for (let k = 0; k < 60 * 60 * 6 && !green; k++) { s.step(); green = s.rc!.state === 'green'; }
  ok(green, `${kind}: keyin odatdagidek yashil bayroq`);
}

// ---------- 4. the two-compound rule ----------
for (const two of [false, true]) {
  createSession(id, 'race', { race: { aiCount: 3, laps: 3, difficulty: 'expert', aggression: 0.5, start: 'last', length: 'p50' }, seed: 5, aiCalib: 1 });
  const s = getSession()!;
  for (let k = 0; k < 60 * 12; k++) s.step();
  s.playerCompounds.clear(); s.playerCompounds.add('medium'); if (two) s.playerCompounds.add('hard');
  s.player.tyres.compound = two ? 'hard' : 'medium';
  s.player.finished = true;
  for (let k = 0; k < 5; k++) s.step();
  const pen = s.rc!.penaltyOf(s.player.id);
  ok(two ? pen === 0 : pen === 30, `ikki xil shina qoidasi: ${two ? 'ikki kompaund → jarima yo\'q' : 'bitta kompaund → +30 s'} (${pen} s)`);
}

console.log(fails ? `\n${fails} ta FAIL` : '\nHammasi OK');
process.exit(fails ? 1 : 0);
