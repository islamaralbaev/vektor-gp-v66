/**
 * The player's car instance as seen by the cameras: onboard cameras ride on its body (so they pitch,
 * roll and shake with the chassis); the cockpit view hides its driver and drives the wheel display.
 */
import type * as THREE from 'three';
import type { CarInstance } from '../cars/carModel';

export const playerRig: { parts: CarInstance | null } = { parts: null };

export function setPlayerParts(p: CarInstance | null) { playerRig.parts = p; }

/** v61: the instance shown for every car (watching: the onboard cameras work on any driver) */
export const carViews = new Map<number, CarInstance>();

/** Places a car's root exactly as the race view does (render pose, kerb bump, pitch with the track grade). */
export function placeCarRoot(root: THREE.Object3D, r: { x: number; y: number; z: number; yaw: number }, c: { bump: number; trackIdx: number }, track: { tx: ArrayLike<number>; tz: ArrayLike<number>; grade: ArrayLike<number> }) {
  const gi = c.trackIdx, rel = r.yaw - Math.atan2(track.tx[gi], track.tz[gi]);
  root.position.set(r.x, r.y + c.bump * 0.6, r.z);
  root.rotation.y = r.yaw;
  root.rotation.x = -Math.atan(track.grade[gi] * Math.cos(rel));
}
