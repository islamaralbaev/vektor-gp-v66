// ms per session tick in a 20-car race (headless): npm-less, used to compare versions
import './shim-dom';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession } from '../../src/game/session';
await initPhysics();
createSession(process.argv[2] ?? 'chorsu', 'race', { race: { aiCount: 19, laps: 3, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed: 3 });
const s = getSession()!;
for (let k = 0; k < 60 * 12; k++) s.step();   // grid + start
const t0 = performance.now(); const N = 60 * 40;
for (let k = 0; k < N; k++) s.step();
console.log(`${s.cars.length} cars: ${((performance.now() - t0) / N).toFixed(2)} ms per tick`);
