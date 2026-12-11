/**
 * PHASE 6 — Transmission (parts 37–42) of Bolid 2026 v2, in car body space (+Z forward, +Y up, +X = the car's left).
 * The gearbox bolts to the engine's rear flange (z −0.79) and runs back to the differential on the rear axle
 * (z ≈ −1.71), where the bodywork is only ±0.13 wide.
 *
 *   37 Gearbox            carbon / titanium cassette casing fitted inside the rear bodywork (ray casts), bellhousing at
 *                         the front, differential housing at the back
 *   38 Gear sets          8 forward ratios: input shaft (in line with the crank) and output shaft, meshing gear pairs
 *   39 Clutch             multi-plate carbon clutch in the bellhousing
 *   40 Differential       crown wheel driven by the output shaft's pinion, carrier with spider and side gears
 *   41 Driveshafts        tripod inner joints, shafts out through gaiters in the bodywork, outer CV joints at the hubs;
 *                         they follow each rear wheel's travel and turn with it
 *   42 Gearbox actuators  shift actuator, clutch slave cylinder, hydraulic valve block + accumulator, lines
 *
 * Moving: in the garage the engine idles in neutral — the clutch and the input shaft turn, the output shaft rests.
 * The driveshafts turn with the rear wheels. Garage only.
 */
import * as THREE from 'three';
import { imat } from './materials';
import { cylinderBetween, merge, roundedBox, tube } from './shapes';
import { castDist, type Surface } from './fit';
import { fitShell, type BuiltPart, type TubSeg } from './cockpit';
import { Link, SlotLink } from './front';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, name = '') => { const o = new THREE.Mesh(g, m); o.name = name; return o; };
const lod = (high: THREE.Object3D, low: THREE.Object3D, dist = 3) => { const l = new THREE.LOD(); l.addLevel(high, 0); l.addLevel(low, dist); return l; };

const YB = 0.22, YA = 0.31;          // input (in line with the crank) and output shafts
const ZG0 = -0.92, ZG1 = -1.42;      // gear stack
const DIFF = V(0, 0.255, -1.7);      // differential centre (rear axle line)

/** A spur gear (axis Z): extruded tooth outline, centred on z = 0. */
function gear(r: number, face: number, low: boolean) {
  const teeth = Math.max(10, Math.round(r * (low ? 160 : 380)));
  const s = new THREE.Shape();
  const ri = r * 0.9, n = teeth * 4;
  for (let k = 0; k <= n; k++) {
    const a = (k / n) * Math.PI * 2, rr = k % 4 < 2 ? r : ri;
    const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
    if (k) s.lineTo(x, y); else s.moveTo(x, y);
  }
  const hole = new THREE.Path();
  hole.absarc(0, 0, Math.min(0.013, r * 0.35), 0, Math.PI * 2, true);
  s.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(s, { depth: face, bevelEnabled: false, curveSegments: 6 });
  g.translate(0, 0, -face / 2);
  return g;
}

/** A bevel gear (crown wheel / pinion): a toothed cone, axis Y, from y 0 up. */
function bevel(r: number, h: number, teeth: number) {
  const pts: THREE.Vector2[] = [new THREE.Vector2(r * 0.25, 0), new THREE.Vector2(r, 0), new THREE.Vector2(r * 0.72, h), new THREE.Vector2(r * 0.25, h)];
  const g = new THREE.LatheGeometry(pts, teeth * 2);
  // ridges: push every other ring vertex out a little
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i)), on = Math.round(((a + Math.PI) / (Math.PI * 2)) * teeth * 2) % 2 === 0;
    if (on) { p.setX(i, p.getX(i) * 1.06); p.setZ(i, p.getZ(i) * 1.06); }
  }
  g.computeVertexNormals();
  return g;
}

export interface TransmissionParts { parts: BuiltPart[]; update(): void }

export function buildTransmission(body: THREE.Object3D, byName: (n: string) => THREE.Object3D | null, shell: Surface[], anchorsPos: Partial<Record<'RL' | 'RR', THREE.Vector3>>): TransmissionParts {
  const parts: BuiltPart[] = [];
  const steel = imat('steel'), ti = imat('titanium'), alu = imat('aluminium');
  void body;

  // ---- 37 gearbox casing (fitted inside the rear bodywork) + differential housing
  {
    const casing: TubSeg = { z0: -1.6, z1: -0.8, yc: 0.255, xMax: 0.13, yMax: 0.41, yMinAt: () => 0.1, frac: 0.6, rearPlate: true, frontPlate: true, wall: 0.008, inset: 0.004 };
    const hi = mesh(fitShell(shell, [casing], false).geometry, imat('carbon'), 'gearbox_casing');
    const lo = mesh(fitShell(shell, [casing], true).geometry, imat('carbon'), 'gearbox_casing_lod');
    hi.userData.xray = true; lo.userData.xray = true;
    const g = new THREE.Group();
    g.add(lod(hi, lo));
    const dh = mesh(cylinderBetween(DIFF.clone().setX(0.068), DIFF.clone().setX(-0.068), 0.062, 0.062, 22), ti, 'diff_housing');
    dh.userData.xray = true;
    g.add(dh);
    // bellhousing ring at the engine flange
    g.add(mesh(new THREE.TorusGeometry(0.115, 0.008, 6, 28).translate(0, YB, -0.805), ti, 'bellhousing_ring'));
    parts.push({ id: 37, node: g, explode: V(0, 0.45, -0.55) });
  }

  // ---- 38 gear sets: 8 pairs between the input (B) and output (A) shafts
  const shaftB = new THREE.Group(), shaftA = new THREE.Group();
  {
    const g = new THREE.Group();
    shaftB.position.set(0, YB, 0); shaftA.position.set(0, YA, 0);
    const d = YA - YB;
    const hiB = new THREE.Group(), hiA = new THREE.Group(), loB = new THREE.Group(), loA = new THREE.Group();
    for (let k = 0; k < 8; k++) {
      const ra = 0.056 - k * 0.0028, rb = d - ra;    // 1st … 8th
      const z = ZG0 + ((ZG1 - ZG0) * k) / 7;
      for (const [grp, low] of [[hiB, false], [loB, true]] as const) { const m = mesh(gear(rb, 0.022, low), steel, 'gear'); m.position.z = z; grp.add(m); }
      for (const [grp, low] of [[hiA, false], [loA, true]] as const) { const m = mesh(gear(ra, 0.022, low), k % 2 ? alu : steel, 'gear'); m.position.z = z; m.rotation.z = Math.PI / Math.max(10, Math.round(ra * 380)); grp.add(m); }
    }
    shaftB.add(lod(hiB, loB), mesh(cylinderBetween(V(0, 0, -0.84), V(0, 0, -1.47), 0.011, 0.011, 10), steel, 'input_shaft'));
    shaftA.add(lod(hiA, loA), mesh(cylinderBetween(V(0, 0, -0.88), V(0, 0, -1.6), 0.012, 0.012, 10), steel, 'output_shaft'));
    // the pinion on the output shaft's end (drives the crown wheel)
    const pin = mesh(bevel(0.022, 0.03, 9).rotateX(Math.PI / 2).translate(0, 0, -1.6), steel, 'pinion');
    shaftA.add(pin);
    g.add(shaftB, shaftA);
    parts.push({ id: 38, node: g, explode: V(0, 0.85, -0.55) });
  }

  // ---- 39 clutch: plate pack in the bellhousing on the input shaft
  const clutch = new THREE.Group();
  {
    for (let k = 0; k < 7; k++) {
      const disc = mesh(new THREE.CylinderGeometry(k % 2 ? 0.05 : 0.046, k % 2 ? 0.05 : 0.046, 0.004, 22).rotateX(Math.PI / 2), k % 2 ? imat('carbonMatte') : steel, 'clutch_plate');
      disc.position.z = -0.832 - k * 0.006;
      clutch.add(disc);
    }
    clutch.add(mesh(new THREE.CylinderGeometry(0.054, 0.054, 0.012, 22).rotateX(Math.PI / 2).translate(0, 0, -0.878), ti, 'pressure_plate'));
    clutch.add(mesh(new THREE.TorusGeometry(0.05, 0.004, 6, 22).translate(0, 0, -0.828), imat('anodBlue'), 'clutch_basket'));
    clutch.position.set(0, YB, 0);
    parts.push({ id: 39, node: clutch, explode: V(0, -0.05, 0.5) });
  }

  // ---- 40 differential: crown wheel, carrier, spider and side gears (inside the housing)
  {
    const g = new THREE.Group();
    const crown = mesh(bevel(0.055, 0.016, 28).rotateZ(-Math.PI / 2).translate(0.03, 0, 0), steel, 'crown_wheel');
    const carrier = mesh(new THREE.SphereGeometry(0.034, 14, 10).scale(1.15, 1, 1), ti, 'diff_carrier');
    g.add(crown, carrier);
    for (const sx of [1, -1]) g.add(mesh(bevel(0.018, 0.012, 10).rotateZ(sx * Math.PI / 2).translate(sx * 0.04, 0, 0), alu, 'side_gear'));
    for (const sy of [1, -1]) g.add(mesh(bevel(0.013, 0.01, 8).rotateX(sy > 0 ? Math.PI : 0).translate(0, sy * 0.035, 0), alu, 'spider_gear'));
    g.position.copy(DIFF);
    parts.push({ id: 40, node: g, explode: V(0, 0.2, -0.75) });
  }

  // ---- 41 driveshafts (follow the rear wheels' travel, turn with them)
  const shafts: { side: number; key: 'RL' | 'RR'; inner: THREE.Vector3; links: SlotLink; outer: THREE.Mesh; anchor: THREE.Object3D | null; spin: THREE.Object3D | null; rest: THREE.Vector3 }[] = [];
  const g41 = new THREE.Group();
  for (const [key, side] of [['RL', 1], ['RR', -1]] as const) {
    const rest = (anchorsPos[key] ?? V(0.777 * side, 0.363, -1.713)).clone();
    const inner = V(side * 0.075, DIFF.y, DIFF.z);
    const tri = mesh(cylinderBetween(V(side * 0.062, DIFF.y, DIFF.z), V(side * 0.092, DIFF.y, DIFF.z), 0.025, 0.027, 14), ti, 'tripod_joint');
    g41.add(tri);
    const outerAt = rest.clone().add(V(-side * 0.2, 0, 0));
    const L = outerAt.distanceTo(inner), dir = inner.clone().sub(outerAt).normalize();
    const d = castDist(shell, outerAt, dir, L);
    const p1 = outerAt.clone().addScaledVector(dir, Number.isFinite(d) ? d - 0.03 : L * 0.8);
    const p2 = outerAt.clone().addScaledVector(dir, Number.isFinite(d) ? Math.min(L - 0.012, d + 0.03) : L * 0.9);
    const links = new SlotLink(p1, p2, new Link(steel, 'driveshaft', 0.016, 0.016, 12), new Link(imat('rubber'), 'driveshaft_gaiter', 0.024, 0.024, 12, true), new Link(steel, 'driveshaft', 0.016, 0.016, 12), 'the driveshaft leaves the bodywork through a gaiter');
    links.outer.mesh.userData.exterior = 'driveshaft between the bodywork and the wheel';
    g41.add(...links.meshes());
    const cv = mesh(new THREE.SphereGeometry(0.036, 14, 10), imat('rubber'), 'outer_cv_joint');
    cv.userData.exterior = 'outer CV joint inside the wheel';
    g41.add(cv);
    shafts.push({ side, key, inner, links, outer: cv, anchor: null, spin: null, rest });
  }
  parts.push({ id: 41, node: g41, explode: V(0, 0.5, -0.2) });

  // ---- 42 gearbox actuators + hydraulics
  {
    const g = new THREE.Group();
    // shift actuator on the casing's left flank, its rod into the barrel (all of them bolted flat onto the casing
    // walls: the assembly check found them 5 mm off it)
    g.add(mesh(cylinderBetween(V(0.149, 0.3, -1.0), V(0.149, 0.3, -1.15), 0.021, 0.021, 14), imat('anodGold'), 'shift_actuator'));
    g.add(mesh(cylinderBetween(V(0.149, 0.3, -1.15), V(0.149, 0.3, -1.2), 0.007, 0.007, 8), steel, 'actuator_rod'));
    g.add(mesh(roundedBox(0.03, 0.03, 0.03, 0.005, 0.001).translate(0.136, 0.3, -1.21), alu, 'shift_bellcrank'));
    // clutch slave cylinder at the bellhousing (right)
    g.add(mesh(cylinderBetween(V(-0.144, 0.2, -0.84), V(-0.144, 0.2, -0.92), 0.018, 0.018, 12), imat('anodBlue'), 'clutch_slave'));
    // hydraulic valve block + accumulator (right flank)
    const hcu = mesh(roundedBox(0.04, 0.08, 0.12, 0.008, 0.002).translate(-0.154, 0.27, -1.05), alu, 'hydraulic_valve_block');
    g.add(hcu);
    g.add(mesh(cylinderBetween(V(-0.154, 0.36, -0.99), V(-0.154, 0.36, -1.2), 0.024, 0.024, 14), imat('anodRed'), 'accumulator'));
    // lines: valve block → shift actuator (over the casing), → clutch slave
    // (laid over the casing top, under the exhaust downpipe)
    const line = (pts: THREE.Vector3[]) => mesh(tube(pts, 0.004, 30, 6), imat('wireBlack'), 'hydraulic_line');
    g.add(line([V(-0.134, 0.31, -1.02), V(-0.124, 0.4, -1.03), V(-0.08, 0.428, -1.03), V(0.08, 0.428, -1.03), V(0.129, 0.4, -1.03), V(0.144, 0.322, -1.03)]));
    g.add(line([V(-0.134, 0.31, -1.08), V(-0.124, 0.4, -1.09), V(-0.08, 0.43, -1.09), V(0.08, 0.43, -1.1), V(0.129, 0.4, -1.11), V(0.144, 0.322, -1.12)]));
    g.add(line([V(-0.154, 0.23, -0.99), V(-0.154, 0.21, -0.95), V(-0.144, 0.2, -0.925)]));
    parts.push({ id: 42, node: g, explode: V(0, 1.15, -0.4) });
  }

  // ---- motion
  let last = performance.now(), shaftAngle = 0;
  const update = () => {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    // idling in neutral: clutch + input shaft turn
    shaftAngle += dt * 7;
    clutch.rotation.z = shaftAngle;
    shaftB.rotation.z = shaftAngle;
    for (const s of shafts) {
      if (!s.anchor) { s.anchor = byName('wheelAnchor_' + s.key); s.spin = byName('spinPivot_' + s.key); }
      const pos = s.anchor ? s.anchor.position : s.rest;
      const outer = pos.clone().add(V(-s.side * 0.2, 0, 0));
      s.links.set(outer, s.inner);
      // turn about the shaft with the wheel
      const a = s.spin ? s.spin.rotation.x : 0;
      for (const m of s.links.meshes()) m.rotateY(a);
      s.outer.position.copy(outer);
    }
  };
  update();
  void merge;
  return { parts, update };
}
