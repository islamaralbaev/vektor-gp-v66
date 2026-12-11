// v61: pit lane positions and the corners around the start line (every track)
import '../physics/shim-dom';
import { buildTrack } from '../../src/tracks/buildTrack';
import { getTrackData } from '../../src/tracks/registry';
const ids = (process.argv[2] ?? 'lazurit,chimgan,greenwood,shamolgoh,neonbay,moonlit_2026,chorsu,chorsu_v2,alp_halqasi').split(',');
for (const id of ids) {
  const t = buildTrack(getTrackData(id)!);
  const p = t.pit!;
  const L = t.length;
  const near = t.corners.filter((c) => c.s < 700 || c.s > L - 700).map((c) => `${c.label}@${c.s.toFixed(0)}`).join(' ');
  console.log(id.padEnd(13), 'L', L.toFixed(0), 'side', p.side, 'entry', p.entryS.toFixed(0), `(${(L - p.entryS).toFixed(0)} before line)`, 'exit', p.exitS.toFixed(0), 'limit', p.limitS.map((x) => x.toFixed(0)).join('-'), 'gar', p.garages[0].s.toFixed(0) + '…' + p.garages[9].s.toFixed(0), '| corners', near);
}
