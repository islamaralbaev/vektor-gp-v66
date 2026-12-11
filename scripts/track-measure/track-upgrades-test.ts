import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { TRACKS } from '../../src/data/tracks';
import { pitBoxes } from '../../src/game/pit';
import { buildTrack, inWingZone, SAUSAGE, SURFACE_IDS, surfaceAt, validateTrack } from '../../src/tracks/buildTrack';
import { carWallContact } from '../../src/tracks/colliders';
import { buildTrackGeometry } from '../../src/tracks/trackGeometry';

const ray = new Raycaster(), down = new Vector3(0, -1, 0), mat = new MeshBasicMaterial();
for (const data of TRACKS) {
  if (!data.roadUpgrade && !data.landmarksModel) continue;
  const t = buildTrack(data), p = t.pit;
  assert(p);
  assert(pitBoxes(t).every(box => p.mode[box.i] === 2), data.id + ' garage positions');
  const geometry = buildTrackGeometry(t);
  const lane = new Mesh(geometry.pit!.lane, mat), road = new Mesh(geometry.road, mat);
  const hitAt = (mesh: Mesh, i: number, d: number) => {
    const j = (i + 1) % t.n;
    const x = 0.8 * (t.px[i] + t.nx[i] * d) + 0.2 * (t.px[j] + t.nx[j] * d);
    const z = 0.8 * (t.pz[i] + t.nz[i] * d) + 0.2 * (t.pz[j] + t.nz[j] * d);
    ray.set(new Vector3(x, t.py[i] + 2, z), down);
    return ray.intersectObject(mesh).length > 0;
  };
  if (data.roadUpgrade) {
    const baseline = buildTrack({...data, roadUpgrade: undefined});
    assert.equal(t.length, baseline.length);
    assert.equal(p.exitS - baseline.pit!.exitS, 50);
    assert.deepEqual(p.limitS, baseline.pit!.limitS);
    for (let i = 0; i < t.n; i++) assert(Math.abs(t.hw[i] - baseline.hw[i] - data.roadUpgrade.extraWidth / 2) < 1e-4);
    for (const side of [1, -1]) {
      const mask = side > 0 ? t.kerbL : t.kerbR;
      const good = (i: number, tag: number) => mask[i] === tag && mask[(i + 1) % t.n] === tag && !p.mode[i];
      const kerb = mask.findIndex((_, i) => good(i, 1));
      const shoulder = mask.findIndex((_, i) => good(i, 0));
      assert(kerb >= 0 && shoulder >= 0, data.id + ' kerbs on both sides');
      const d = (i: number) => side * (t.hw[i] + 0.3);
      assert.equal(surfaceAt(t, shoulder, d(shoulder)), 0);
      assert.equal(surfaceAt(t, shoulder, side * (t.hw[shoulder] - 0.1)), 6);
      assert.equal(surfaceAt(t, kerb, d(kerb)), 1);
      assert(hitAt(new Mesh(side > 0 ? geometry.shoulderL : geometry.shoulderR, mat), shoulder, d(shoulder)));
      assert(hitAt(new Mesh(side > 0 ? geometry.kerbL : geometry.kerbR, mat), kerb, d(kerb)));
    }
    let samples = 0;
    for (let i = 0; i < t.n; i += 3) {
      if (p.mode[i] !== 1 || !p.mode[(i + 1) % t.n] || i * t.spacing > p.exitS || p.outer[i] - t.hw[i] < 0.25) continue;
      for (const q of [0.12, 0.5, 0.88]) {
        const d = p.side * (t.hw[i] + (p.outer[i] - t.hw[i]) * q);
        assert.equal(surfaceAt(t, i, d), 0, data.id + ' pit exit grip');
        assert(hitAt(lane, i, d) || hitAt(road, i, d) || hitAt(lane, (i + 1) % t.n, d), data.id + ' pit exit visible asphalt');
        samples++;
      }
    }
    assert(samples > 0);
    if (t.sausage) {
      const { side, start, end } = t.sausage;
      const i = Math.floor((start + end) / 2);
      const d = side * (t.hw[i] + t.kerbWidth + SAUSAGE.gap + SAUSAGE.width * 0.5);
      assert.equal(SURFACE_IDS[surfaceAt(t, i, d)], 'sausage');
      assert(hitAt(new Mesh(geometry.sausage!, mat), i, d));
      console.log(data.id, 'raised strip', Math.round(start * t.spacing) + ' m');
    }
    console.log(data.id, 'road width +' + data.roadUpgrade.extraWidth, 'pit exit +50 m;', samples, 'pit surface/mesh checks');
  } else {
    assert.deepEqual(validateTrack(t), []);
    assert.equal(t.corners.length, 19);
    assert(t.corners.every((c, i) => i === 0 || c.s > t.corners[i - 1].s));
    assert(t.sectorS[0] > 0 && t.sectorS[0] < t.sectorS[1] && t.sectorS[1] < t.length);
    assert.equal(t.wingZones.length, 4);
    for (const [idx, from, to] of [[0, 5, 7], [1, 13, 14], [2, 14, 16], [3, 19, 1]]) {
      const [a, b] = t.wingZones[idx];
      assert(a > t.corners[from - 1].s && b < t.corners[to - 1].s);
      assert(inWingZone(t, a) && inWingZone(t, b));
    }
    assert(t.wingZones[3][0] > t.wingZones[3][1] && inWingZone(t, 0) && inWingZone(t, t.length - 1));
    const scratch: number[] = [];
    for (let i = 0; i < t.n; i += 4) {
      const pose = {x: t.px[i], z: t.pz[i], yaw: Math.atan2(t.tx[i], t.tz[i])};
      assert(!carWallContact(t.colliders!, pose, pose, 1, 2.7, scratch), 'new centreline must clear walls');
    }
    console.log(data.id, t.length, t.wingZones);
    if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify({
      length: t.length, sp: t.spacing,
      points: Array.from(t.px, (x, i) => [x, t.pz[i], t.py[i]]),
      clearance: Array.from(t.hw, (w, i) => p.mode[i] ? p.outer[i] + 8 : w + 9),
      corners: t.corners, wing: t.wingZones, sectors: t.sectorS,
    }));
  }
}
