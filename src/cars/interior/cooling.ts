/**
 * PHASE 5 — Cooling (parts 31–36) of Bolid 2026 v2, in car body space (+Z forward, +Y up, +X = the car's left).
 * Everything sits in the sidepods (inside from z ≈ 0.2 back to −0.45, widest at y 0.4 … 0.6) and connects to the
 * flanges left by the power unit (phase 4).
 *
 *   31 Radiators        a water radiator in each sidepod, leaning outwards; a small ERS radiator low in the left one
 *   32 Oil cooler       low in the right sidepod, next to the oil tank's cooler flanges
 *   33 Water pump       electric pump in the right coolant return, with its drive motor
 *   34 Cooling pipes    radiator ↔ engine (outlet / return per side), charge air ↔ cooler, oil ↔ cooler,
 *                       ERS loop from the control electronics through the monocoque's rear bulkhead
 *   35 Air intake       carbon ducts from each sidepod inlet down to the radiator faces
 *   36 Heat exchanger   charge-air cooler (intercooler) in the right sidepod, inboard of the radiator
 * Garage only (hidden under the sidepods in races).
 */
import * as THREE from 'three';
import { imat } from './materials';
import { cylinderBetween, merge, roundedBox, tube } from './shapes';
import { conformInside, nudgeInside, placeRigid, type Surface } from './fit';
import type { BuiltPart } from './cockpit';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, name = '') => { const o = new THREE.Mesh(g, m); o.name = name; return o; };
const I4 = new THREE.Matrix4();
const clamp = THREE.MathUtils.clamp;
const pod = (side: number) => (p: THREE.Vector3) => V(side * 0.52, 0.48, clamp(p.z, -0.35, 0.05));
const podLow = (side: number) => (p: THREE.Vector3) => V(side * 0.42, 0.3, clamp(p.z, -0.3, -0.05));

/**
 * A heat exchanger: finned core (x = thickness, y = height, z = length) with end tanks along its front and rear
 * edges and two ports on the inboard face (`side` = which sidepod; ports face the car's centre).
 */
function core(_side: number, t: number, h: number, l: number, tankMat: THREE.Material, name: string) {
  const g = new THREE.Group();
  const c = mesh(new THREE.BoxGeometry(t, h, l), imat('radiator'), name);
  g.add(c);
  for (const dz of [l / 2 + 0.012, -l / 2 - 0.012]) {
    g.add(mesh(roundedBox(t + 0.006, h + 0.01, 0.024, 0.006, 0.001).translate(0, 0, dz), tankMat, 'end_tank'));
  }
  return g;
}

export interface CoolingParts { parts: BuiltPart[] }

export function buildCooling(shell: Surface[], container: Surface[], ceAt: THREE.Vector3): CoolingParts {
  const parts: BuiltPart[] = [];
  const alu = imat('aluminium');
  const hose = (pts: THREE.Vector3[], r: number, mat: THREE.Material, name: string, centre: (p: THREE.Vector3) => THREE.Vector3, surf = shell) => {
    let len = 0; for (let k = 1; k < pts.length; k++) len += pts[k].distanceTo(pts[k - 1]);
    return mesh(conformInside(tube(pts, r, Math.max(10, Math.round(len * 60)), 8), I4, surf, 0.003, 14, centre), mat, name);
  };
  const place = (o: THREE.Object3D, side: number, centre: (p: THREE.Vector3) => THREE.Vector3, span = 0.06) => {
    const tmp = new THREE.Group(); tmp.add(o);
    const offs: THREE.Vector3[] = [];
    for (let dx = -span; dx <= span + 1e-4; dx += span / 3) for (let dy = -span; dy <= span + 1e-4; dy += span / 3) for (let dz = -span; dz <= span + 1e-4; dz += span / 3) offs.push(V(dx * side, dy, dz));
    if (placeRigid(o, shell, offs) === null) nudgeInside(o, shell, 0.005, 40, centre);
    tmp.remove(o);
    o.updateMatrix();
    return o;
  };
  const at = (o: THREE.Object3D, p: THREE.Vector3) => p.clone().applyMatrix4(o.matrix);

  // ---- 31 radiators: the water radiator in each sidepod (leaning out), the ERS radiator low on the left
  const rads: Record<number, THREE.Group> = {};
  const g31 = new THREE.Group();
  for (const side of [1, -1]) {
    const r = core(side, 0.04, 0.17, 0.32, alu, 'water_radiator');
    r.position.set(side * 0.66, 0.49, -0.15);
    r.rotation.z = -side * 0.22;
    place(r, side, pod(side));
    rads[side] = r;
    g31.add(r);
  }
  const ers = core(1, 0.035, 0.09, 0.2, alu, 'ers_radiator');
  ers.position.set(0.47, 0.23, -0.17);
  ers.rotation.y = 0.12;
  place(ers, 1, podLow(1), 0.04);
  g31.add(ers);
  parts.push({ id: 31, node: g31, explode: V(0, 0.55, 0) });

  // ---- 36 charge-air cooler (right sidepod, inboard of the radiator)
  const cac = core(-1, 0.045, 0.15, 0.27, imat('titanium'), 'charge_air_cooler');
  cac.position.set(-0.51, 0.48, -0.29);
  place(cac, -1, pod(-1), 0.04);
  parts.push({ id: 36, node: cac, explode: V(-0.5, 0.75, 0) });

  // ---- 32 oil cooler (low right, next to the oil tank's flanges)
  const oil = core(-1, 0.06, 0.09, 0.2, imat('anodBlue'), 'oil_cooler');
  oil.position.set(-0.47, 0.22, -0.19);
  place(oil, -1, podLow(-1), 0.04);
  parts.push({ id: 32, node: oil, explode: V(-0.8, 0.1, 0) });

  // ---- 33 water pump in the right coolant return (engine flange → block)
  const pump = new THREE.Group();
  {
    const at0 = V(-0.255, 0.285, -0.29);
    pump.add(mesh(cylinderBetween(at0.clone().add(V(0.035, 0, 0)), at0.clone().add(V(-0.035, 0, 0)), 0.03, 0.03, 18), imat('aluminium'), 'water_pump'));
    pump.add(mesh(new THREE.TorusGeometry(0.028, 0.008, 8, 18).rotateY(Math.PI / 2).translate(at0.x - 0.02, at0.y, at0.z), imat('anodBlue'), 'pump_volute'));
    const motor = mesh(cylinderBetween(at0.clone().add(V(0, -0.02, 0.0)), at0.clone().add(V(0, -0.075, 0.0)), 0.021, 0.021, 14), imat('anodGold'), 'pump_motor');
    pump.add(motor);
  }
  parts.push({ id: 33, node: pump, explode: V(-0.35, -0.05, 0.45) });

  // ---- 34 cooling pipes
  const g34 = new THREE.Group();
  const blue = imat('wireBlue'), black = imat('wireBlack');
  for (const side of [1, -1]) {
    const r = rads[side];
    // engine outlet flange (y 0.615, z −0.29) → radiator front tank, top
    // engine outlet flange (y 0.615, z −0.29) → radiator rear tank, top (behind the intake duct)
    const inTop = at(r, V(-side * 0.026, 0.06, -0.172));
    g34.add(hose([V(side * 0.455, 0.615, -0.29), V(side * 0.51, 0.6, -0.3), inTop.clone().add(V(-side * 0.02, 0, -0.005)), inTop], 0.014, blue, 'coolant_hose', pod(side)));
    // radiator front tank, bottom → under the duct and the electronics boxes → engine return flange (y 0.28, z −0.3)
    const outBot = at(r, V(-side * 0.026, -0.06, 0.172));
    g34.add(hose([outBot, outBot.clone().add(V(-side * 0.03, -0.03, 0)), V(side * 0.5, 0.34, -0.1), V(side * 0.44, 0.3, -0.3), V(side * 0.362, 0.28, -0.3)], 0.014, blue, 'coolant_hose', (p) => V(side * 0.45, 0.4, clamp(p.z, -0.33, -0.1))));
  }
  // charge air: compressor-side flange → cooler rear; cooler front → return flange
  g34.add(hose([V(-0.43, 0.63, -0.42), V(-0.45, 0.6, -0.42), at(cac, V(0.03, 0.04, -0.15)), at(cac, V(0.024, 0.04, -0.135))], 0.024, alu, 'charge_air_hose', pod(-1)));
  g34.add(hose([at(cac, V(0.024, 0.04, 0.135)), at(cac, V(0.03, 0.05, 0.15)), V(-0.45, 0.6, -0.2), V(-0.43, 0.6, -0.2)], 0.024, alu, 'charge_air_hose', pod(-1)));
  // oil: tank flanges (x −0.365) → oil cooler inboard face
  for (const [y, z, dz] of [[0.24, -0.203, 0.06], [0.195, -0.227, -0.06]] as const) {
    // short straight lines through the sidepod's inner wall
    const m = mesh(cylinderBetween(V(-0.365, y, z), at(oil, V(0.03, (y - 0.22) * 0.6, dz * 0.4)), 0.0085, 0.0085, 10), black, 'oil_hose');
    m.userData.passThrough = 'the oil lines pass through the sidepod inner wall to the cooler';
    g34.add(m);
  }
  // ERS loop: control electronics → through the rear bulkhead → ERS radiator, and back
  for (const [dy, k] of [[0.012, 1], [-0.012, -1]] as const) {
    const a = ceAt.clone().add(V(0.14, dy, k * 0.04));
    const wallIn = V(0.25, 0.26 + dy, -0.125), wallOut = V(0.25, 0.26 + dy, -0.19);
    g34.add(hose([a, V(0.22, 0.26 + dy, k * 0.03 - 0.04), wallIn], 0.0065, blue, 'ers_coolant_line', (p) => V(0, 0.42, clamp(p.z, -0.1, 0.06)), container));
    const sleeve = mesh(cylinderBetween(wallIn, wallOut, 0.01, 0.01, 10), imat('rubber'), 'bulkhead_fitting');
    sleeve.userData.passThrough = 'the ERS coolant lines pass through self-sealing couplings in the monocoque rear bulkhead';
    g34.add(sleeve);
    const sIn = V(0.365, 0.255 + dy, -0.19), sOut = V(0.43, 0.255 + dy, -0.19);
    g34.add(hose([wallOut, V(0.31, 0.255 + dy, -0.2), sIn], 0.0065, blue, 'ers_coolant_line', (p) => V(0.2, 0.3, clamp(p.z, -0.25, -0.17))));
    const s2 = mesh(cylinderBetween(sIn, sOut, 0.01, 0.01, 10), imat('rubber'), 'wall_grommet');
    s2.userData.passThrough = 'the ERS coolant lines pass through the sidepod inner wall';
    g34.add(s2);
    g34.add(hose([sOut, at(ers, V(-0.03, dy * 2, k * 0.06)), at(ers, V(-0.019, dy * 2, k * 0.06))], 0.0065, blue, 'ers_coolant_line', podLow(1)));
  }
  parts.push({ id: 34, node: g34, explode: V(0, 1.05, -0.1) });

  // ---- 35 air intakes: from each sidepod's inlet mouth back and down to the radiator face
  const g35 = new THREE.Group();
  for (const side of [1, -1]) {
    const r = rads[side];
    const front = at(r, V(0, 0, 0.19));
    const rect = (cx: number, cy: number, z: number, w: number, h: number) => {
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        const sq = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 0.45);   // squircle
        pts.push(V(side * (cx + (sq(c) * w) / 2), cy + (sq(s) * h) / 2, z));
      }
      return pts;
    };
    const secs = [
      rect(0.5, 0.645, 0.42, 0.24, 0.07),
      rect(0.54, 0.62, 0.32, 0.22, 0.09),
      rect(0.6, 0.57, 0.18, 0.12, 0.15),
      rect(Math.abs(front.x) - 0.01, front.y, front.z + 0.005, 0.06, 0.17),
    ];
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    secs.forEach((sec, i) => sec.forEach((p, j) => { pos.push(p.x, p.y, p.z); uv.push(j / 16, i / 3); }));
    for (let i = 0; i < secs.length - 1; i++) for (let j = 0; j < 16; j++) {
      const a = i * 16 + j, b = i * 16 + ((j + 1) % 16), c = a + 16, d = b + 16;
      idx.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    // subdivide along the duct for the fitting (a smooth loft through more sections)
    const fine = merge([geo]);
    g35.add(mesh(conformInside(fine, I4, shell, 0.004, 20, pod(side)), imat('carbonDS'), 'sidepod_duct'));
  }
  parts.push({ id: 35, node: g35, explode: V(0, 0.3, 0.6) });
  return { parts };
}
