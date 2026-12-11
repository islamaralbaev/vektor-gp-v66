/**
 * v55 AI evaluation on every circuit: 10-car races (9 AI + the player's car removed) per difficulty, 3 laps.
 * Table: track × level × AI best lap / % over the ideal lap (player's car, simulated) × walls hit × overtakes × retired.
 *   node scripts/physics/build-node.mjs scripts/ai/ai-eval.ts scripts/ai/.work/ai-eval.mjs && node scripts/ai/.work/ai-eval.mjs [tracks] [levels]
 */
import '../physics/shim-dom';
import fs from 'node:fs';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession, getBuiltTrack } from '../../src/game/session';
import { useGame } from '../../src/game/store';
import { BASE_CAR } from '../../src/data/carSpec';
import { specWithSetup } from '../../src/game/setups';
import { recommendedSetup } from '../../src/physics/setup';
import { calibrate, fastestLap } from '../../src/ai/sim';
import { trainedFor } from '../../src/ai/trainedGenome';
import { getProfile } from '../../src/ai/profile';
import type { Difficulty } from '../../src/ai/driver';

const ids = (process.argv[2] ?? 'lazurit,chimgan,greenwood,shamolgoh,neonbay,moonlit_2026,chorsu,chorsu_v2').split(',');
const levels = (process.argv[3] ?? 'medium,expert').split(',') as Difficulty[];
const LAPS = 3;
await initPhysics();
useGame.getState().updateSettings({ tyreAllocation: false, lang: 'uz' });
const fmt = (t: number) => (Number.isFinite(t) ? `${Math.floor(t / 60)}:${(t % 60).toFixed(3).padStart(6, '0')}` : '—');
const rows: string[] = [];
const json: unknown[] = [];
for (const id of ids) {
  const t = getBuiltTrack(id);
  const spec = specWithSetup(BASE_CAR, recommendedSetup(t.data), t);
  const ideal = fastestLap(t, spec).lap.time;
  const cal = calibrate(t, spec, t.data.gameplay?.expertLapTarget ?? 0);
  const trained = !!trainedFor(t, getProfile(t, spec));
  for (const lv of levels) {
    const t0 = Date.now();
    createSession(id, 'race', { race: { aiCount: 9, laps: LAPS, difficulty: lv, aggression: 0.5, start: 'last' }, seed: 11, aiCalib: cal.calib });
    const s = getSession()!;
    // the player's car off the track
    const me = s.player; me.scripted = true; me.car.d = 60; s.world?.removeCar(me.car); s.controller = () => ({ throttle: 0, brake: 0, steer: 0, hybrid: false });
    const hits = new Map<number, number>();
    const lastHit = new Map<number, number>();
    let overtakes = 0;
    let order = '';
    const budget = LAPS * ideal * 1.9 + 60;
    for (let k = 0; k < budget * 60; k++) {
      s.step();
      if (k % 30 === 0 && s.race?.started) {
        for (const rc of s.cars) { const h = rc.car.hitEvent ?? 0; if (lastHit.has(rc.id) && h !== lastHit.get(rc.id) && (rc.car.hit ?? 0) > 3) hits.set(rc.id, (hits.get(rc.id) ?? 0) + 1); lastHit.set(rc.id, h); }
        const o = s.race.order.filter((rc) => rc !== me).map((rc) => rc.id).join(',');
        if (order && o !== order) { const a = order.split(','), b = o.split(','); for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) { overtakes += 0.5; } }
        order = o;
      }
      if (s.race?.phase === 'done') break;
    }
    const ai = s.cars.filter((c) => c !== me);
    const laps = ai.flatMap((c) => c.timer.completedLaps.slice(1).filter((l) => l.valid).map((l) => l.time));
    const best = laps.length ? Math.min(...laps) : NaN;
    const avg = laps.length ? laps.reduce((a, b) => a + b, 0) / laps.length : NaN;
    const walls = [...hits.values()].reduce((a, b) => a + b, 0);
    const retired = ai.filter((c) => c.damage.retired).length;
    const pct = (best / ideal - 1) * 100;
    const row = `${id.padEnd(13)} ${lv.padEnd(7)} ${trained ? 'o‘rgatilgan' : 'standart  '}  eng yaxshi ${fmt(best)} (+${pct.toFixed(1)}% idealdan ${fmt(ideal)})  o‘rtacha ${fmt(avg)}  urilish ${walls}  quvib o‘tish ~${Math.round(overtakes / 2)}  chiqib ketgan ${retired}  [${((Date.now() - t0) / 1000).toFixed(0)} s]`;
    console.log(row); rows.push(row);
    json.push({ id, level: lv, trained, best, avg, ideal, pct, walls, overtakes: Math.round(overtakes / 2), retired });
  }
}
fs.mkdirSync('scripts/ai/.work', { recursive: true });
fs.writeFileSync(process.env.OUT ?? 'scripts/ai/.work/ai-eval.json', JSON.stringify(json, null, 1));
console.log('\n' + rows.join('\n'));
