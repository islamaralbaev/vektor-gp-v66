/**
 * Per-car visual extras driven by the session: tyre blankets and stands in the garage, and the damage look
 * (bent / missing wing elements, mirrors, wheel covers, lost wheels). Works on every LOD of the v2 car.
 */
import * as THREE from 'three';
import type { CarInstance } from './carModel';
import type { CarDamage } from '../physics/damage';
import { CORNERS } from './wheels';
import { TYRE_SIZE, TYRES, type Compound } from '../data/tyres';
import { CAR_SCALE } from './carConfig';

interface Extras { blankets: THREE.Group; stands: THREE.Group; version: number; orig: Map<THREE.Object3D, { pos: THREE.Vector3; rot: THREE.Euler }> }
const extras = new WeakMap<CarInstance, Extras>();

function make(inst: CarInstance, team: string, compound: Compound): Extras {
  const blankets = new THREE.Group(); blankets.name = 'tyreBlankets';
  const cloth = new THREE.MeshStandardMaterial({ color: team, roughness: 0.95 });
  const band = new THREE.MeshStandardMaterial({ color: TYRES[compound].color, roughness: 0.8 });
  CORNERS.forEach((k) => {
    const axle = k[0] === 'F' ? 'front' : 'rear';
    const r = TYRE_SIZE.radius * 1.05, w = TYRE_SIZE[axle].width * 1.08;   // model units, over the tyre
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 24, 1, false), cloth); body.rotation.z = Math.PI / 2;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.01, r * 1.01, w * 0.18, 24, 1, true), band); ring.rotation.z = Math.PI / 2;
    body.userData.carPart = 'garage'; ring.userData.carPart = 'garage';
    g.add(body, ring);
    inst.anchors[k].add(g);
    g.userData.corner = k;
  });
  // stands: a jack under the nose and one under the gearbox (car units, y from the ground)
  const stands = new THREE.Group(); stands.name = 'garageStands';
  const steel = new THREE.MeshStandardMaterial({ color: '#c0282e', roughness: 0.5, metalness: 0.3 });
  for (const z of [2.9, -2.45]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1, 0.3), steel);
    m.position.set(0, 0, z);
    m.userData.carPart = 'garage';
    stands.add(m);
  }
  inst.root.add(stands);
  return { blankets, stands, version: -1, orig: new Map() };
}

/** Blankets on / off, the car raised `lift` m on its stands (the stands reach down to the floor). */
export function garageLook(inst: CarInstance, team: string, compound: Compound, blankets: boolean, lift: number) {
  let e = extras.get(inst);
  if (!e && !blankets && lift <= 0) return;
  if (!e) { e = make(inst, team, compound); extras.set(inst, e); }
  for (const k of CORNERS) for (const ch of inst.anchors[k].children) if (ch.userData.corner) ch.visible = blankets;
  e.stands.visible = lift > 0.005;
  const h = lift / CAR_SCALE;
  for (const m of e.stands.children) { m.scale.y = Math.max(0.01, h + 0.08); m.position.y = -h / 2 + 0.04; }
}

/** Damage look: wings lose elements progressively, mirrors / covers / wheels go when they are off. */
export function damageLook(inst: CarInstance, d: CarDamage | null) {
  let e = extras.get(inst);
  const version = d ? d.version : 0;
  if (e && e.version === version) return;
  if (!e) { e = { blankets: new THREE.Group(), stands: new THREE.Group(), version: -1, orig: new Map() }; extras.set(inst, e); }
  e.version = version;
  const byName = (n: string) => { let f: THREE.Object3D | null = null; inst.root.traverse((o) => { if (!f && o.name === n) f = o; }); return f as THREE.Object3D | null; };
  const show = (n: string, v: boolean) => { const o = byName(n); if (o) o.visible = v; };
  const D = d ?? { fwL: 0, fwR: 0, rw: 0, mirrorOff: [false, false], coverOff: [false, false, false, false], wheelOff: [false, false, false, false] } as unknown as CarDamage;
  // front wing: upper flap goes first, then the lower flap, then (both sides gone) the endplates and main plane
  show('fw_flap2_L', D.fwL < 0.45); show('fw_flap1_L', D.fwL < 0.75);
  show('fw_flap2_R', D.fwR < 0.45); show('fw_flap1_R', D.fwR < 0.75);
  show('fw_endplates', Math.max(D.fwL, D.fwR) < 0.9);
  show('fw_mainplane', Math.min(D.fwL, D.fwR) < 0.95);
  // rear wing: the flap, then the whole wing
  show('rw_flap', D.rw < 0.55); show('rear_wing_flap', D.rw < 0.55);
  show('rw_endplates', D.rw < 0.85); show('rw_mainplane', D.rw < 0.85);
  show('mirror_L', !D.mirrorOff[0]); show('mirror_R', !D.mirrorOff[1]);
  CORNERS.forEach((k, i) => {
    show('wheelCover_' + k, !D.coverOff[i] && !D.wheelOff[i]);
    inst.anchors[k].visible = !D.wheelOff[i];
  });
}
