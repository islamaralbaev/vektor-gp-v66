/**
 * AI racecraft (npm run test:racecraft [track] [laps] [difficulty]): 20 cars (the player's car driven by an Expert AI
 * too), a full race. Counts:
 *  - clean on-track overtakes (a car moves from behind to ahead of another while neither is in the pit lane,
 *    recovering, retired or just rejoined), per mode of the passing car;
 *  - car-to-car contacts and who caused them (the car that hit with its front, the other car hit at the rear /
 *    side; side-by-side scrapes are counted separately);
 *  - emergencies: a car ahead in our path with time-to-collision < 1.0 s; avoided = no contact within 2 s.
 * Writes the events to scripts/physics/.work/racecraft-<track>.json (for clips).
 */
import { getPhysicsLevel } from '../../src/physics/physicsLevel';
import './shim-dom';
import fs from 'fs';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession, DT } from '../../src/game/session';
import { useGame } from '../../src/game/store';
import { AIDriver, type Difficulty } from '../../src/ai/driver';
import { inPitLane } from '../../src/game/pit';
import { outOfControl } from '../../src/ai/racecraft';
import { MY_TEAM } from '../../src/data/teams';
import { saveTrained, parseTrained } from '../../src/ai/trainedGenome';

const trackId = process.argv[2] ?? 'lazurit';
const laps = +(process.argv[3] ?? 10);
const diff = (process.argv[4] ?? 'hard') as Difficulty;
const seed = +(process.env.SEED ?? 5);
await initPhysics();
// TRAINED=<file.json>: every AI drives with that "AI mashg'ulot" genome (as in the game once it is saved)
if (process.env.TRAINED) {
  const r = parseTrained(fs.readFileSync(process.env.TRAINED, 'utf8'));
  if (typeof r === 'string') throw new Error(r);
  saveTrained(r);
  console.log(`trained genome: ${r.trackName} ${r.bestLap.toFixed(3)} (${r.generations} gen)`);
}
useGame.getState().updateSettings({ physicsLevel: getPhysicsLevel(), damage: 'full', tyreAllocation: false, lang: 'uz', teamId: MY_TEAM });
createSession(trackId, 'race', { race: { aiCount: 19, laps, difficulty: diff, aggression: 0.5, start: 'random' }, seed });
const s = getSession()!;
const t = s.track, L = t.length;
// the player's car: an AI too (same difficulty)
const pai = new AIDriver({ id: s.player.id, car: s.car, spec: s.player.spec, track: t, difficulty: diff, personality: { brake: 0, consistency: 0.7, aggression: 0.5 }, aggression: 0.5, calib: 1, seed: 99 });
const inp = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
let fr = 0;
s.controller = (ss) => {
  if (fr++ % 2 === 0) pai.plan({ others: ss.cars.filter((o) => o !== ss.player).map((o) => ({ id: o.id, car: o.car, progress: 0 })), time: ss.wallTime, started: !!ss.race?.started, far: false }, 2 / 60);
  pai.control(1 / 60, inp);
  return { throttle: inp.throttle, brake: inp.brake, steer: inp.steer, hybrid: inp.hybrid };
};
(s.player as unknown as { aiProxy: AIDriver }).aiProxy = pai;
const drv = (rc: (typeof s.cars)[number]) => rc.ai ?? (rc === s.player ? pai : null);
// a field with real pace differences (slower cars ahead to pass): each car's pace × 0.975 … 1.005 (fixed by seed)
const spread = +(process.env.SPREAD ?? 0.03);
{
  let r = seed * 7919 + 13;
  const rnd = () => { r = (r * 16807) % 2147483647; return r / 2147483647; };
  for (const rc of s.cars) { const a = drv(rc); if (a) a.calib *= 1 - spread * 0.83 + rnd() * spread; }
}

const prog = (rc: (typeof s.cars)[number]) => rc.timer.completedLaps.length * L + rc.car.s;
const troubled = new Map<number, number>();   // car id → time until which it does not count (recovering / pit)
const pairBefore = new Map<string, number>();
const overtakes: { t: number; by: string; on: string; lap: number; s: number; mode: string; ds?: number }[] = [];
const contacts: { t: number; a: string; b: string; fault: string | null; dv: number; s: number; lap: number; kind: string }[] = [];
const emerg: { t: number; car: string; other: string; ttc: number; s: number; avoided?: boolean }[] = [];
const seen = new Map<number, number>();
const lastEm = new Map<number, number>();
let tick = 0;
const rec: number[][] = [];
const spinBuf = new Map<number, string[]>(), spinOn = new Map<number, boolean>();
const maxTicks = 60 * (laps * 140 + 120);
let trackLimits = 0, recovers = 0;
const incState = new Map<number, { off: boolean; rec: boolean }>();
const raceDone = () => (s.race as unknown as { phase: string }).phase === 'done';
while (!raceDone() && tick++ < maxTicks) {
  s.step();
  if (!s.race?.started) continue;
  const now = s.wallTime;
  if (process.env.REC && tick % 3 === 0) { const row = [+now.toFixed(2)]; for (const rc of s.cars) row.push(rc.id, +rc.car.x.toFixed(2), +rc.car.z.toFixed(2), +rc.car.yaw.toFixed(3), +(rc.car.u * 3.6).toFixed(0), (drv(rc) as unknown as { emergency?: boolean })?.emergency ? 1 : 0, (drv(rc)?.mode === 'overtake' ? 1 : 0)); rec.push(row); }
  for (const rc of s.cars) {
    const a = drv(rc);
    // incidents per car: track limits (4 wheels off — counted when it starts), spins (recover mode entered)
    const was = incState.get(rc.id) ?? { off: false, rec: false };
    if (!rc.finished && !inPitLane(t, rc.car)) {
      if (rc.car.offTrack && !was.off) trackLimits++;
      if (a?.mode === 'recover' && !was.rec) recovers++;
    }
    incState.set(rc.id, { off: rc.car.offTrack, rec: a?.mode === 'recover' });
    if (rc.finished || rc.damage.retired || inPitLane(t, rc.car) || a?.mode === 'recover' || a?.mode === 'pit' || rc.car.offTrack) troubled.set(rc.id, now + 4);
  }
  if (process.env.SPINLOG) for (const rc of s.cars) {
    const a = drv(rc) as unknown as Record<string, any> | null; if (!a) continue;
    const buf = (spinBuf.get(rc.id) ?? []); spinBuf.set(rc.id, buf);
    if (tick % 6 === 0) { buf.push(`${now.toFixed(1)} s ${rc.car.s.toFixed(0)} v ${(rc.car.u*3.6).toFixed(0)} d ${rc.car.d.toFixed(1)} lane ${a.laneD?.toFixed?.(1)} ex ${a.extra?.toFixed?.(2)} mode ${a.mode} ot ${a.ot?.phase ?? '-'} em ${a.emergency} cap ${(a.trafficLimit*3.6).toFixed(0)} r ${rc.car.r.toFixed(2)} vy ${rc.car.v.toFixed(1)} off ${rc.car.offTrack}`); if (buf.length > 14) buf.shift(); }
    const oc = outOfControl(t, rc.car) && a.mode !== 'recover' && !rc.finished;
    if (oc && !spinOn.get(rc.id)) { console.log(`SPIN ${rc.name} t ${now.toFixed(1)}\n   ` + buf.join('\n   ')); }
    spinOn.set(rc.id, oc);
  }
  // overtakes: order changes between pairs that are close on track
  for (let x = 0; x < s.cars.length; x++) for (let y = x + 1; y < s.cars.length; y++) {
    const A = s.cars[x], B = s.cars[y];
    const d = prog(A) - prog(B);
    const key = `${A.id}-${B.id}`;
    const prev = pairBefore.get(key);
    if (Math.abs(d) < 40) {
      if (prev !== undefined && Math.sign(prev) !== Math.sign(d) && Math.abs(prev) < 40) {
        const okA = (troubled.get(A.id) ?? 0) < now, okB = (troubled.get(B.id) ?? 0) < now;
        if (okA && okB && now > 8) {
          const by = d > 0 ? A : B, on = d > 0 ? B : A;
          overtakes.push({ t: +now.toFixed(1), by: by.name, on: on.name, lap: by.timer.completedLaps.length + 1, s: Math.round(by.car.s), mode: drv(by)?.mode ?? '?' });
        }
      }
      pairBefore.set(key, d);
    } else pairBefore.delete(key);
  }
  // contacts
  for (const rc of s.cars) {
    const im = rc.car.impact;
    if (!im || seen.get(rc.id) === im.seq) continue;
    seen.set(rc.id, im.seq);
    if (im.wall || im.dv < 1.0) continue;
    // the other car: the nearest one to the contact point
    let other = null as (typeof s.cars)[number] | null, bd = 1e9;
    for (const o of s.cars) { if (o === rc) continue; const dd = Math.hypot(o.car.x - im.x, o.car.z - im.z); if (dd < bd) { bd = dd; other = o; } }
    if (!other) continue;
    const half = rc.spec.length / 2;
    const front = im.fwd > half * 0.45, rear = im.fwd < -half * 0.45;
    // only once per pair and moment
    if (contacts.some((c) => Math.abs(c.t - now) < 0.3 && ((c.a === rc.name && c.b === other!.name) || (c.a === other!.name && c.b === rc.name)))) continue;
    const kind = front ? 'front' : rear ? 'rear' : 'side';
    contacts.push({ t: +now.toFixed(2), a: rc.name, b: other.name, fault: front ? rc.name : rear ? other.name : null, dv: +im.dv.toFixed(1), s: Math.round(rc.car.s), lap: rc.timer.completedLaps.length + 1, kind });
    { const A = drv(rc) as unknown as Record<string, any>, B = drv(other) as unknown as Record<string, any>;
      const info = (x: Record<string, any> | null, r: typeof rc) => x ? `${r.name.split(' ')[0]} mode ${x.mode} ot ${x.ot?.phase ?? '-'} em ${x.emergency} lane ${x.laneD?.toFixed?.(1)} d ${r.car.d.toFixed(1)} v ${(r.car.u * 3.6).toFixed(0)} cap ${(x.trafficLimit * 3.6).toFixed(0)} fin ${r.finished} pit ${inPitLane(t, r.car)}` : r.name;
      (contacts[contacts.length - 1] as Record<string, unknown>).ctx = `${info(A, rc)} || ${info(B, other)}`; }
  }
  // emergencies: TTC < 1 s to a car ahead in our path
  if (tick % 3 === 0) for (const rc of s.cars) {
    if (rc.finished || rc.damage.retired || inPitLane(t, rc.car)) continue;
    const c = rc.car;
    for (const o of s.cars) {
      if (o === rc || o.finished) continue;
      let ds = o.car.s - c.s; if (ds > L / 2) ds -= L; if (ds < -L / 2) ds += L;
      if (ds <= rc.spec.length || ds > 60) continue;
      if (Math.abs(o.car.d - c.d) > 2.2) continue;
      const closing = c.u - o.car.u;
      if (closing <= 0.5) continue;
      const ttc = (ds - rc.spec.length) / closing;
      if (ttc < 1.0 && now - (lastEm.get(rc.id) ?? -9) > 4) {
        lastEm.set(rc.id, now);
        emerg.push({ t: +now.toFixed(2), car: rc.name, other: o.name, ttc: +ttc.toFixed(2), s: Math.round(c.s) });
      }
    }
  }
}
for (const e of emerg) e.avoided = !contacts.some((c) => c.t >= e.t - 0.05 && c.t <= e.t + 2 && (c.a === e.car || c.b === e.car));
const aiFault = contacts.filter((c) => c.fault !== null);
const byMode: Record<string, number> = {};
for (const o of overtakes) byMode[o.mode] = (byMode[o.mode] ?? 0) + 1;
console.log(`\n${t.data.name}: 20 mashina, ${laps} aylana, ${diff}, ${(s.wallTime / 60).toFixed(1)} daqiqa poyga vaqti${raceDone() ? '' : ' (tugamadi!)'}`);
console.log(`Quvib o‘tishlar (toza, trekda): ${overtakes.length}  ${JSON.stringify(byMode)}`);
console.log(`Mashinalararo to‘qnashuvlar: ${contacts.length} (aybdor aniq: ${aiFault.length}, yonma-yon tegish: ${contacts.length - aiFault.length}); dv >= 3 m/s: ${contacts.filter((c) => c.dv >= 3).length}`);
console.log(`Favqulodda holatlar (TTC < 1 s): ${emerg.length}, to‘qnashuvsiz chetlab o‘tildi: ${emerg.filter((e) => e.avoided).length}`);
if (!raceDone()) for (const rc of s.cars) if (!rc.finished) console.log(`   tugatmagan: ${rc.name} aylana ${rc.timer.completedLaps.length} ret ${rc.damage.retired} mode ${drv(rc)?.mode} v ${rc.car.u.toFixed(1)} s ${rc.car.s.toFixed(0)} pit ${inPitLane(t, rc.car)}`);
const st = { attempts: 0, passes: 0, aborts: 0, emergencies: 0, escapes: 0, fullBrakes: 0, defends: 0 } as Record<string, number>;
for (const rc of s.cars) { const a = drv(rc) as unknown as { stats?: Record<string, number> }; if (a?.stats) for (const k in st) st[k] += a.stats[k] ?? 0; }
console.log(`AI qarorlari: ${JSON.stringify(st)}`);
console.log(`Trek chegarasidan chiqish (4 g‘ildirak): ${trackLimits}; spin / recover: ${recovers}`);
console.log(`Chiqib ketganlar: ${s.cars.filter((c) => c.damage.retired).length}`);
for (const c of contacts.slice(0, 30)) console.log(`   ${c.t.toFixed(1).padStart(7)} s  aylana ${c.lap}  s ${c.s} m  ${c.kind.padEnd(5)}  ${c.a} ↔ ${c.b}  dv ${c.dv}  aybdor: ${c.fault ?? '-'}${process.env.CTX ? '\n            ' + (c as Record<string, unknown>).ctx : ''}`);
fs.mkdirSync('scripts/physics/.work', { recursive: true });
fs.writeFileSync(`scripts/physics/.work/racecraft-${trackId}${process.env.TAG ?? ''}.json`, JSON.stringify({ track: trackId, laps, diff, overtakes, contacts, emerg }, null, 1));
if (process.env.REC) fs.writeFileSync(`scripts/physics/.work/rec-${trackId}${process.env.TAG ?? ''}.json`, JSON.stringify({ names: s.cars.map((c) => [c.id, c.name, (c as unknown as { color?: string }).color ?? "#888"]), px: Array.from(t.px), pz: Array.from(t.pz), nx: Array.from(t.nx), nz: Array.from(t.nz), wl: Array.from(t.wallL), wr: Array.from(t.wallR), hw: Array.from(t.hw), rx: Array.from(t.racing.offset), rec }));
void DT;
