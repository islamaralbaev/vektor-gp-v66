/**
 * PHASE 10 — Aerodynamics (parts 60–65) of Bolid 2026 v2, in car body space (+Z forward, +Y up, +X = the car's left).
 *
 *   60 Floor                  the model's floor
 *   61 Underfloor             the model's tunnel-inlet fences / floor-edge vanes ahead of the sidepods (ground effect)
 *   62 Plank                  the model's plank (chassis_9) + titanium skid blocks
 *   63 Active aero actuators  the model's front-wing actuators / hydraulic lines and rear-wing actuator, crank and link,
 *                             + an electro-hydraulic power unit for each: front in the monocoque's front bay with lines
 *                             down through the nose floor, rear inside the crash structure with its line up the pylon
 *   64 Front wing flaps       the model's four front flaps (they move with active aero)
 *   65 Rear wing flaps        the model's rear flap and its pivot (it opens with active aero)
 * New pieces are garage only; the model's own pieces keep doing what they do in races.
 */
import * as THREE from 'three';
import { imat } from './materials';
import { cylinderBetween, roundedBox, tube } from './shapes';
import { castDist, surfaces, type Surface } from './fit';
import type { BuiltPart } from './cockpit';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, name = '') => { const o = new THREE.Mesh(g, m); o.name = name; return o; };

export interface AeroParts { parts: BuiltPart[]; adopt: { node: THREE.Object3D; id: number; v: THREE.Vector3; force?: boolean }[] }

export function buildAero(body: THREE.Object3D, byName: (n: string) => THREE.Object3D | null, shell: Surface[]): AeroParts {
  const parts: BuiltPart[] = [];
  const adopt: AeroParts['adopt'] = [];
  const ti = imat('titanium'), steel = imat('steel');
  const plankS = surfaces(body, [byName('chassis_9')]);
  const ext = (o: THREE.Object3D, why: string) => { o.traverse((m) => { if ((m as THREE.Mesh).isMesh) m.userData.exterior = why; }); return o; };

  // ---- 60 floor: the model's floor
  {
    parts.push({ id: 60, node: new THREE.Group(), explode: V(0, -0.02, 0) });
    const f = byName('floor');
    if (f) adopt.push({ node: f, id: 60, v: V(0, -0.02, 0) });
  }

  // ---- 61 underfloor: the model's tunnel-inlet fences / floor-edge vanes ahead of the sidepods (they shape the
  // ground-effect flow under the floor)
  {
    parts.push({ id: 61, node: new THREE.Group(), explode: V(0, -0.02, 0.35) });
    for (const n of ['chassis_8', 'chassis_22', 'chassis_23']) { const o = byName(n); if (o) adopt.push({ node: o, id: 61, v: V(0, -0.02, 0.35) }); }
  }

  // ---- 62 plank: titanium skid blocks under the model's plank
  {
    const g = new THREE.Group();
    for (const z of [1.1, 0.35, -0.4, -1.0]) {
      const yb = -0.3 + castDist(plankS, V(0, -0.3, z), V(0, 1, 0), 1);
      if (!Number.isFinite(yb)) continue;
      const b = mesh(roundedBox(0.08, 0.004, 0.11, 0.0015, 0), ti, 'skid_block');
      b.position.set(0, yb - 0.0035, z);
      g.add(ext(b, 'skid block under the plank'));
    }
    parts.push({ id: 62, node: g, explode: V(0, -0.02, -0.35) });
    const p = byName('chassis_9');
    if (p) adopt.push({ node: p, id: 62, v: V(0, -0.02, -0.35) });
  }

  // ---- 63 active aero actuators: the model's actuators + an electro-hydraulic unit each
  {
    const g = new THREE.Group();
    // front unit in the monocoque's front bay; lines down through the floor and the nose underside to the model's lines
    const fu = new THREE.Group();
    fu.add(mesh(roundedBox(0.05, 0.034, 0.05, 0.006, 0.001), imat('aluminium'), 'aero_hydraulic_unit'));
    fu.add(mesh(cylinderBetween(V(0, 0.017, 0), V(0, 0.04, 0), 0.012, 0.012, 12), imat('anodGold'), 'aero_pump_motor'));
    fu.position.set(0, 0.425, 2.06);
    g.add(fu);
    for (const [x, end] of [[0.03, V(0.04, 0.255, 2.345)], [-0.02, V(-0.02, 0.285, 2.385)]] as const) {
      const a = V(x, 0.41, 2.075), b = V(x, 0.3, 2.075);
      const thru = mesh(cylinderBetween(a, b, 0.0045, 0.0045, 8), imat('wireBlack'), 'aero_hydraulic_line');
      thru.userData.passThrough = 'the aero hydraulic lines pass down through the monocoque floor and the nose underside';
      g.add(thru);
      g.add(ext(mesh(tube([b, V(x, 0.29, 2.15), V(x * 1.1, 0.275, 2.28), end], 0.0042, 20, 6), imat('wireBlack'), 'aero_hydraulic_line'), 'under the nose to the front-wing actuators'));
    }
    // rear unit inside the crash structure; its line runs up inside the wing pylon to the actuator
    const ru = mesh(roundedBox(0.045, 0.04, 0.07, 0.006, 0.001), imat('aluminium'), 'aero_hydraulic_unit');
    ru.position.set(0, 0.43, -2.0);
    ru.userData.embedded = 'crash structure';
    g.add(ru);
    const up = mesh(tube([V(0.008, 0.45, -2.03), V(0.012, 0.6, -2.12), V(0.015, 0.78, -2.22), V(0.017, 0.86, -2.27)], 0.004, 24, 6), imat('wireBlack'), 'aero_hydraulic_line');
    up.userData.passThrough = 'the rear-wing hydraulic line runs up inside the wing pylon';
    g.add(up);
    parts.push({ id: 63, node: g, explode: V(0, 0.4, 0.3) });
    for (const n of ['fw_actuators', 'rw_actuator', 'rw_actuator_mount', 'rw_link_rod', 'rw_crank', 'rw_link_pin']) {
      const o = byName(n);
      if (o) adopt.push({ node: o, id: 63, v: V(0, 0.4, 0.3), force: true });
    }
  }

  // ---- 64 / 65 wing flaps (they belong to the wings: they move with them and a little further out)
  for (const n of ['fw_flap1_L', 'fw_flap2_L', 'fw_flap1_R', 'fw_flap2_R']) { const o = byName(n); if (o) adopt.push({ node: o, id: 64, v: V(0, 0.22, 0), force: true }); }
  parts.push({ id: 64, node: new THREE.Group(), explode: V(0, 0, 0) });
  { const o = byName('rw_flap_pivot'); if (o) adopt.push({ node: o, id: 65, v: V(0, 0.22, 0), force: true }); }
  parts.push({ id: 65, node: new THREE.Group(), explode: V(0, 0, 0) });
  void steel; void shell;
  return { parts, adopt };
}
