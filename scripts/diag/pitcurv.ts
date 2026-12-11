// v61: how curved the track is beside the added pit lane parts (min radius, and on which side of the bend the lane is)
import '../physics/shim-dom';
import { buildTrack } from '../../src/tracks/buildTrack';
import { getTrackData } from '../../src/tracks/registry';
for (const id of 'lazurit,chimgan,greenwood,shamolgoh,neonbay,moonlit_2026,chorsu,chorsu_v2,alp_halqasi'.split(',')) {
  const t = buildTrack(getTrackData(id)!);
  const p = t.pit!, L = t.length, sp = t.spacing;
  const seg = (a: number, b: number) => { let minR = 1e9, inside = 0, n = 0; for (let x = a; x !== b; x = (x + 1) % t.n) { const c = t.curv[x]; const r = Math.abs(c) > 1e-6 ? 1 / Math.abs(c) : 1e9; if (r < minR) { minR = r; inside = Math.sign(c) === p.side ? 1 : -1; } n++; if (n > 3000) break; } return `${minR > 1e8 ? '∞' : minR.toFixed(0)} m ${inside > 0 ? 'ichida' : 'tashqarida'}`; };
  const e0 = Math.round(p.entryS / sp) % t.n, e1 = Math.round(((p.entryS + (p.entryExt ?? 0)) % L) / sp) % t.n;
  const x1 = Math.round(p.exitS / sp) % t.n, x0 = Math.round(((p.exitS - (p.exitExt ?? 0) + L) % L) / sp) % t.n;
  console.log(id.padEnd(13), 'kirish qismi', seg(e0, e1), '| chiqish qismi', seg(x0, x1));
}
