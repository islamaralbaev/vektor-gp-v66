import './shim-dom';
import { initPhysics } from '../../src/physics/world';
import { getBuiltTrack } from '../../src/game/session';
import { BASE_CAR } from '../../src/data/carSpec';
import { specWithSetup } from '../../src/game/setups';
import { recommendedSetup } from '../../src/physics/setup';
import { simulateLap } from '../../src/ai/sim';
import { setAiGrip } from '../../src/ai/profile';
await initPhysics(); (globalThis as any).NOREL = !!process.env.NOREL; (globalThis as any).NOLEARN = !!process.env.NOLEARN;
const ids = (process.argv[2] ?? 'chorsu,marina_bay,chimgan').split(',');
const grips = (process.argv[3] ?? '0.86,0.92,0.96,1.0,1.04').split(',').map(Number);
for (const id of ids) {
  const t = getBuiltTrack(id);
  const spec = specWithSetup(BASE_CAR, recommendedSetup(t.data), t);
  const row: string[] = [];
  for (const g of grips) { setAiGrip(g); const l = simulateLap(t, spec, 1); row.push(`${g}: ${l.time.toFixed(2)}${l.valid ? '' : '✗'}`); }
  console.log(id.padEnd(11), row.join('  '));
}
