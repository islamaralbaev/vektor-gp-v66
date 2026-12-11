/**
 * v56 acceptance of trained genomes ("faqat to'liq o'tganlar o'yinga"). Per track, standard AI vs the trained genome:
 *   1. ai-eval: 10-car 3-lap races at all 4 levels — best lap % over the ideal, wall hits, track-limit offs, retirements;
 *   2. 10-lap Expert race with pit stops (tyre wear ×3) — hits, retirements, errors in the first 40 s after a pit exit;
 *   3. (session-test with GENOME=… runs separately: garage → out-lap on cold tyres → hot laps → pit in.)
 * A genome passes when: every level ≤ 2 wall hits, 0 retirements, offs not above the standard AI's + 1, Expert at least
 * 0.2 % faster than the standard; 10-lap race 0 retirements, ≤ 3 wall hits, 0 pit-exit errors.
 *   node scripts/physics/build-node.mjs scripts/ai/ai-robust.ts scripts/ai/.work/ai-robust.mjs
 *   node scripts/ai/.work/ai-robust.mjs [tracks] [suffix=-v56]
 */
import '../physics/shim-dom';
import fs from 'node:fs';
import { initPhysics } from '../../src/physics/world';
import { useGame } from '../../src/game/store';
import { DIFFICULTIES } from '../../src/ai/driver';
import { saveTrained, clearTrained, trainedProblem, type TrainedResult } from '../../src/ai/trainedGenome';
import { getTrackData } from '../../src/tracks/registry';
import { evalRace, type RaceEval } from './evalRace';

const ids = (process.argv[2] ?? 'lazurit,chimgan,greenwood,shamolgoh,neonbay,moonlit_2026,chorsu,chorsu_v2').split(',');
const suffix = process.argv[3] ?? '-v56';
await initPhysics();
const out: Record<string, unknown> = {};
const rows: string[] = [];
for (const id of ids) {
  const f = `scripts/ai/.work/trained-${id}${suffix}.json`;
  if (!fs.existsSync(f)) { console.log(id, 'genom yo‘q'); continue; }
  const r = JSON.parse(fs.readFileSync(f, 'utf8')) as TrainedResult;
  const prob = trainedProblem(r, getTrackData(id));
  const res: Record<string, { levels: RaceEval[]; long: RaceEval }> = {};
  for (const mode of ['standard', 'trained'] as const) {
    if (mode === 'trained') { if (prob) break; saveTrained(r); } else clearTrained(id);
    useGame.getState().updateSettings({ tyreAllocation: false, lang: 'uz', tyreWear: 'real' });
    const levels = DIFFICULTIES.map((lv) => evalRace(id, lv));
    useGame.getState().updateSettings({ tyreWear: 'x3' });
    const long = evalRace(id, 'expert', { laps: 10, pits: true, seed: 5 });
    useGame.getState().updateSettings({ tyreWear: 'real' });
    res[mode] = { levels, long };
    for (const e of [...levels, long]) console.log(`${id} ${mode} ${e.level}${e === long ? ' 10 aylana' : ''}: +${e.pct.toFixed(2)}%  urilish ${e.walls}  chiqish ${e.offs}  spin ${e.spins}  chiqib ketgan ${e.retired}  pit ${e.pitStops}  pitdan keyin xato ${e.pitExitErr}`);
  }
  clearTrained(id);
  const S = res.standard, T = res.trained;
  const why: string[] = [];
  if (prob) why.push(prob);
  if (r.unsafe) why.push('trener tekshiruvi: hamma sharoitda toza genom yo‘q');
  if (T) {
    T.levels.forEach((e, k) => {
      if (e.walls > 2) why.push(`${e.level}: urilish ${e.walls}`);
      if (e.retired > 0) why.push(`${e.level}: chiqib ketgan ${e.retired}`);
      if (e.offs > S.levels[k].offs + 1) why.push(`${e.level}: trassadan chiqish ${e.offs} (standart ${S.levels[k].offs})`);
    });
    const ex = T.levels[3], exS = S.levels[3];
    if (!(ex.pct < exS.pct - 0.2)) why.push(`Expert tezroq emas (+${ex.pct.toFixed(2)} vs +${exS.pct.toFixed(2)})`);
    if (T.long.retired > 0) why.push(`10 aylana: chiqib ketgan ${T.long.retired}`);
    if (T.long.walls > 3) why.push(`10 aylana: urilish ${T.long.walls}`);
    if (T.long.pitExitErr > 0) why.push(`10 aylana: pitdan chiqishda xato ${T.long.pitExitErr}`);
  }
  const pass = !!T && why.length === 0;
  out[id] = { pass, why, res };
  const fmt = (m: { levels: RaceEval[]; long: RaceEval } | undefined) => m ? `${m.levels.map((e) => '+' + e.pct.toFixed(1)).join('/')}  urilish ${m.levels.reduce((a, e) => a + e.walls, 0)}  chiqish ${m.levels.reduce((a, e) => a + e.offs, 0)}  ketgan ${m.levels.reduce((a, e) => a + e.retired, 0)} | 10 ayl: urilish ${m.long.walls} ketgan ${m.long.retired} pit ${m.long.pitStops} pitxato ${m.long.pitExitErr}` : '—';
  rows.push(`${id.padEnd(13)} standart  ${fmt(S)}\n${''.padEnd(13)} o‘rgatilgan ${fmt(T)}  → ${pass ? 'O‘TDI' : 'O‘TMADI: ' + why.join('; ')}`);
  console.log(rows[rows.length - 1]);
}
fs.writeFileSync(process.env.OUT ?? 'scripts/ai/.work/robust.json', JSON.stringify(out, null, 1));
console.log('\n' + rows.join('\n'));
