/**
 * Keyboard input. Held keys are sampled every physics tick; one-shot actions
 * (gear shifts, camera, Wing Boost…) are queued so no press is ever lost
 * between fixed steps. Touch and gamepad sources plug into the same
 * `DriverControls` shape in phase 3.
 */
export type Action = 'shiftUp' | 'shiftDown' | 'wing' | 'camera' | 'pause' | 'reset' | 'pit' | 'line' | 'debug' | 'telemetry' | 'energyMode' | 'overtake';

const held = new Set<string>();
const queue: Action[] = [];
let attached = false;

const ACTION_KEYS: Record<string, Action> = {
  ShiftLeft: 'shiftUp', ShiftRight: 'shiftUp', KeyX: 'shiftUp',
  ControlLeft: 'shiftDown', ControlRight: 'shiftDown', KeyZ: 'shiftDown',
  Space: 'wing', KeyC: 'camera', Escape: 'pause', KeyR: 'reset', KeyP: 'pit', KeyL: 'line', KeyG: 'debug', KeyT: 'telemetry', KeyQ: 'energyMode', KeyE: 'overtake',
};
const BLOCK = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

function onDown(e: KeyboardEvent) {
  if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
  if (BLOCK.has(e.code)) e.preventDefault();
  if (!e.repeat) {
    const a = ACTION_KEYS[e.code];
    if (a) queue.push(a);
  }
  held.add(e.code);
}
function onUp(e: KeyboardEvent) { held.delete(e.code); }
function onBlur() { held.clear(); }

export function attachKeyboard() {
  if (attached) return;
  attached = true;
  window.addEventListener('keydown', onDown);
  window.addEventListener('keyup', onUp);
  window.addEventListener('blur', onBlur);
}

export function detachKeyboard() {
  attached = false;
  window.removeEventListener('keydown', onDown);
  window.removeEventListener('keyup', onUp);
  window.removeEventListener('blur', onBlur);
  held.clear();
  queue.length = 0;
}

export const isHeld = (...codes: string[]) => codes.some((c) => held.has(c));
export function drainActions(): Action[] {
  const a = queue.slice();
  queue.length = 0;
  return a;
}
export const clearActions = () => { queue.length = 0; };
/** One-shot action from another source (touch buttons, gamepad). */
export const pushAction = (a: Action) => { queue.push(a); };

/** Smoothed analogue values produced from digital keys. */
export interface DriverControls { throttle: number; brake: number; steer: number; hybrid: boolean }

export function sampleKeyboard(prev: DriverControls, dt: number, speed: number): DriverControls {
  const up = isHeld('ArrowUp', 'KeyW');
  const down = isHeld('ArrowDown', 'KeyS');
  const left = isHeld('ArrowLeft', 'KeyA');
  const right = isHeld('ArrowRight', 'KeyD');
  const approach = (v: number, target: number, upRate: number, downRate: number) => {
    const rate = target > v ? upRate : downRate;
    const d = target - v;
    const step = rate * dt;
    return Math.abs(d) <= step ? target : v + Math.sign(d) * step;
  };
  const throttle = approach(prev.throttle, up ? 1 : 0, 4, 10); // progressive: 0 → 100 % in 0.25 s
  const brake = approach(prev.brake, down ? 1 : 0, 7, 12);
  const target = (left ? 1 : 0) - (right ? 1 : 0);
  // slower, smoother steering at high speed; quick self-centering
  const base = 4.2 / (1 + Math.abs(speed) / 45);
  const returning = target === 0 || Math.sign(target) !== Math.sign(prev.steer);
  const steer = approach(prev.steer, target, returning ? base * 2 : base, returning ? base * 2.2 : base);
  return { throttle, brake, steer, hybrid: isHeld('KeyE') };
}
