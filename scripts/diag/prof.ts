import '../physics/shim-dom';
import { getBuiltTrack } from '../../src/game/session';
const t = getBuiltTrack(process.argv[2] ?? 'moonlit_2026');
const s0 = +(process.argv[3] ?? 2950);
for (let s = s0; s < s0 + 120; s += 10) { const i = Math.floor(s / t.spacing); console.log(s, 'v', (t.racing.speed[i] * 3.6).toFixed(0), 'hw', t.hw[i].toFixed(1), 'wallL', t.wallL[i].toFixed(1), 'wallR', t.wallR[i].toFixed(1), 'curv', t.racing.curv[i].toFixed(4), 'pit', t.pit ? t.pit.mode[i] : '-'); }
console.log('pit entry', t.pit?.entryS, 'exit', t.pit?.exitS, 'L', t.length);
