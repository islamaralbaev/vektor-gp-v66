// v61: the Safety car's pit spot on every track (lane geometry there)
import '../physics/shim-dom';
import { buildTrack } from '../../src/tracks/buildTrack';
import { getTrackData } from '../../src/tracks/registry';
const TRACK_IDS = ['lazurit', 'chimgan', 'greenwood', 'shamolgoh', 'neonbay', 'moonlit_2026', 'chorsu', 'chorsu_v2', 'alp_halqasi'];
for (const id of (process.argv[2]?.split(',') ?? TRACK_IDS)) {
  const t = buildTrack(getTrackData(id)!);
  const p = t.pit; if (!p) { console.log(id, 'no pit'); continue; }
  const L = t.length, w = (x: number) => ((x % L) + L) % L;
  const inLane = (x: number) => w(x - p.entryS);
  const last = p.garages.reduce((m, g) => (inLane(g.s) > inLane(m.s) ? g : m), p.garages[0]);
  const sPark = w(p.entryS + Math.min(inLane(last.s) + 50, inLane(p.exitS) - 25));
  const i = Math.floor(sPark / t.spacing) % t.n;
  console.log(id.padEnd(14), 'L', L.toFixed(0), 'entry', p.entryS.toFixed(0), 'exit', p.exitS.toFixed(0), 'lastGar', last.s.toFixed(0), 'park', sPark.toFixed(0), 'mode', p.mode[i], 'center', p.center[i].toFixed(1), 'laneIn', p.laneIn[i].toFixed(1), 'inner', p.inner[i].toFixed(1), 'outer', p.outer[i].toFixed(1), 'hw', t.hw[i].toFixed(1), 'limit', p.limitS.map((x) => x.toFixed(0)).join('-'));
}
