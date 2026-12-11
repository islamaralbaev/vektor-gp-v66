/**
 * Garage shells on every procedural track (+ generated tracks): no part of the merged geometry may stretch far
 * from the garage row (the start/finish wrap once made a lap-long grey wall). npm run test:garagegeo
 */
import './shim-dom';
import { buildTrack } from '../../src/tracks/buildTrack';
import { getTrackData, todaysTrackId } from '../../src/tracks/registry';
import { TRACKS } from '../../src/data/tracks';
import { garageShells } from '../../src/tracks/trackGeometry';
import { garageRow } from '../../src/tracks/garages';
let fails = 0;
const ids = [...TRACKS.map((t) => t.id), todaysTrackId(), 'gen:a1b2c3', 'gen:zz91'];
for (const id of ids) {
  const t = buildTrack(getTrackData(id));
  const g = garageShells(t);
  if (!g) { console.log(`--   ${t.data.name}: (pit-yo‘lak modelda, garajlar yo‘q)`); continue; }
  const P = g.attributes.position;
  // the longest triangle edge in the merged geometry
  let worst = 0;
  const idx = g.index?.array;
  const tri = idx ? idx.length / 3 : P.count / 3;
  const v = (k: number) => [P.getX(k), P.getY(k), P.getZ(k)];
  for (let f = 0; f < tri; f++) {
    const a = v(idx ? idx[f * 3] : f * 3), b = v(idx ? idx[f * 3 + 1] : f * 3 + 1), c = v(idx ? idx[f * 3 + 2] : f * 3 + 2);
    for (const [p, q] of [[a, b], [b, c], [c, a]]) worst = Math.max(worst, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
  }
  const row = garageRow(t)!;
  const wraps = row[1] > t.length || row[0] < 0;
  const ok = worst < 40;
  if (!ok) fails++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${t.data.name.padEnd(34)} eng uzun qirra ${worst.toFixed(1)} m${wraps ? '  (garaj qatori start chizig‘idan o‘tadi)' : ''}`);
}
console.log(fails ? `\n${fails} FAIL` : '\nHammasi OK');
process.exitCode = fails ? 1 : 0;
