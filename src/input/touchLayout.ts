/**
 * On-screen controls: sizes and the three ready layouts ("Klassik", "Qiyshaytirish", "Bitta qo'l").
 * Positions are the control's centre as a fraction of the safe area (notch / rounded corners excluded);
 * sizes are in "u" = min(1vh, 0.55vw), so phones (20:9) and tablets (4:3) both get thumb-sized buttons.
 */
import type { CtlPos, SteerType, TouchPreset, TouchSettings } from '../game/store';

export type CtlId = 'steerL' | 'steerR' | 'throttle' | 'brake' | 'up' | 'down' | 'aero' | 'ot' | 'ers' | 'pit' | 'cam' | 'look' | 'pause';
export const CTL_IDS: CtlId[] = ['steerL', 'steerR', 'throttle', 'brake', 'up', 'down', 'aero', 'ot', 'ers', 'pit', 'cam', 'look', 'pause'];

/** width × height in u */
export const CTL_SIZE: Record<CtlId, [number, number]> = {
  steerL: [21, 21], steerR: [21, 21], throttle: [17, 38], brake: [17, 32],
  up: [13, 10], down: [13, 10], aero: [13, 11], ot: [13, 11], ers: [12, 10], pit: [10, 10], cam: [10, 10], look: [10, 10], pause: [10, 10],
};

export interface Preset { steer: SteerType; autoThrottle: boolean; pos: Partial<Record<CtlId, CtlPos>>; size?: Partial<Record<CtlId, [number, number]>> }
const P = (x: number, y: number, s = 1): CtlPos => ({ x, y, s });

const SYSTEM = {
  aero: P(0.695, 0.5), ot: P(0.695, 0.29),
  ers: P(0.05, 0.53), look: P(0.13, 0.53), pit: P(0.21, 0.53),
  cam: P(0.86, 0.075), pause: P(0.955, 0.075),
};

/**
 * v52 "Monoposto" layouts (after the mobile racing game's controls): wide pedals with a ribbed face in the bottom
 * corners, a 2 × 3 grid of round buttons (camera, ERS mode, look back, PIT, OVERTAKE ⚡, AERO) by the left thumb,
 * gear + / − as round buttons, a small round pause top right.
 */
const MONO_ROUND = { cam: [11, 11], ers: [11, 11], look: [11, 11], pit: [11, 11], ot: [11, 11], aero: [11, 11], up: [11, 11], down: [11, 11], pause: [8, 8] } as Partial<Record<CtlId, [number, number]>>;
const MONO_GRID = (x0: number, x1: number) => ({
  cam: P(x0, 0.5), ers: P(x1, 0.5), look: P(x0, 0.67), pit: P(x1, 0.67), ot: P(x0, 0.84), aero: P(x1, 0.84),
});

export const PRESETS: Record<TouchPreset, Preset> = {
  // steering ◀ ▶ bottom-left, the round grid beside them, brake + gas bottom-right
  mono: {
    steer: 'buttons', autoThrottle: false,
    pos: { ...MONO_GRID(0.305, 0.375), steerL: P(0.08, 0.81), steerR: P(0.2, 0.81), brake: P(0.79, 0.8), throttle: P(0.925, 0.78), down: P(0.665, 0.84), up: P(0.665, 0.67), pause: P(0.03, 0.08) },
    size: { ...MONO_ROUND, brake: [19, 26], throttle: [21, 32] },
  },
  // exactly like the game: steer by tilting the phone, brake bottom-left, gas bottom-right
  monoTilt: {
    steer: 'tilt', autoThrottle: false,
    pos: { ...MONO_GRID(0.235, 0.305), brake: P(0.075, 0.79), throttle: P(0.925, 0.79), down: P(0.665, 0.84), up: P(0.665, 0.67), pause: P(0.03, 0.08) },
    size: { ...MONO_ROUND, brake: [23, 27], throttle: [23, 27] },
  },
  // ◀ ▶ bottom-left, brake + throttle bottom-right, paddles above the pedals
  classic: {
    steer: 'buttons', autoThrottle: false,
    pos: { ...SYSTEM, steerL: P(0.075, 0.8), steerR: P(0.215, 0.8), brake: P(0.8, 0.77), throttle: P(0.93, 0.72), down: P(0.8, 0.43), up: P(0.93, 0.36) },
  },
  // tilt the phone to steer: no steering buttons, the pedals stay
  tilt: {
    steer: 'tilt', autoThrottle: false,
    pos: { ...SYSTEM, ers: P(0.05, 0.42), look: P(0.13, 0.42), pit: P(0.21, 0.42), brake: P(0.08, 0.77), throttle: P(0.93, 0.72), down: P(0.21, 0.77), up: P(0.93, 0.36) },
  },
  // the car accelerates by itself: steering and brake under the right thumb
  oneHand: {
    steer: 'buttons', autoThrottle: true,
    pos: { ...SYSTEM, aero: P(0.62, 0.5), ot: P(0.62, 0.3), steerL: P(0.755, 0.8), steerR: P(0.89, 0.8), brake: P(0.955, 0.48, 0.9), down: P(0.83, 0.5), up: P(0.83, 0.33) },
  },
};

/** Effective position of a control: the editor's override, else the preset's (null = not shown in this layout). */
export function ctlPos(t: TouchSettings, id: CtlId): CtlPos | null {
  const o = t.layouts[t.preset]?.[id];
  const base = PRESETS[t.preset].pos[id] ?? null;
  // controls a layout leaves out can still be placed by the player
  return o ?? base;
}

/** size (u) of a control in a layout */
export function ctlSize(preset: TouchPreset, id: CtlId): [number, number] {
  return PRESETS[preset].size?.[id] ?? CTL_SIZE[id];
}
