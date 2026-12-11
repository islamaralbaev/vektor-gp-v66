/**
 * v55: the ground must never come up through the road (grass on the asphalt on hilly circuits). For every track,
 * samples across the asphalt + kerbs and checks the terrain height (as drawn: bilinear/triangle under the corners).
 *   node scripts/physics/build-node.mjs scripts/scenery/terrain-check.ts scripts/physics/.work/terrain-check.mjs && node scripts/physics/.work/terrain-check.mjs
 */
import '../physics/shim-dom';
import { TRACKS } from '../../src/data/tracks';
import { buildTrack, bankOffset } from '../../src/tracks/buildTrack';
import { getTerrain } from '../../src/tracks/terrain';

let fail = 0;
for (const d of TRACKS) {
  if (d.model) continue;
  const t = buildTrack(d);
  const ter = getTerrain(t);
  if (ter.flat) { console.log(`${d.id.padEnd(13)} tekis — muammo yo'q`); continue; }
  let bad = 0, worst = 0, pts = 0;
  for (let i = 0; i < t.n; i++) {
    const lim = t.hw[i] + t.kerbWidth;
    for (let dd = -lim; dd <= lim; dd += 0.75) {
      const x = t.px[i] + t.nx[i] * dd, z = t.pz[i] + t.nz[i] * dd;
      const road = t.py[i] + bankOffset(t, i, dd);
      const over = ter.heightAt(x, z) - road;
      pts++;
      if (over > -0.05) { bad++; worst = Math.max(worst, over); }
    }
  }
  console.log(`${d.id.padEnd(13)} ${bad}/${pts} nuqtada yer asfaltdan baland (eng ko'pi ${worst.toFixed(2)} m)`);
  if (bad) fail++;
}
console.log(fail ? `FAIL (${fail})` : 'OK: hech bir trassada yer asfalt ustiga chiqmaydi');
process.exit(fail ? 1 : 0);
