import '../physics/shim-dom';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession } from '../../src/game/session';
import { useGame } from '../../src/game/store';
import { levelCalib } from '../../src/ai/levelCalib';
await initPhysics();
const id = process.argv[2] ?? 'moonlit_2026';
useGame.getState().updateSettings({ tyreAllocation: false, lang: 'uz', safetyCar: (process.env.SCS ?? 'off') as 'off', tyreWear: 'x3', damage: 'light' });
createSession(id, 'race', { race: { aiCount: 9, laps: 8, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed: 21, aiCalib: levelCalib(id, 'expert') ?? 1 });
const s = getSession()!;
if (process.env.NORC) { s.rc = null; s.race!.penaltyOf = () => 0; for (const rc of s.cars) if (rc.ai) rc.ai.flag = null; }
const me = s.player; me.scripted = true; me.car.d = 60; s.world?.removeCar(me.car); s.controller = () => ({ throttle: 0, brake: 0, steer: 0, hybrid: false });
const seen = new Set<number>();
for (let k = 0; k < 60 * 400; k++) {
  s.step();
  if (k > 60 * 120 && k < 60 * 140 && k % 60 === 0) console.log(s.wallTime.toFixed(0), s.rc?.state, JSON.stringify(s.rc?.incidents.map((x) => [x.carId, x.kind, Math.round(x.s), x.onTrack, x.decided])), Array.from(s.rc?.yellow ?? []).join(""), s.cars.map((r) => r.car.u.toFixed(0)).join(","));
  if (k === 60 * 135) for (const rc of s.cars) console.log(`  #${rc.id} lap ${rc.timer.lap} s ${rc.car.s.toFixed(0)} d ${rc.car.d.toFixed(1)} u ${rc.car.u.toFixed(1)} pit ${JSON.stringify(rc.ai?.pit)} mode ${(rc.ai as unknown as { mode: string })?.mode} retired ${rc.damage.retired} flag ${JSON.stringify(rc.ai?.flag && { ...rc.ai.flag, follow: !!rc.ai.flag.follow })}`);
  for (const rc of s.cars) if (rc.damage.retired && !seen.has(rc.id)) { seen.add(rc.id); console.log(`t ${s.wallTime.toFixed(1)} #${rc.id} retired lap ${rc.timer.lap} s ${rc.car.s.toFixed(0)} d ${rc.car.d.toFixed(1)} cleared ${!!rc.cleared} last ${JSON.stringify(rc.damage.last)} rc ${s.rc?.state}`); }
}
