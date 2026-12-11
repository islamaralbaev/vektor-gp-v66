import '../physics/shim-dom';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession } from '../../src/game/session';
import { useGame } from '../../src/game/store';
await initPhysics();
useGame.getState().updateSettings({ tyreAllocation: false, safetyCar: 'off', tyreWear: 'x3', damage: 'light' });
createSession(process.argv[2] ?? 'chimgan', 'race', { race: { aiCount: 9, laps: 8, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed: 21 });
const s = getSession()!;
const me = s.player; me.scripted = true; me.car.d = 60; s.world?.removeCar(me.car);
let forced: number | null = null, t0 = 0;
for (let k = 0; k < 60 * 200; k++) {
  s.step();
  const race = s.race!;
  if (!race.started) continue;
  if (forced === null && race.order[0].timer.lap >= 2) { const v = s.cars.find((rc) => rc.ai && rc.position > 3 && rc.position < 8 && rc.car.u > 35); if (v) { forced = v.id; t0 = s.wallTime; v.car.v = 26; v.car.u = 12; v.car.r = 3.5; } }
  if (forced !== null && s.wallTime - t0 < 3 && k % 6 === 0) { const c = s.cars.find((r) => r.id === forced)!.car; console.log((s.wallTime - t0).toFixed(2), 'u', c.u.toFixed(1), 'v', c.v.toFixed(1), 'r', c.r.toFixed(2), 'beta', Math.atan2(c.v, Math.abs(c.u)).toFixed(2), 'y', Array.from(s.rc!.yellow).join('')); }
}
