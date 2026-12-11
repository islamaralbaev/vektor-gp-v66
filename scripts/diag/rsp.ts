import '../physics/shim-dom';
import { getBuiltTrack } from '../../src/game/session';
const t = getBuiltTrack(process.argv[2] ?? 'moonlit_2026');
const a = +(process.argv[3] ?? 2990), b = +(process.argv[4] ?? 3030);
for (let sx = a; sx <= b; sx += 4) { const i = Math.floor(sx / t.spacing); console.log(sx, 'racing speed', t.racing.speed[i].toFixed(1), 'off', t.racing.offset[i].toFixed(1), 'hw', t.hw[i].toFixed(1)); }
