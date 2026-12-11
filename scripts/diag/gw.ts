// v59 diag: how much of the race the trained genome is really used (genome weight), and why not
import '../physics/shim-dom';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession } from '../../src/game/session';
import { useGame } from '../../src/game/store';
import { levelCalib } from '../../src/ai/levelCalib';
const id = process.argv[2] ?? 'lazurit';
const diff = (process.argv[3] ?? 'expert') as 'expert';
await initPhysics();
useGame.getState().updateSettings({ tyreAllocation: false, lang: 'uz', safetyCar: 'off', tyreWear: 'x1', damage: 'light' });
createSession(id, 'race', { race: { aiCount: 9, laps: 6, difficulty: diff, aggression: 0.5, start: 'last' }, seed: 21, aiCalib: levelCalib(id, diff) ?? 1 });
const s = getSession()!;
const me = s.player; me.scripted = true; me.car.d = 60; s.world?.removeCar(me.car); s.controller = () => ({ throttle: 0, brake: 0, steer: 0, hybrid: false });
let n = 0, sw = 0, sg = 0, w0 = 0, w1 = 0;
const hist = new Array(11).fill(0);
for (let k = 0; k < 60 * 60 * 15 && s.race!.phase !== 'done'; k++) {
  s.step();
  if (k % 60 === 0 && s.wallTime > 40) for (const rc of s.cars) if (rc.ai) {
    const a = rc.ai as unknown as { genomeWeight: number; gripRel: number };
    n++; sw += a.genomeWeight; sg += a.gripRel; hist[Math.round(a.gripRel * 1000) - 945 < 0 ? 0 : Math.min(10, Math.round((a.gripRel - 0.945) * 200))]++;
    if (a.genomeWeight === 0) w0++; if (a.genomeWeight === 1) w1++;
  }
}
console.log(id, diff, 'genome weight avg', (sw / n).toFixed(2), 'w=0', (w0 / n * 100).toFixed(0) + '%', 'w=1', (w1 / n * 100).toFixed(0) + '%', 'gripRel avg', (sg / n).toFixed(3), 'hist(0.945..0.995 step .005)', hist.join(','));
{ const rc = s.cars.find((r) => r.ai)!; console.log('sample', JSON.stringify({ gripW: rc.mods.gripW, grip: rc.mods.grip, slide: rc.mods.slideCond, comp: rc.tyres.compound, wear: rc.tyres.wear, temps: (rc.tyres as any).temp ?? (rc.tyres as any).surf ?? null })); }
