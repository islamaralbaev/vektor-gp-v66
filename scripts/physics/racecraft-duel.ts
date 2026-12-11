/**
 * Controlled racecraft scenes (npm run test:duel [track]):
 *  1. duel: a slower car (pace × 0.98) and a faster one 40 m behind on the main straight, 3 laps → does the faster
 *     one get past, how (pull-out, alongside, done), any contact;
 *  2. emergency: a car spins (yaw rate kicked, speed cut) on a straight 25 m in front of a car at full speed → the
 *     follower's reaction (brake / steer into the free side), no contact.
 * Uses race sessions with 1 AI + the player's car driven by an AI (the faster / following car).
 */
import './shim-dom';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession } from '../../src/game/session';
import { useGame } from '../../src/game/store';
import { AIDriver, type Difficulty } from '../../src/ai/driver';
import { MY_TEAM } from '../../src/data/teams';

const trackId = process.argv[2] ?? 'lazurit';
const diff = (process.env.DIFF ?? 'hard') as Difficulty;
await initPhysics();
useGame.getState().updateSettings({ damage: 'full', tyreAllocation: false, lang: 'uz', teamId: MY_TEAM });
let fails = 0;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };

function scene(laps: number) {
  createSession(trackId, 'race', { race: { aiCount: 1, laps, difficulty: diff, aggression: 0.6, start: 'last' }, seed: 3 });
  const s = getSession()!;
  const me = new AIDriver({ id: s.player.id, car: s.car, spec: s.player.spec, track: s.track, difficulty: diff, personality: { brake: 0.3, consistency: 0.8, aggression: 0.7 }, aggression: 0.6, calib: 1, seed: 42 });
  const inp = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
  let fr = 0;
  s.controller = (ss) => {
    if (fr++ % 2 === 0) me.plan({ others: ss.cars.filter((o) => o !== ss.player).map((o) => ({ id: o.id, car: o.car, progress: 0 })), time: ss.wallTime, started: !!ss.race?.started, far: false }, 2 / 60);
    me.control(1 / 60, inp);
    return { throttle: inp.throttle, brake: inp.brake, steer: inp.steer, hybrid: inp.hybrid };
  };
  return { s, me, other: s.cars.find((c) => c !== s.player)! };
}
const place = (s: ReturnType<typeof scene>['s'], car: { x: number; z: number; yaw: number; u: number; v: number; r: number }, sAlong: number, d: number, u: number) => {
  const t = s.track, L = t.length, f = (((sAlong % L) + L) % L) / t.spacing, j = Math.floor(f) % t.n;
  car.x = t.px[j] + t.nx[j] * d; car.z = t.pz[j] + t.nz[j] * d; car.yaw = Math.atan2(t.tx[j], t.tz[j]); car.u = u; car.v = 0; car.r = 0;
};
// (after moving the cars by hand: the driver starts fresh — no lane change / overtake left over from before)
const fresh = (me: AIDriver) => { const m = me as unknown as Record<string, unknown>; m.ot = null; m.laneD = null; m.extra = 0; m.em = null; m.emergency = false; m.trafficLimit = Infinity; me.enter?.('race'); };
const gapAlong = (s: ReturnType<typeof scene>['s'], a: { s: number }, b: { s: number }) => { const L = s.track.length; let d = a.s - b.s; if (d > L / 2) d -= L; if (d < -L / 2) d += L; return d; };

// ---------- 1. duel ----------
{
  const { s, me, other } = scene(4);
  other.ai!.calib *= 0.98;
  let k = 0; while (!s.race?.started && k++ < 60 * 20) s.step();
  for (let q = 0; q < 60; q++) s.step();
  // both on the main straight: the slower one 40 m ahead
  const s0 = s.car.s;
  place(s, other.car, s0 + 40, s.track.racing.offset[s.car.trackIdx], 50);
  place(s, s.car, s0, s.track.racing.offset[s.car.trackIdx], 50);
  fresh(me);
  const hit0 = s.car.hitEvent, hitO = other.car.hitEvent;
  let passedAt = -1, prog = 0, minLat = Infinity;
  const L = s.track.length;
  const events: string[] = [];
  let lastPhase = '';
  for (let q = 0; q < 60 * 280 && passedAt < 0; q++) {
    if (other.ai) other.ai.pit = null;   // (no pit stops in the duel)
    s.step();
    if (process.env.TRACE2 && q % 6 === 0 && s.wallTime > 34.5 && s.wallTime < 38.5) console.log(`      ${s.wallTime.toFixed(0)} s: me s ${s.car.s.toFixed(0)} v ${(s.car.u*3.6).toFixed(0)} d ${s.car.d.toFixed(1)} mode ${me.mode} th ${s.input.throttle.toFixed(2)} br ${s.input.brake.toFixed(2)} st ${s.input.steer.toFixed(2)} slipR ${s.car.slipR.toFixed(2)} r ${s.car.r.toFixed(2)} cap ${((me as any).trafficLimit*3.6).toFixed(0)} pk ${me.paceK.toFixed(3)} lane ${me.laneD?.toFixed(1)} em ${me.emergency} ds ${gapAlong(s, other.car, s.car).toFixed(1)} | other s ${other.car.s.toFixed(0)} v ${(other.car.u*3.6).toFixed(0)} d ${other.car.d.toFixed(1)} mode ${other.ai?.mode} ret ${other.damage.retired} pit ${s.pitPhase}`);
    const g = gapAlong(s, other.car, s.car) + prog;
    if (Math.abs(gapAlong(s, other.car, s.car)) < s.player.spec.length * 0.8) minLat = Math.min(minLat, Math.abs(other.car.d - s.car.d) - s.player.spec.width);
    const ph = (me as unknown as { ot: { phase: string } | null }).ot?.phase ?? me.mode;
    if (ph !== lastPhase) { events.push(`${s.wallTime.toFixed(1)} s  ${ph}  ds ${gapAlong(s, other.car, s.car).toFixed(1)} m  s ${s.car.s.toFixed(0)}`); lastPhase = ph; }
    if (s.car.impact && !s.car.impact.wall && s.car.impact.seq !== (s as any)._ls) { (s as any)._ls = s.car.impact.seq; console.log(`      TEGISH ${s.wallTime.toFixed(1)} s  dv ${s.car.impact.dv.toFixed(1)} fwd ${s.car.impact.fwd.toFixed(1)} left ${s.car.impact.left.toFixed(1)} ds ${gapAlong(s, other.car, s.car).toFixed(1)} myd ${s.car.d.toFixed(1)} od ${other.car.d.toFixed(1)} mode ${me.mode} phase ${(me as any).ot?.phase} other mode ${other.ai?.mode}`); }
    if (g < -10 && s.car.hitEvent === hit0) { passedAt = s.wallTime; }
    void L;
  }
  for (const e of events.slice(0, 30)) console.log('   ', e);
  console.log(`  quvib o‘tish urinishlari ${me.stats.attempts}, bekor ${me.stats.aborts}, muvaffaqiyatli ${me.stats.passes}; yonma-yon eng kichik bo‘shliq ${minLat === Infinity ? '-' : minLat.toFixed(2) + ' m'}`);
  check(passedAt > 0, `Duel: 2 % sekinroq mashinani quvib o‘tdi${passedAt > 0 ? ` (${passedAt.toFixed(0)} s da)` : ''}`);
  check(s.car.hitEvent === hit0 && other.car.hitEvent === hitO, 'Duel: tegish yo‘q');
  check(minLat === Infinity || minLat >= 0.8, `Duel: yonma-yon bo‘shliq ≥ ~1 m (${minLat === Infinity ? '-' : minLat.toFixed(2)} m)`);
}

// ---------- 2. emergency: a car spins ahead ----------
for (const [label, offs] of [['oldida aylanib ketdi', 0], ['yonida aylanib ketdi', 1]] as const) {
  const { s, me, other } = scene(3);
  let k = 0; while (!s.race?.started && k++ < 60 * 20) s.step();
  for (let q = 0; q < 60; q++) s.step();
  // a long straight: from the start line on (the main straight)
  const s0 = s.car.s + 20;
  const d0 = s.track.racing.offset[s.car.trackIdx];
  other.ai!.retired = true;   // it just spins and stops (no recovery driving)
  place(s, s.car, s0, d0, 62);
  place(s, other.car, s0 + 30, d0 + offs * 1.2, 50);
  fresh(me);
  // the spin: yaw rate, sliding, speed dropping
  other.car.r = 2.6; other.car.v = 6; other.car.u = 40;
  const carHits = () => { const im = s.car.impact; return im && !im.wall && im.seq > hit0 ? 1 : 0; };
  let carHit = 0;
  const hit0 = s.car.hitEvent;
  const tr: string[] = [];
  let reactAt = -1, t0 = s.wallTime, minGap = Infinity;
  for (let q = 0; q < 60 * 5; q++) {
    s.step();
    const ds = gapAlong(s, other.car, s.car);
    const lat = Math.abs(other.car.d - s.car.d);
    if (Math.abs(ds) < 6.5) minGap = Math.min(minGap, lat - s.player.spec.width);
    carHit = Math.max(carHit, carHits());
    if (s.car.impact && s.car.impact.seq !== (s as any)._lastSeq) { (s as any)._lastSeq = s.car.impact.seq; const im = s.car.impact; console.log(`      zarba ${(s.wallTime - t0).toFixed(2)} s: ${im.wall ? 'devor' : 'mashina'} dv ${im.dv.toFixed(1)} d ${s.car.d.toFixed(1)} wallL ${s.track.wallL[s.car.trackIdx].toFixed(1)} wallR ${s.track.wallR[s.car.trackIdx].toFixed(1)} hw ${s.track.hw[s.car.trackIdx].toFixed(1)} steer ${s.input.steer.toFixed(2)} brake ${s.input.brake.toFixed(2)}`); }
    if (reactAt < 0 && (s.input.brake > 0.3 || Math.abs(s.car.d - d0) > 0.6)) reactAt = s.wallTime - t0;
    if (process.env.TRACE && q < 70 && q % 3 === 0) console.log(`      t ${(s.wallTime - t0).toFixed(2)} v ${(s.car.u*3.6).toFixed(0)} steer ${s.input.steer.toFixed(2)} brake ${s.input.brake.toFixed(2)} thr ${s.input.throttle.toFixed(2)} r ${s.car.r.toFixed(2)} vy ${s.car.v.toFixed(1)} slipR ${s.car.slipR.toFixed(2)} d ${s.car.d.toFixed(2)} lane ${me.laneD?.toFixed(1)} em ${me.emergency}`);
    if (q % 15 === 0) tr.push(`${(s.wallTime - t0).toFixed(2)} s  ds ${ds.toFixed(1)} m  bizning d ${s.car.d.toFixed(1)}  uning d ${other.car.d.toFixed(1)}  v ${(s.car.u * 3.6).toFixed(0)} km/h  tormoz ${s.input.brake.toFixed(2)}  ${me.emergency ? 'FAVQULODDA' : ''}`);
  }
  for (const l of tr.slice(0, 14)) console.log('   ', l);
  const hit = carHit > 0;
  if (hit) console.log('    tegish:', JSON.stringify(s.car.impact));
  check(!hit, `Favqulodda (${label}): to‘qnashuvsiz (reaksiya ${reactAt.toFixed(2)} s, eng yaqin yon bo‘shliq ${minGap === Infinity ? '-' : minGap.toFixed(2) + ' m'}; ${me.stats.escapes} chetlab o‘tish, ${me.stats.fullBrakes} to‘liq tormoz)`);
}
console.log(fails ? `\n${fails} FAIL` : '\nHammasi OK');
process.exitCode = fails ? 1 : 0;
