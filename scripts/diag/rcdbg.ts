import '../physics/shim-dom';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession } from '../../src/game/session';
import { useGame } from '../../src/game/store';
await initPhysics();
useGame.getState().updateSettings({ tyreAllocation: false, safetyCar: 'many' });
createSession('lazurit', 'race', { race: { aiCount: 9, laps: 8, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed: 21 });
const s = getSession()!, rcl = s.rc!;
console.log('rc', !!rcl, rcl.setting, rcl.mirror);
let forced = false;
for (let k = 0; k < 60 * 200; k++) {
  s.step();
  if (!s.race!.started) continue;
  if (!forced && s.wallTime > 40) { const v = s.cars[4]; rcl.forceFailure(v, true); forced = true; console.log('forced', v.id, v.car.u); }
  if (forced && k % 120 === 0) { const v = s.cars[4]; console.log(s.wallTime.toFixed(0), rcl.state, 'v', v.car.u.toFixed(1), 'd', v.car.d.toFixed(1), 'inc', JSON.stringify(rcl.incidents.map((x) => [x.kind, x.onTrack, x.decided, x.clearAt && +x.clearAt.toFixed(0)])), 'y', rcl.yellow.reduce((a, b) => a + b, 0), 'sc', rcl.sc?.phase, rcl.sc?.v.toFixed(0)); }
}
