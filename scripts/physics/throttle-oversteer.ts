/**
 * Throttle oversteer / straight-line pull / worn-tyre slides the way a player meets them
 * (npm run test:throttle [level|all]; env LAPS, TRACKS, TC, TAG):
 *  A. flat test track, corner exit: the car settles in a steady corner at ~80 / 150 / 220 km/h with the steering
 *     held (keyboard 0.4…1.0), then the throttle KEY goes down (0 → 1 in 0.25 s) with the steering still held.
 *     Repeated with tyre wear 0 / 10 / 20 / 40 / 60 % (all four tyres, in the window) and with hot rears.
 *     Per frame: rear / front slip angle, rear slip ratio, yaw rate, β, rear lateral grip left, engine + MGU-K
 *     torque, diff, gear, TC, tyre temperature, wear → grip.
 *  B. straight line: 300 km/h, steering 0, full throttle 3 s then lift 7 s — yaw and lateral drift.
 *  C. Lazurit + Chorsu laps with player-like inputs (keyboard pedals, steering from the line), real tyre model, the
 *     wear forced up lap by lap 0 → 10 → 20 → 40 → 60 %: spins, rear tyre temperatures, grip.
 * Writes scripts/physics/.work/throttle-<tag>.json.
 */
import './shim-dom';
import fs from 'node:fs';
import { BASE_CAR } from '../../src/data/carSpec';
import { createCarState, driveCar, rpmForSpeed, stepCar, DEFAULT_MODS, type CarInput, type CarModifiers, type CarState } from '../../src/physics/carPhysics';
import { applySetup, DEFAULT_SETUP } from '../../src/physics/setup';
import { buildTrack } from '../../src/tracks/buildTrack';
import { TEST_TRACK } from '../../src/physics/testTrack';
import { initPhysics } from '../../src/physics/world';
import { setPhysicsLevel, getPhysicsLevel, PHYSICS_LEVEL_IDS, type PhysicsLevel } from '../../src/physics/physicsLevel';
import { createSession, DT, getSession } from '../../src/game/session';
import { useGame } from '../../src/game/store';
import { AIDriver } from '../../src/ai/driver';
import { freshTyres, tyreGripW, slideCondition, wearGripLoss } from '../../src/data/tyres';

const arg = process.argv[2] ?? 'all';
const levels: PhysicsLevel[] = arg === 'all' ? PHYSICS_LEVEL_IDS : (arg.split(',') as PhysicsLevel[]);
const lapsC = +(process.env.LAPS ?? 5);
const tracksC = (process.env.TRACKS ?? 'lazurit,chorsu').split(',').filter(Boolean);
const KB = process.env.KB === '1';
const AGGR = process.env.AGGR === '1';
const TC = (process.env.TC ?? '2').split(',').map(Number) as (0 | 1 | 2)[];
const deg = 180 / Math.PI, dt = 1 / 60;
const flat = buildTrack(TEST_TRACK);
const spec = applySetup(BASE_CAR, DEFAULT_SETUP);
const approach = (v: number, t: number, up: number, down: number) => { const r = (t > v ? up : down) * dt; return Math.abs(t - v) <= r ? t : v + Math.sign(t - v) * r; };
const betaOf = (c: CarState) => Math.atan2(c.v, Math.max(1, Math.abs(c.u)));
const gearFor = (speed: number) => { for (let g = 8; g >= 1; g--) if (rpmForSpeed(spec, speed, g) > 7000 || g === 1) return g; return 1; };
const inp = (): CarInput => ({ throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false });

/** tyre-condition modifiers for a wear level (all 4 tyres) and rear / front temperatures */
function modsFor(wear: number, tempF = 100, tempR = 100): CarModifiers {
  const t = freshTyres('soft');
  t.wearW = [wear, wear, wear, wear]; t.wear = wear;
  t.tempW = [tempF, tempF, tempR, tempR]; t.temp = (tempF + tempR) / 2;
  return { ...DEFAULT_MODS, gripW: tyreGripW(t, [1, 1, 1, 1]), slideCond: slideCondition(t, 0) };
}

/** A. corner exit: settle at `kmh` with steer held (part throttle to hold speed), then the throttle key. */
function exitTest(kmh: number, steer: number, mods: CarModifiers, tc: 0 | 1 | 2) {
  const assists = { steering: true, braking: true, traction: tc, autoGear: true, spinAssist: false };
  const c = createCarState(flat, 1200, 0);
  c.u = kmh / 3.6; c.gear = gearFor(c.u); c.rpm = rpmForSpeed(spec, c.u, c.gear);
  const i = inp();
  // 1.6 s: steering wound on, throttle trimmed to hold the speed (a steady corner)
  let peakRear = 0, peakBeta = 0, peakYaw = 0, minKeep = 1, spun = false, tcFrames = 0, spinMax = 0, ratioMax = 0;
  const rows: number[][] = [];
  const target = kmh / 3.6;
  for (let k = 0; k < 4.6 * 60; k++) {
    const t = k * dt;
    i.steer = approach(i.steer, steer, 4.2 / (1 + c.u / 45), 9);
    if (t < 1.6) i.throttle = Math.max(0, Math.min(0.6, 0.25 + (target - c.u) * 0.3));
    else i.throttle = approach(i.throttle, 1, 4, 10);   // the key: 0 → 1 in 0.25 s
    stepCar(c, i, dt, flat, spec, assists, mods);
    if (t >= 1.6) {
      const b = Math.abs(betaOf(c));
      peakBeta = Math.max(peakBeta, b); peakRear = Math.max(peakRear, c.slipR); peakYaw = Math.max(peakYaw, Math.abs(c.r));
      minKeep = Math.min(minKeep, c.rearLatKeep); if (c.tcActive) tcFrames++;
      spinMax = Math.max(spinMax, c.spin); ratioMax = Math.max(ratioMax, c.wheelRatio[2], c.wheelRatio[3]);
      if (b > 0.5 && Math.hypot(c.u, c.v) > 3) spun = true;
    }
    rows.push([+t.toFixed(3), +(c.u * 3.6).toFixed(1), +i.throttle.toFixed(2), +i.steer.toFixed(2), c.gear, Math.round(c.rpm),
      +(c.slipR * deg).toFixed(2), +(c.slipF * deg).toFixed(2), +(betaOf(c) * deg).toFixed(2), +c.r.toFixed(3),
      +c.wheelRatio[2].toFixed(3), +c.wheelRatio[3].toFixed(3), +c.rearLatKeep.toFixed(3), Math.round(c.deployKw), c.tcActive ? 1 : 0,
      Math.round(c.wheelFx[2] + c.wheelFx[3]), Math.round(c.wheelFy[2] + c.wheelFy[3])]);
    if (spun) break;
  }
  return { kmh, steer, tc, gear: c.gear, peakRearSlipDeg: +(peakRear * deg).toFixed(2), peakBetaDeg: +(peakBeta * deg).toFixed(2), peakYaw: +peakYaw.toFixed(3),
    rearGripKept: +minKeep.toFixed(3), tcFrames, rearSpin: +spinMax.toFixed(2), rearRatioMax: +ratioMax.toFixed(3), spun, rows };
}

/** B. straight line: yaw and lateral drift */
function straightTest(mods: CarModifiers, tc: 0 | 1 | 2) {
  const assists = { steering: true, braking: true, traction: tc, autoGear: true, spinAssist: false };
  const c = createCarState(flat, 200, 0);
  c.u = 300 / 3.6; c.gear = gearFor(c.u); c.rpm = rpmForSpeed(spec, c.u, c.gear);
  const i = inp();
  const yaw0 = c.yaw, x0 = c.x, z0 = c.z;
  const left0 = [Math.cos(yaw0), -Math.sin(yaw0)];
  let maxYaw = 0, maxR = 0;
  for (let k = 0; k < 10 * 60; k++) {
    i.throttle = k < 180 ? approach(i.throttle, 1, 4, 10) : approach(i.throttle, 0, 4, 10);
    stepCar(c, i, dt, flat, spec, assists, mods);
    maxYaw = Math.max(maxYaw, Math.abs(c.yaw - yaw0)); maxR = Math.max(maxR, Math.abs(c.r));
  }
  const lat = (c.x - x0) * left0[0] + (c.z - z0) * left0[1];
  return { driftM: +lat.toFixed(3), maxYawDeg: +(maxYaw * deg).toFixed(3), maxYawRate: +maxR.toFixed(4), endKmh: +(c.u * 3.6).toFixed(0) };
}

/** C. laps with player-like inputs and the real tyre model; wear forced per lap */
const WEAR_STEPS = [0, 0.1, 0.2, 0.4, 0.6];
function playerLaps(trackId: string, laps: number, tc: 0 | 1 | 2) {
  useGame.getState().updateSettings({ physicsLevel: getPhysicsLevel(), tyreAllocation: false, lang: 'uz', damage: 'full', assists: { ...useGame.getState().settings.assists, steering: true, braking: true, traction: tc, autoGear: true, spinAssist: false, autoThrottle: false, autoBrake: false } });
  createSession(trackId, 'timetrial');
  const ss = getSession()!;
  const ai = new AIDriver({ id: 0, car: ss.car, spec: ss.player.spec, track: ss.track, difficulty: 'hard', personality: { brake: 0, consistency: 0.8, aggression: 0.4 }, aggression: 0.4, calib: 0.97, seed: 3, genome: null });
  const aiIn = inp();
  const pl = { throttle: 0, brake: 0, steer: 0, hold: 0 };
  let frame = 0;
  ss.controller = (x) => {
    if (frame++ % 2 === 0) ai.plan({ others: [], time: x.wallTime, started: true, far: false }, DT * 2);
    ai.control(DT, aiIn);
    const wantBrake = aiIn.brake > 0.15;
    pl.hold = wantBrake ? 0.3 : Math.max(0, pl.hold - DT);
    const brakeKey = wantBrake || pl.hold > 0;
    // AGGR=1: the key goes down as soon as the line asks for any throttle (early, with the wheel still turned)
    const throttleKey = !brakeKey && aiIn.throttle > (AGGR ? 0.12 : 0.5);
    pl.brake = approach(pl.brake, brakeKey ? 1 : 0, 7, 12);
    pl.throttle = approach(pl.throttle, throttleKey ? 1 : 0, 4, 10);
    if (KB) {
      // keyboard steering: the key is held while the line asks for more than a quarter lock (0.4–1.0 in corners)
      const want = Math.abs(aiIn.steer) > 0.22 ? Math.sign(aiIn.steer) * Math.min(1, Math.abs(aiIn.steer) * 1.6 + 0.2) : 0;
      const sp = Math.abs(ss.car.u), base = 4.2 / (1 + sp / 45);
      const returning = want === 0 || Math.sign(want) !== Math.sign(pl.steer);
      pl.steer = approach(pl.steer, want, returning ? base * 2 : base, returning ? base * 2.2 : base);
    } else pl.steer = aiIn.steer;
    return { throttle: pl.throttle, brake: pl.brake, steer: pl.steer, hybrid: false };
  };
  if (ss.pitPhase === 'garage') ss.leaveGarage();
  let spins = 0, spinOn = false, peakBeta = 0, frames = 0, stuck = 0;
  const where: string[] = [];
  const perLap: { wear: number; tempR: number; tempF: number; gripR: number; spins: number; peakBetaDeg: number; peakSlipRDeg: number }[] = [];
  const t0 = ss.player.timer.completedLaps.length;
  let lapIdx = -1, lapBeta = 0, lapSlip = 0, lapSpins = 0, tRmax = 0, tFmax = 0;
  while (ss.player.timer.completedLaps.length < t0 + laps + 1 && frames < 60 * 150 * (laps + 1)) {
    const done = ss.player.timer.completedLaps.length - t0;
    if (done !== lapIdx) {
      if (lapIdx >= 1) perLap.push({ wear: WEAR_STEPS[Math.min(lapIdx - 1, WEAR_STEPS.length - 1)], tempR: +tRmax.toFixed(0), tempF: +tFmax.toFixed(0), gripR: +Math.min(ss.player.mods.gripW![2], ss.player.mods.gripW![3]).toFixed(3), spins: lapSpins, peakBetaDeg: +(lapBeta * deg).toFixed(1), peakSlipRDeg: +(lapSlip * deg).toFixed(1) });
      lapIdx = done; lapBeta = 0; lapSlip = 0; lapSpins = 0; tRmax = 0; tFmax = 0;
      // the timed laps start after the out-lap: force the wear of this lap on all four tyres
      if (lapIdx >= 1) { const w = WEAR_STEPS[Math.min(lapIdx - 1, WEAR_STEPS.length - 1)]; const ty = ss.player.tyres; ty.wearW = [w, w, w, w]; }
    }
    if (lapIdx >= 1) { const w = WEAR_STEPS[Math.min(lapIdx - 1, WEAR_STEPS.length - 1)]; const ty = ss.player.tyres; for (let q = 0; q < 4; q++) ty.wearW[q] = Math.max(ty.wearW[q], w); }
    ss.step(); frames++;
    const c = ss.car;
    const ty = ss.player.tyres;
    tRmax = Math.max(tRmax, ty.tempW[2], ty.tempW[3]); tFmax = Math.max(tFmax, ty.tempW[0], ty.tempW[1]);
    const sp = Math.hypot(c.u, c.v);
    if (sp > 8) {
      const b = Math.abs(betaOf(c));
      peakBeta = Math.max(peakBeta, b); lapBeta = Math.max(lapBeta, b); lapSlip = Math.max(lapSlip, c.slipR);
      const on = b > 0.5 || c.u < -2;
      if (on && !spinOn) { spins++; lapSpins++; where.push(`L${lapIdx}@${Math.round(c.s)}`); }
      spinOn = on;
    }
    if (sp < 1 && ss.wallTime > 20) { if (++stuck > 600) { ss.resetCar(); stuck = 0; } } else stuck = 0;
  }
  const lapsDone = ss.player.timer.completedLaps.slice(t0 + 1).map((l) => +(l as unknown as { time: number }).time.toFixed(3));
  return { trackId, tc, laps: lapsDone.length, lapTimes: lapsDone, spins, spinAt: where, peakBetaDeg: +(peakBeta * deg).toFixed(1), perLap };
}

/** D. straight line on a real track (camber, grade, Rapier world): steering 0, full throttle 3 s, lift 3 s */
function straightOnTrack(trackId: string, tc: 0 | 1 | 2) {
  useGame.getState().updateSettings({ physicsLevel: getPhysicsLevel(), tyreAllocation: false, damage: 'full', assists: { ...useGame.getState().settings.assists, steering: true, braking: true, traction: tc, autoGear: true, spinAssist: false, autoThrottle: false, autoBrake: false } });
  createSession(trackId, 'timetrial');
  const ss = getSession()!;
  if (ss.pitPhase === 'garage') ss.leaveGarage();
  const t = ss.track;
  // the longest run of samples with |curvature| < 0.0015 (1/m)
  let best = 0, bestI = 0, run = 0;
  for (let k = 0; k < t.n * 2; k++) { const i = k % t.n; if (Math.abs(t.curv[i]) < 0.0015) { run++; if (run > best && run < t.n) { best = run; bestI = (k - run + 1 + t.n) % t.n; } } else run = 0; }
  const s0 = bestI * t.spacing + 20;
  const fresh = createCarState(t, s0, 0);
  Object.assign(ss.car, { x: fresh.x, y: fresh.y, z: fresh.z, yaw: fresh.yaw, u: 140 / 3.6, v: 0, r: 0, d: 0, s: fresh.s, trackIdx: fresh.trackIdx });
  ss.car.gear = gearFor(ss.car.u); ss.car.rpm = rpmForSpeed(spec, ss.car.u, ss.car.gear);
  let k = 0;
  ss.controller = () => ({ throttle: k < 180 ? 1 : 0, brake: 0, steer: 0, hybrid: false });
  const d0 = ss.car.d;
  let maxHead = 0, maxR = 0;
  const len = best * t.spacing - 40;
  for (k = 0; k < 360; k++) {
    ss.step();
    const c = ss.car;
    if (((c.s - s0 + t.length) % t.length) > len) break;
    const hT = Math.atan2(t.tx[c.trackIdx], t.tz[c.trackIdx]);
    let head = c.yaw - hT; head = Math.atan2(Math.sin(head), Math.cos(head));
    maxHead = Math.max(maxHead, Math.abs(head)); maxR = Math.max(maxR, Math.abs(c.r));
  }
  return { trackId, straightM: Math.round(best * t.spacing), seconds: +(k / 60).toFixed(1), driftM: +(ss.car.d - d0).toFixed(3), maxHeadingDeg: +(maxHead * deg).toFixed(2), maxYawRate: +maxR.toFixed(4), kmh: Math.round(ss.car.u * 3.6) };
}

const EXITS = [
  { name: 'sekin ~80', kmh: 80, steer: 1 },
  { name: 'o‘rta ~150', kmh: 150, steer: 0.6 },
  { name: 'tez ~220', kmh: 220, steer: 0.4 },
];

await initPhysics();
console.log('wear→grip yo‘qotish:', [0, 0.1, 0.2, 0.4, 0.6, 0.7, 0.8, 1].map((w) => `${w * 100}%:${(wearGripLoss(w) * 100).toFixed(1)}%`).join('  '));
const out: Record<string, unknown> = {};
for (const lv of levels) {
  setPhysicsLevel(lv);
  const res: Record<string, unknown> = {};
  console.log(`\n=== ${lv} ===`);
  for (const tc of TC) {
    const A: unknown[] = [];
    for (const wear of [0, 0.1, 0.2, 0.4, 0.6]) {
      const line: string[] = [];
      for (const e of EXITS) {
        if (process.env.SKIPA) break;
        const r = exitTest(e.kmh, e.steer, modsFor(wear), tc);
        A.push({ wear, name: e.name, ...r, rows: wear === 0 || wear === 0.2 ? r.rows : undefined });
        line.push(`${e.name}: rearSlip ${r.peakRearSlipDeg}° β ${r.peakBetaDeg}° keep ${r.rearGripKept} ratio ${r.rearRatioMax}${r.spun ? ' SPIN' : ''}`);
      }
      console.log(`  A TC${tc} wear ${wear * 100}%  ${line.join(' | ')}`);
    }
    // hot rears (125 °C, soft window 90–110)
    const hot = EXITS.map((e) => exitTest(e.kmh, e.steer, modsFor(0.1, 100, 125), tc));
    console.log(`  A TC${tc} issiq orqa 125°C: ${hot.map((r, k) => `${EXITS[k].name}: β ${r.peakBetaDeg}°${r.spun ? ' SPIN' : ''}`).join(' | ')}`);
    const B = [0, 0.2, 0.6].map((w) => ({ wear: w, ...straightTest(modsFor(w), tc) }));
    console.log(`  B TC${tc} to‘g‘ri chiziq: ${B.map((b) => `wear ${b.wear * 100}%: siljish ${b.driftM} m, yaw ${b.maxYawDeg}°`).join(' | ')}`);
    const D = tracksC.map((tr) => straightOnTrack(tr, tc));
    console.log(`  D TC${tc} trekdagi to‘g‘ri yo‘l: ${D.map((d) => `${d.trackId} ${d.straightM} m/${d.seconds} s: siljish ${d.driftM} m, burchak ${d.maxHeadingDeg}°, yaw ${d.maxYawRate}`).join(' | ')}`);
    res[`tc${tc}`] = { A, hot: hot.map(({ rows: _r, ...x }) => x), B, D };
    if (lapsC > 0) {
      const C = [];
      for (const tr of tracksC) {
        const r = playerLaps(tr, lapsC, tc);
        console.log(`  C TC${tc} ${tr}: ${r.laps} aylana ${JSON.stringify(r.lapTimes)}, spin ${r.spins}${r.spins ? ' @' + r.spinAt.join(',') : ''}, β max ${r.peakBetaDeg}°`);
        console.log(`     aylana bo‘yicha: ${r.perLap.map((p) => `wear ${p.wear * 100}% orqa ${p.tempR}°C old ${p.tempF}°C gripR ${p.gripR} spin ${p.spins} β ${p.peakBetaDeg}° slipR ${p.peakSlipRDeg}°`).join(' | ')}`);
        C.push(r);
      }
      (res[`tc${tc}`] as Record<string, unknown>).C = C;
    }
  }
  out[lv] = res;
}
fs.mkdirSync('scripts/physics/.work', { recursive: true });
fs.writeFileSync(`scripts/physics/.work/throttle-${process.env.TAG ?? arg}.json`, JSON.stringify(out));
void driveCar;
