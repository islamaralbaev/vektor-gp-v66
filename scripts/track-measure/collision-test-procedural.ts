/**
 * The other circuits: their colliders are built from the drawn wall faces (wallL/wallR offsets). This checks it: a car swept outward at every corner (headings 0/±12°) must touch where its corner meets the drawn
 * wall face (polyline of the wall offsets), within 10 cm.
 */
import { buildTrack } from '../../src/tracks/buildTrack';
import { carWallContact } from '../../src/tracks/colliders';
import { TRACK as lazurit } from '../../src/data/tracks/lazurit';
import { TRACK as chimgan } from '../../src/data/tracks/chimgan';
import { TRACK as neonbay } from '../../src/data/tracks/neonbay';
import { TRACK as greenwood } from '../../src/data/tracks/greenwood';
import { TRACK as shamolgoh } from '../../src/data/tracks/shamolgoh';
import { TRACK as chorsu } from '../../src/data/tracks/chorsu';
import { TRACK as moonlit } from '../../src/data/tracks/moonlit_2026';
const TRACKS = [lazurit, chimgan, neonbay, greenwood, shamolgoh, chorsu, moonlit];
import { BASE_CAR } from '../../src/data/carSpec';

const tmp: number[] = [];
let failed = 0;
for (const data of TRACKS) {
  if (data.model) continue;
  const t = buildTrack(data);
  // drawn wall faces as segments
  const segs: number[] = [];
  for (const side of [1, -1]) for (let i = 0; i < t.n; i++) {
    const j = (i + 1) % t.n, gap = side > 0 ? t.wallGapL[i] : t.wallGapR[i];
    if (gap) continue;
    const wi = side > 0 ? t.wallL[i] : t.wallR[i], wj = side > 0 ? t.wallL[j] : t.wallR[j];
    segs.push(t.px[i] + t.nx[i] * wi * side, t.pz[i] + t.nz[i] * wi * side, t.px[j] + t.nx[j] * wj * side, t.pz[j] + t.nz[j] * wj * side);
  }
  const toWall = (x: number, z: number) => {
    let best = Infinity;
    for (let s = 0; s < segs.length; s += 4) {
      const ax = segs[s], az = segs[s + 1], ex = segs[s + 2] - ax, ez = segs[s + 3] - az;
      if (Math.abs(ax - x) > 30 || Math.abs(az - z) > 30) continue;
      const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
      best = Math.min(best, Math.hypot(x - ax - ex * u, z - az - ez * u));
    }
    return best;
  };
  let worst = 0, n = 0;
  for (const c of t.corners) {
    const i0 = Math.floor(c.s / t.spacing), side = t.curv[i0] > 0 ? -1 : 1;
    for (let k = -30; k <= 30; k += 2) {
      const i = (i0 + k + t.n) % t.n;
      if ((side > 0 ? t.wallGapL[i] : t.wallGapR[i]) || (t.pit?.mode[i] && t.pit.side === side)) continue;
      for (const dy of [0, 0.21, -0.21]) {
        const yaw = Math.atan2(t.tx[i], t.tz[i]) + dy;
        // the same contact test the physics uses, sweeping the car outward 1 cm at a time
        for (let d = 0; d < 60; d += 0.01) {
          const x = t.px[i] + t.nx[i] * d * side, z = t.pz[i] + t.nz[i] * d * side;
          const prev = { x: x - t.nx[i] * 0.01 * side, z: z - t.nz[i] * 0.01 * side, yaw };
          const hit = carWallContact(t.colliders!, { x, z, yaw }, prev, BASE_CAR.width / 2, BASE_CAR.length / 2, tmp);
          if (hit) { worst = Math.max(worst, toWall(hit.px, hit.pz)); n++; break; }
        }
      }
    }
  }
  const ok = worst < 0.1;
  if (!ok) failed++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${data.name.padEnd(30)} ${n} contacts, max distance to the drawn wall ${(worst * 100).toFixed(1)} cm`);
}
console.log(failed ? `${failed} circuits FAILED` : 'all circuits < 10 cm');
