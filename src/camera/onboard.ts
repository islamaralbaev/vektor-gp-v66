/**
 * Onboard camera positions computed from the loaded car (body space, model units), so they stay right
 * for any car design that names its nodes (driver_helmet, …):
 *  - cockpit: the helmet centre moved to the visor — the camera sits inside the helmet, whose layer the
 *    cockpit camera does not render (other cars, mirrors and other cameras still show the driver)
 *  - TV pod: above and behind the helmet, raised in 2 cm steps until no part of the helmet is in the
 *    picture and the pod is clear of the bodywork under it
 *  - nose: just ahead of the front axle, a little above the nose surface
 */
import * as THREE from 'three';
import { CAR_SCALE } from '../cars/carConfig';
import type { CarInstance } from '../cars/carModel';
import { COCKPIT, TCAM, NOSE } from './cameras';

const M = 1 / CAR_SCALE;   // metres → model units

export function cockpitEye(c: CarInstance, out: THREE.Vector3) {
  const hb = c.calib.helmetBox;
  const hc = hb.getCenter(new THREE.Vector3());
  return out.set(
    hc.x + COCKPIT.offset[0] * M,
    hc.y - COCKPIT.eyeDown * M + COCKPIT.offset[1] * M,
    hc.z + COCKPIT.visorForward * M + COCKPIT.offset[2] * M,
  );
}

/** Does any corner of the helmet box fall inside the view of a camera at `pos` (body space)? */
function helmetInView(c: CarInstance, pos: THREE.Vector3, aspect: number, fov: number) {
  const cam = new THREE.PerspectiveCamera(fov, aspect, 0.01, 50);
  cam.position.copy(pos);
  // look along +Z with the pod's pitch (same convention as the camera rig)
  cam.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI)
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), THREE.MathUtils.degToRad(TCAM.pitchDeg)));
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  const b = c.calib.helmetBox;
  const p = new THREE.Vector3();
  for (let i = 0; i < 8; i++) {
    p.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z);
    // project in model units scaled to metres (the frustum test only depends on directions)
    p.project(cam);
    if (p.z > -1 && p.z < 1 && Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1) return true;
  }
  return false;
}

const tcamCache = new WeakMap<CarInstance, Map<string, THREE.Vector3>>();
/** TV pod position for a screen aspect and FOV (cached per car). */
export function tcamPos(c: CarInstance, aspect: number, fov: number, out: THREE.Vector3) {
  const key = `${aspect.toFixed(2)}|${fov.toFixed(1)}|${TCAM.offset.join(',')}|${TCAM.pitchDeg}`;
  let per = tcamCache.get(c);
  if (!per) tcamCache.set(c, (per = new Map()));
  const hit = per.get(key);
  if (hit) return out.copy(hit);
  const hb = c.calib.helmetBox;
  const hc = hb.getCenter(new THREE.Vector3());
  const p = new THREE.Vector3(
    TCAM.offset[0] * M,
    hb.max.y + TCAM.aboveHelmet * M + TCAM.offset[1] * M,
    hc.z - TCAM.behindHelmet * M + TCAM.offset[2] * M,
  );
  const steps = Math.round(TCAM.maxRaise / TCAM.raiseStep);
  for (let k = 0; k < steps; k++) {
    const clear = p.y > c.calib.bodyTopAt(p.x, p.z) + TCAM.bodyClearance * M;
    if (clear && !helmetInView(c, p, aspect, fov)) break;
    p.y += TCAM.raiseStep * M;
  }
  per.set(key, p.clone());
  return out.copy(p);
}

const noseCache = new WeakMap<CarInstance, THREE.Vector3>();
export function nosePos(c: CarInstance, out: THREE.Vector3) {
  let p = noseCache.get(c);
  if (!p) {
    const z = c.anchors.FL.position.z + NOSE.aheadOfAxle * M;
    p = new THREE.Vector3(0, c.calib.bodyTopAt(0, z) + NOSE.aboveBody * M, z);
    noseCache.set(c, p);
  }
  return out.copy(p);
}

/** Forget cached positions (after the calibration panel changes an offset). */
export function resetOnboardCache(c: CarInstance) { tcamCache.delete(c); noseCache.delete(c); }
