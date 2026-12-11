/**
 * Trail braking the way a player does it (npm run test:trailbrake [level|all]):
 *  A. flat test track, player assists (ABS, steering aid, TC, auto gear): keyboard brake held from a straight line,
 *     then the steering key pressed while still braking, brake released, steering held — at a slow hairpin
 *     (~80 km/h), a medium (~150) and a fast corner (~220). Per frame: speed, brake, steer, gear / rpm, rear slip
 *     angle, body slip (β), yaw rate, loads, forces, ABS, engine braking, rear lateral grip left.
 *  B. the rear-biased "can still spin" case: bias 50 %, no assists, full brake + big steering.
 *  C. 5 laps on Lazurit and Chorsu with player-like inputs (keyboard pedals — on / off, braking held into the
 *     turn-in — analogue steering along the line), auto gear on: spins counted.
 * Writes scripts/physics/.work/trailbrake-<level>.json.
 */
import './shim-dom';
import fs from 'node:fs';
import { BASE_CAR } from '../../src/data/carSpec';
import { createCarState, driveCar, rpmForSpeed, type CarInput, type CarState } from '../../src/physics/carPhysics';
import { applySetup, DEFAULT_SETUP } from '../../src/physics/setup';
import { buildTrack } from '../../src/tracks/buildTrack';
import { TEST_TRACK } from '../../src/physics/testTrack';
import { initPhysics } from '../../src/physics/world';
import { setPhysicsLevel, getPhysicsLevel, PHYSICS_LEVEL_IDS, type PhysicsLevel } from '../../src/physics/physicsLevel';
import { createSession, DT, type Session } from '../../src/game/session';
import { useGame } from '../../src/game/store';
import { AIDriver } from '../../src/ai/driver';

const arg = process.argv[2] ?? 'all';
const levels: PhysicsLevel[] = arg === 'all' ? PHYSICS_LEVEL_IDS : [arg as PhysicsLevel];
const lapsC = +(process.env.LAPS ?? 5);
const tracksC = (process.env.TRACKS ?? 'lazurit,chorsu').split(',').filter(Boolean);
const deg = 180 / Math.PI, dt = 1 / 60;
const flat = buildTrack(TEST_TRACK);
const spec = applySetup(BASE_CAR, DEFAULT_SETUP);
const playerAssists = { steering: true, braking: true, traction: 2 as const, autoGear: true, spinAssist: false };
const noAssist = { steering: false, braking: false, traction: 0 as const, autoGear: true };
const approach = (v: number, t: number, up: number, down: number) => { const r = (t > v ? up : down) * dt; return Math.abs(t - v) <= r ? t : v + Math.sign(t - v) * r; };
const betaOf = (c: CarState) => Math.atan2(c.v, Math.max(1, Math.abs(c.u)));

function gearFor(speed: number) {
  for (let g = 8; g >= 1; g--) if (rpmForSpeed(spec, speed, g) > 7000 || g === 1) return g;
  return 1;
}

/** A. one corner: brake key held `straight` s, then steering key pressed while braking for `trail` s, then off the brake. */
function corner(kmh: number, straight: number, trail: number, steerDir = 1, sp = spec, assists: object = playerAssists) {
  const c = createCarState(flat, 1200, 0);
  c.u = kmh / 3.6; c.gear = gearFor(c.u); c.rpm = rpmForSpeed(sp, c.u, c.gear);
  // settle the loads (a few ticks rolling at speed, throttle half)
  for (let k = 0; k < 20; k++) { const u = c.u; driveCar(c, { throttle: 0.5, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false }, dt, flat, sp, assists as never); c.u = u; c.v = 0; c.r = 0; }
  const inp: CarInput = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
  const rows: number[][] = [];
  let peakRear = 0, peakBeta = 0, peakYaw = 0, minKeep = 1, minKeepTrail = 1, spun = false, absFrames = 0, lockR = 0, engMax = 0, downshifts = 0, gear0 = c.gear;
  const total = straight + trail + 1.0;
  for (let k = 0; k * dt < total; k++) {
    const t = k * dt;
    const braking = t < straight + trail, steering = t >= straight;
    inp.brake = approach(inp.brake, braking ? 1 : 0, 7, 12);
    const base = 4.2 / (1 + Math.abs(c.u) / 45);
    inp.steer = approach(inp.steer, steering ? steerDir : 0, base, base * 2.2);
    const g = c.gear;
    driveCar(c, inp, dt, flat, sp, assists as never);
    if (c.gear < g) downshifts++;
    // (no world: integrate the body directly)
    c.yaw += c.r * dt;
    const speed = Math.hypot(c.u, c.v);
    if (speed > 3) {
      const b = Math.abs(betaOf(c));
      peakBeta = Math.max(peakBeta, b);
      if (b > 0.5) spun = true;
    }
    peakRear = Math.max(peakRear, c.slipR); peakYaw = Math.max(peakYaw, Math.abs(c.r));
    if (inp.brake > 0.5) { minKeep = Math.min(minKeep, c.rearLatKeep); if (steering) minKeepTrail = Math.min(minKeepTrail, c.rearLatKeep); }
    if (c.absActive) absFrames++;
    lockR = Math.max(lockR, c.lockR); engMax = Math.max(engMax, c.engBrakeN);
    rows.push([+t.toFixed(3), +(c.u * 3.6).toFixed(1), +inp.brake.toFixed(2), +inp.steer.toFixed(2), c.gear, Math.round(c.rpm),
      +(c.slipR * deg).toFixed(2), +(betaOf(c) * deg).toFixed(2), +c.r.toFixed(3),
      ...c.wheelLoad.map(Math.round), ...c.wheelFx.map(Math.round), ...c.wheelFy.map(Math.round), c.absActive ? 1 : 0, Math.round(c.engBrakeN), +c.rearLatKeep.toFixed(3)]);
    if (speed < 2) break;
  }
  return { kmh, gear0, downshifts, peakRearSlipDeg: +(peakRear * deg).toFixed(2), peakBetaDeg: +(peakBeta * deg).toFixed(2), peakYaw: +peakYaw.toFixed(3),
    rearGripKeptBraking: +minKeep.toFixed(3), rearGripKeptTrail: +minKeepTrail.toFixed(3), absFrames, lockR: +lockR.toFixed(2), engBrakeMaxN: Math.round(engMax), spun, rows };
}

const CORNERS = [
  // (steering: the hairpin needs full lock, a medium corner ~60 %, a fast one ~35 % — a key tapped / a pad)
  { name: 'sekin shpilka ~80', kmh: 120, straight: 0.55, trail: 0.7, steer: 1 },
  { name: 'o‘rta ~150', kmh: 220, straight: 0.7, trail: 0.6, steer: 0.6 },
  { name: 'tez ~220', kmh: 290, straight: 0.45, trail: 0.5, steer: 0.35 },
];

/** C. laps with player-like inputs: steering from the line follower, keyboard pedals, braking held into the turn-in. */
function playerLaps(trackId: string, laps: number) {
  useGame.getState().updateSettings({ physicsLevel: getPhysicsLevel(), tyreAllocation: false, lang: 'uz', damage: 'full', assists: { ...useGame.getState().settings.assists, ...playerAssists, autoThrottle: false, autoBrake: false } });
  createSession(trackId, 'timetrial');
  const s = (globalThis as unknown as { __s?: Session }).__s ?? null; void s;
  return import('../../src/game/session').then(({ getSession }) => {
    const ss = getSession()!;
    const ai = new AIDriver({ id: 0, car: ss.car, spec: ss.player.spec, track: ss.track, difficulty: 'hard', personality: { brake: 0, consistency: 0.8, aggression: 0.4 }, aggression: 0.4, calib: 0.97, seed: 3 });
    const aiIn: CarInput = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
    const pl = { throttle: 0, brake: 0, steer: 0, hold: 0 };
    let frame = 0;
    ss.controller = (x) => {
      if (frame++ % 2 === 0) ai.plan({ others: [], time: x.wallTime, started: true, far: false }, DT * 2);
      ai.control(DT, aiIn);
      // keyboard pedals: brake key down while the line asks for braking, and kept 0.3 s into the turn-in (trail
      // braking, a little late); throttle key when the line asks for more than half throttle
      const wantBrake = aiIn.brake > 0.15;
      pl.hold = wantBrake ? 0.3 : Math.max(0, pl.hold - DT);
      const brakeKey = wantBrake || pl.hold > 0;
      const throttleKey = !brakeKey && aiIn.throttle > 0.5;
      pl.brake = approach(pl.brake, brakeKey ? 1 : 0, 7, 12);
      pl.throttle = approach(pl.throttle, throttleKey ? 1 : 0, 4, 10);
      pl.steer = aiIn.steer;
      return { throttle: pl.throttle, brake: pl.brake, steer: pl.steer, hybrid: false };
    };
    if (ss.pitPhase === 'garage') ss.leaveGarage();
    let spins = 0, spinOn = false, peakBeta = 0, frames = 0, stuck = 0;
    const where: number[] = [];
    const t0 = ss.player.timer.completedLaps.length;
    while (ss.player.timer.completedLaps.length < t0 + laps + 1 && frames < 60 * 150 * (laps + 1)) {
      if ((ss as unknown as { comparison: unknown }).comparison) (ss as unknown as { comparison: unknown }).comparison = null;
      ss.step(); frames++;
      const c = ss.car;
      const sp = Math.hypot(c.u, c.v);
      if (sp > 8) {
        const b = Math.abs(betaOf(c));
        peakBeta = Math.max(peakBeta, b);
        const on = b > 0.5 || c.u < -2;
        if (on && !spinOn) { spins++; where.push(Math.round(c.s)); }
        spinOn = on;
      }
      if (sp < 1 && ss.wallTime > 20) { if (++stuck > 600) { ss.resetCar(); stuck = 0; } } else stuck = 0;
    }
    const lapsDone = ss.player.timer.completedLaps.slice(t0 + 1).map((l) => +(l as unknown as { time: number }).time.toFixed(3));
    return { trackId, laps: lapsDone.length, lapTimes: lapsDone, spins, spinAt: where, peakBetaDeg: +(peakBeta * deg).toFixed(1) };
  });
}

await initPhysics();
const out: Record<string, unknown> = {};
for (const lv of levels) {
  setPhysicsLevel(lv);
  const res: Record<string, unknown> = {};
  const A = CORNERS.map((cn) => ({ name: cn.name, ...corner(cn.kmh, cn.straight, cn.trail, cn.steer) }));
  console.log(`\n=== ${lv} ===  A: trail braking, player assists`);
  for (const a of A) console.log(`  ${a.name.padEnd(18)} ${a.kmh} km/h g${a.gear0} ↓${a.downshifts}: rear slip max ${a.peakRearSlipDeg}°, β max ${a.peakBetaDeg}°, yaw ${a.peakYaw}, rear grip kept (braking) ${a.rearGripKeptBraking}, (trail) ${a.rearGripKeptTrail}, ABS ${a.absFrames} fr, lockR ${a.lockR}, eng.brake ${a.engBrakeMaxN} N${a.spun ? '  AYLANDI' : ''}`);
  // same corners, assists off (ABS / steering aid off): how much is left to the player
  const A0 = CORNERS.map((cn) => ({ name: cn.name, ...corner(cn.kmh, cn.straight, cn.trail, cn.steer, spec, noAssist) }));
  for (const a of A0) console.log(`  [yordamsiz] ${a.name.padEnd(18)} rear slip ${a.peakRearSlipDeg}°, β ${a.peakBetaDeg}°, lockR ${a.lockR}${a.spun ? '  AYLANDI' : ''}`);
  // B. rear-biased brakes, no assists, full brake + big steering
  const grid: string[] = [];
  let B = { peakBetaDeg: 0, spun: false };
  for (const bias of [52, 50]) for (const kmh of [150, 220, 290]) for (const st of [0.6, 1]) {
    const rb = applySetup(BASE_CAR, { ...DEFAULT_SETUP, brakeBias: bias });
    const r = corner(kmh, 0.25, 1.2, st, rb, noAssist);
    grid.push(`${bias}%/${kmh}/${st}:${r.spun ? 'SPIN' : r.peakBetaDeg}`);
    if (bias === 50 && kmh === 220 && st === 1) B = r;
  }
  console.log(`  B: orqaga tortilgan tormoz, yordamsiz, to‘liq tormoz + rul: ${grid.join('  ')}`);
  res.A = A; res.A0 = A0.map(({ rows: _r, ...x }) => x); res.B = { peakBetaDeg: B.peakBetaDeg, spun: B.spun };
  if (lapsC > 0) {
    const C = [];
    for (const tr of tracksC) {
      const r = await playerLaps(tr, lapsC);
      console.log(`  C: ${tr}: ${r.laps} aylana ${JSON.stringify(r.lapTimes)}, aylanib ketish ${r.spins}${r.spins ? ' @' + r.spinAt.join(',') : ''}, β max ${r.peakBetaDeg}°`);
      C.push(r);
    }
    res.C = C;
  }
  out[lv] = res;
}
fs.mkdirSync('scripts/physics/.work', { recursive: true });
fs.writeFileSync(`scripts/physics/.work/trailbrake-${process.env.TAG ?? arg}.json`, JSON.stringify(out));
