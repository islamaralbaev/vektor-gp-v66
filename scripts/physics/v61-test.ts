/**
 * v61 checks (npm run test:v61):
 *  1. Safety car: parked in the pit lane 50 m past the last garage from the start; deployed, it waits there (never
 *     appears on the track), leaves through the pit exit; on the track never above 6th gear / the end of 6th; it
 *     slows from 500 m before the incident to pass it at ~80 km/h; the pit limit in the lane; back to its spot after.
 *  2. Touching the Safety car disqualifies (an AI car put against the parked SC).
 *  3. A car out of the race is taken off the track 40 s after it retired (the player's too).
 *  4. Free practice telemetry: every completed lap as JSON — the schema, ~one sample per 2 m, the braking points.
 *  5. The longer pit lane on every track: the cars brake in the lane (≤ 1.2 g) to the limit by the speed-limit line,
 *     no harsh braking before the box, and leave without touching anyone.
 *  6. The SC sound: the loops cut from the recording run on seamlessly (no click at the loop point), ≤ 1 MB.
 *   node scripts/physics/build-node.mjs scripts/physics/v61-test.ts scripts/physics/.work/v61-test.mjs
 *   node scripts/physics/.work/v61-test.mjs
 */
import '../physics/shim-dom';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession } from '../../src/game/session';
import { useGame } from '../../src/game/store';
import { inPitLane, inLimiterZone, PIT_LIMIT } from '../../src/game/pit';
import { SC_V6, SC_INC_V, RETIRED_CLEAR_S, boxesTouch, SC_SPEC } from '../../src/game/raceControl';
import { TELEMETRY_FORMAT } from '../../src/game/lapTelemetry';
import { AIDriver } from '../../src/ai/driver';
import { raceCalib } from '../../src/ai/racePace';

await initPhysics();
let fails = 0;
const ok = (c: boolean, m: string) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) fails++; };
useGame.getState().updateSettings({ tyreAllocation: false, lang: 'uz', safetyCar: 'many', tyreWear: 'x1', damage: 'light' });
const wrapS = (x: number, L: number) => ((x % L) + L) % L;
const only = process.argv[2]?.split(',');
const want = (k: string) => !only || only.includes(k);
const park = (s: ReturnType<typeof getSession>) => { const me = s!.player; me.scripted = true; me.car.d = 60; s!.world?.removeCar(me.car); s!.controller = () => ({ throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false }); };

// ---------- 1. the Safety car's day ----------
if (want('sc')) for (const id of ['lazurit', 'chorsu']) {
  createSession(id, 'race', { race: { aiCount: 9, laps: 10, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed: 5, aiCalib: raceCalib(id, 'expert') ?? 1 });
  const s = getSession()!;
  const rc = s.rc!;
  (rc as unknown as { failurePlan: null }).failurePlan = null;
  park(s);
  const t = s.track, L = t.length, p = t.pit!;
  for (let k = 0; k < 30; k++) s.step();
  const pk = rc.scPark()!;
  const sc0 = rc.sc!;
  ok(!!sc0 && sc0.phase === 'gone' && sc0.park === 'parked', `${id}: poyga boshidan SC pitda turibdi (parked)`);
  const lastG = p.garages.reduce((m, g) => (wrapS(g.s - p.entryS, L) > wrapS(m.s - p.entryS, L) ? g : m), p.garages[0]);
  ok(Math.abs(wrapS(sc0.car.s - lastG.s, L) - 50) < 3 && inPitLane(t, sc0.car), `${id}: joyi — oxirgi garajdan ${wrapS(sc0.car.s - lastG.s, L).toFixed(0)} m keyin, pit yo'lagida (d ${sc0.car.d.toFixed(1)})`);
  ok(Math.abs(sc0.car.d - pk.d) < 0.3, `${id}: yo'lakning garaj tomonida (tez yo'lak bo'sh)`);
  let forced = false, victimS = -1, firstOnTrack = -1, outSeen = false, onTrackBeforeOut = 0, maxGear = 0, maxV = 0, laneOver = 0, laneChecks = 0;
  let vNearInc = 0, nearIncChecks = 0, parkedAgain = false, scInSeen = false, vAt540 = 0, vAt300 = 0;
  let fakeInc: { id: number; carId: number; kind: string; s: number; onTrack: boolean; since: number; seen: number; decided: boolean; clearAt: null; cleared: boolean } | null = null;
  for (let k = 0; k < 60 * 60 * 14; k++) {
    s.step();
    const sc = rc.sc;
    if (!forced && s.race!.order[0].timer.lap >= 2) {
      const v = s.race!.order.filter((r) => r.ai && r.car.u > 30)[3];
      rc.forceFailure(v, true); forced = true; victimS = -2;
    }
    if (!forced || !sc) continue;
    const inc = rc.incidents.find((x) => !x.cleared);
    if (victimS === -2 && inc) victimS = inc.s;
    const lane = inPitLane(t, sc.car);
    if (sc.phase === 'wait' && !lane) onTrackBeforeOut++;
    if (sc.phase === 'out' || sc.phase === 'in') {
      outSeen = true;
      if (!lane && firstOnTrack < 0) firstOnTrack = sc.car.s;
      if (!lane) { maxGear = Math.max(maxGear, sc.gear ?? 0); maxV = Math.max(maxV, sc.v); }
      // (the real incident is cleared 40 s after the car retired — before the SC gets there: a hazard is put 900 m
      // ahead of it on its first lap out, as a car stopped on the track would be)
      if (!lane && fakeInc === null && sc.phase === 'out' && sc.v > 20) {
        fakeInc = { id: 999, carId: s.player.id, kind: 'stop', s: wrapS(sc.car.s + 900, L), onTrack: true, since: s.wallTime, seen: s.wallTime, decided: true, clearAt: null, cleared: false };
        rc.incidents.push(fakeInc as never);
      }
      if (fakeInc && !fakeInc.cleared && !lane) {
        const dd = wrapS(fakeInc.s - sc.car.s, L);
        if (dd < 40) { nearIncChecks++; vNearInc = Math.max(vNearInc, sc.v); }
        if (dd > 520 && dd < 560) vAt540 = Math.max(vAt540, sc.v);
        if (dd > 300 && dd < 320) vAt300 = sc.v;
        if (dd < 5 || dd > L - 5) { fakeInc.cleared = true; }
      }
    }
    if ((sc.park === 'driving' || sc.phase === 'wait' || sc.phase === 'out') && lane && inLimiterZone(t, sc.car)) { laneChecks++; if (sc.v > PIT_LIMIT + 0.5) laneOver++; }
    if (rc.state === 'scIn') scInSeen = true;
    if (scInSeen && rc.state === 'green' && sc.park === 'parked') { parkedAgain = true; break; }
  }
  ok(outSeen, `${id}: SC chiqdi`);
  ok(onTrackBeforeOut === 0, `${id}: kutish paytida trassada paydo bo'lmadi (pitda kutdi)`);
  // (the lane's merge part: from the original exit to the end of the acceleration lane)
  const mergeFrom = wrapS(p.exitS - (p.exitExt ?? 0), L);
  ok(firstOnTrack >= 0 && wrapS(firstOnTrack - mergeFrom, L) <= (p.exitExt ?? 0) + 40, `${id}: trassaga pit chiqishining qo'shilish yo'lagidan chiqdi (${mergeFrom.toFixed(0)}–${p.exitS.toFixed(0)} m, birinchi trassa nuqtasi ${firstOnTrack.toFixed(0)} m)`);
  ok(maxGear > 0 && maxGear <= 6 && maxV <= SC_V6 + 0.5, `${id}: trassada eng yuqori uzatma ${maxGear} (≤ 6), tezlik ${(maxV * 3.6).toFixed(0)} km/soat (6-uzatma oxiri ${(SC_V6 * 3.6).toFixed(0)})`);
  ok(nearIncChecks > 0 && vNearInc <= SC_INC_V + 1.5, `${id}: avariya joyidan ${(vNearInc * 3.6).toFixed(0)} km/soat bilan o'tdi (≤ ${(SC_INC_V * 3.6).toFixed(0)} + 5)`);
  const cap300 = Math.sqrt(SC_INC_V ** 2 + 2 * 2.5 * (310 - 60));
  ok(vAt300 > 0 && vAt300 <= cap300 + 0.6, `${id}: 500 m oldin sekinlasha boshladi — 300 m qolganda ${(vAt300 * 3.6).toFixed(0)} km/soat (chegara ${(cap300 * 3.6).toFixed(0)}; 540 m da ${(vAt540 * 3.6).toFixed(0)})`);
  ok(laneChecks > 0 && laneOver === 0, `${id}: pit yo'lagidagi tezlik cheklovi (${laneChecks} tekshiruv, oshgan ${laneOver})`);
  ok(parkedAgain, `${id}: restartdan keyin SC yana o'z joyiga qaytib turdi`);
}

// ---------- 2. touching the SC = DSQ ----------
if (want('dsq')) {
  createSession('lazurit', 'race', { race: { aiCount: 5, laps: 10, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed: 7 });
  const s = getSession()!;
  (s.rc as unknown as { failurePlan: null }).failurePlan = null;
  for (let k = 0; k < 60 * 20; k++) s.step();
  const sc = s.rc!.sc!;
  const v = s.cars.find((r) => r.ai && !r.damage.retired)!;
  // put the car right against the parked SC (as if it had driven into it in the pit lane)
  const a = sc.car, sy = Math.sin(a.yaw), cy = Math.cos(a.yaw);
  v.car.x = a.x - sy * 4.6; v.car.z = a.z - cy * 4.6; v.car.yaw = a.yaw; v.car.u = 3;
  v.car.s = a.s - 4.6; v.car.d = a.d; v.car.trackIdx = a.trackIdx; v.safe = { x: v.car.x, z: v.car.z, yaw: v.car.yaw, at: s.wallTime };
  ok(boxesTouch(a.x, a.z, a.yaw, SC_SPEC.width / 2 + 0.05, SC_SPEC.length / 2 + 0.05, v.car.x, v.car.z, v.car.yaw, v.spec.width / 2, v.spec.length / 2), 'sinov: mashina SC ga tegib turibdi');
  for (let k = 0; k < 3; k++) {
    s.step();
    if (process.env.DSQDBG) console.log('   dbg', k, 'touch', s.world?.touching(a).length, 'dist', Math.hypot(v.car.x - a.x, v.car.z - a.z).toFixed(2), 'sc phase', sc.phase, sc.park, 'retired', v.damage.retired, 'scripted', v.scripted, 'dsq', v.dsq, 'rc sc same', s.rc!.sc === sc);
  }
  ok(!!v.dsq && v.damage.retired, `SC ga tegish → diskvalifikatsiya (#${v.id + 1} ${v.short})`);
  ok(s.messages.some((m) => m.key === 'rc.dsqSc'), 'race control xabari: "DSQ: Safety car bilan to‘qnashuv"');
  const others = s.cars.filter((r) => r !== v && r.dsq).length;
  ok(others === 0, 'boshqa hech kim diskvalifikatsiya qilinmadi');
}

// ---------- 3. off the track 40 s after retiring ----------
if (want('clear')) {
  createSession('chimgan', 'race', { race: { aiCount: 5, laps: 10, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed: 9 });
  const s = getSession()!;
  (s.rc as unknown as { failurePlan: null }).failurePlan = null;
  for (let k = 0; k < 60 * 30; k++) s.step();
  const ai = s.cars.find((r) => r.ai && !r.damage.retired)!;
  const t0 = s.wallTime;
  ai.damage.retired = true; if (ai.ai) ai.ai.retired = true;
  s.player.damage.retired = true;
  let aiAt = -1, meAt = -1;
  for (let k = 0; k < 60 * 50; k++) {
    s.step();
    if (aiAt < 0 && ai.cleared) aiAt = s.wallTime - t0;
    if (meAt < 0 && s.player.cleared) meAt = s.wallTime - t0;
  }
  ok(aiAt > RETIRED_CLEAR_S - 0.5 && aiAt < RETIRED_CLEAR_S + 1, `chiqib ketgan AI mashinasi ${aiAt.toFixed(1)} s dan keyin trassadan olindi (40 s)`);
  ok(meAt > RETIRED_CLEAR_S - 0.5 && meAt < RETIRED_CLEAR_S + 1, `o'yinchining mashinasi ham ${meAt.toFixed(1)} s dan keyin olindi`);
  ok(!s.world || !(s.world as unknown as { entries: { car: unknown }[] }).entries.some((e) => e.car === ai.car), 'olingan mashina fizikadan ham chiqdi (to\'qnashmaydi)');
}

// ---------- 4. practice telemetry JSON ----------
if (want('telem')) {
  const id = 'shamolgoh';
  createSession(id, 'practice', { seed: 3 });
  const s = getSession()!;
  const me = s.player;
  // out of the garage (as "Trassaga chiqish"), then the AI drives the player's car
  s.leaveGarage();
  for (let k = 0; k < 60 * 12 && s.pitPhase !== 'track'; k++) s.step();
  me.ai = new AIDriver({ id: me.id, car: me.car, spec: me.spec, track: s.track, difficulty: 'expert', personality: { brake: 0, consistency: 0.9, aggression: 0.5 }, aggression: 0.5, calib: 1, seed: 4 });
  s.controller = () => ({ ...me.input });
  for (let k = 0; k < 60 * 60 * 6 && s.telemetry.laps.length < 2; k++) {
    if (me.ai) me.ai.plan({ others: [], time: s.wallTime, started: true, far: false } as never, 1 / 60);
    me.ai?.control(1 / 60, me.input);
    s.step();
  }
  const lap = s.telemetry.laps[s.telemetry.laps.length - 1];
  ok(!!lap, `erkin amaliyot: ${s.telemetry.laps.length} aylana telemetriyasi yozildi`);
  if (lap) {
    const json = JSON.parse(JSON.stringify(lap));
    ok(json.format === TELEMETRY_FORMAT && json.v === 1 && json.trackId === id && json.time > 30, `JSON: format ${json.format}, trassa ${json.trackId}, vaqt ${json.time.toFixed(3)} s, sektorlar ${json.sectors.length}`);
    const n = json.samples.length, expect = s.track.length / 2;
    ok(Math.abs(n - expect) / expect < 0.08, `har 2 m da yozuv: ${n} ta (kutilgan ~${expect.toFixed(0)})`);
    const keys = ['s', 'x', 'z', 'speed', 'throttle', 'brake', 'steer', 'gear', 'rpm', 'ers', 'aero', 'tyre'];
    ok(json.samples.every((x: Record<string, unknown>) => keys.every((k) => k in x)), `har yozuvda: ${keys.join(', ')}`);
    ok(json.brakePoints.length >= 4 && json.brakePoints.every((b: { entryKmh: number; minKmh: number; s: number }) => b.entryKmh > b.minKmh && b.s >= 0), `tormoz nuqtalari: ${json.brakePoints.length} ta (kirish > minimal tezlik, burilish nomi bilan)`);
    fs.mkdirSync('scripts/physics/.work', { recursive: true });
    fs.writeFileSync('scripts/physics/.work/v61-telemetry-sample.json', JSON.stringify(lap, null, 1));
  }
}

// ---------- 5. the longer pit lane on every track ----------
if (want('pit')) for (const id of (process.env.PITONLY ?? 'lazurit,chimgan,greenwood,shamolgoh,neonbay,moonlit_2026,chorsu,chorsu_v2,alp_halqasi').split(',')) {
  createSession(id, 'race', { race: { aiCount: 5, laps: 10, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed: 11 });
  const s = getSession()!;
  (s.rc as unknown as { failurePlan: null }).failurePlan = null;
  park(s);
  const t = s.track, p = t.pit!, L = t.length;
  for (let k = 0; k < 60 * 25; k++) s.step();
  // the second car is sent in at once
  const car = s.race!.order.filter((r) => r.ai)[1];
  const ai = car.ai as unknown as { pit: unknown };
  // (the same as the strategy does: its team's box) — sent when it is far enough from the entry
  while (wrapS(p.entryS - car.car.s, L) < 600) s.step();
  ai.pit = { box: s.aiBoxFor(car), phase: 'in' };
  const uHist: number[] = [];
  let maxDec = 0, vAtLine = -1, hits = 0, inLaneSeen = false, prevU = car.car.u, stopped = false, outDone = false;
  const hit0 = car.car.hitEvent;
  for (let k = 0; k < 60 * 200 && !outDone; k++) {
    s.step();
    const c = car.car, lane = inPitLane(t, c);
    // (deceleration over 0.2 s: one 60 Hz step carries tyre-oscillation noise)
    uHist.push(c.u); if (uHist.length > 13) uHist.shift();
    const dec = uHist.length > 12 ? (uHist[0] - c.u) / (12 / 60) : 0; prevU = c.u;
    if (process.env.PITDBG && k % 15 === 0 && (lane || wrapS(p.entryS - c.s, L) < 300)) { const i = c.trackIdx; console.log(`   P ${s.wallTime.toFixed(2)} s ${c.s.toFixed(0)} d ${c.d.toFixed(1)} u ${c.u.toFixed(1)} dec ${(dec / 9.81).toFixed(2)} lane ${lane} mode ${p.mode[i]} ctr ${(p.side * p.center[i]).toFixed(1)} laneIn ${p.laneIn[i].toFixed(1)} outer ${p.outer[i].toFixed(1)} hw ${t.hw[i].toFixed(1)} in ${car.input.throttle.toFixed(2)}/${car.input.brake.toFixed(2)} vt ${(car.ai as any).vTarget?.toFixed(1)} ph ${(car.ai as any).pit?.phase} hit ${c.hitEvent - hit0}`); }
    if (lane) {
      inLaneSeen = true;
      const toLim = wrapS(p.limitS[0] - c.s, L);
      if (toLim < 600 && toLim > 0.5 && !stopped && dec > maxDec) { maxDec = dec; if (process.env.PITDBG) console.log(`   MAX ${(dec / 9.81).toFixed(2)} g at s ${c.s.toFixed(0)} u ${c.u.toFixed(1)} d ${c.d.toFixed(1)} hit ${c.hitEvent - hit0} in ${car.input.throttle.toFixed(2)}/${car.input.brake.toFixed(2)}`); }
      if (vAtLine < 0 && toLim < 3) vAtLine = c.u;
    }
    if (car.svc) stopped = true;
    if (stopped && !lane && wrapS(c.s - p.exitS, L) > 150 && wrapS(c.s - p.exitS, L) < 600) outDone = true;
  }
  hits = car.car.hitEvent - hit0;
  ok(inLaneSeen && stopped, `${id}: pitga kirdi va to'xtadi (yo'lak ${p.length.toFixed(0)} m, kirish chiziqdan ${wrapS(-p.entryS, L).toFixed(0)} m oldin, chiqish ${p.exitS.toFixed(0)} m)`);
  ok(maxDec <= 11.8, `${id}: yo'lakda tezlik chizig'igacha eng katta sekinlashish ${(maxDec / 9.81).toFixed(2)} g (≤ 1,2 g)`);
  ok(vAtLine >= 0 && vAtLine <= PIT_LIMIT + 1, `${id}: tezlik chizig'ida ${(vAtLine * 3.6).toFixed(0)} km/soat (limit ${(PIT_LIMIT * 3.6).toFixed(0)})`);
  ok(outDone && hits === 0, `${id}: chiqib trassaga qo'shildi, to'qnashuv ${hits}`);
}

// ---------- 6. the SC sound loops ----------
if (want('audio')) {
  const man = JSON.parse(fs.readFileSync('public/audio/sc/sc_engine.json', 'utf8'));
  ok(man.totalBytes <= 1024 * 1024, `SC ovozi: jami ${(man.totalBytes / 1024).toFixed(0)} KB (≤ 1 MB), ${man.loops.length} halqa + uzatma almashishi`);
  for (const l of man.loops) {
    const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', `public/audio/sc/${l.file}`, '-f', 's16le', '-ac', '1', '-'], { maxBuffer: 1 << 26 });
    const pcm = new Int16Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.length >> 1);
    const n = pcm.length;
    // the jump across the loop point compared with the ordinary sample-to-sample jumps
    let typ = 0; for (let i = 1; i < n; i++) typ += Math.abs(pcm[i] - pcm[i - 1]); typ /= n - 1;
    const seam = Math.abs(pcm[0] - pcm[n - 1]);
    ok(n > 10000 && seam < typ * 6, `${l.file}: ${(n / 32000).toFixed(2)} s, ${l.rpm} rpm, halqa choki ${seam} (o'rtacha qadam ${typ.toFixed(0)}) — sakrashsiz`);
  }
}

console.log(fails ? `${fails} ta xato` : 'Hammasi OK');
process.exit(fails ? 1 : 0);
