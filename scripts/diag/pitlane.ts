// v61: the pit lane arrays around a range of s (lane offset, curvature of track and lane)
import '../physics/shim-dom';
import { buildTrack } from '../../src/tracks/buildTrack';
import { getTrackData } from '../../src/tracks/registry';
const [id, a, b] = [process.argv[2], +process.argv[3], +process.argv[4]];
const t = buildTrack(getTrackData(id)!);
const p = t.pit!;
console.log('L', t.length.toFixed(0), 'entry', p.entryS.toFixed(0), 'exit', p.exitS.toFixed(0), 'limit', p.limitS.map((x) => x.toFixed(0)).join('-'), 'box0', p.garages[0].s.toFixed(0));
for (let i = 0; i < t.n; i++) {
  const s = i * t.spacing;
  if (s < a || s > b || i % 2) continue;
  const k = t.curv[i], dl = p.side * p.center[i];
  const kl = k / Math.max(0.15, 1 - k * dl);
  console.log(s.toFixed(0).padStart(5), 'mode', p.mode[i], 'ctr', dl.toFixed(1), 'in', p.laneIn[i].toFixed(1), 'out', p.outer[i].toFixed(1), 'hw', t.hw[i].toFixed(1), 'r', (1 / Math.abs(k)).toFixed(0), 'rLane', (1 / Math.abs(kl)).toFixed(0));
}
