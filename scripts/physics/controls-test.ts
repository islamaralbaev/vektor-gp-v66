/**
 * Touch / gamepad input checks (Node): tilt mapping, gamepad mapping, the "Avto gaz" + "Avto tormoz" assists
 * driving a lap (steering from the Expert AI, pedals ONLY from the assists), and the device tier picker.
 * Usage: npm run test:controls
 */
import './shim-dom';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession, DT, type Session } from '../../src/game/session';
import { useGame } from '../../src/game/store';
import { AIDriver } from '../../src/ai/driver';
import { formatTime } from '../../src/game/lapTimer';
import { sampleControls, tiltSteer, pollGamepad, padInput, touchInput } from '../../src/input/controls';
import { drainActions } from '../../src/input/keyboard';
import { qualityFor } from '../../src/game/deviceTier';
import type { CarInput } from '../../src/physics/carPhysics';

await initPhysics();
let fails = 0;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };

/* tilt: centre, dead zone, full lock, direction, calibration */
{
  const t = { tiltSens: 1, tiltDead: 2, tiltCalib: 0 };
  const d = (deg: number) => (deg * Math.PI) / 180;
  check(tiltSteer(d(1.5), t) === 0, 'tilt: inside the dead zone → 0');
  check(Math.abs(tiltSteer(d(40), t) + 1) < 1e-9, 'tilt: phone turned right 40° → full right (−1)');
  check(tiltSteer(d(-17), t) > 0.45 && tiltSteer(d(-17), t) < 0.55, `tilt: 17° left → half lock (${tiltSteer(d(-17), t).toFixed(2)})`);
  check(tiltSteer(d(10), { ...t, tiltSens: 2 }) < tiltSteer(d(10), t), 'tilt: higher sensitivity → more lock for the same angle');
  check(tiltSteer(d(20), { ...t, tiltCalib: d(20) }) === 0, 'tilt: calibrated centre');
}

/* gamepad: standard mapping */
{
  const btn = (v = 0) => ({ pressed: v > 0.5, value: v, touched: v > 0 });
  const buttons = Array.from({ length: 17 }, () => btn());
  const pad = { connected: true, axes: [-0.6, 0, 0, 0], buttons, mapping: 'standard' };
  Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [pad] }, configurable: true, writable: true });
  buttons[7] = btn(0.8); buttons[6] = btn(0.2); buttons[0] = btn(1); buttons[3] = btn(1);
  drainActions();
  pollGamepad();
  const acts = drainActions();
  check(padInput.connected && Math.abs(padInput.throttle - 0.8) < 1e-9 && Math.abs(padInput.brake - 0.2) < 1e-9, 'gamepad: triggers → analogue throttle / brake');
  check(padInput.steer > 0.5, `gamepad: left stick left → steer left (${padInput.steer.toFixed(2)})`);
  check(acts.includes('wing') && acts.includes('camera'), `gamepad: A → AERO, Y → camera (${acts.join(', ')})`);
  pollGamepad();
  check(drainActions().length === 0, 'gamepad: a held button fires once');
  pad.connected = false; pollGamepad();
  check(!padInput.connected && padInput.throttle === 0, 'gamepad: disconnected → released');
}

/* device tiers */
{
  const ph = (gpu: string, memory = 8, cores = 8) => qualityFor({ gpu, memory, cores, touch: true, pixels: 2400 * 1080 });
  check(ph('Adreno (TM) 740') === 'medium' && ph('Adreno (TM) 610') === 'medium' && ph('Adreno (TM) 506', 3, 8) === 'low' && ph('Mali-G52 MC2', 4, 8) === 'low', 'device tier: phones → Medium / Low by GPU and memory');
  check(qualityFor({ gpu: 'ANGLE (NVIDIA GeForce RTX 3060)', memory: 8, cores: 12, touch: false, pixels: 1920 * 1080 }) === 'medium', 'device tier: desktop → Medium');
}

/* assists: pedals only from "Avto gaz" + "Avto tormoz", steering from the Expert AI */
for (const trackId of ['chorsu', process.env.CT_TRACK ?? 'greenwood', 'moonlit_2026']) {
  const st = useGame.getState();
  st.updateSettings({ assists: { ...st.settings.assists, autoThrottle: true, autoBrake: true, autoAero: false } });
  touchInput.throttle = touchInput.brake = 0;
  createSession(trackId, 'timetrial');
  const s = getSession() as Session;
  const ai = new AIDriver({ id: 0, car: s.car, spec: s.player.spec, track: s.track, difficulty: 'expert', personality: { brake: 0, consistency: 1, aggression: 0 }, aggression: 0, calib: 1 });
  const inp: CarInput = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
  let frame = 0, braked = 0;
  s.controller = (ss) => {
    if (frame++ % 2 === 0) ai.plan({ others: [], time: ss.wallTime, started: true, far: false }, DT * 2);
    ai.control(DT, inp);
    const c = sampleControls(DT, ss.car, ss.track, Math.min(1, ss.player.mods.grip ?? 1));
    if (c.brake > 0.3) braked++;
    return { ...c, steer: inp.steer };
  };
  // time trial rolling start: begin at the speed the line allows there (the start is faster than the first corner on
  // some tracks, and the Expert AI's steering expects its own braking)
  s.car.u = Math.min(s.car.u, s.track.racing.speed[s.car.trackIdx] * 0.95);
  const hits0 = s.car.hitEvent;
  const laps0 = s.timer.completedLaps.length;
  for (let k = 0; k < 60 * 400 && s.timer.completedLaps.length < laps0 + 2; k++) s.step();
  const laps = s.timer.completedLaps.slice(laps0);
  const t = laps.map((l) => `${formatTime(l.time)}${l.valid ? '' : ' (bekor)'}`).join(', ');
  check(laps.length >= 2, `${trackId}: assists drive full laps: ${t || '—'}`);
  check(s.car.hitEvent - hits0 <= 2, `${trackId}: wall contacts ${s.car.hitEvent - hits0}, braking ${(braked / 60).toFixed(0)} s of the laps`);
  s.controller = null;
}

console.log(fails ? `\n${fails} FAIL` : '\nHammasi OK');
process.exit(fails ? 1 : 0);
