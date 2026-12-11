import '../physics/shim-dom';
import { getBuiltTrack } from '../../src/game/session';
const ids = ['lazurit', 'chimgan', 'greenwood', 'shamolgoh', 'neonbay', 'moonlit_2026', 'chorsu', 'chorsu_v2'];
const laps = (L: number, full: number, stop: number) => { const n = Math.floor(full / L); return n * L >= stop ? n : n + 1; };
for (const id of ids) { try { const L = getBuiltTrack(id).length / 1000; const r = [1, 0.5, 0.25].map((f) => { const n = laps(L, 305 * f, 304 * f); return `${n} (${(n * L).toFixed(1)} km)`; }); console.log(id.padEnd(13), L.toFixed(3), r.join('  ')); } catch (e) { console.log(id, 'xato', String(e).slice(0, 60)); } }
