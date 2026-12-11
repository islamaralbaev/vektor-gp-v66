/**
 * Driver controls from every source, merged once per physics tick:
 *  - keyboard (arrows / WASD, smoothed in keyboard.ts),
 *  - touch (on-screen pedals with analogue travel, ◀ ▶ buttons, tilt or the drag slider),
 *  - a gamepad (Gamepad API: triggers = analogue pedals, left stick = steering; buttons → one-shot actions).
 * The pedals take the strongest source, steering the first one in use. Then the touch assists:
 * "Avto gaz" (throttle up to the racing line's speed) and "Avto tormoz" (brakes before corners).
 */
import { sampleKeyboard, pushAction, isHeld, type DriverControls, type Action } from './keyboard';
import type { CarState } from '../physics/carPhysics';
import { Pedal, type BuiltTrack, type SpeedProfile } from '../tracks/buildTrack';
import { useGame, type TouchSettings } from '../game/store';

/** Written by the on-screen controls (ui/TouchControls). */
export const touchInput = {
  throttle: 0,
  brake: 0,
  /** ◀ ▶ buttons: −1 … 1 (left = +1, the physics' sign) */
  steerButtons: 0,
  /** drag slider: −1 … 1, null when not touched */
  steerSlider: null as number | null,
  lookBack: false,
  /** latest device roll (rad, landscape "steering wheel" angle) and whether the sensor sends data */
  roll: 0,
  tilt: false,
};

/** Gamepad state, polled every animation frame (see pollGamepad). */
export const padInput = { connected: false, throttle: 0, brake: 0, steer: 0, hybrid: false, lookBack: false };

const approach = (v: number, target: number, upRate: number, downRate: number, dt: number) => {
  const rate = Math.abs(target) > Math.abs(v) ? upRate : downRate;
  const d = target - v, step = rate * dt;
  return Math.abs(d) <= step ? target : v + Math.sign(d) * step;
};

/** Tilt angle → steering (−1 … 1): sensitivity sets the angle for full lock, inside the dead zone nothing. */
export function tiltSteer(roll: number, t: Pick<TouchSettings, 'tiltSens' | 'tiltDead' | 'tiltCalib'>) {
  let a = roll - t.tiltCalib;
  a = Math.atan2(Math.sin(a), Math.cos(a));
  const dead = (t.tiltDead * Math.PI) / 180;
  const full = ((32 / Math.max(0.3, t.tiltSens)) * Math.PI) / 180;
  const m = Math.max(0, Math.abs(a) - dead) / Math.max(0.05, full - dead);
  // a turn of the phone to the right (clockwise) steers right (negative in the physics)
  return -Math.sign(a) * Math.min(1, m);
}

let kb: DriverControls = { throttle: 0, brake: 0, steer: 0, hybrid: false };
const tch = { throttle: 0, brake: 0, steer: 0 };

/** Compare the current speed with the local profile and look ahead for overspeed. */
export function autoBrake(t: BuiltTrack, c: CarState, grip: number, profile: SpeedProfile = t.racing) {
  const u = c.u;
  if (u < 12) return 0;
  const i = c.trackIdx, now = profile.speed[i] * Math.sqrt(grip);
  const over = u > now * 1.03 ? Math.min(1, (u / now - 1.03) * 5 + 0.25) : 0;
  let need = 0, dist = 0;
  for (let j = 0; j < t.n && dist < 260; j++) {
    const q = (i + j) % t.n;
    dist += profile.distance[q];
    const v = profile.speed[(q + 1) % t.n] * Math.sqrt(grip);
    if (dist < 4 || v >= u) continue;
    const nominal = (12 + 0.0038 * (u * u + v * v) / 2) * grip;
    const braking = Math.min(nominal, profile.brake[i] * grip);
    need = Math.max(need, (u * u - v * v) / (2 * dist * Math.max(3, braking)));
  }
  return Math.max(over, need < 0.8 ? 0 : Math.min(1, (need - 0.8) * 4 + 0.35));
}

/** Suppress automatic throttle for a genuine lift or braking segment; hold speed with partial throttle. */
export function autoThrottle(t: BuiltTrack, c: CarState, grip: number, profile: SpeedProfile = t.racing) {
  const i = c.trackIdx, pedal = profile.pedal[i];
  let target = profile.speed[i];
  // Anticipate the near turn-in only where this profile already calls for a lift or braking.
  if (pedal === Pedal.Brake || pedal === Pedal.Coast) {
    const look = Math.ceil(12 / t.spacing);
    for (let j = 1; j <= look; j++) target = Math.min(target, profile.speed[(i + j) % t.n]);
  }
  const error = target * Math.sqrt(grip) - c.u;
  const base = pedal === Pedal.Full ? 1 : pedal === Pedal.Partial ? 0.48 : 0;
  return Math.max(0, Math.min(1, base + error * 0.25));
}

/** All sources → one set of controls for the player's car (called every physics tick). */
export function sampleControls(dt: number, c: CarState, track: BuiltTrack, grip: number, profile?: SpeedProfile): DriverControls {
  const st = useGame.getState().settings;
  kb = sampleKeyboard(kb, dt, c.u);
  // touch: pedals follow the finger quickly; buttons ramp the steering in like the keyboard, slider / tilt are analogue
  tch.throttle = approach(tch.throttle, touchInput.throttle, 8, 12, dt);
  tch.brake = approach(tch.brake, touchInput.brake, 10, 14, dt);
  let target = touchInput.steerButtons, analog = false;
  if (st.touch.enabled && st.touch.steer === 'tilt' && touchInput.tilt) { target = tiltSteer(touchInput.roll, st.touch); analog = true; }
  else if (touchInput.steerSlider !== null) { target = touchInput.steerSlider; analog = true; }
  const base = 4.2 / (1 + Math.abs(c.u) / 45);
  tch.steer = analog ? approach(tch.steer, target, 9, 9, dt)
    : approach(tch.steer, target, target === 0 || Math.sign(target) !== Math.sign(tch.steer) ? base * 2.2 : base, base * 2.2, dt);

  let throttle = Math.max(kb.throttle, tch.throttle, padInput.throttle);
  let brake = Math.max(kb.brake, tch.brake, padInput.brake);
  const steer = Math.abs(kb.steer) > 0.001 ? kb.steer : Math.abs(padInput.steer) > 0.02 ? padInput.steer : tch.steer;
  const a = st.assists;
  if (a.autoBrake) {
    // trail braking: less brake the more the wheel is turned, and none while the car already slides
    const slide = Math.abs(c.v) > 2.5 || Math.abs(c.r) > 1.2;
    const b = slide ? 0 : Math.min(autoBrake(track, c, grip, profile), 1 - 0.6 * Math.abs(steer));
    brake = Math.max(brake, b);
  }
  if (a.autoThrottle && brake < 0.05) throttle = Math.max(throttle, autoThrottle(track, c, grip, profile));
  return { throttle, brake, steer, hybrid: kb.hybrid || padInput.hybrid };
}

export const isLookingBack = () => touchInput.lookBack || padInput.lookBack || isHeld('KeyB');

/* ------------------------------------------------------------------ gamepad */

/** Standard mapping: A aero · B pit · X overtake (hold) · Y camera · LB/RB gears · Back ERS mode · Start pause ·
 *  R3 look back · d-pad: ↑ ERS mode, ↓ racing line, ← back on track. */
const PAD_ACTIONS: [number, Action][] = [[0, 'wing'], [1, 'pit'], [3, 'camera'], [4, 'shiftDown'], [5, 'shiftUp'], [8, 'energyMode'], [9, 'pause'], [12, 'energyMode'], [13, 'line'], [14, 'reset']];
const prevButtons: boolean[] = [];
const dz = (v: number, d: number) => (Math.abs(v) < d ? 0 : Math.sign(v) * (Math.abs(v) - d) / (1 - d));

/** Poll the first gamepad: analogue values into padInput, new presses → actions. Returns true while one is connected. */
export function pollGamepad(onPause?: () => void): boolean {
  const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
  const p = Array.from(pads).find((g) => g && g.connected) ?? null;
  padInput.connected = !!p;
  if (!p) { padInput.throttle = padInput.brake = padInput.steer = 0; padInput.hybrid = padInput.lookBack = false; return false; }
  const b = (k: number) => p.buttons[k];
  padInput.throttle = b(7)?.value ?? 0;
  padInput.brake = b(6)?.value ?? 0;
  // right stick up / down as pedals too (pads without analogue triggers)
  const ry = p.axes[3] ?? 0;
  if (ry < -0.25) padInput.throttle = Math.max(padInput.throttle, dz(-ry, 0.25));
  if (ry > 0.25) padInput.brake = Math.max(padInput.brake, dz(ry, 0.25));
  padInput.steer = -dz(p.axes[0] ?? 0, 0.12);
  padInput.hybrid = !!b(2)?.pressed;
  padInput.lookBack = !!b(11)?.pressed;
  const st = useGame.getState();
  if (b(2)?.pressed && !prevButtons[2] && st.settings.overtakeToggle) pushAction('overtake');
  for (const [k, a] of PAD_ACTIONS) {
    const down = !!b(k)?.pressed;
    if (down && !prevButtons[k]) {
      if (a === 'pause' && onPause) onPause();
      else pushAction(a);
    }
  }
  for (let k = 0; k < p.buttons.length; k++) prevButtons[k] = !!p.buttons[k]?.pressed;
  return true;
}
