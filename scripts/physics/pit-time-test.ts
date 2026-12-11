/**
 * Pit lane per track (npm run test:pit): its length (entry → exit), the speed-limit lines, the 10 garages, and the
 * time a stop costs: the player's Expert autopilot drives laps 1–3 without a stop and, in a second run, stops on
 * lap 2 (fresh tyres of the same compound) — the difference of the two runs' 3-lap times is the time lost.
 */
import './shim-dom';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession, DT, type Session } from '../../src/game/session';
import { useGame } from '../../src/game/store';
import { AIDriver } from '../../src/ai/driver';
import { MY_TEAM } from '../../src/data/teams';
import type { CarInput } from '../../src/physics/carPhysics';

const tracks = (process.argv[2] ?? 'lazurit,chimgan,neonbay,greenwood,shamolgoh,chorsu,moonlit_2026').split(',');
await initPhysics();
useGame.getState().updateSettings({ damage: 'off', tyreAllocation: false, lang: 'uz', teamId: MY_TEAM, tyreWear: 'off' as never });

function autopilot(s: Session) {
  const ai = new AIDriver({ id: 0, car: s.car, spec: s.player.spec, track: s.track, difficulty: 'expert', personality: { brake: 0, consistency: 1, aggression: 0.4 }, aggression: 0.4, calib: 1 });
  const inp: CarInput = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
  let frame = 0;
  s.controller = (ss) => {
    if (ai.pit?.phase === 'in' && ss.pitPhase === 'service') ai.pit.phase = 'stop';
    if (ai.pit?.phase === 'stop' && ss.pitPhase === 'track') ai.pit.phase = 'out';
    if (frame++ % 3 === 0) ai.plan({ others: [], time: ss.wallTime, started: !ss.race || ss.race.started, far: false }, DT * 3);
    ai.control(DT, inp);
    return { throttle: inp.throttle, brake: inp.brake, steer: inp.steer, hybrid: false };
  };
  return { pit: () => { ai.pit = { box: s.pitBox!, phase: 'in' }; } };
}

function run(trackId: string, stop: boolean) {
  createSession(trackId, 'race', { race: { aiCount: 0, laps: 3, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed: 3 });
  const s = getSession()!;
  const ap = autopilot(s);
  let pitted = false, service = 0;
  for (let k = 0; k < 60 * 900 && !s.player.finished; k++) {
    if (stop && !pitted && s.player.timer.completedLaps.length === 1 && s.car.s > s.track.length * 0.5) { ap.pit(); pitted = true; }
    const ph0 = s.pitPhase;
    s.step();
    if (s.pitPhase === 'service') service += DT;
    if (process.env.DBG && stop && (ph0 !== s.pitPhase || (k % 30 === 0 && pitted && s.player.timer.completedLaps.length <= 2 && (s.car.s > s.track.length - 450 || s.car.s < 200))))
      console.log(k, s.pitPhase, 's', s.car.s.toFixed(0), 'd', s.car.d.toFixed(1), 'u', s.car.u.toFixed(1), 'box', s.pitBox!.s.toFixed(0), s.pitBox!.boxD.toFixed(1), 'inLane', s.track.pit!.mode[s.car.trackIdx]);
  }
  const laps = s.player.timer.completedLaps.map((l) => l.time);
  return { s, total: laps.reduce((a, b) => a + b, 0), laps, service, finished: s.player.finished };
}

let fails = 0;
console.log('trassa              pit-yo‘lak  limit chiziqlari   garajlar  to‘xtash   yo‘qotilgan vaqt');
for (const id of tracks) {
  const a = run(id, false), b = run(id, true);
  const p = a.s.track.pit!;
  const lost = b.total - a.total;
  const lane = p.length;
  if (process.env.DBG) console.log('entry', p.entryS.toFixed(0), 'exit', p.exitS.toFixed(0), 'L', a.s.track.length.toFixed(0), 'lim', p.limitS.map((x) => x.toFixed(0)), 'g0', p.garages[0].s.toFixed(0), 'side', p.side);
  const procedural = !a.s.track.data.pitLane;
  const ok = !procedural || (lane >= 290 && lane <= 410 + 560 /* v61: +250 m entry, +250 m exit (shorter where a tight bend stops it) */ && lost >= 17 && lost <= 23 && p.garages.length === 10);
  if (!ok) fails++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${a.s.track.data.name.slice(0, 22).padEnd(22)} ${lane.toFixed(0).padStart(5)} m   ${(dist(a.s, p.limitS[0], p.limitS[1])).toFixed(0).padStart(5)} m orasi   ${String(p.garages.length).padStart(3)}×2    ${b.service.toFixed(1).padStart(4)} s   ${lost.toFixed(1).padStart(5)} s  (3 aylana: ${a.total.toFixed(1)} → ${b.total.toFixed(1)})${procedural ? '' : '  [3D model trassa: pit-yo‘lak modelning o‘zida]'}`);
}
function dist(s: Session, a: number, b: number) { const L = s.track.length; return ((b - a) % L + L) % L; }
console.log(fails ? `\n${fails} FAIL` : '\nHammasi OK');
process.exitCode = fails ? 1 : 0;
