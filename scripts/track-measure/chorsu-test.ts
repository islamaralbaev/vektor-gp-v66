import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { TRACKS } from '../../src/data/tracks';
import { BASE_CAR } from '../../src/data/carSpec';
import { hashTrack } from '../../src/game/ghost';
import { pitBoxes } from '../../src/game/pit';
import { simulateLap } from '../../src/ai/sim';
import { initPhysics } from '../../src/physics/world';
import { buildTrack, surfaceAt, validateTrack } from '../../src/tracks/buildTrack';
import { carWallContact } from '../../src/tracks/colliders';
import { districtBuildings, districtLandmarks, districtMarket, districtPavilions, clearDistrictPlot } from '../../src/tracks/scenery/chorsuDistrict';
import { pavilionShell } from '../../src/tracks/scenery/pavilion';
import { buildTrackGeometry } from '../../src/tracks/trackGeometry';

const shell = pavilionShell();
const pos = shell.getAttribute('position');
const idx = shell.getIndex()!;
const edges = new Map<string, [number, number]>();
const key = (i: number) => [pos.getX(i), pos.getY(i), pos.getZ(i)].map((v) => Math.round(v * 100000)).join(',');
for (let i = 0; i < idx.count; i += 3) {
  const tri = [key(idx.getX(i)), key(idx.getX(i + 1)), key(idx.getX(i + 2))];
  if (new Set(tri).size !== 3) continue; // pole collapses an edge into one point
  for (let edge = 0; edge < 3; edge++) {
    const a = tri[edge], b = tri[(edge + 1) % 3];
    const name = a < b ? a + '|' + b : b + '|' + a;
    const count = edges.get(name) ?? [0, 0];
    count[a < b ? 0 : 1]++;
    edges.set(name, count);
  }
}
assert([...edges.values()].every(([a, b]) => a === 1 && b === 1), 'pavilion must be closed and consistently wound');
const shellMesh = new Mesh(shell, new MeshBasicMaterial());
const ray = new Raycaster();
for (const from of [new Vector3(0, 2, 0), new Vector3(0, -2, 0), new Vector3(3, 0.26, 0), new Vector3(3, 0.63, 0)]) {
  const toward = new Vector3(0, from.x ? from.y : 0.28, 0).sub(from).normalize();
  ray.set(from, toward);
  assert(ray.intersectObject(shellMesh).length, 'pavilion should be visible from outside with front-face culling');
}

const data = TRACKS.filter((t) => t.id === 'chorsu' || t.id === 'chorsu_v2');
assert.equal(data.length, 2);
assert.notEqual(hashTrack(data[0]), hashTrack(data[1]));
await initPhysics();
const output = [];
for (const entry of data) {
  const t = buildTrack(entry);
  const pit = t.pit!;
  const issues = validateTrack(t);
  const modern = t.data.id === 'chorsu_v2';
  const boxes = pitBoxes(t);
  const pavilions = districtPavilions(t);
  const lots = districtMarket(t);
  const buildings = districtBuildings(t);
  const landmarks = districtLandmarks(t);
  assert.equal(pavilions.length, 3);
  assert(lots.filter((plot) => plot.kind === 'awning').length > 4);

  for (const [i, p] of pavilions.entries()) {
    const circumference = Array.from({ length: 24 }, (_, k) => ({
      x: p.x + p.radius * 1.06 * Math.cos(k * Math.PI / 12),
      z: p.z + p.radius * 1.06 * Math.sin(k * Math.PI / 12),
      width: 2, depth: 2, yaw: 0,
    }));
    assert(circumference.every((plot) => clearDistrictPlot(t, plot)), `${entry.id} pavilion ${i + 1} must clear road and pit`);
  }
  assert(lots.every((plot) => clearDistrictPlot(t, plot)));
  assert(buildings.every((plot) => clearDistrictPlot(t, plot)));
  assert(pit && boxes.length >= 10 && boxes.every((box) => pit.mode[box.i] === 2));
  assert(t.sectorS[0] > 0 && t.sectorS[0] < t.sectorS[1] && t.sectorS[1] < t.length);
  // End/start positions sampled on a closed ring.
  assert(Math.hypot(t.px[0] - t.px[t.n - 1], t.pz[0] - t.pz[t.n - 1]) < 1.12 * t.spacing);
  const geometry = buildTrackGeometry(t);
  const road = new Mesh(geometry.road, new MeshBasicMaterial({ side: DoubleSide }));
  let surfaceTests = 0;
  for (let i = 0; i < t.n; i += 17) {
    const j = (i + 1) % t.n;
    const x = (t.px[i] + t.px[j]) / 2, z = (t.pz[i] + t.pz[j]) / 2;
    ray.set(new Vector3(x, t.py[i] + 5, z), new Vector3(0, -1, 0));
    assert(ray.intersectObject(road).length > 0, entry.id + ' road geometry must be under the centreline');
    assert.equal(surfaceAt(t, i, 0), 0);
    surfaceTests++;
  }
  const racing = t.racing;
  const pose = (i: number) => {
    const a = (i - 1 + t.n) % t.n, b = (i + 1) % t.n;
    return { x: racing.x[i], z: racing.z[i], yaw: Math.atan2(racing.x[b] - racing.x[a], racing.z[b] - racing.z[a]) };
  };
  let contacts = 0;
  const scratch: number[] = [];
  for (let i = 0; i < t.n; i++) {
    if (carWallContact(t.colliders!, pose(i), pose((i - 1 + t.n) % t.n), BASE_CAR.width / 2, BASE_CAR.length / 2, scratch)) contacts++;
  }
  if (modern) {
    assert(5500 <= t.length && t.length <= 6000, `V2 length ${t.length}`);
    assert.deepEqual(issues, [], 'V2 must have a valid closed race corridor');
    assert.equal(contacts, 0);
    assert(landmarks.filter((l) => l.kind === 'metro').length === 2);
    assert(buildings.length > 100);
  }
  const incidents: number[] = [];
  const lap = simulateLap(t, BASE_CAR, 1, false, true, (s) => {
    if (incidents.every((old) => Math.abs(s - old) > 20)) incidents.push(Math.round(s));
  });
  console.log(entry.id, `${t.length.toFixed(2)} m`, 'hash', hashTrack(entry),
    'geometry', issues, 'static racing contacts', contacts, 'road rays', surfaceTests,
    'lots', lots.length, 'mapped buildings', buildings.length,
    'pit', pit.entryS.toFixed(1), pit.exitS.toFixed(1), 'garage boxes', boxes.length,
    'AI', lap.time.toFixed(3), lap.valid, 'sectors', lap.sectors, 'incidents', incidents);
  assert(lap.valid && lap.sectors.length === 3, entry.id + ' AI complete, clean lap');
  output.push({ id: entry.id, length: t.length, laps: lap.time, sectors: lap.sectors, hash: hashTrack(entry),
    road: Array.from(t.px, (x, i) => [x, t.pz[i], t.py[i]]), standings: t.corners,
    lots, buildings, pavilions, landmarks, pit: [pit.entryS, pit.exitS], wing: t.wingZones,
  });
}
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(output));
console.log('PASS Chorsu geometry, scenery, closed roof, visible road, unique saves and AI laps.');
