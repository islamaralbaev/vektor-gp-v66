/**
 * PHASE 3 — Electronics (parts 16–21) of Bolid 2026 v2, in car body space (+Z forward, +Y up, +X = the car's left).
 *
 *   16 ECU                 the main control unit: finned alloy box on the monocoque's left flank, in the sidepod
 *                          behind the cockpit (the radiators go further out in phase 5)
 *   17 Sensors             pitot tube and IMU, steering-angle sensor on the pinion, pedal position sensors, front wheel
 *                          speed sensors on the uprights (they steer and move with them), ride-height lasers
 *   18 Telemetry           transmitter above the ECU, blade antenna on the engine cover, GPS antenna on the nose
 *   19 Wiring loom         main harness: sidepod → through the chassis side into the cockpit → along the floor → through
 *                          the footwell front wall → front sensor junction; cross-dash link, rear branch to the power-unit
 *                          connector, coax lines, bulkhead grommets
 *   20 Radio               radio unit above the data logger, lead to the driver's helmet plug at the headrest
 *   21 Data acquisition    data logger on the monocoque's right flank, mirrored to the ECU
 *
 * Parts that stand outside the bodywork (antennas, pitot, lasers under the floor) are also built for races (one mesh
 * per material); everything else is garage only.
 */
import * as THREE from 'three';
import { imat } from './materials';
import { cylinderBetween, merge, mergeByMaterial, roundedBox, tube } from './shapes';
import { castDist, cockpitCentre, conformInside, nudgeInside, placeRigid, type Surface } from './fit';
import type { BuiltPart } from './cockpit';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, name = '') => { const o = new THREE.Mesh(g, m); o.name = name; return o; };
const I4 = new THREE.Matrix4();
const clamp = THREE.MathUtils.clamp;

// "inwards" targets for the different bays (for nudging and for keeping cables inside)
const sideCentre = (side: number) => (p: THREE.Vector3) => V(side * 0.4, 0.34, clamp(p.z, -0.45, -0.02));
const sideSlot = (side: number) => (p: THREE.Vector3) => V(side * 0.33, 0.3, clamp(p.z, -0.4, 0.3));
const frontBay = (p: THREE.Vector3) => V(0, 0.47, clamp(p.z, 1.62, 2.08));
const engineBay = (p: THREE.Vector3) => V(0, 0.6, clamp(p.z, -0.5, -0.12));

/** An electronics box: rounded alloy / carbon case, connectors on its front (+Z) face, optional cooling fins. */
function unit(w: number, h: number, d: number, body: THREE.Material, plugs: number, fins = false, name = 'box') {
  const g = new THREE.Group();
  g.add(mesh(roundedBox(w, h, d, 0.008, 0.002), body, name));
  const cols = ['anodRed', 'anodBlue', 'anodGold'] as const;
  for (let k = 0; k < plugs; k++) {
    const y = -h / 2 + ((k + 1) * h) / (plugs + 1);
    const c = mesh(new THREE.CylinderGeometry(0.0115, 0.0115, 0.022, 14).rotateX(Math.PI / 2), imat(cols[k % 3]), 'connector');
    c.position.set(0, y, d / 2 + 0.009);
    g.add(c);
  }
  if (fins) {
    const fg: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 7; k++) fg.push(new THREE.BoxGeometry(0.008, h * 0.8, 0.003).translate(0, 0, -d / 2 + 0.03 + (k * (d - 0.06)) / 6));
    const f = mesh(merge(fg), imat('aluminium'), 'cooling_fins');
    f.position.x = w / 2 + 0.0035;
    f.userData.fins = true;
    g.add(f);
  }
  // a printed label plate on the outboard face
  const label = mesh(new THREE.PlaneGeometry(d * 0.3, h * 0.18), imat('buttonWhite'), 'label');
  label.rotation.y = Math.PI / 2;
  label.position.set(w / 2 + 0.0012, h * 0.36, d * 0.3);
  g.add(label);
  return g;
}

export interface ElectronicsParts { parts: BuiltPart[]; update(): void }

export function buildElectronics(
  body: THREE.Object3D,
  mode: 'garage' | 'race',
  shell: Surface[],
  container: Surface[],
  frontCorners: { up: THREE.Object3D; side: number }[],
  pedals: { brake: THREE.Object3D; throttle: THREE.Object3D } | null,
): ElectronicsParts {
  const garage = mode === 'garage';
  const parts: BuiltPart[] = [];
  const topAt = (x: number, z: number) => 1.6 - castDist(shell, V(x, 1.6, z), V(0, -1, 0), 2);
  const topOver = (x: number, z: number, rx: number, rz: number) => Math.max(...[-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => topAt(x + i * rx, z + j * rz))));
  const passThrough = (a: THREE.Vector3, b: THREE.Vector3, r: number, why: string, name = 'grommet') => {
    const m = mesh(cylinderBetween(a, b, r, r, 10), imat('rubber'), name);
    m.userData.passThrough = why;
    return m;
  };
  const exterior = (o: THREE.Object3D, why: string) => { o.traverse((m) => { if ((m as THREE.Mesh).isMesh) m.userData.exterior = why; }); return o; };

  // ---- exterior pieces (garage + race): pitot, GPS, telemetry blade
  const pitotAt = V(0, topOver(0, 2.05, 0.003, 0.018) + 0.003, 2.05);
  const gpsAt = V(0, topOver(0, 1.86, 0.026, 0.026) + 0.009, 1.86);
  const bladeZ = -0.34, bladeX = 0.07, bladeAt = V(bladeX, topOver(bladeX, bladeZ, 0.003, 0.035) + 0.008, bladeZ);   // beside the engine cover's fin
  const pitot = new THREE.Group();
  pitot.add(mesh(roundedBox(0.006, 0.07, 0.035, 0.002, 0).translate(0, 0.035 + 0.002, 0), imat('carbon'), 'pitot_mast'));
  pitot.add(mesh(cylinderBetween(V(0, 0.072, -0.05), V(0, 0.072, 0.13), 0.0045, 0.0045, 10), imat('titanium'), 'pitot_tube'));
  pitot.add(mesh(new THREE.CylinderGeometry(0.0045, 0.0025, 0.02, 10).rotateX(Math.PI / 2).translate(0, 0.072, 0.14), imat('steel'), 'pitot_tip'));
  pitot.position.copy(pitotAt);
  exterior(pitot, 'pitot tube on the nose top');
  const gps = new THREE.Group();
  gps.add(mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.008, 18), imat('plastic'), 'gps_antenna'));
  gps.position.copy(gpsAt);
  exterior(gps, 'GPS antenna on the nose top');
  const blade = new THREE.Group();
  const bl = mesh(roundedBox(0.005, 0.075, 0.05, 0.012, 0).translate(0, 0.0395, 0), imat('plastic'), 'telemetry_antenna');
  bl.rotation.x = -0.25;
  blade.add(bl);
  blade.position.copy(bladeAt);
  exterior(blade, 'telemetry antenna on the engine cover');

  // ---- 16 ECU (left) and 21 data logger (right): on the monocoque flanks, in the sidepods behind the cockpit
  const ecu = unit(0.05, 0.22, 0.22, imat('aluminium'), 4, true, 'ecu_case');
  ecu.position.set(0.36, 0.45, -0.2);
  const logger = unit(0.045, 0.2, 0.2, imat('carbonMatte'), 3, false, 'logger_case');
  logger.position.set(-0.36, 0.45, -0.2);
  // ---- 18 telemetry (left, above the ECU) and 20 radio (right, above the logger)
  const tele = unit(0.042, 0.07, 0.14, imat('carbonMatte'), 2, false, 'telemetry_unit');
  tele.position.set(0.36, 0.45, -0.43);
  const radio = unit(0.042, 0.07, 0.13, imat('plastic'), 2, false, 'radio_unit');
  radio.position.set(-0.36, 0.45, -0.43);
  if (garage) {
    for (const [g, side] of [[ecu, 1], [logger, -1], [tele, 1], [radio, -1]] as const) {
      const tmp = new THREE.Group(); tmp.add(g);
      // the free space nearest to the planned spot (the sidepods narrow towards the floor)
      const offs: THREE.Vector3[] = [];
      for (let dx = -0.03; dx <= 0.0601; dx += 0.015) for (let dy = -0.08; dy <= 0.1201; dy += 0.02) for (let dz = -0.12; dz <= 0.1201; dz += 0.03) offs.push(V(dx * side, dy, dz));
      if (placeRigid(g, shell, offs) === null) nudgeInside(g, shell, 0.006, 30, sideCentre(side));
      else g.position.x += side * 0.004;
      tmp.remove(g);
      g.updateMatrix();
    }
  }
  const at = (g: THREE.Object3D, p: THREE.Vector3) => p.clone().applyMatrix4(g.matrix);
  const cables: { geo: THREE.BufferGeometry; mat: THREE.Material }[] = [];
  const cable = (pts: THREE.Vector3[], r: number, mat: THREE.Material, surf: Surface[], centre: (p: THREE.Vector3) => THREE.Vector3) => {
    let len = 0; for (let k = 1; k < pts.length; k++) len += pts[k].distanceTo(pts[k - 1]);
    const g = conformInside(tube(pts, r, Math.max(8, Math.round(len * 50)), 6), I4, surf, 0.003, 14, centre);
    cables.push({ geo: g, mat });
    return g;
  };
  const grommets: THREE.Mesh[] = [];

  if (garage) {
    const black = imat('wireBlack'), blue = imat('wireBlue'), red = imat('wireRed'), yellow = imat('wireYellow');
    const R = 0.0075;
    for (const side of [1, -1]) {
      const box = side > 0 ? ecu : logger;
      // trunk: box front → forward in the sidepod slot beside the chassis → through the chassis side into the cockpit
      const p0 = at(box, V(0, -0.055, 0.13));
      cable([p0, V(side * 0.345, 0.25, 0.0), V(side * 0.335, 0.265, 0.14), V(side * 0.335, 0.27, 0.235)], R, black, shell, sideSlot(side));
      grommets.push(passThrough(V(side * 0.345, 0.27, 0.245), V(side * 0.198, 0.27, 0.245), 0.012, 'the loom passes through a sealed grommet in the chassis side and the monocoque wall'));
      // along the cockpit floor by the tub wall to the dash
      cable([V(side * 0.2, 0.28, 0.245), V(side * 0.17, 0.3, 0.5), V(side * 0.165, 0.31, 0.8), V(side * 0.15, 0.36, 1.0)], R, black, container, cockpitCentre);
    }
    // left: on to the footwell front wall and into the front bay
    cable([V(0.15, 0.36, 1.0), V(0.12, 0.41, 1.22), V(0.08, 0.43, 1.37)], R, black, container, cockpitCentre);
    grommets.push(passThrough(V(0.08, 0.43, 1.36), V(0.08, 0.43, 1.585), 0.011, 'the loom passes through a bulkhead connector in the footwell front wall'));
    const junction = V(0.1, 0.44, 1.72);
    cable([V(0.08, 0.43, 1.585), V(0.1, 0.415, 1.66), junction.clone().add(V(0, 0, -0.016))], R, black, container, frontBay);
    // cross-dash link (left ↔ right trunks) up and over under the dash top
    cable([V(-0.15, 0.36, 1.0), V(-0.15, 0.52, 1.02), V(0, 0.6, 1.03), V(0.15, 0.52, 1.02), V(0.15, 0.36, 1.0)], 0.0055, blue, container, cockpitCentre);
    // rear branch: ECU back → the power-unit connector in the engine bay
    // (just behind the monocoque's rear bulkhead, ahead of the exhaust primaries)
    const puAt = V(0.3, 0.3, -0.235);
    cable([at(ecu, V(0, -0.112, 0.02)), V(0.335, 0.31, -0.15), V(0.31, 0.3, -0.2), puAt.clone().add(V(0, 0, 0.02))], R, black, shell, sideCentre(1));
    // telemetry ↔ ECU, radio ↔ logger
    cable([at(tele, V(0, 0, 0.081)), at(tele, V(0, 0.01, 0.1)), at(ecu, V(0, 0.03, -0.13)), at(ecu, V(0, 0.03, -0.111))], 0.004, blue, shell, sideCentre(1));
    cable([at(radio, V(0, 0, 0.076)), at(radio, V(0, 0.01, 0.095)), at(logger, V(0, 0.03, -0.12)), at(logger, V(0, 0.03, -0.101))], 0.004, blue, shell, sideCentre(-1));
    // radio lead to the driver: along the right trunk into the cockpit, up to the helmet plug by the headrest
    const plug = V(-0.18, 0.6, 0.2);
    cable([at(radio, V(0, 0.034, 0.03)), at(logger, V(0.004, 0.115, -0.05)), at(logger, V(0.004, 0.11, 0.08)), V(-0.33, 0.33, 0.06), V(-0.335, 0.3, 0.2), V(-0.335, 0.29, 0.235)], 0.004, yellow, shell, sideSlot(-1));
    cable([V(-0.205, 0.29, 0.245), V(-0.21, 0.42, 0.24), V(-0.2, 0.55, 0.21), plug.clone().add(V(0, -0.012, 0))], 0.004, yellow, container, cockpitCentre);
    // coax: telemetry → blade antenna (engine cover), GPS → front junction
    cable([at(tele, V(0, 0.036, -0.03)), V(0.28, 0.72, -0.24), V(0.08, 0.85, -0.32), bladeAt.clone().add(V(0, -0.06, 0))], 0.003, black, shell, engineBay);
    grommets.push(passThrough(bladeAt.clone().add(V(0, -0.065, 0)), bladeAt.clone().add(V(0, 0.004, 0)), 0.006, 'the antenna lead passes through the engine cover'));
    cable([junction.clone().add(V(-0.01, 0.015, 0.01)), V(0.06, 0.52, 1.82), V(0.012, 0.58, 1.86), gpsAt.clone().add(V(0, -0.075, 0))], 0.003, black, container, frontBay);
    grommets.push(passThrough(gpsAt.clone().add(V(0, -0.08, 0)), gpsAt.clone().add(V(0, -0.002, 0)), 0.005, 'the GPS lead passes through the monocoque top and the nose skin'));
    // pitot pressure line down into the front bay
    cable([junction.clone().add(V(-0.01, 0.015, 0.02)), V(0.04, 0.55, 1.95), pitotAt.clone().add(V(0, -0.07, -0.01))], 0.0028, red, container, frontBay);
    grommets.push(passThrough(pitotAt.clone().add(V(0, -0.075, 0)), pitotAt.clone().add(V(0, 0.004, 0)), 0.005, 'the pitot pressure line passes through the monocoque top and the nose skin'));
    // the power-unit connector (the phase-4 harness plugs in here) and the front sensor junction
    const pu = unit(0.05, 0.05, 0.03, imat('carbonMatte'), 1, false, 'pu_connector');
    pu.position.copy(puAt);
    const jn = unit(0.04, 0.04, 0.03, imat('carbonMatte'), 1, false, 'front_junction');
    jn.position.copy(junction);
    { const tmp = new THREE.Group(); tmp.add(jn); nudgeInside(jn, container, 0.004, 30, frontBay); tmp.remove(jn); }
    const plugM = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.03, 14), imat('anodRed'), 'helmet_plug');
    plugM.position.copy(plug);
    // ---- 19 wiring loom node
    const g = new THREE.Group();
    const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
    for (const c of cables) { if (!byMat.has(c.mat)) byMat.set(c.mat, []); byMat.get(c.mat)!.push(c.geo); }
    for (const [m, gs] of byMat) g.add(mesh(merge(gs), m, 'loom'));
    g.add(...grommets, pu, jn);
    parts.push({ id: 19, node: g, explode: V(0, 0.75, 0.2) });
    // ---- 20 radio (+ helmet plug)
    const rg = new THREE.Group(); rg.add(radio, plugM);
    parts.push({ id: 20, node: rg, explode: V(-0.55, 0.5, 0) });
    // ---- 16 ECU, 21 data logger
    parts.push({ id: 16, node: ecu, explode: V(0.6, 0.15, 0) });
    parts.push({ id: 21, node: logger, explode: V(-0.6, 0.15, 0) });
  }

  // ---- 18 telemetry (box garage only; antennas everywhere)
  {
    const g = new THREE.Group();
    if (garage) g.add(tele);
    g.add(blade, gps);
    parts.push({ id: 18, node: garage ? g : mergeByMaterial(g), explode: V(0.5, 0.6, 0) });
  }

  // ---- 17 sensors
  const followers: { g: THREE.Object3D; up: THREE.Object3D }[] = [];
  {
    const g = new THREE.Group();
    g.add(pitot);
    if (garage) {
      // IMU (inertial unit) on the front bay floor
      const imu = new THREE.Group();
      imu.add(mesh(roundedBox(0.05, 0.03, 0.05, 0.006, 0.001), imat('anodBlue'), 'imu'));
      imu.position.set(-0.08, 0.37, 1.64);
      g.add(imu);
      { const tmp = new THREE.Group(); tmp.add(imu); nudgeInside(imu, container, 0.004, 30, frontBay); tmp.remove(imu); g.add(imu); }
      // steering-angle sensor on the pinion housing
      const sas = mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.016, 14), imat('anodGold'), 'steering_angle_sensor');
      sas.position.set(0, 0.497, 1.835);
      sas.rotation.x = -0.9;
      g.add(sas);
      // pedal position sensors on the pedals' hinge axles (outboard ends)
      if (pedals) {
        body.updateMatrixWorld(true);
        for (const [p, sx] of [[pedals.brake, 1], [pedals.throttle, -1]] as const) {
          const w = body.worldToLocal(p.getWorldPosition(new THREE.Vector3()));
          const s = mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.012, 12).rotateZ(Math.PI / 2), imat('anodGold'), 'pedal_sensor');
          s.position.copy(w).add(V(sx * 0.027, 0, 0));
          g.add(s);
        }
      }
      // ride-height lasers under the floor's leading edge
      for (const x of [0.25, -0.25]) {
        const z = 1.3, yb = -0.5 + castDist(shell, V(x, -0.5, z), V(0, 1, 0), 2);
        if (!Number.isFinite(yb)) continue;
        const l = new THREE.Group();
        l.add(mesh(roundedBox(0.03, 0.018, 0.045, 0.004, 0.001), imat('plastic'), 'ride_height_laser'));
        const lens = mesh(new THREE.CircleGeometry(0.006, 12).rotateX(Math.PI / 2), imat('buttonRed'), 'laser_lens');
        lens.position.y = -0.0095;
        l.add(lens);
        l.position.set(x, yb - 0.014, z);
        g.add(exterior(l, 'ride-height laser under the floor'));
      }
      // wheel-speed sensors on the front uprights (pick-up aimed at the hub's tone ring): follow the steering
      for (const c of frontCorners) {
        const f = new THREE.Group();
        const s = mesh(cylinderBetween(V(-0.2 * c.side, 0.075, 0.03), V(-0.172 * c.side, 0.075, 0.03), 0.007, 0.007, 10), imat('anodGold'), 'wheel_speed_sensor');
        f.add(exterior(s, 'on the upright, inside the wheel'));
        g.add(f);
        followers.push({ g: f, up: c.up });
      }
    }
    parts.push({ id: 17, node: garage ? g : mergeByMaterial(g), explode: V(0, 1.1, 0.3) });
  }

  const update = () => { for (const f of followers) { f.g.position.copy(f.up.position); f.g.rotation.copy(f.up.rotation); } };
  update();
  return { parts, update };
}
