/**
 * v56 per-track AI level calibration (see src/ai/levelCalib.ts).
 *   node scripts/physics/build-node.mjs scripts/ai/ai-calibrate.ts scripts/ai/.work/ai-calibrate.mjs
 *   node scripts/ai/.work/ai-calibrate.mjs [tracks] [iterations] [--write]
 * Iteration 0 measures the current game (lap-target calibration) = "before"; every next iteration corrects k from the
 * measured % (secant on k → % once two points exist). Writes scripts/ai/.work/calib-<tracks>.json; --write puts the
 * table into src/ai/levelCalib.ts.
 */
import '../physics/shim-dom';
import fs from 'node:fs';
import { initPhysics } from '../../src/physics/world';
import { useGame } from '../../src/game/store';
import { DIFFICULTY, DIFFICULTIES, type Difficulty } from '../../src/ai/driver';
import { LEVEL_TARGET_PCT, setLevelCalibOverride, AI_LEVEL_CALIB, type LevelCalib } from '../../src/ai/levelCalib';
import { evalRace, trackRef, type RaceEval } from './evalRace';
import { bundledTrained } from '../../src/ai/trainedGenome';

const ids = (process.argv[2] ?? 'lazurit,chimgan,greenwood,shamolgoh,neonbay,moonlit_2026,chorsu,chorsu_v2').split(',');
const ITER = +(process.argv[3] ?? 3);
const START = process.env.START ? JSON.parse(fs.readFileSync(process.env.START, 'utf8')) as Record<string, LevelCalib> : null;
await initPhysics();
useGame.getState().updateSettings({ tyreAllocation: false, lang: 'uz' });
// (the trained genomes shipped with the game — src/data/ai — are used by the AI as in the game: the level table is
// calibrated with them)
for (const id of ids) { const r = bundledTrained(id); console.log(id, r ? `o‘rgatilgan genom bilan (×${(r as { scale?: number }).scale ?? 1})` : 'standart AI'); }
const mid = (lv: Difficulty) => (LEVEL_TARGET_PCT[lv][0] + LEVEL_TARGET_PCT[lv][1]) / 2;
const inBand = (lv: Difficulty, p: number) => p >= LEVEL_TARGET_PCT[lv][0] && p <= LEVEL_TARGET_PCT[lv][1];

const table: Record<string, LevelCalib> = {};
const hist: Record<string, { k: number; r: RaceEval }[]> = {};
const log: unknown[] = [];
for (const id of ids) {
  table[id] = {};
  for (const lv of DIFFICULTIES) table[id][lv] = START?.[id]?.[lv] ?? AI_LEVEL_CALIB[id]?.[lv] ?? DIFFICULTY[lv].pace * trackRef(id).calib;
}
for (let it = 0; it <= ITER; it++) {
  // iteration 0 without START = the current game (no table: lap-target calibration)
  setLevelCalibOverride(it === 0 && !START ? {} : table);
  let allOk = true;
  for (const id of ids) for (const lv of DIFFICULTIES) {
    const key = id + ':' + lv;
    const h = (hist[key] ??= []);
    const last = h[h.length - 1];
    if (it > 0 && last && inBand(lv, last.r.pct) && last.r.walls <= 2 && last.r.retired === 0 && h.length > 1) continue; // settled
    const k = table[id][lv]!;
    const r = evalRace(id, lv);
    h.push({ k, r });
    log.push({ it, k, ...r });
    console.log(`it${it} ${id.padEnd(13)} ${lv.padEnd(7)} k ${k.toFixed(4)}  +${r.pct.toFixed(2)}% (ø +${r.avgPct.toFixed(1)}%)  urilish ${r.walls}  chiqib ${r.retired}  o‘tish ${r.overtakes}  [${r.secs.toFixed(0)} s]`);
    const ok = inBand(lv, r.pct) && r.walls <= 2 && r.retired === 0;
    if (!ok) allOk = false;
    // next k
    let nk = k;
    if (!Number.isFinite(r.pct)) nk = k * 0.98;
    else {
      const pts = h.filter((p) => Number.isFinite(p.r.pct));
      const a = pts[pts.length - 2], b = pts[pts.length - 1];
      let slope = -1.0; // d(%)/d(k %) ≈ −1 (lap time ∝ 1/k)
      if (a && b && Math.abs(a.k - b.k) > 1e-4) { const sl = (b.r.pct - a.r.pct) / ((b.k / a.k - 1) * 100); if (sl < -0.3 && sl > -3) slope = sl; }
      nk = k * (1 + (mid(lv) - r.pct) / slope / 100);
      // too many wall hits / retirements: a little slower regardless
      if (r.walls > 2 || r.retired > 0) nk = Math.min(nk, k * 0.99);
    }
    table[id][lv] = +Math.max(0.8, Math.min(1.06, nk)).toFixed(4);
  }
  if (it > 0 && allOk) break;
}
// final table: the measured k closest to the band centre among clean runs
const final: Record<string, LevelCalib> = {};
const rows: string[] = [];
for (const id of ids) {
  final[id] = {};
  for (const lv of DIFFICULTIES) {
    const h = hist[id + ':' + lv];
    const before = h.find((p) => p === h[0])!;
    const clean = h.filter((p) => p.r.walls <= 2 && p.r.retired === 0 && Number.isFinite(p.r.pct) && p !== (START ? null : h[0]));
    const pool = clean.length ? clean : h.slice(START ? 0 : 1);
    const best = pool.reduce((x, y) => (Math.abs(y.r.pct - mid(lv)) < Math.abs(x.r.pct - mid(lv)) ? y : x));
    final[id][lv] = best.k;
    rows.push(`${id.padEnd(13)} ${lv.padEnd(7)} oldin +${before.r.pct.toFixed(1)}%  keyin +${best.r.pct.toFixed(1)}%  k ${best.k.toFixed(4)}  urilish ${best.r.walls}  chiqib ${best.r.retired}  o‘tish ${best.r.overtakes}`);
  }
}
console.log('\n' + rows.join('\n'));
fs.mkdirSync('scripts/ai/.work', { recursive: true });
const tag = process.env.TAG ?? ids.join('_');
fs.writeFileSync(`scripts/ai/.work/calib-${tag}.json`, JSON.stringify({ final, log }, null, 1));
if (process.argv.includes('--write')) writeTable(final);

function writeTable(t: Record<string, LevelCalib>) {
  const p = 'src/ai/levelCalib.ts';
  const src = fs.readFileSync(p, 'utf8');
  const merged = { ...AI_LEVEL_CALIB, ...t };
  const body = Object.entries(merged).map(([id, v]) => `  ${/^[a-z_][a-z0-9_]*$/i.test(id) ? id : JSON.stringify(id)}: { ${DIFFICULTIES.map((lv) => `${lv}: ${v[lv]}`).join(', ')} },`).join('\n');
  fs.writeFileSync(p, src.replace(/\/\/ BEGIN-CALIB[\s\S]*\/\/ END-CALIB/, `// BEGIN-CALIB (written by scripts/ai/ai-calibrate.ts)\nexport const AI_LEVEL_CALIB: Record<string, LevelCalib> = {\n${body}\n};\n// END-CALIB`));
  console.log('yozildi', p);
}
