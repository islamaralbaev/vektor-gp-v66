/**
 * Headless ghost training (same code as the "AI mashg'ulot" screen: GA + GhostRun), single thread.
 * node … train.mjs [trackId=lazurit] [minutes=30] [seed=1] [bots=100]
 * Writes scripts/ai/.work/trained-<track>.json (a TrainedResult, importable in the game) and prints best / avg per generation.
 */
import '../physics/shim-dom';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { initPhysics } from '../../src/physics/world';
import { getBuiltTrack } from '../../src/game/session';
import { specWithSetup } from '../../src/game/setups';
import { recommendedSetup } from '../../src/physics/setup';
import { BASE_CAR } from '../../src/data/carSpec';
import { getTrackData } from '../../src/tracks/registry';
import { GhostRun, TRAIN_CONDS, type BotResult } from '../../src/ai/training/ghostRun';
import { GA } from '../../src/ai/training/ga';
import { genomeLayout } from '../../src/ai/genome';
import { calibrate } from '../../src/ai/sim';
import { levelCalib } from '../../src/ai/levelCalib';
import { hashTrackGeometry } from '../../src/game/ghost';
import { getPhysicsLevel, PHYSICS_VERSION } from '../../src/physics/physicsLevel';
import { TRAINED_FORMAT, type TrainedResult } from '../../src/ai/trainedGenome';

await initPhysics();
const id = process.argv[2] ?? 'lazurit', minutes = +(process.argv[3] ?? 30), seed = +(process.argv[4] ?? 1), bots = +(process.argv[5] ?? 100);
const data = getTrackData(id), t = getBuiltTrack(id), spec = specWithSetup(BASE_CAR, recommendedSetup(data), t);
const target = data.gameplay?.expertLapTarget ?? 0;
const cal0 = calibrate(t, spec, target);
// v56: trained at the pace the Expert AI really drives on this circuit (the level table), not the old lap target
const kExpert = levelCalib(id, 'expert');
const cal = kExpert ? { calib: kExpert, lap: cal0.lap } : cal0;
const L = genomeLayout(t);
console.log(`trek ${id}, fizika ${getPhysicsLevel()}, ${bots} bot, seed ${seed}, ${minutes} daq; eski Expert ${cal.lap.time.toFixed(3)} (calib ${cal.calib.toFixed(4)}), maqsad ${target}; genlar ${L.size} (${L.corners.length} burilish, ${L.straights.length} to'g'ri)`);
const ga = new GA(L, { bots, seed });
const ROBUST = process.env.ROBUST === '1';
// the condition lap is slower by nature: only its penalties count (a DNF = +120 s); clean = clean in both laps
const merge = (a: BotResult, b: BotResult): BotResult => ({
  ...a,
  fit: a.fit.map((x, s) => x + (isFinite(b.lap) && isFinite(b.sectors[s]) ? b.fit[s] - b.sectors[s] : 40)),
  fitLap: 0, trackLimits: a.trackLimits + b.trackLimits, walls: a.walls + b.walls, spins: a.spins + b.spins,
  clean: a.clean && b.clean,
});
const T0 = Date.now();
let simTotal = 0;
const fin = (x: number) => (Number.isFinite(x) ? +x.toFixed(3) : 0);
const history: TrainedResult['history'] = [];
const out = `scripts/ai/.work/trained-${id}${process.env.TAG ?? ''}.json`;
mkdirSync('scripts/ai/.work', { recursive: true });
const save = () => {
  const b = ga.best!;
  const r: TrainedResult = {
    format: TRAINED_FORMAT, version: 1, trackId: id, trackHash: hashTrackGeometry(data), trackName: data.name, signature: L.signature,
    physicsLevel: getPhysicsLevel(), physicsVersion: PHYSICS_VERSION, calib: cal.calib, genes: Array.from(b.genes, (x) => +x.toFixed(4)), bestLap: b.lap, bestSectors: b.sectors,
    oldExpertLap: cal.lap.time, targetLap: target, generations: ga.gen, minutes: +((Date.now() - T0) / 60000).toFixed(1), seed, history, date: new Date().toISOString(),
  };
  writeFileSync(out, JSON.stringify(r));
};
while ((Date.now() - T0) / 60000 < minutes) {
  const g0 = Date.now();
  // v56 (ROBUST=1): every genome drives the hot flying lap AND one hard condition (cold out-lap, worn tyres, full
  // fuel + ERS off, QUALY, 60 % worn — in turn) with the big penalties; the fitness is the sum, clean = clean in both
  const run = new GhostRun(t, spec, cal.calib, ga.pop, 200, ROBUST ? TRAIN_CONDS[0] : null);
  while (!run.step()) { /* */ }
  let rs = run.results(); simTotal += run.time; run.free();
  if (ROBUST) {
    const cond = TRAIN_CONDS[1 + (ga.gen % (TRAIN_CONDS.length - 1))];
    const run2 = new GhostRun(t, spec, cal.calib, ga.pop, 200, cond);
    while (!run2.step()) { /* */ }
    const r2 = run2.results(); simTotal += run2.time; run2.free();
    rs = rs.map((a, k): BotResult => { const m = merge(a, r2[k]); m.fitLap = m.fit[0] + m.fit[1] + m.fit[2]; return m; });
  }
  const st = ga.evolve(rs);
  const el = (Date.now() - T0) / 1000;
  history.push({ gen: st.gen, best: fin(st.best), avg: fin(st.avg), bestClean: fin(st.bestClean), t: Math.round(el) });
  const inc = rs.reduce((a, r) => [a[0] + r.trackLimits, a[1] + r.walls, a[2] + r.spins], [0, 0, 0]);
  console.log(`avlod ${String(st.gen).padStart(3)}  best ${st.best.toFixed(3)}  avg ${st.avg.toFixed(3)}  toza ${st.clean}/${bots} dnf ${st.dnf}  limit/devor/spin ${inc.join('/')}  hamma vaqt eng yaxshi ${ga.best?.lap.toFixed(3)}  sektorlar ${ga.bestSectors.map((x) => x.toFixed(3)).join(' ')}  ${(run.time * 1000 / (Date.now() - g0)).toFixed(1)}× real  ${el.toFixed(0)} s`);
  if (ga.best) save();
}
// v56: the final genome must be clean in EVERY condition — the all-time best and the current elites are checked, the
// fastest hot lap among the all-clean ones is saved (none clean everywhere = the file is marked unsafe)
if (ROBUST && ga.best) {
  const cands = [Float32Array.from(ga.best.genes), ...ga.pop.slice(0, 11).map((g) => Float32Array.from(g))];
  const ok = cands.map(() => true), hot: number[] = cands.map(() => Infinity);
  for (const cond of TRAIN_CONDS) {
    const r = new GhostRun(t, spec, cal.calib, cands, 200, cond);
    while (!r.step()) { /* */ }
    r.results().forEach((x, k) => { if (!x.clean) ok[k] = false; if (cond.name === 'hot') hot[k] = x.lap; });
    r.free();
  }
  let pick = -1;
  cands.forEach((_, k) => { if (ok[k] && (pick < 0 || hot[k] < hot[pick])) pick = k; });
  console.log(`tekshiruv (${TRAIN_CONDS.map((c) => c.name).join(', ')}): hamma sharoitda toza ${ok.filter(Boolean).length}/${cands.length}` + (pick >= 0 ? `, tanlandi #${pick} ${hot[pick].toFixed(3)}` : ' — XAVFSIZ GENOM YO‘Q'));
  if (pick >= 0) { ga.best = { ...ga.best, genes: cands[pick], lap: hot[pick] }; save(); }
  else { const r = JSON.parse(readFileSync(out, 'utf8')); r.unsafe = true; writeFileSync(out, JSON.stringify(r)); }
}
console.log(`TAYYOR: ${ga.gen} avlod, ${((Date.now() - T0) / 60000).toFixed(1)} daq, o'rtacha tezlik ×${(simTotal / ((Date.now() - T0) / 1000)).toFixed(2)} (1 oqim). Eng yaxshi toza aylana ${ga.best?.lap.toFixed(3)} (avlod ${ga.best?.gen}), sektorlar ${ga.best?.sectors.map((x) => x.toFixed(3)).join(' ')}; eski Expert ${cal.lap.time.toFixed(3)}, maqsad ${target}. → ${out}`);
