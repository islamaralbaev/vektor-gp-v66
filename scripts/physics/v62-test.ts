/**
 * v62 checks (node, no browser):
 *  weave  — behind the Safety car the cars with cooling tyres weave (±~1 m) on the straights, the warm ones do not;
 *           no contact between the cars of the queue while they weave
 *  scline — the Safety car drives on the racing line (mean |d − line| on the track while out)
 *  end    — "Natijalar" ends the race: results final, the simulation stands still; a race ends 3 s after the player's
 *           flag (no race left running behind the results)
 */
import '../physics/shim-dom';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession } from '../../src/game/session';
import { useGame } from '../../src/game/store';
import { inPitLane } from '../../src/game/pit';
import { raceCalib } from '../../src/ai/racePace';
import { TYRES } from '../../src/data/tyres';
import { AIDriver } from '../../src/ai/driver';

await initPhysics();
let fails = 0;
const ok = (c: boolean, m: string) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) fails++; };
useGame.getState().updateSettings({ tyreAllocation: false, lang: 'uz', safetyCar: 'many', tyreWear: 'x1', damage: 'light' });
const only = process.argv[2]?.split(',');
const want = (k: string) => !only || only.includes(k);
const park = (s: ReturnType<typeof getSession>) => { const me = s!.player; me.scripted = true; me.car.d = 60; s!.world?.removeCar(me.car); s!.controller = () => ({ throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false }); };

if (want('weave') || want('scline')) for (const id of ['lazurit', 'chimgan']) {
  createSession(id, 'race', { race: { aiCount: 11, laps: 10, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed: 7, aiCalib: raceCalib(id, 'expert') ?? 1 });
  const s = getSession()!, rc = s.rc!, t = s.track;
  (rc as unknown as { failurePlan: null }).failurePlan = null;
  park(s);
  let forced = false, weaveCars = new Set<number>(), warmChecks = 0, hitsQ = 0, scDev = 0, scN = 0;
  type Rev = { ext: number; dir: number; n: number; samples: number };
  const amp = new Map<number, Rev>(), ampWarm = new Map<number, Rev>();
  const hit0 = new Map(s.cars.map((c) => [c.id, c.car.hitEvent ?? 0]));
  for (let k = 0; k < 60 * 60 * 9; k++) {
    s.step();
    if (!forced && s.race!.order[0].timer.lap >= 2) { rc.forceFailure(s.race!.order.filter((r) => r.ai && r.car.u > 30)[3], true); forced = true; }
    const sc = rc.sc;
    if (!forced || !sc) continue;
    if (sc.phase === 'out' && !inPitLane(t, sc.car) && sc.v > 15) {
      const i = sc.car.trackIdx;
      scDev += Math.abs(sc.car.d - t.racing.offset[i]); scN++;
    }
    if (rc.state !== 'sc' || k % 6) continue;
    for (const r of s.cars) {
      if (!r.ai || r.damage.retired || r.cleared || !rc.caughtSet.has(r.id)) continue;
      const f = rc.flagFor(r.id);
      const i = r.car.trackIdx;
      if (Math.abs(t.curv[i]) > 0.003 || Math.abs(t.racing.offset[(i + 8) % t.n] - t.racing.offset[i]) > 0.4) continue;
      // reversals of the sideways movement (each > 0.6 m from the last turning point) — a weave is a string of them
      const dev = r.car.d - t.racing.offset[i];
      const rev = (m: Map<number, Rev>) => {
        const a = m.get(r.id) ?? { ext: dev, dir: 0, n: 0, samples: 0 };
        a.samples++;
        const dd = dev - a.ext;
        if (a.dir >= 0 && dd > 0) a.ext = dev;
        else if (a.dir <= 0 && dd < 0) a.ext = dev;
        if (Math.abs(dd) > 0.9 && Math.sign(dd) !== a.dir) { if (a.dir !== 0) a.n++; a.dir = Math.sign(dd); a.ext = dev; }
        m.set(r.id, a);
      };
      if (f.weave) { weaveCars.add(r.id); rev(amp); }
      else if (r.tyres.temp > TYRES[r.tyres.compound].optTemp[0] + 8) { warmChecks++; rev(ampWarm); if (process.env.WDBG && r.id === +process.env.WDBG) console.log(`   W t ${s.wallTime.toFixed(1)} s ${r.car.s.toFixed(0)} d ${r.car.d.toFixed(2)} line ${t.racing.offset[i].toFixed(2)} laneD ${r.ai.laneD?.toFixed(2)} u ${r.car.u.toFixed(1)} temp ${r.tyres.temp.toFixed(0)}`); }
      if ((r.car.hitEvent ?? 0) > (hit0.get(r.id) ?? 0)) { hitsQ++; hit0.set(r.id, r.car.hitEvent ?? 0); }
    }
    if (sc.phase === 'gone' && rc.state !== 'sc') break;
  }
  if (want('weave')) {
    // (reversals per 10 s of straight; a 2.6 s weave gives ~7)
    const rate = (a: Rev) => a.n / Math.max(1, a.samples / 10) * 10 / 10;
    const spans = [...amp.values()].filter((a) => a.samples >= 60).map((a) => a.n / Math.max(1e-6, a.samples * 6 / 60) * 10);
    const weaving = spans.filter((x) => x > 2).length;
    void rate;
    ok(weaveCars.size > 0, `${id}: SC ortida shinasi soviyotgan mashinalar: ${weaveCars.size} ta`);
    ok(weaving >= Math.round(spans.length * 0.6), `${id}: to'g'ri yo'lda ${spans.length} tadan ${weaving} tasi to'g'ri yo'lda zig-zag qildi (10 s da > 2 marta u yoq-bu yoqqa; eng ko'pi ${Math.max(0, ...spans).toFixed(1)})`);
    const warmW = [...ampWarm.values()].filter((a) => a.n / Math.max(1e-6, a.samples * 6 / 60) * 10 > 2).length;
    ok(warmW <= Math.max(1, ampWarm.size * 0.2), `${id}: shinasi issiqlar zig-zag qilmadi (${ampWarm.size} ta mashina, ${warmChecks} tekshiruv, chayqalgan ${warmW})`);
    ok(hitsQ === 0, `${id}: navbatda zig-zag paytida to'qnashuv yo'q (${hitsQ})`);
  }
  if (want('scline')) ok(scN > 60 && scDev / scN < 1.2, `${id}: SC poyga chizig'i bo'yicha — o'rtacha og'ish ${(scDev / Math.max(1, scN)).toFixed(2)} m (≤ 1,2)`);
}

if (want('end')) {
  const id = 'lazurit';
  // a) "Natijalar" while watching
  createSession(id, 'race', { race: { aiCount: 7, laps: 3, difficulty: 'expert', aggression: 0.5, start: 'middle' }, seed: 3, aiCalib: raceCalib(id, 'expert') ?? 1 });
  let s = getSession()!;
  for (let k = 0; k < 60 * 40; k++) s.step();
  s.retireToWatch();
  for (let k = 0; k < 60 * 5; k++) s.step();
  const order = s.race!.order.map((r) => r.id).join(',');
  s.endRace();
  const w0 = s.wallTime, pr0 = s.cars.map((c) => c.timer.progress);
  for (let k = 0; k < 600; k++) s.step();
  ok(s.ended && s.race!.phase === 'done' && s.resultsNow, `natijalar: poyga tugadi (phase ${s.race!.phase})`);
  ok(s.wallTime === w0 && s.cars.every((c, i) => c.timer.progress === pr0[i]), `natijalar: simulyatsiya to'xtadi (vaqt ${w0.toFixed(1)} → ${s.wallTime.toFixed(1)})`);
  ok(s.race!.order.map((r) => r.id).join(',') === order, 'natijalar: tartib o\'zgarmadi');
  // b) an ordinary race: the player's flag → 3 s → the race ends (the rest are classified where they are)
  createSession(id, 'race', { race: { aiCount: 5, laps: 1, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed: 4, aiCalib: raceCalib(id, 'expert') ?? 1 });
  s = getSession()!;
  const ai0 = s.cars.find((r) => r.ai)!.ai!;
  s.player.ai = new AIDriver({ id: s.player.id, car: s.player.car, spec: s.player.spec, track: s.track, difficulty: 'expert', personality: { brake: 0, consistency: 0.8, aggression: 0.6 }, aggression: 0.6, calib: (ai0 as unknown as { calib: number }).calib, seed: 99 } as never);
  s.controller = () => ({ ...s.player.input });
  let finAt = -1;
  for (let k = 0; k < 60 * 400 && !s.ended; k++) { s.step(); if (finAt < 0 && s.race!.playerFinishedAt !== null) finAt = s.wallTime; }
  ok(s.ended && finAt > 0 && s.wallTime - finAt < 3.2, `oddiy poyga: marradan ${(s.wallTime - finAt).toFixed(1)} s keyin poyga tugadi`);
  const w1 = s.wallTime;
  for (let k = 0; k < 300; k++) s.step();
  ok(s.wallTime === w1, 'oddiy poyga: natijalar ortida poyga fonda davom etmaydi');
}

console.log(fails ? `\n${fails} ta xato` : '\nHammasi OK');
process.exit(fails ? 1 : 0);
