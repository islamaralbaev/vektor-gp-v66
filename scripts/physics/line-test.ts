/** npm run test:line — racing line v2 vs the old one on every circuit (+ a generated track). */
import { buildTrack, type BuiltTrack } from '../../src/tracks/buildTrack';
import { LINE_OPTS, lineCorners, usableLimits, legacyOffsets, normalCorners } from '../../src/tracks/racingLine';
import type { TrackData } from '../../src/tracks/types';
import { TRACK as lazurit } from '../../src/data/tracks/lazurit';
import { TRACK as chimgan } from '../../src/data/tracks/chimgan';
import { TRACK as neonbay } from '../../src/data/tracks/neonbay';
import { TRACK as greenwood } from '../../src/data/tracks/greenwood';
import { TRACK as shamolgoh } from '../../src/data/tracks/shamolgoh';
import { TRACK as chorsu } from '../../src/data/tracks/chorsu';
import { generateTrack } from '../../src/tracks/generator';
import { simulateLap } from '../../src/ai/sim';
import { BASE_CAR } from '../../src/data/carSpec';
import { writeFileSync } from 'node:fs';

const only = process.argv.find((a) => a.startsWith('--track='))?.slice(8);
const ai = process.argv.includes('--ai');
const tracks: TrackData[] = [lazurit, chimgan, neonbay, greenwood, shamolgoh, chorsu];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
try { tracks.push((generateTrack as any)(12345, { length: 'medium', style: 'technical', elevation: 'flat', theme: 'desert' })); } catch (e) { console.log('generator:', (e as Error).message); }
const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;
const dump: Record<string, unknown> = {};
for (const d of tracks) {
  if (only && d.id !== only) continue;
  LINE_OPTS.legacy = true;
  const old = buildTrack(d);
  LINE_OPTS.legacy = false;
  const t0 = performance.now();
  const nw: BuiltTrack = buildTrack({ ...d });
  const ms = performance.now() - t0;
  const lim = usableLimits(nw);
  const cs = lineCorners(nw, nw.racing.offset, nw.racing.speed, lim);
  const csOld = lineCorners(nw, old.racing.offset, old.racing.speed, lim);
  const nm = normalCorners(nw, cs, nw.racing.speed);
  const normal = cs.filter((_, k) => nm[k]);
  void wrapGap;
  const good = normal.filter((c) => c.used >= 0.85).length;
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  console.log(`${d.name.padEnd(22)} ${(nw.length / 1000).toFixed(2)} km  build ${ms.toFixed(0)} ms  ideal ${fmt(old.racing.idealLapTime)} → ${fmt(nw.racing.idealLapTime)}  width used avg ${(avg(csOld.map((c) => c.used)) * 100).toFixed(0)} % → ${(avg(cs.map((c) => c.used)) * 100).toFixed(0)} %  normal (braking, isolated) corners ≥ 85 %: ${good}/${normal.length}`);
  if (ai) {
    const a = simulateLap(old, BASE_CAR, 1, false, true), b = simulateLap(nw, BASE_CAR, 1, false, true);
    console.log(`   Expert AI (QUALY, calib 1): old line ${fmt(a.time)}${a.valid ? '' : ' (invalid)'} → new ${fmt(b.time)}${b.valid ? '' : ' (invalid)'}  Δ ${(b.time - a.time).toFixed(2)} s`);
  }
  if (process.argv.includes('--corners')) for (const c of cs) console.log(`   ${nm[cs.indexOf(c)] ? '*' : ' '}${c.sign > 0 ? 'L' : 'R'} s=${(c.apex * nw.spacing).toFixed(0).padStart(5)} m  v ${(c.vMin * 3.6).toFixed(0).padStart(3)} km/h  in ${(c.usedIn * 100).toFixed(0).padStart(3)} %  out ${(c.usedOut * 100).toFixed(0).padStart(3)} %  straight ${c.straightAfter.toFixed(0)} m`);
  dump[d.id] = { n: nw.n };
  void legacyOffsets;
}
function wrapGap(cs: ReturnType<typeof lineCorners>, c: ReturnType<typeof lineCorners>[number], t: BuiltTrack) {
  const k = cs.indexOf(c), p = cs[(k - 1 + cs.length) % cs.length];
  return (((c.apex - p.apex) % t.n) + t.n) % t.n * t.spacing;
}
if (process.argv.includes('--dump')) writeFileSync('scripts/physics/.work/line.json', JSON.stringify(dump));
