/**
 * PHASE 4 — Power unit (parts 22–30) of Bolid 2026 v2, in car body space (+Z forward, +Y up, +X = the car's left).
 * The engine is a stressed member bolted to the monocoque's rear bulkhead (z −0.16); the gearbox (phase 6) follows
 * behind z −0.8.
 *
 *   22 ICE                 1.6 L 90° V6: crankcase + sump, two banks with heads, cam covers and coil packs, intake
 *                          plenum in the V, four mounting studs into the bulkhead, engine harness to the phase-3 loom
 *   23 Turbocharger        split layout: compressor ahead of the engine under the airbox duct, turbine behind it, joined
 *                          by a shaft through the V; compressor outlet / plenum inlet pipes to the charge-air cooler
 *                          flanges in the right sidepod (phase 5)
 *   24 MGU-K               motor-generator on the left of the crankcase, geared to the crank; orange HV cables
 *   25 Energy store        flat battery pack on the floor of the fuel bay, under the fuel cell
 *   26 Control electronics inverter box on top of the battery, HV cables through the rear bulkhead to the MGU-K
 *   27 Exhaust system      three inconel primaries per bank → collectors → turbine; wastegate pipes; downpipe to the
 *                          tailpipe flange (the outlet itself is part 48, phase 7)
 *   28 Fuel system         aramid fuel cell fitted inside the monocoque's fuel bay, feed line through the bulkhead,
 *                          high-pressure pump, fuel rails and injectors
 *   29 Oil system          dry-sump tank between the bulkhead and the engine, feed / scavenge lines, cooler stubs
 *   30 Cooling system      coolant outlets and returns from each bank to the radiator flanges (phase 5), header tank
 *
 * Spinning: the compressor wheel and the MGU-K rotor turn (seen through their housings in X-ray). Garage only.
 */
import * as THREE from 'three';
import { imat } from './materials';
import { cylinderBetween, merge, roundedBox, tube } from './shapes';
import { castDist, conformInside, nudgeInside, type Surface } from './fit';
import { fitShell, type BuiltPart, type TubSeg } from './cockpit';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, name = '') => { const o = new THREE.Mesh(g, m); o.name = name; return o; };
const lod = (high: THREE.Object3D, low: THREE.Object3D, dist = 3) => { const l = new THREE.LOD(); l.addLevel(high, 0); l.addLevel(low, dist); return l; };
const I4 = new THREE.Matrix4();
const clamp = THREE.MathUtils.clamp;

// engine layout
const C = V(0, 0.22, 0);             // crank axis (x, y); z along the engine
const ZF = -0.27, ZR = -0.78;        // engine front / rear faces
const CYL = [-0.36, -0.52, -0.68];   // cylinder stations per bank
const bankU = (side: number) => V(0.7071 * side, 0.7071, 0);   // up the bank
const bankN = (side: number) => V(0.7071 * side, -0.7071, 0);  // across the bank, outwards / down
const onBank = (side: number, u: number, n: number, z: number) => C.clone().addScaledVector(bankU(side), u).addScaledVector(bankN(side), n).setZ(z);

const bay = (p: THREE.Vector3) => V(0, 0.42, clamp(p.z, -0.75, -0.3));
const fuelBay = (p: THREE.Vector3) => V(0, 0.42, clamp(p.z, -0.1, 0.06));

/** A box laid along a bank (local y up the bank, x across it). */
function bankBox(side: number, w: number, h: number, z0: number, z1: number, u: number, low: boolean, r = 0.01) {
  const g = low ? new THREE.BoxGeometry(w, h, z0 - z1) : roundedBox(w, h, z0 - z1, r, 0.002);
  g.rotateZ(-side * Math.PI / 4);
  const c = onBank(side, u, 0, (z0 + z1) / 2);
  g.translate(c.x, c.y, c.z);
  return g;
}

function buildEngine(low: boolean) {
  const g = new THREE.Group();
  const alu = imat('aluminium'), cast = imat('titanium');
  // crankcase + sump
  g.add(mesh((low ? new THREE.BoxGeometry(0.26, 0.15, ZF - ZR) : roundedBox(0.26, 0.15, ZF - ZR, 0.025, 0.003)).translate(0, 0.175, (ZF + ZR) / 2), cast, 'crankcase'));
  for (const side of [1, -1]) {
    g.add(mesh(bankBox(side, 0.15, 0.24, ZF, ZR + 0.02, 0.17, low), alu, 'cylinder_block'));
    g.add(mesh(bankBox(side, 0.17, 0.07, ZF - 0.005, ZR + 0.03, 0.31, low), cast, 'cylinder_head'));
    g.add(mesh(bankBox(side, 0.13, 0.03, ZF - 0.02, ZR + 0.05, 0.36, low, 0.008), imat('carbonMatte'), 'cam_cover'));
    if (!low) for (const z of CYL) {
      const a = onBank(side, 0.375, 0, z), b = onBank(side, 0.41, 0, z);
      g.add(mesh(cylinderBetween(a, b, 0.016, 0.014, 12), imat('anodRed'), 'coil_pack'));
    }
  }
  // intake plenum in the V with a throttle body at its front
  g.add(mesh((low ? new THREE.BoxGeometry(0.15, 0.09, 0.44) : roundedBox(0.15, 0.09, 0.44, 0.03, 0.003)).translate(0, 0.515, -0.53), imat('carbon'), 'intake_plenum'));
  g.add(mesh(cylinderBetween(V(0, 0.52, -0.31), V(0, 0.525, -0.285), 0.032, 0.032, low ? 10 : 18), alu, 'throttle_body'));
  // rear flange for the bellhousing (phase 6)
  g.add(mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.02, low ? 12 : 24).rotateX(Math.PI / 2).translate(0, 0.22, ZR - 0.01), cast, 'bellhousing_flange'));
  return g;
}

/** Compressor / turbine wheel: hub + radial blades (spins about Z). */
function wheel(r: number, blades: number, mat: THREE.Material, name: string) {
  const gs: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(r * 0.25, r * 0.45, 0.03, 12).rotateX(Math.PI / 2)];
  for (let k = 0; k < blades; k++) gs.push(new THREE.BoxGeometry(0.002, r * 0.75, 0.026).translate(0, r * 0.55, 0).rotateY(0.35).rotateZ((k / blades) * Math.PI * 2));
  return mesh(merge(gs), mat, name);
}

export interface PowerParts { parts: BuiltPart[]; update(): void; /** control electronics box (fuel bay) */ ceAt: THREE.Vector3 }

export function buildPower(shell: Surface[], container: Surface[], tub: Surface[]): PowerParts {
  const parts: BuiltPart[] = [];
  const spinners: { o: THREE.Object3D; rate: number }[] = [];
  const steel = imat('steel'), alu = imat('aluminium'), inc = imat('inconel');
  const pipe = (pts: THREE.Vector3[], r: number, mat: THREE.Material, name: string, surf = container, centre = bay, radial = 8) => {
    let len = 0; for (let k = 1; k < pts.length; k++) len += pts[k].distanceTo(pts[k - 1]);
    return mesh(conformInside(tube(pts, r, Math.max(10, Math.round(len * 60)), radial), I4, surf, 0.003, 14, centre), mat, name);
  };
  const through = (a: THREE.Vector3, b: THREE.Vector3, r: number, why: string, mat = imat('rubber'), name = 'bulkhead_fitting') => {
    const m = mesh(cylinderBetween(a, b, r, r, 10), mat, name);
    m.userData.passThrough = why;
    return m;
  };

  // ---- 22 ICE
  {
    const g = new THREE.Group();
    g.add(lod(buildEngine(false), buildEngine(true)));
    // mounting studs into the monocoque's rear bulkhead
    for (const [x, y] of [[0.16, 0.16], [-0.16, 0.16], [0.16, 0.48], [-0.16, 0.48]]) {
      const s = mesh(cylinderBetween(V(x, y, ZF + 0.01), V(x, y, -0.148), 0.008, 0.008, 8), steel, 'engine_stud');
      s.userData.embedded = 'tub';
      g.add(s);
    }
    // engine harness: the phase-3 power-unit connector → along the left bank's coil packs
    g.add(pipe([V(0.3, 0.3, -0.262), V(0.31, 0.4, -0.3), onBank(1, 0.44, -0.04, -0.33), onBank(1, 0.44, -0.04, -0.68)], 0.006, imat('wireBlack'), 'engine_harness'));
    parts.push({ id: 22, node: g, explode: V(0, 0.9, -0.2) });
  }

  // ---- 23 turbocharger (split): compressor at the front, turbine at the back, shaft through the V
  const compAt = V(0, 0.68, -0.225), turbAt = V(0, 0.62, -0.87);
  {
    const g = new THREE.Group();
    const vol = mesh(new THREE.TorusGeometry(0.058, 0.022, 10, 24).translate(compAt.x, compAt.y, compAt.z), alu, 'compressor_housing');
    const back = mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.018, 24).rotateX(Math.PI / 2).translate(compAt.x, compAt.y, compAt.z - 0.02), alu, 'compressor_housing');
    vol.userData.xray = true; back.userData.xray = true;
    g.add(vol, back);
    const cw = wheel(0.05, 10, imat('titanium'), 'compressor_wheel');
    cw.position.copy(compAt).add(V(0, 0, 0.004));
    g.add(cw);
    spinners.push({ o: cw, rate: 9 });
    // inlet: the airbox duct from the roll-hoop intake down to the compressor eye
    g.add(pipe([V(0, 0.83, -0.088), V(0, 0.815, -0.13), V(0, 0.78, -0.17), compAt.clone().add(V(0, 0.06, 0.02))], 0.046, imat('carbon'), 'airbox_duct', shell, (p) => V(0, 0.7, clamp(p.z, -0.25, -0.12)), 16));
    // shaft through the V to the turbine
    g.add(mesh(cylinderBetween(compAt.clone().add(V(0, 0, -0.03)), turbAt.clone().add(V(0, 0, 0.05)), 0.016, 0.016, 10), steel, 'turbo_shaft'));
    // turbine housing (heat-wrapped) and its wheel
    const tv = mesh(new THREE.TorusGeometry(0.055, 0.026, 10, 24).translate(turbAt.x, turbAt.y, turbAt.z), imat('goldFoil'), 'turbine_housing');
    tv.userData.xray = true;
    g.add(tv);
    const tw = wheel(0.045, 11, imat('inconel'), 'turbine_wheel');
    tw.position.copy(turbAt);
    g.add(tw);
    spinners.push({ o: tw, rate: 9 });
    // compressor outlet → right charge-air-cooler flange; cooler return → plenum (phase 5 adds the cooler)
    g.add(pipe([compAt.clone().add(V(-0.075, -0.01, 0)), V(-0.2, 0.655, -0.27), V(-0.34, 0.64, -0.36), V(-0.415, 0.63, -0.42)], 0.026, alu, 'charge_air_pipe'));
    // cooled charge back from the right sidepod, round the front of the engine under the compressor to the throttle
    g.add(pipe([V(-0.415, 0.6, -0.2), V(-0.3, 0.592, -0.205), V(-0.12, 0.56, -0.21), V(-0.04, 0.54, -0.255), V(0, 0.527, -0.29)], 0.026, alu, 'charge_air_pipe'));
    g.add(mesh(cylinderBetween(V(-0.415, 0.63, -0.42), V(-0.43, 0.63, -0.42), 0.034, 0.034, 14), imat('anodBlue'), 'cac_flange'));
    g.add(mesh(cylinderBetween(V(-0.4, 0.6, -0.2), V(-0.43, 0.6, -0.2), 0.034, 0.034, 14), imat('anodBlue'), 'cac_flange'));
    parts.push({ id: 23, node: g, explode: V(0, 1.35, 0) });
  }

  // ---- 24 MGU-K on the left of the crankcase
  {
    const g = new THREE.Group();
    const at = V(0.2, 0.18, -0.38);
    const housing = mesh(cylinderBetween(at.clone().setZ(-0.3), at.clone().setZ(-0.46), 0.064, 0.064, 22), imat('anodGold'), 'mgu_k_housing');
    housing.userData.xray = true;
    g.add(housing);
    const rotor = new THREE.Group();
    rotor.add(mesh(cylinderBetween(V(0, 0, 0.07), V(0, 0, -0.07), 0.045, 0.045, 16), imat('copper'), 'mgu_k_rotor'));
    rotor.add(mesh(new THREE.BoxGeometry(0.012, 0.1, 0.13), steel, 'rotor_bar'));
    rotor.position.copy(at);
    g.add(rotor);
    spinners.push({ o: rotor, rate: 6 });
    // gear drive to the crank (a cover between motor and crankcase)
    g.add(mesh(roundedBox(0.09, 0.07, 0.04, 0.012, 0.002).translate(0.15, 0.18, -0.29), alu, 'drive_cover'));
    parts.push({ id: 24, node: g, explode: V(0.75, 0.2, 0) });
  }

  // ---- 25 energy store + 26 control electronics: on the floor of the fuel bay
  const floorAt = (z: number) => 0.4 - castDist(tub, V(0, 0.4, z), V(0, -1, 0), 1);
  const yFloor = Math.max(floorAt(-0.1), floorAt(0), floorAt(0.07));
  const es = new THREE.Group();
  es.add(mesh(roundedBox(0.36, 0.07, 0.2, 0.012, 0.002), imat('carbonMatte'), 'battery_pack'));
  for (let k = 0; k < 6; k++) { const c = mesh(new THREE.BoxGeometry(0.05, 0.004, 0.17), imat('orangeHV'), 'cell_module'); c.position.set(-0.15 + k * 0.06, 0.037, 0); es.add(c); }
  es.position.set(0, yFloor + 0.042, -0.02);
  { const t = new THREE.Group(); t.add(es); nudgeInside(es, container, 0.004, 30, fuelBay); t.remove(es); }
  const ce = new THREE.Group();
  ce.add(mesh(roundedBox(0.28, 0.045, 0.17, 0.01, 0.002), imat('aluminium'), 'control_electronics'));
  for (const x of [-0.08, 0, 0.08]) { const c = mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.02, 12).rotateX(Math.PI / 2), imat('orangeHV'), 'hv_connector'); c.position.set(x, 0, -0.095); ce.add(c); }
  ce.position.copy(es.position).add(V(0, 0.065, 0));
  { const t = new THREE.Group(); t.add(ce); nudgeInside(ce, container, 0.004, 30, fuelBay); t.remove(ce); }
  const ceTop = ce.position.y + 0.025;
  parts.push({ id: 25, node: es, explode: V(0, -0.05, 0.75) });
  {
    const g = new THREE.Group();
    g.add(ce);
    // HV cables: CE → through the rear bulkhead → MGU-K
    for (const dx of [-0.012, 0.012]) {
      const a = ce.position.clone().add(V(0.08 + dx, 0, -0.1)), wall = V(0.155 + dx, ce.position.y, -0.13), out = V(0.155 + dx, ce.position.y, -0.18);
      g.add(pipe([a, a.clone().add(V(0, 0, -0.012)), wall], 0.0065, imat('orangeHV'), 'hv_cable', container, fuelBay));
      g.add(through(wall, out, 0.011, 'the HV cables pass through a sealed connector in the monocoque rear bulkhead'));
      g.add(pipe([out, V(0.17 + dx, 0.2, -0.24), V(0.2 + dx, 0.19, -0.295)], 0.0065, imat('orangeHV'), 'hv_cable', shell, bay));
    }
    parts.push({ id: 26, node: g, explode: V(0, 0.25, 0.75) });
  }

  // ---- 28 fuel system: fuel cell in the bay above the electronics, feed through the bulkhead, pump, rails, injectors
  {
    const g = new THREE.Group();
    const cell: TubSeg = { z0: -0.13, z1: 0.085, yc: 0.45, xMax: 0.18, yMax: 0.68, frac: 0.3, rearPlate: true, frontPlate: true, wall: 0.006, inset: 0.004, yMinAt: () => ceTop + 0.012 };
    g.add(lod(mesh(fitShell(tub, [cell], false).geometry, imat('kevlar'), 'fuel_cell'), mesh(fitShell(tub, [cell], true).geometry, imat('kevlar'), 'fuel_cell_lod')));
    const pumpAt = V(0, 0.445, -0.242);
    const pump = mesh(cylinderBetween(pumpAt.clone().setZ(-0.235), pumpAt.clone().setZ(-0.268), 0.024, 0.024, 14), alu, 'hp_fuel_pump');
    g.add(pump);
    g.add(through(V(0.05, 0.46, -0.128), V(0.05, 0.46, -0.178), 0.009, 'the fuel line passes through a self-sealing coupling in the rear bulkhead'));
    g.add(pipe([V(0.05, 0.46, -0.178), V(0.035, 0.455, -0.2), pumpAt.clone().setZ(-0.232)], 0.0055, steel, 'fuel_line', shell, bay));
    for (const side of [1, -1]) {
      const r0 = onBank(side, 0.33, -0.07, -0.29), r1 = onBank(side, 0.33, -0.07, -0.74);
      g.add(mesh(cylinderBetween(r0, r1, 0.0075, 0.0075, 8), steel, 'fuel_rail'));
      for (const z of CYL) g.add(mesh(cylinderBetween(onBank(side, 0.335, -0.07, z), onBank(side, 0.3, -0.07, z), 0.006, 0.006, 8), imat('anodBlue'), 'injector'));
      g.add(pipe([pumpAt.clone().add(V(side * 0.018, 0.012, -0.012)), V(side * 0.09, 0.47, -0.262), V(side * 0.15, 0.49, -0.275), r0], 0.004, steel, 'fuel_line'));
    }
    parts.push({ id: 28, node: g, explode: V(0, 0.95, 0.55) });
  }

  // ---- 29 oil system: dry-sump tank between the bulkhead and the engine
  {
    const g = new THREE.Group();
    const tank = mesh(roundedBox(0.24, 0.3, 0.08, 0.03, 0.003), imat('aluminium'), 'oil_tank');
    tank.position.set(0, 0.26, -0.215);
    g.add(tank);
    { const t = new THREE.Group(); t.add(tank); nudgeInside(tank, shell, 0.004, 30, bay); t.remove(tank); g.add(tank); }
    const cap = mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.02, 14), imat('anodRed'), 'oil_filler');
    cap.position.copy(tank.position).add(V(0.06, 0.16, 0));
    g.add(cap);
    // feed (tank → sump front), scavenge (sump rear → tank), breather
    g.add(pipe([tank.position.clone().add(V(0.05, -0.13, -0.04)), V(0.05, 0.12, -0.262), V(0.05, 0.12, -0.272)], 0.008, imat('wireBlack'), 'oil_feed'));
    g.add(pipe([V(-0.135, 0.13, -0.72), V(-0.15, 0.13, -0.5), V(-0.15, 0.14, -0.3), tank.position.clone().add(V(-0.09, 0.08, -0.042))], 0.008, imat('wireBlack'), 'oil_scavenge'));
    g.add(pipe([V(-0.135, 0.16, -0.62), V(-0.152, 0.16, -0.45), V(-0.152, 0.17, -0.31), tank.position.clone().add(V(-0.06, 0.1, -0.042))], 0.007, imat('wireBlack'), 'oil_scavenge'));
    g.add(pipe([tank.position.clone().add(V(-0.07, 0.15, 0.02)), V(-0.08, 0.435, -0.19), V(-0.09, 0.452, -0.19)], 0.005, imat('wireBlue'), 'oil_breather'));
    const can = mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.035, 12), imat('aluminium'), 'catch_can');
    can.position.set(-0.09, 0.47, -0.19);
    g.add(can);
    // to / from the oil cooler (phase 5)
    for (const [y, dz] of [[0.24, 0.012], [0.195, -0.012]] as const) {
      const t = tank.position;
      g.add(pipe([V(t.x - 0.122, y, t.z + dz), V(-0.26, y, t.z + dz), V(-0.345, y, t.z + dz)], 0.0085, imat('wireBlack'), 'oil_cooler_line'));
      g.add(mesh(cylinderBetween(V(-0.345, y, t.z + dz), V(-0.365, y, t.z + dz), 0.013, 0.013, 12), imat('anodBlue'), 'oil_cooler_flange'));
    }
    parts.push({ id: 29, node: g, explode: V(0, 0.35, 0.5) });
  }

  // ---- 30 cooling system (engine side): outlets / returns per bank to the radiator flanges, header tank
  {
    const g = new THREE.Group();
    const hdr = mesh(roundedBox(0.09, 0.055, 0.1, 0.015, 0.002), imat('aluminium'), 'header_tank');
    hdr.position.set(0.14, 0.63, -0.6);
    g.add(hdr);
    const capH = mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.016, 12), imat('anodBlue'), 'header_cap');
    capH.position.copy(hdr.position).add(V(0.02, 0.034, 0.02));
    g.add(capH);
    for (const side of [1, -1]) {
      const out = onBank(side, 0.3, 0, ZF + 0.005);
      g.add(pipe([out, out.clone().add(V(0, 0, 0.02)), V(side * 0.3, 0.6, -0.285), V(side * 0.44, 0.615, -0.29)], 0.015, imat('wireBlue'), 'coolant_outlet'));
      g.add(pipe([V(side * 0.345, 0.28, -0.3), V(side * 0.25, 0.285, -0.29), V(side * 0.165, 0.29, -0.262), V(side * 0.165, 0.29, -0.272)], 0.015, imat('wireBlue'), 'coolant_return'));
      g.add(mesh(cylinderBetween(V(side * 0.43, 0.615, -0.29), V(side * 0.455, 0.615, -0.29), 0.022, 0.022, 12), imat('anodBlue'), 'radiator_flange'));
      g.add(mesh(cylinderBetween(V(side * 0.34, 0.28, -0.3), V(side * 0.362, 0.28, -0.3), 0.022, 0.022, 12), imat('anodBlue'), 'radiator_flange'));
    }
    g.add(pipe([hdr.position.clone().add(V(-0.02, -0.028, 0.02)), V(0.11, 0.585, -0.6), onBank(1, 0.36, -0.06, -0.62)], 0.006, imat('wireBlue'), 'header_line'));
    parts.push({ id: 30, node: g, explode: V(0, 0.6, 0.35) });
  }

  // ---- 27 exhaust: primaries → collectors → turbine; wastegates; downpipe to the tailpipe flange
  {
    const g = new THREE.Group();
    for (const side of [1, -1]) {
      const coll = V(side * 0.09, 0.57, -0.84);
      CYL.forEach((z, k) => {
        const port = onBank(side, 0.29, 0.09, z);
        const out = port.clone().add(bankN(side).multiplyScalar(0.04));
        g.add(pipe([port, out, V(side * 0.32, 0.3 + k * 0.012, z - 0.08), V(side * 0.3, 0.32 + k * 0.012, -0.75), V(side * 0.19, 0.46, -0.83), coll], 0.017, inc, 'exhaust_primary', container, (p) => V(0, 0.4, clamp(p.z, -0.85, -0.3))));
      });
      g.add(mesh(cylinderBetween(coll, turbAt.clone().add(V(side * 0.05, -0.01, 0.01)), 0.03, 0.026, 12), inc, 'collector'));
      // wastegate: from the collector back beside the downpipe
      // (they rejoin the tailpipe behind the downpipe flange, phase 7)
      g.add(pipe([coll, V(side * 0.08, 0.53, -0.96), V(side * 0.078, 0.49, -1.25), V(side * 0.07, 0.49, -1.5), V(side * 0.03, 0.525, -1.615)], 0.016, inc, 'wastegate_pipe', container, (p) => V(0, 0.45, clamp(p.z, -1.6, -0.9))));
    }
    g.add(pipe([turbAt.clone().add(V(0, -0.01, -0.05)), V(0, 0.57, -0.98), V(0, 0.49, -1.15), V(0, 0.47, -1.35), V(0, 0.465, -1.52)], 0.036, inc, 'downpipe', container, (p) => V(0, 0.42, clamp(p.z, -1.5, -0.9)), 14));
    g.add(mesh(cylinderBetween(V(0, 0.465, -1.52), V(0, 0.465, -1.545), 0.046, 0.046, 16), steel, 'tailpipe_flange'));
    parts.push({ id: 27, node: g, explode: V(0, 0.3, -0.75) });
  }

  let last = performance.now();
  const update = () => {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    for (const s of spinners) s.o.rotation.z += s.rate * dt;
  };
  return { parts, update, ceAt: ce.position.clone() };
}
