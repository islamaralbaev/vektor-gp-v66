/**
 * v56: a trained genome checked in every training condition (hot, cold out-lap, worn 45 %, full fuel + ERS off,
 * QUALY, worn 60 %) — also scaled back towards the standard AI (×0.75, ×0.5, ×0.25, ×0 = standard). The strongest
 * scale that is clean everywhere is written back into the file (`scale`, genes scaled); none = `unsafe: true`.
 *   node scripts/physics/build-node.mjs scripts/ai/genome-verify.ts scripts/ai/.work/genome-verify.mjs
 *   node scripts/ai/.work/genome-verify.mjs <track> [file]
 */
import '../physics/shim-dom';
import fs from 'node:fs';
import { initPhysics } from '../../src/physics/world';
import { getBuiltTrack } from '../../src/game/session';
import { specWithSetup } from '../../src/game/setups';
import { recommendedSetup } from '../../src/physics/setup';
import { BASE_CAR } from '../../src/data/carSpec';
import { GhostRun, TRAIN_CONDS } from '../../src/ai/training/ghostRun';
import { genomeLayout } from '../../src/ai/genome';
import type { TrainedResult } from '../../src/ai/trainedGenome';

await initPhysics();
const id = process.argv[2], file = process.argv[3] ?? `scripts/ai/.work/trained-${id}-v56.json`;
const r = JSON.parse(fs.readFileSync(file, 'utf8')) as TrainedResult & { scale?: number; genes0?: number[]; conds?: unknown };
const t = getBuiltTrack(id), spec = specWithSetup(BASE_CAR, recommendedSetup(t.data), t), L = genomeLayout(t);
const genes = r.genes0 ?? r.genes;
const SCALES = [1, 0.75, 0.5, 0.25, 0];
const cands = SCALES.map((s) => Float32Array.from(genes, (g, k) => L.neutral[k] + s * (g - L.neutral[k])));
const ok = SCALES.map(() => true), hot = SCALES.map(() => Infinity);
const detail: string[][] = SCALES.map(() => []);
for (const cond of TRAIN_CONDS) {
  const run = new GhostRun(t, spec, r.calib, cands, 200, cond);
  while (!run.step()) { /* */ }
  run.results().forEach((x, k) => {
    if (!x.clean) { ok[k] = false; detail[k].push(`${cond.name}: limit ${x.trackLimits} devor ${x.walls} spin ${x.spins}${isFinite(x.lap) ? '' : ' DNF'}`); }
    if (cond.name === 'hot') hot[k] = x.lap;
  });
  run.free();
}
SCALES.forEach((s, k) => console.log(`${id} ×${s.toFixed(2)}  issiq aylana ${hot[k].toFixed(3)}  ${ok[k] ? 'hamma sharoitda TOZA' : 'xato: ' + detail[k].join('; ')}`));
const pick = SCALES.findIndex((s, k) => ok[k] && s > 0);
const outR = { ...r, genes0: genes, conds: TRAIN_CONDS.map((c) => c.name), standardOk: ok[SCALES.length - 1], standardLap: hot[SCALES.length - 1] } as TrainedResult & Record<string, unknown>;
if (pick >= 0) { outR.genes = Array.from(cands[pick], (x) => +x.toFixed(4)); outR.scale = SCALES[pick]; outR.bestLap = hot[pick]; delete outR.unsafe; console.log(`${id}: tanlandi ×${SCALES[pick]} (${hot[pick].toFixed(3)} s, standart ${hot[SCALES.length - 1].toFixed(3)})`); }
else { outR.unsafe = true; console.log(`${id}: XAVFSIZ MASSHTAB YO‘Q (standart AI ${ok[SCALES.length - 1] ? 'toza' : 'ham toza emas'})`); }
fs.writeFileSync(file, JSON.stringify(outR));
