/**
 * Grandstand overlap audit for every procedural circuit (node): the old v50 stands (straight boxes at wall + 7 m)
 * against the v51 planner. Counts footprint samples on the road / pit / houses / landmarks / other stands.
 *   node scripts/physics/build-node.mjs scripts/scenery/stand-check.ts scripts/physics/.work/stand-check.mjs && node scripts/physics/.work/stand-check.mjs
 */
import '../physics/shim-dom';
import { TRACKS } from '../../src/data/tracks';
import { buildTrack } from '../../src/tracks/buildTrack';
import { placeAt, placeAtS } from '../../src/tracks/scenery/Trackside';
import { planStands, hardObstacle, lastReports, standBlocked } from '../../src/tracks/scenery/stands/plan';

const rows: string[] = [];
let fail = 0;
for (const data of TRACKS) {
  if (data.model) continue;
  const t = buildTrack(data);
  const ob = hardObstacle(t);
  // old placement
  const objs = data.objects;
  const old = objs
    ? objs.filter((o) => o.kind === 'grandstand').map((o) => ({ p: placeAt(t, o.at, o.side ?? 'left', 7), len: o.length ?? 80 }))
    : t.stands.map((s) => ({ p: placeAtS(t, s.s, s.side, 7), len: s.length }));
  let oldTrack = 0, oldHard = 0, oldPts = 0, oldBad = 0;
  for (const { p, len } of old) {
    let bad = false;
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
    for (let z = -len / 2; z <= len / 2; z += 3) for (let x = 1.2; x <= 15.5; x += 2) {
      const lx = x * p.sgn;
      // local (x across, z along) → world, group rotation-y = yaw
      const wx = p.x + lx * c + z * s, wz = p.z - lx * s + z * c;
      oldPts++;
      if (ob.track(wx, wz, 0.5)) { oldTrack++; bad = true; } else if (ob.hard(wx, wz, 0)) { oldHard++; bad = true; }
    }
    if (bad) oldBad++;
  }
  const plans = planStands(t);
  let newTrack = 0, newHard = 0, newPts = 0;
  for (const p of plans) for (let k = 0; k < p.px.length; k++) for (let u = 0; u <= p.depth; u += 2) {
    const x = p.px[k] + p.ox[k] * u, z = p.pz[k] + p.oz[k] * u;
    newPts++;
    if (ob.track(x, z, 0.5)) newTrack++; else if (ob.hard(x, z, 0)) newHard++;
  }
  const rep = lastReports.get(data.id)!;
  const kinds = plans.map((p) => `${p.kind}${p.roof !== 'none' && p.kind !== 'main' ? '/' + p.roof : ''}${p.scaffold ? '/scaf' : ''}(${Math.round(p.s[p.s.length - 1])}m,${p.rows}r)`).join(' ');
  rows.push(`${data.id.padEnd(13)} old: ${old.length} stands, ${oldBad} cut (road ${oldTrack}/${oldPts}, houses ${oldHard})  |  new: ${plans.length}/${rep.requested} placed, road ${newTrack}/${newPts}, houses ${newHard}; dropped ${JSON.stringify(rep.dropped)}\n    ${kinds}`);
  if (newTrack || newHard) { fail++; rows.push('    ✗ a stand overlaps the road or a building'); }
  if (!plans.some((p) => p.kind === 'arc')) rows.push('    (no curved stand on this circuit)');
  // every circuit has a night race; trees / houses keep clear of the stands
  if (!data.env.night && !data.timesOfDay?.some((x) => x.env.night)) { fail++; rows.push('    ✗ no night race'); }
  for (const p of plans) if (!standBlocked(t, p.px[p.px.length >> 1] + p.ox[p.px.length >> 1] * p.depth / 2, p.pz[p.px.length >> 1] + p.oz[p.px.length >> 1] * p.depth / 2, 0)) { fail++; rows.push('    ✗ standBlocked misses stand ' + p.id); }
}
console.log(rows.join('\n'));
console.log(fail ? `FAIL (${fail})` : 'OK: no stand cuts into the road, the pit or a building; every circuit has a night race');
process.exit(fail ? 1 : 0);
