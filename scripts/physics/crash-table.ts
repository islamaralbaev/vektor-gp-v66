/**
 * v53 crash table: one wall impact at a given speed and angle → damage class and whether the car is out,
 * for the damage settings "Yengil" and "To'liq". Hits under ~80 km/h of lost speed must never retire the car.
 *   node scripts/physics/build-node.mjs scripts/physics/crash-table.ts scripts/physics/.work/crash-table.mjs && node scripts/physics/.work/crash-table.mjs
 */
import { applyImpact, freshDamage, type DamageSetting } from '../../src/physics/damage';
import type { CarImpact } from '../../src/physics/carPhysics';

let fail = 0;
const rand = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
const hit = (kmh: number, angle: number, front = true): CarImpact => {
  const v = kmh / 3.6, a = (angle * Math.PI) / 180;
  const dvn = v * Math.sin(a) * 1.3;            // into the wall + a little bounce
  const dv = Math.hypot(dvn, v * Math.cos(a) * 0.25);
  return { seq: 1, dv, dvn, angle, speed: v, fwd: front ? 2.2 : -2.2, left: 0.5, nx: 1, nz: 0, wall: true, x: 0, z: 0 };
};
for (const set of ['light', 'full'] as DamageSetting[]) {
  console.log(`\n=== ${set === 'light' ? 'Yengil' : "To'liq"} ===   (km/h × burchak → zarba turi, G, chiqdimi)`);
  const angles = [10, 30, 60, 90];
  console.log('km/h   ' + angles.map((a) => `${a}°`.padEnd(22)).join(''));
  for (const kmh of [40, 60, 80, 100, 140, 180, 230, 280]) {
    const cells = angles.map((ang) => {
      const d = freshDamage();
      const im = hit(kmh, ang);
      const kind = applyImpact(d, im, 0, rand, set) ?? '—';
      const lost = im.dvn * 3.6;
      if (d.retired && lost < 80) { fail++; }
      return `${kind} ${Math.round(d.last?.g ?? 0)}G${d.retired ? ' CHIQDI' : ''}`.padEnd(22);
    });
    console.log(String(kmh).padEnd(7) + cells.join(''));
  }
  // three medium hits in a row (≈ 70 km/h, 45°) — still racing?
  const d = freshDamage();
  for (let k = 0; k < 3; k++) applyImpact(d, hit(70, 45), k, rand, set);
  console.log(`3 × (70 km/h, 45°): ${d.retired ? 'CHIQDI' : 'davom etadi'} (osma ${d.susp.map((v) => Math.round(v * 100) + '%').join(' ')})`);
  if (d.retired) fail++;
}
console.log(fail ? `\nFAIL (${fail})` : '\nOK: 80 km/h dan kichik zarba hech qachon poygadan chiqarmaydi');
process.exit(fail ? 1 : 0);
