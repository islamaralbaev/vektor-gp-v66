// Rapier cost per tick: the 20-car race world with CCD on every car / CCD off / CCD only on fast cars near a wall.
import './shim-dom';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession } from '../../src/game/session';
import { useGame } from '../../src/game/store';
await initPhysics();
useGame.getState().updateSettings({ damage: 'full', tyreAllocation: false, lang: 'uz' });
for (const mode of ['auto', 'off']) {
  createSession(process.argv[2] ?? 'chorsu', 'race', { race: { aiCount: 19, laps: 3, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed: 5 });
  const s = getSession()!;
  const w = (s as unknown as { world: { world: { step: () => void; bodies: { forEach: (f: (b: { enableCcd: (on: boolean) => void }) => void) => void } } } }).world;
  if (mode === 'off') (w as unknown as { needsCcd: () => boolean }).needsCcd = () => false;
  s.controller = () => ({ throttle: 0, brake: 0, steer: 0, hybrid: false });
  const st0 = w.world.step.bind(w.world); let ms = 0;
  w.world.step = () => { const t = performance.now(); st0(); ms += performance.now() - t; };
  const t0 = performance.now();
  const N = 60 * 90;
  let on = 0;
  for (let k = 0; k < N; k++) { s.step(); let n = 0; w.world.bodies.forEach((b) => { if ((b as unknown as { isCcdEnabled: () => boolean }).isCcdEnabled()) n++; }); on += n; }
  console.log('  CCD on, mean cars:', (on / N).toFixed(2));
  console.log(mode.padEnd(6), 'tick', ((performance.now() - t0) / N).toFixed(3), 'ms; rapier', (ms / N).toFixed(3), 'ms; hits', s.cars.reduce((a, c) => a + c.car.hitEvent, 0));
}
