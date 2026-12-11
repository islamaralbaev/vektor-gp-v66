/**
 * PHASE 9 — Wheels (parts 55–59) of Bolid 2026 v2. The tyres and rims are the wheel assemblies' own meshes
 * (tyre_XX, rim_XX under each spinPivot); this phase adopts them as parts 55 / 56 and adds what turns them:
 *
 *   55 Tyres            the procedural tyres (per compound)                                  — adopted
 *   56 Wheel rim        the model's rims with their aero covers                              — adopted
 *   57 Wheel hub        stub axle through the upright's bearings, flange for the disc bell, drive pegs into the rim;
 *                       at the rear the driveshaft's outer joint drives it
 *   58 Wheel nut        centre-lock nut with its safety clip on the rim's outer face
 *   59 Wheel bearings   a pair of angular-contact bearings in each upright: outer races fixed, inner races and the
 *                       ball cages turn (the cage at half wheel speed); seen through the hub carrier in X-ray
 *
 * Body space (+X = the car's left); per corner "outwards" is +X on the left, −X on the right. Garage only.
 */
import * as THREE from 'three';
import { imat } from './materials';
import { cylinderBetween, merge } from './shapes';
import type { BuiltPart } from './cockpit';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, name = '') => { const o = new THREE.Mesh(g, m); o.name = name; return o; };
const lod = (high: THREE.Object3D, low: THREE.Object3D, dist = 3) => { const l = new THREE.LOD(); l.addLevel(high, 0); l.addLevel(low, dist); return l; };
type Key = 'FL' | 'FR' | 'RL' | 'RR';

// bearing rows (x outwards from the wheel centre), inside the hub carrier; at the rear outboard of the driveshaft's joint
const BEARS = { front: [-0.163, -0.131], rear: [-0.145, -0.115] };
let BEAR = BEARS.front;

function hubGeo(side: number, rear: boolean, low: boolean) {
  const S = (x: number) => V(x * side, 0, 0);
  const r = low ? 10 : 20;
  const gs: THREE.BufferGeometry[] = [
    cylinderBetween(S(rear ? -0.16 : -0.178), S(0.15), 0.026, 0.024, r),             // stub axle (rear: from the CV joint)
    cylinderBetween(S(-0.03), S(-0.018), 0.058, 0.058, r),                             // flange (disc bell)
    cylinderBetween(S(0.135), S(0.165), 0.03, 0.03, low ? 6 : 12),                     // centre-lock thread
  ];
  if (!low) for (let k = 0; k < 6; k++) {                                              // drive pegs into the rim
    const a = (k / 6) * Math.PI * 2, y = Math.cos(a) * 0.044, z = Math.sin(a) * 0.044;
    gs.push(cylinderBetween(V(-0.018 * side, y, z), V(0.01 * side, y, z), 0.0055, 0.0055, 8));
  }
  return merge(gs);
}

function nutGeo(side: number, low: boolean) {
  // hex nut (6-sided cylinder) + a ring for the safety clip
  const n = new THREE.CylinderGeometry(0.038, 0.038, 0.026, 6).rotateZ(Math.PI / 2).translate(0.183 * side, 0, 0);
  const ring = new THREE.TorusGeometry(0.03, 0.0035, 6, low ? 12 : 20).rotateY(Math.PI / 2).translate(0.198 * side, 0, 0);
  return merge([n, ring]);
}

function races(side: number, low: boolean) {
  const outer: THREE.BufferGeometry[] = [], inner: THREE.BufferGeometry[] = [];
  for (const x of BEAR) {
    const S = (dx: number) => V((x + dx) * side, 0, 0);
    outer.push(new THREE.CylinderGeometry(0.056, 0.056, 0.018, low ? 14 : 28, 1, true).rotateZ(Math.PI / 2).translate(x * side, 0, 0));
    inner.push(cylinderBetween(S(-0.009), S(0.009), 0.034, 0.034, low ? 12 : 24, true));
  }
  return { outer: merge(outer), inner: merge(inner) };
}

function balls(side: number, low: boolean) {
  const gs: THREE.BufferGeometry[] = [];
  const n = low ? 8 : 12;
  for (const x of BEAR) for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    gs.push(new THREE.SphereGeometry(0.0085, low ? 4 : 6, low ? 3 : 4).translate(x * side, Math.cos(a) * 0.045, Math.sin(a) * 0.045));
  }
  return merge(gs);
}

export interface WheelPartsBuilt { parts: BuiltPart[]; update(): void; adoptLater(): { node: THREE.Object3D; id: number; v: THREE.Vector3 }[] }

export function buildWheelParts(byName: (n: string) => THREE.Object3D | null, anchorsPos: Partial<Record<Key, THREE.Vector3>>): WheelPartsBuilt {
  const parts: BuiltPart[] = [];
  interface Corner { key: Key; side: number; rest: THREE.Vector3; fixed: THREE.Group[]; spinning: THREE.Group[]; cage: THREE.Group; anchor: THREE.Object3D | null; steer: THREE.Object3D | null; spin: THREE.Object3D | null }
  const corners: Corner[] = [];
  const g57 = new THREE.Group(), g58 = new THREE.Group(), g59 = new THREE.Group();
  const frame = (parent: THREE.Group, rest: THREE.Vector3) => { const f = new THREE.Group(); f.position.copy(rest); parent.add(f); return f; };
  for (const [key, side] of [['FL', 1], ['FR', -1], ['RL', 1], ['RR', -1]] as const) {
    const rear = key[0] === 'R';
    BEAR = rear ? BEARS.rear : BEARS.front;
    const rest = (anchorsPos[key] ?? V(0.8 * side, 0.365, rear ? -1.713 : 2.01)).clone();
    // 57 hub (turns)
    const hubF = frame(g57, rest), hubS = new THREE.Group(); hubF.add(hubS);
    hubS.add(lod(mesh(hubGeo(side, rear, false), imat('titanium'), 'wheel_hub'), mesh(hubGeo(side, rear, true), imat('titanium'), 'wheel_hub_lod')));
    // 58 nut (turns)
    const nutF = frame(g58, rest), nutS = new THREE.Group(); nutF.add(nutS);
    nutS.add(mesh(nutGeo(side, false), imat(rear ? 'anodRed' : 'anodBlue'), 'wheel_nut'));
    // 59 bearings: outer races fixed in the upright, inner races turn, cages at half speed
    const brF = frame(g59, rest), brS = new THREE.Group(), cage = new THREE.Group();
    brF.add(brS, cage);
    const rh = races(side, false), rl = races(side, true);
    brF.add(lod(mesh(rh.outer, imat('steel'), 'bearing_outer_race'), mesh(rl.outer, imat('steel'), 'bearing_outer_race')));
    brS.add(lod(mesh(rh.inner, imat('steel'), 'bearing_inner_race'), mesh(rl.inner, imat('steel'), 'bearing_inner_race')));
    cage.add(lod(mesh(balls(side, false), imat('steel'), 'bearing_balls'), mesh(balls(side, true), imat('steel'), 'bearing_balls')));
    for (const g of [hubF, nutF, brF]) g.traverse((m) => { if ((m as THREE.Mesh).isMesh) m.userData.exterior = 'inside the wheel'; });
    corners.push({ key, side, rest, fixed: [hubF, nutF, brF], spinning: [hubS, nutS, brS], cage, anchor: null, steer: null, spin: null });
  }
  // 55 / 56: the wheel assemblies' own tyres and rims (adopted below); empty nodes keep them in the part list
  parts.push({ id: 55, node: new THREE.Group(), explode: V(0, 0, 0) }, { id: 56, node: new THREE.Group(), explode: V(0, 0, 0) });
  parts.push({ id: 57, node: g57, explode: V(0, 0.55, 0) });
  parts.push({ id: 58, node: g58, explode: V(0, 0.8, 0) });
  parts.push({ id: 59, node: g59, explode: V(0, 1.05, 0) });

  const update = () => {
    for (const c of corners) {
      if (!c.anchor) { c.anchor = byName('wheelAnchor_' + c.key); c.steer = byName('steerPivot_' + c.key); c.spin = byName('spinPivot_' + c.key); }
      const pos = c.anchor ? c.anchor.position : c.rest;
      const steer = c.key[0] === 'F' && c.steer ? c.steer.rotation.y : 0, a = c.spin ? c.spin.rotation.x : 0;
      for (const f of c.fixed) { f.position.copy(pos); f.rotation.y = steer; }
      for (const s of c.spinning) s.rotation.x = a;
      c.cage.rotation.x = a * 0.5;
    }
  };
  update();

  // tyres and rims belong to the wheel assemblies, which are built after the interior: adopt them on demand
  let adopted = false;
  const adoptLater = () => {
    if (adopted) return [];
    const out: { node: THREE.Object3D; id: number; v: THREE.Vector3 }[] = [];
    for (const c of corners) {
      const tyre = byName('tyre_' + c.key), rim = byName('rim_' + c.key);
      if (!tyre || !rim) return [];
      out.push({ node: tyre, id: 55, v: V(0.75 * c.side, 0, 0) }, { node: rim, id: 56, v: V(0.4 * c.side, 0, 0) });
      // the rim's outer cover disc (fixed to the upright, not spinning) goes with the rim — it stayed behind before
      const cover = byName('wheelCover_' + c.key);
      if (cover) out.push({ node: cover, id: 56, v: V(0.4 * c.side, 0, 0) });
    }
    adopted = true;
    return out;
  };
  return { parts, update, adoptLater };
}
