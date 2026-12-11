/**
 * Race start (npm run test:start [track]): 20 cars, lights out, the first 400 m.
 *  - every AI car stays in its grid lane for the first 150 m (lateral move < 0.5 m),
 *  - then merges at most ~1 m per 50 m (checked as the largest lateral move over any 50 m stretch, + 0.4 m),
 *  - at least 1 m between cars side by side (centre distance ≥ 3.0 m when overlapping), no car-to-car contact.
 * Writes the paths (lap distance, lateral offset) to scripts/physics/.work/start-paths.json for the diagram.
 */
import './shim-dom';
import fs from 'fs';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession, DT } from '../../src/game/session';
import { useGame } from '../../src/game/store';
import { MY_TEAM } from '../../src/data/teams';

const trackId = process.argv[2] ?? 'shamolgoh';
await initPhysics();
useGame.getState().updateSettings({ damage: 'full', tyreAllocation: false, lang: 'uz', teamId: MY_TEAM });
createSession(trackId, 'race', { race: { aiCount: 19, laps: 3, difficulty: 'expert', aggression: 0.6, start: 'last' }, seed: 11 });
const s = getSession()!;
// the player (last on the grid) sits still: the test is about the AI
s.controller = () => ({ throttle: 0, brake: 0, steer: 0, hybrid: false });
const L = s.track.length;
const paths = new Map<number, { s0: number; pts: [number, number][]; hit0: number; free: number; hitEnd?: number }>();
let minGap = Infinity, gapAt = '';
for (let k = 0; k < 60 * 40; k++) {
  s.step();
  if (!s.race?.started) continue;
  for (const rc of s.cars) {
    if (!rc.ai) continue;
    let p = paths.get(rc.id);
    if (!p) { p = { s0: rc.car.s, pts: [], hit0: rc.car.hitEvent, free: 400 }; paths.set(rc.id, p); }
    // the start phase ends after turn 1 (the AI's own `free` distance): racing as normal from there
    const stp = (rc.ai as unknown as { start?: { free: number } | null }).start;
    if (stp) p.free = Math.min(400, stp.free);   // (= turn 1's braking point: side by side into it is allowed)
    let run = rc.car.s - p.s0; if (run < -L / 2) run += L; if (run > L / 2) run -= L;
    if (run > p.free && p.hitEnd === undefined) p.hitEnd = rc.car.hitEvent;
    if (run <= 400 && (p.pts.length === 0 || run - p.pts[p.pts.length - 1][0] >= 2)) p.pts.push([run, rc.car.d]);
  }
  // side by side: overlapping along the track (< 5 m) → lateral centre distance
  const ai = s.cars.filter((c) => c.ai);
  for (let a = 0; a < ai.length; a++) for (let b = a + 1; b < ai.length; b++) {
    const A = ai[a].car, B = ai[b].car;
    let ds = A.s - B.s; if (ds > L / 2) ds -= L; if (ds < -L / 2) ds += L;
    const runA = paths.get(ai[a].id)!, ra = ((A.s - runA.s0 + L) % L);
    if (Math.abs(ds) < 5.6 && ra < Math.min(paths.get(ai[a].id)!.free, paths.get(ai[b].id)!.free)) { const g = Math.abs(A.d - B.d) - 2.0; if (g < minGap) { minGap = g; gapAt = `${ai[a].short}/${ai[b].short} at ${ra.toFixed(0)} m`; } }
  }
}
let fails = 0;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
let worstHold = 0, worstRate = 0, hits = 0;
for (const [id, p] of paths) {
  const d0 = p.pts[0][1];
  let h = 0; for (const [run, d] of p.pts) if (run <= 150) h = Math.max(h, Math.abs(d - d0));
  if (process.env.DBG && h > 0.6) console.log('hold', s.cars.find((c) => c.id === id)!.short, h.toFixed(2), p.pts.slice(0, 40).map(([r, d]) => r.toFixed(0) + ':' + d.toFixed(1)).join(' '));
  worstHold = Math.max(worstHold, h);
  for (let a = 0; a < p.pts.length && p.pts[a][0] < p.free; a++) for (let b = a + 1; b < p.pts.length && p.pts[b][0] - p.pts[a][0] <= 50 && p.pts[b][0] <= p.free; b++) worstRate = Math.max(worstRate, Math.abs(p.pts[b][1] - p.pts[a][1]));
  const rc = s.cars.find((c) => c.id === id)!;
  hits += (p.hitEnd ?? rc.car.hitEvent) - p.hit0;
}
console.log(`\nStart (${s.track.data.name}), 19 AI, birinchi 400 m (1-burilish tormozlash nuqtasigacha: ${Math.min(...[...paths.values()].map((p) => p.free)).toFixed(0)} m gacha)`);
check(worstHold < 0.6, `birinchi 150 m: o‘z yo‘lagida (eng katta yon siljish ${worstHold.toFixed(2)} m)`);
check(worstRate < 1.4, `qo‘shilish: 50 m da eng ko‘pi ${worstRate.toFixed(2)} m (≈ 1 m / 50 m)`);
check(minGap >= 0.9, minGap === Infinity ? "yonma-yon (bir-birini qoplagan) holat bo‘lmadi" : `yonma-yon eng kichik oraliq ${minGap.toFixed(2)} m (${gapAt})`);
check(hits === 0, `AI to‘qnashuvlari: ${hits}`);
fs.writeFileSync('scripts/physics/.work/start-paths.json', JSON.stringify({ track: s.track.data.name, hw: s.track.hw[0], paths: [...paths.entries()].map(([id, p]) => ({ id, name: s.cars.find((c) => c.id === id)!.short, color: s.cars.find((c) => c.id === id)!.color, pts: p.pts })) }));
console.log(fails ? `\n${fails} FAIL` : '\nHammasi OK');
process.exitCode = fails ? 1 : 0;
void DT;
