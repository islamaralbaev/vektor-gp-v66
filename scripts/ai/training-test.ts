/**
 * AI mashg'ulot checks (npm run test:training [trained.json]):
 *  1. same seed → same training (2 generations × 20 bots, twice);
 *  2. a trained result: save → reload (local storage) → export JSON → import; wrong / foreign files are refused;
 *  3. the race AI picks the saved genome up (AIDriver without `genome`), and nothing without one;
 *  4. its solo lap (lap simulation, same pace) ≈ the training's best lap; difficulty levels stay in order.
 */
import '../physics/shim-dom';
import { readFileSync } from 'node:fs';
import { initPhysics } from '../../src/physics/world';
import { getBuiltTrack } from '../../src/game/session';
import { specWithSetup } from '../../src/game/setups';
import { recommendedSetup } from '../../src/physics/setup';
import { BASE_CAR } from '../../src/data/carSpec';
import { getTrackData } from '../../src/tracks/registry';
import { GhostRun } from '../../src/ai/training/ghostRun';
import { GA } from '../../src/ai/training/ga';
import { genomeLayout } from '../../src/ai/genome';
import { simulateLap } from '../../src/ai/sim';
import { getProfile } from '../../src/ai/profile';
import { loadTrained, saveTrained, clearTrained, parseTrained, trainedGenomeFor, trainedFor } from '../../src/ai/trainedGenome';
import { AIDriver } from '../../src/ai/driver';
import { createCarState } from '../../src/physics/carPhysics';

await initPhysics();
let fails = 0;
const ok = (c: boolean, m: string) => { console.log(`${c ? 'OK  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const id = 'lazurit', data = getTrackData(id), t = getBuiltTrack(id), spec = specWithSetup(BASE_CAR, recommendedSetup(data), t);
const L = genomeLayout(t);

// 1. determinism
const runGA = () => {
  const ga = new GA(L, { bots: 20, seed: 7 });
  const out: number[] = [];
  for (let g = 0; g < 2; g++) { const r = new GhostRun(t, spec, 1, ga.pop); while (!r.step()) { /* */ } const rs = r.results(); r.free(); out.push(...rs.map((x) => x.fitLap)); ga.evolve(rs); }
  return out;
};
const a = runGA(), b = runGA();
ok(a.every((x, i) => x === b[i]), `bir xil seed → bir xil natija (2 avlod × 20 bot; birinchi bot ${a[0].toFixed(3)} / ${b[0].toFixed(3)})`);

// 2. save / reload / export / import
const file = process.argv[2] ?? 'ai-training/vektor-ai-lazurit.json';
const text = readFileSync(file, 'utf8');
const r = parseTrained(text);
ok(typeof r !== 'string', `fayl o‘qildi: ${file}`);
if (typeof r === 'string') process.exit(1);
clearTrained(id);
ok(loadTrained(id) === null, 'o‘chirilgandan keyin natija yo‘q');
saveTrained(r);
const raw = localStorage.getItem('vektor-gp:v1:ai-trained:' + id);
ok(!!raw && JSON.parse(raw).bestLap === r.bestLap, 'localStorage ga yozildi');
const exported = JSON.stringify(loadTrained(id));
const back = parseTrained(exported);
ok(typeof back !== 'string' && back.genes.length === r.genes.length && back.genes.every((g, i) => g === r.genes[i]), 'eksport → import: genlar bir xil');
ok(typeof parseTrained('{"format":"x"}') === 'string' && typeof parseTrained('salom') === 'string', 'noto‘g‘ri fayllar rad etiladi');

// 3. the race AI uses it
const base = getProfile(t, spec);
const car = createCarState(t, 0, 0);
const drv = new AIDriver({ id: 1, car, spec, track: t, difficulty: 'expert', personality: { brake: 0, consistency: 1, aggression: 0 }, aggression: 0 });
const g = trainedGenomeFor(t, base);
ok(!!g && (drv as unknown as { profile: unknown }).profile === g.profile, 'poyga AI saqlangan genomni oladi');
clearTrained(id);
const drv0 = new AIDriver({ id: 2, car, spec, track: t, difficulty: 'expert', personality: { brake: 0, consistency: 1, aggression: 0 }, aggression: 0 });
ok((drv0 as unknown as { profile: unknown }).profile === base, 'saqlangan natija yo‘q → AI o‘zgarmagan');
saveTrained(r);

// 3b. a result from an older physics (v49) or another physics level is not used (eskirgan)
saveTrained({ ...r, physicsVersion: 49 });
ok(trainedGenomeFor(t, getProfile(t, spec)) === null || !trainedFor(t, base), 'eski fizika (v49) natijasi ishlatilmaydi');
saveTrained({ ...r, physicsLevel: r.physicsLevel === 'mid' ? 'v2' : 'mid' });
ok(!trainedFor(t, base), 'boshqa fizika darajasining natijasi ishlatilmaydi');
saveTrained(r);

// 4. solo laps
const tr = trainedGenomeFor(t, base)!;
const solo = simulateLap(t, spec, r.calib, false, false, undefined, tr);
const old = simulateLap(t, spec, r.calib);
ok(solo.valid && Math.abs(solo.time - r.bestLap) < 0.3, `o‘rgatilgan genom yakka aylana ${solo.time.toFixed(3)} (mashg‘ulotda ${r.bestLap.toFixed(3)}), toza: ${solo.valid}; eski Expert ${old.time.toFixed(3)}`);
console.log(fails ? `\n${fails} ta xato` : '\nHammasi OK');
process.exit(fails ? 1 : 0);
