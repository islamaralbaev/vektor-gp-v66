/** Runnable with build-node.mjs. Exports the reference and Expert diagnostics by track sample. */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { TRACKS } from '../../src/data/tracks';
import { buildTrack, Pedal, surfaceAt, type BuiltTrack } from '../../src/tracks/buildTrack';
import { generateTrack, DEFAULT_GEN } from '../../src/tracks/generator';
import { carWallContact } from '../../src/tracks/colliders';
import { BASE_CAR } from '../../src/data/carSpec';
import { initPhysics } from '../../src/physics/world';
import { simulateLap } from '../../src/ai/sim';
import { getProfile } from '../../src/ai/profile';

const wrap = (i: number, n: number) => ((i % n) + n) % n;

function geometry(t: BuiltTrack) {
  let bodyEdge = 0, contacts = 0, maxStep = 0, minBodyMargin = Infinity;
  let illegal = 0, badSurface = 0, kerb = 0;
  const scratch: number[] = [];
  const line = t.racing, car = BASE_CAR;
  const pose = (i: number) => {
    const a = wrap(i - 1, t.n), b = wrap(i + 1, t.n);
    return { x: line.x[i], z: line.z[i], yaw: Math.atan2(line.x[b] - line.x[a], line.z[b] - line.z[a]) };
  };
  let prev = pose(t.n - 1);
  const perWheelSurface = !!(t.data.roadUpgrade || t.data.landmarksModel);
  for (let i = 0; i < t.n; i++) {
    const cur = pose(i);
    if (t.colliders && carWallContact(t.colliders, cur, prev, car.width / 2, car.length / 2, scratch)) contacts++;
    const margin = t.hw[i] - Math.abs(line.offset[i]) - car.width / 2;
    minBodyMargin = Math.min(minBodyMargin, margin);
    if (margin < -0.2) bodyEdge++;
    maxStep = Math.max(maxStep, Math.abs(line.offset[i] - line.offset[wrap(i - 1, t.n)]));
    let outside = 0;
    const rel = cur.yaw - Math.atan2(t.tx[i], t.tz[i]);
    const sr = Math.sin(rel), cr = Math.cos(rel), sy = Math.sin(cur.yaw), cy = Math.cos(cur.yaw);
    for (let w = 0; w < 4; w++) {
      const axle = car.wheelbase * ((w < 2 ? 1 : 0) - car.frontWeight);
      const side = (w % 2 ? -1 : 1) * (w < 2 ? car.trackFront : car.trackRear) / 2;
      const index = perWheelSurface ? wrap(Math.floor(i + (axle * cr - side * sr) / t.spacing), t.n) : i;
      const wx = cur.x + axle * sy + side * cy, wz = cur.z + axle * cy - side * sy;
      const d = perWheelSurface ? (wx - t.px[index]) * t.nx[index] + (wz - t.pz[index]) * t.nz[index]
        : line.offset[i] + axle * sr + side * cr;
      if (Math.abs(d) > t.hw[index] + 0.2) outside++;
      const surface = surfaceAt(t, index, d);
      if (surface === 1) kerb++;
      else if (surface !== 0 && surface !== 6) badSurface++;
    }
    if (outside === 4) illegal++;
    prev = cur;
  }
  return { illegal, contacts, maxStep, minBodyMargin, bodyEdge, badSurface, kerb };
}

const result = [];
const filter = process.argv[3];
await initPhysics();
for (const data of [...TRACKS, generateTrack(12345, DEFAULT_GEN)]) {
  if (filter && !filter.split(',').includes(data.id)) continue;
  const t = buildTrack(data), line = t.racing, ai = getProfile(t, BASE_CAR);
  const wet = getProfile(t, BASE_CAR, 0.65);
  const lowPressure = getProfile(t, { ...BASE_CAR, brakePressure: BASE_CAR.brakePressure * 0.65 });
  assert.strictEqual(getProfile(t, BASE_CAR), ai, 'identical spec must hit the cache');
  assert.notStrictEqual(ai, lowPressure, 'brake pressure must be part of the cache key');
  assert(wet.idealLapTime > line.idealLapTime, 'lower grip must slow the reference lap');
  assert(lowPressure.idealLapTime > ai.idealLapTime, 'lower brake pressure must slow the Expert profile');

  const incidents: { s: number; wall: boolean; offTrack: boolean }[] = [];
  const sim = simulateLap(t, BASE_CAR, 1, false, true, (s, wall, offTrack) => {
    if (incidents.every((entry) => Math.abs(entry.s - s) > 20)) incidents.push({ s, wall, offTrack });
  });
  const g = geometry(t);
  let accelError = 0, brakeError = 0, coast = 0, dryFull = 0;
  for (let i = 0; i < t.n; i++) {
    const v = line.speed[i], next = line.speed[(i + 1) % t.n];
    assert(Number.isFinite(v) && v > 0 && v <= line.vCap[i] + 0.001);
    const a = (next ** 2 - v ** 2) / (2 * line.distance[i]);
    accelError = Math.max(accelError, a - line.traction[i]);
    brakeError = Math.max(brakeError, -a - line.brake[i]);
    if (line.pedal[i] === Pedal.Coast) { assert(a < 0, 'coasting must lose speed'); coast++; }
    if (line.pedal[i] === Pedal.Full) dryFull++;
  }
  const row = {
    id: data.id, name: data.name, n: t.n, sp: t.spacing, length: t.length,
    geometry: g, ideal: line.idealLapTime, lap: sim.time, valid: sim.valid, sectors: sim.sectors, incidents,
    accelError, brakeError, coast, dryFull, wetTime: wet.idealLapTime, lowPressureTime: lowPressure.idealLapTime,
    zone: Array.from(line.zone), speed: Array.from(line.speed), ai: Array.from(ai.speed), offset: Array.from(line.offset),
    curv: Array.from(line.curv), grade: Array.from(t.grade), bank: Array.from(t.bank), pedal: Array.from(line.pedal),
    vCap: Array.from(line.vCap), brake: Array.from(line.brake), traction: Array.from(line.traction),
    distance: Array.from(line.distance), corners: t.corners, aero: t.wingZones,
  };
  result.push(row);
  console.log(data.id, g, 'reference', line.idealLapTime.toFixed(2),
    'AI', sim.time.toFixed(2), sim.valid ? 'clean' : 'invalid', 'sectors', sim.sectors.length);
}
writeFileSync(process.argv[2] ?? 'scripts/physics/.work/racing-audit.json', JSON.stringify(result));
const failed = result.filter((r) => r.geometry.illegal || r.geometry.contacts || r.geometry.badSurface ||
  r.brakeError > 0.15 || r.accelError > 0.15 || !r.valid || r.sectors.length !== 3 || !r.dryFull);
if (failed.length) {
  console.error('Racing line audit failures:', failed.map((r) => r.id).join(', '));
  process.exitCode = 1;
}
