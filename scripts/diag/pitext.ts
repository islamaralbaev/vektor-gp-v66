// v61: how much longer each pit lane got (entry / exit extension, m)
import '../physics/shim-dom';
import { buildTrack } from '../../src/tracks/buildTrack';
import { getTrackData } from '../../src/tracks/registry';
for (const id of 'lazurit,chimgan,greenwood,shamolgoh,neonbay,moonlit_2026,chorsu,chorsu_v2,alp_halqasi'.split(',')) {
  const t = buildTrack(getTrackData(id)!); const p = t.pit!;
  console.log(id.padEnd(13), 'lane', p.length.toFixed(0), 'entryExt', (p.entryExt ?? 0).toFixed(0), 'exitExt', (p.exitExt ?? 0).toFixed(0), 'entry before line', (t.length - p.entryS).toFixed(0), 'exit', p.exitS.toFixed(0));
}
