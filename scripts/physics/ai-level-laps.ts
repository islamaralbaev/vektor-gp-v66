/** Expert AI lap (same pace multiplier) on every track at each physics level: the ±1 % check. */
import './shim-dom';
import { initPhysics } from '../../src/physics/world';
import { getBuiltTrack } from '../../src/game/session';
import { simulateLap } from '../../src/ai/sim';
import { specWithSetup } from '../../src/game/setups';
import { recommendedSetup } from '../../src/physics/setup';
import { BASE_CAR } from '../../src/data/carSpec';
import { getTrackData, listTracks } from '../../src/tracks/registry';
import { setPhysicsLevel } from '../../src/physics/physicsLevel';
await initPhysics();
const ids = (process.argv[2] ?? listTracks().filter((t) => !t.id.includes(':')).map((t) => t.id).join(',')).split(',');
console.log('trek'.padEnd(14), 'Simulyator', "O'rta", 'Arkada', 'v2', '(Expert AI, pace 1.0; * = toza emas)');
for (const id of ids) {
  const t = getBuiltTrack(id), spec = specWithSetup(BASE_CAR, recommendedSetup(getTrackData(id)), t);
  const row: string[] = [];
  let base = 0;
  for (const lv of ['sim', 'mid', 'arcade', 'v2'] as const) {
    setPhysicsLevel(lv);
    const l = simulateLap(t, spec, 1);
    if (lv === 'sim') base = l.time;
    row.push(`${l.time.toFixed(3)}${l.valid ? '' : '*'}${lv === 'sim' ? '' : ` (${((l.time / base - 1) * 100).toFixed(2)} %)`}`);
  }
  console.log(id.padEnd(14), row.join('  '));
}
