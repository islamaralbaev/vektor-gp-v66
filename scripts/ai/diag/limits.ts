import '../../physics/shim-dom';
import fs from 'node:fs';
import { initPhysics } from '../../../src/physics/world';
import { getBuiltTrack } from '../../../src/game/session';
import { specWithSetup } from '../../../src/game/setups';
import { recommendedSetup } from '../../../src/physics/setup';
import { BASE_CAR } from '../../../src/data/carSpec';
import { GhostRun, TRAIN_CONDS } from '../../../src/ai/training/ghostRun';
import { genomeLayout } from '../../../src/ai/genome';
await initPhysics();
const id = process.argv[2];
const r = JSON.parse(fs.readFileSync(`/home/claude/v50/scripts/ai/.work/trained-${id}-v56.json`, 'utf8'));
const t = getBuiltTrack(id), spec = specWithSetup(BASE_CAR, recommendedSetup(t.data), t), L = genomeLayout(t);
const run = new GhostRun(t, spec, r.calib, [L.neutral, Float32Array.from(r.genes), Float32Array.from(r.genes0 ?? r.genes)], 200, TRAIN_CONDS[0]);
const ex: Map<number, number>[] = [new Map(), new Map(), new Map()];
while (!run.step()) {
  run.bots.forEach((b, k) => {
    if (b.done || b.timer.lap !== 1) return;
    const i = b.car.trackIdx; const m = Math.abs(b.car.d) - t.hw[i];
    const seg = Math.floor(i * t.spacing / 25) * 25;
    if (m > -0.3) ex[k].set(seg, Math.max(ex[k].get(seg) ?? -9, m));
  });
}
const rs = run.results();
['standart', 'genom', 'genom×1'].forEach((n, k) => {
  console.log(n, rs[k].lap.toFixed(3), 'sektor', rs[k].sectors.map((x) => x.toFixed(2)).join(' '), 'limit', rs[k].trackLimits);
  console.log('  markaz chetdan tashqarida (s m: +m):', [...ex[k]].filter(([, m]) => m > 0).map(([s, m]) => `${s}:${m.toFixed(1)}`).join(' '));
});
