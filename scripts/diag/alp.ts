import '../physics/shim-dom';
import { getBuiltTrack } from '../../src/game/session';
const t = getBuiltTrack('alp_halqasi');
console.log('length', t.length.toFixed(1), 'n', t.n, 'corners', t.corners.map((c) => `${c.label}@${c.s.toFixed(0)}`).join(' '));
console.log('y', t.minY.toFixed(1), t.maxY.toFixed(1), 'pit', t.pit?.side, t.pit?.entryS.toFixed(0), t.pit?.exitS.toFixed(0), 'sectors', t.sectorS.map((x) => x.toFixed(0)).join(','));
let maxG = 0, minG = 0; for (let i = 0; i < t.n; i++) { maxG = Math.max(maxG, t.grade[i]); minG = Math.min(minG, t.grade[i]); }
console.log('grade % max', (maxG * 100).toFixed(1), 'min', (minG * 100).toFixed(1), 'hw', Math.min(...t.hw).toFixed(1), Math.max(...t.hw).toFixed(1));
console.log('wing', JSON.stringify((t as unknown as { wingZones?: unknown }).wingZones ?? (t as unknown as { wing?: unknown }).wing));
for (const s of [0, 450, 800, 1062, 1393, 2207, 2739, 3190, 3500, 3790]) { const i = Math.floor(s / t.spacing); console.log(' s', s, 'y', t.py[i].toFixed(1), 'v', (t.racing.speed[i] * 3.6).toFixed(0)); }
