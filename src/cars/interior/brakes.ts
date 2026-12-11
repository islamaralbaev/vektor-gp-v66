/**
 * PHASE 8 — Braking (parts 50–54) of Bolid 2026 v2, in car body space (+Z forward, +Y up, +X = the car's left).
 * Discs and calipers sit inside each wheel's brake drum (phases 2 / 7), 7 cm inboard of the hub.
 *
 *   50 Brake discs           carbon-carbon discs (front Ø 0.32, rear Ø 0.30) on titanium bells; they turn with the
 *                            wheels and glow with heat
 *   51 Brake calipers        six-piston monobloc calipers at the top-rear of each disc (fixed to the uprights)
 *   52 Brake pads            a pad either side of the disc inside each caliper (seen through the caliper in X-ray)
 *   53 Brake lines           front circuit: master cylinder → through the footwell wall → front bay tee → unions on
 *                            the chassis → flexible hoses to the calipers; rear feed to the brake-by-wire unit (phase 7)
 *   54 Master cylinders      front and rear master cylinders with reservoirs on the pedal box
 *
 * Heat: the discs heat with brake pressure × speed and cool with speed (glow from dull red to orange); in the
 * garage's "Ichki tuzilish" view a demo braking cycle (a hard stop every 6 s) makes them glow. Garage only: the rims
 * carry wheel covers, so the brakes never show in races (the race mode below stays for a car without covers).
 */
import * as THREE from 'three';
import { imat } from './materials';
import { cylinderBetween, merge, roundedBox, tube } from './shapes';
import { castDist, conformInside, nudgeInside, type Surface } from './fit';
import type { BuiltPart } from './cockpit';
import { Link } from './front';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, name = '') => { const o = new THREE.Mesh(g, m); o.name = name; return o; };
const lod = (high: THREE.Object3D, low: THREE.Object3D, dist = 3) => { const l = new THREE.LOD(); l.addLevel(high, 0); l.addLevel(low, dist); return l; };

type Key = 'FL' | 'FR' | 'RL' | 'RR';
const DX = -0.07;   // disc plane, inboard of the hub (x = outwards)
const RAD: Record<'front' | 'rear', [number, number]> = { front: [0.088, 0.16], rear: [0.085, 0.15] };
const CAL_ANG = { front: 0.95, rear: 0.9 };   // caliper position around the axle: top, rotated towards the rear

/** Carbon-carbon disc face: matt grey with rings of drilled cooling holes (the glow map is the same pattern, bright). */
let discTex: { map: THREE.CanvasTexture; glow: THREE.CanvasTexture } | null = null;
function discTextures() {
  if (discTex) return discTex;
  const make = (base: string, hole: string, grain: boolean) => {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d')!;
    g.fillStyle = base; g.fillRect(0, 0, 256, 256);
    if (grain) for (let k = 0; k < 2200; k++) { g.fillStyle = `rgba(255,255,255,${0.02 + Math.random() * 0.04})`; g.fillRect(Math.random() * 256, Math.random() * 256, 1.2, 1.2); }
    g.fillStyle = hole;
    for (const [rr, n] of [[0.62, 48], [0.74, 56], [0.86, 64]] as const) for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + rr * 3;
      g.beginPath(); g.arc(128 + Math.cos(a) * rr * 128, 128 + Math.sin(a) * rr * 128, 2.2, 0, Math.PI * 2); g.fill();
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  };
  discTex = { map: make('#3a3b3f', '#121214', true), glow: make('#ffffff', '#3a1a08', false) };
  return discTex;
}

/** Annular disc (axis X) with an inner bell to the hub. */
function discGeo(side: number, r0: number, r1: number, low: boolean) {
  const seg = low ? 18 : 40, t = 0.032;
  const prof = [new THREE.Vector2(r0, -t / 2), new THREE.Vector2(r1, -t / 2), new THREE.Vector2(r1, t / 2), new THREE.Vector2(r0, t / 2), new THREE.Vector2(r0, -t / 2)];
  const disc = new THREE.LatheGeometry(prof, seg).rotateZ(Math.PI / 2).translate(DX * side, 0, 0);
  // planar UVs on the faces (the drilled pattern of the texture reads as rings)
  const p = disc.attributes.position as THREE.BufferAttribute, uv = disc.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + p.getZ(i) / (2 * r1), 0.5 + p.getY(i) / (2 * r1));
  return disc;
}
function bellGeo(side: number, r0: number, low: boolean) {
  return cylinderBetween(V((DX + 0.012) * side, 0, 0), V((DX + 0.05) * side, 0, 0), r0 + 0.004, 0.05, low ? 12 : 24, true);
}

function caliperGroup(side: number, axle: 'front' | 'rear', low: boolean, xray: boolean) {
  const g = new THREE.Group();
  const [, r1] = RAD[axle];
  const rc = r1 - 0.02;
  // monobloc: a bridge over the disc's edge and a cheek either side of it (the pads sit between cheek and disc)
  const box = (w: number, h: number, d: number) => (low ? new THREE.BoxGeometry(w, h, d) : roundedBox(w, h, d, 0.006, 0.001));
  const parts: THREE.BufferGeometry[] = [box(0.08, 0.016, 0.13).translate(DX * side, r1 + 0.012, 0)];
  for (const s of [1, -1]) parts.push(box(0.012, 0.06, 0.13).translate(DX * side + s * 0.0405, rc + 0.007, 0));
  const body = mesh(merge(parts), imat('anodRed'), 'caliper');
  if (xray) body.userData.xray = true;
  g.add(body);
  if (!low) for (const dz of [-0.04, 0, 0.04]) for (const s of [1, -1]) {
    const pist = mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.0045, 12).rotateZ(Math.PI / 2), imat('titanium'), 'caliper_piston');
    pist.position.set(DX * side + s * 0.0322, rc + 0.006, dz);
    g.add(pist);
  }
  g.rotation.x = -CAL_ANG[axle];
  return g;
}

export interface BrakesParts { parts: BuiltPart[]; update(s: { brake: number; speed: number; dt: number }): void }

export function buildBrakes(
  body: THREE.Object3D,
  byName: (n: string) => THREE.Object3D | null,
  mode: 'garage' | 'race',
  shell: Surface[],
  container: Surface[],
  anchorsPos: Partial<Record<Key, THREE.Vector3>>,
  pedals: { brake: THREE.Object3D; throttle: THREE.Object3D } | null,
): BrakesParts {
  const garage = mode === 'garage';
  const parts: BuiltPart[] = [];
  const discMat = { front: (imat('ccDisc') as THREE.MeshStandardMaterial).clone(), rear: (imat('ccDisc') as THREE.MeshStandardMaterial).clone() };
  // glow through the disc's own pattern (the vents / drillings stay darker)
  for (const m of Object.values(discMat)) { const t = discTextures(); m.map = t.map; m.emissiveMap = t.glow; m.emissive = new THREE.Color(1, 0.28, 0.05); m.emissiveIntensity = 0; m.roughness = 0.8; }
  const ti = imat('titanium'), steel = imat('steel');

  interface Corner { key: Key; side: number; axle: 'front' | 'rear'; rest: THREE.Vector3; disc: THREE.Group; cal: THREE.Group; anchor: THREE.Object3D | null; steer: THREE.Object3D | null; spin: THREE.Object3D | null }
  const corners: Corner[] = [];
  const g50 = new THREE.Group(), g51 = new THREE.Group(), g52 = new THREE.Group();
  for (const [key, side] of [['FL', 1], ['FR', -1], ['RL', 1], ['RR', -1]] as const) {
    const axle = key[0] === 'F' ? 'front' : 'rear';
    const rest = (anchorsPos[key] ?? V(0.8 * side, 0.365, axle === 'front' ? 2.01 : -1.713)).clone();
    const [r0, r1] = RAD[axle];
    // disc + bell (turns with the wheel)
    const disc = new THREE.Group();
    const spin = new THREE.Group(); disc.add(spin);
    const hiD = new THREE.Group(), loD = new THREE.Group();
    hiD.add(mesh(discGeo(side, r0, r1, false), discMat[axle], 'brake_disc'), mesh(bellGeo(side, r0, false), ti, 'disc_bell'));
    loD.add(mesh(discGeo(side, r0, r1, true), discMat[axle], 'brake_disc'), mesh(bellGeo(side, r0, true), ti, 'disc_bell'));
    spin.add(garage ? lod(hiD, loD, 4) : loD);
    disc.position.copy(rest);
    g50.add(disc);
    // caliper (steers / travels, does not turn)
    const cal = new THREE.Group();
    cal.add(garage ? lod(caliperGroup(side, axle, false, true), caliperGroup(side, axle, true, true), 4) : caliperGroup(side, axle, true, false));
    cal.position.copy(rest);
    g51.add(cal);
    if (garage) {
      // pads either side of the disc, inside the caliper (same frame)
      const pads = new THREE.Group();
      const pg = new THREE.Group();
      for (const s of [1, -1]) {
        const p = mesh(roundedBox(0.009, 0.036, 0.11, 0.004, 0.001), imat('carbonMatte'), 'brake_pad');
        p.position.set(DX * side + s * 0.0228, r1 - 0.018, 0);
        const plate = mesh(new THREE.BoxGeometry(0.003, 0.038, 0.112), steel, 'pad_backing_plate');
        plate.position.set(DX * side + s * 0.0288, r1 - 0.018, 0);
        pg.add(p, plate);
      }
      pg.rotation.x = -CAL_ANG[axle];
      pads.add(pg);
      pads.position.copy(rest);
      g52.add(pads);
      pads.userData.follow = key;
    }
    for (const o of [disc, cal]) o.traverse((m) => { if ((m as THREE.Mesh).isMesh) m.userData.exterior = 'inside the wheel'; });
    corners.push({ key, side, axle, rest, disc, cal, anchor: null, steer: null, spin: null });
    disc.userData.spinNode = spin;
  }
  g52.traverse((m) => { if ((m as THREE.Mesh).isMesh) m.userData.exterior = 'inside the wheel'; });
  parts.push({ id: 50, node: g50, explode: V(0, 0.65, 0) });
  parts.push({ id: 51, node: g51, explode: V(0, 0.95, 0) });
  if (garage) parts.push({ id: 52, node: g52, explode: V(0, 1.2, 0) });

  // ---- 54 master cylinders (garage) and 53 brake lines
  const hoses: { link: Link; union: THREE.Vector3; c: Corner }[] = [];
  if (garage) {
    body.updateMatrixWorld(true);
    const pivot = pedals ? body.worldToLocal(pedals.brake.getWorldPosition(new THREE.Vector3())) : V(0.034, 0.3, 1.3);
    const g54 = new THREE.Group();
    const mcs: THREE.Vector3[] = [];
    for (const dx of [0.018, -0.018]) {
      const a = V(pivot.x + dx, pivot.y + 0.075, 1.345), b = a.clone().setZ(1.405);
      g54.add(mesh(cylinderBetween(a, b, 0.0115, 0.0115, 14), imat('aluminium'), 'master_cylinder'));
      const res = mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.03, 12), imat('plastic'), 'brake_reservoir');
      res.position.copy(a).add(V(dx > 0 ? 0 : -0.04, 0.012, 0.035));
      g54.add(res);
      mcs.push(b, a.clone().add(V(0, 0.0115, 0.004)));
    }
    { const t = new THREE.Group(); t.add(g54); nudgeInside(g54, container, 0.004, 30, (p) => V(0, 0.42, Math.min(1.36, p.z))); t.remove(g54); }
    g54.updateMatrix();
    const mc = mcs.map((p) => p.clone().applyMatrix4(g54.matrix));
    parts.push({ id: 54, node: g54, explode: V(0, 0.55, 0.55) });

    const g53 = new THREE.Group();
    const line = (pts: THREE.Vector3[], name = 'brake_line') => mesh(tube(pts, 0.0032, Math.max(16, pts.length * 12), 6), steel, name);
    // keep a line inside the monocoque (cockpit)
    const conform = (m: THREE.Mesh) => { m.geometry = conformInside(m.geometry, new THREE.Matrix4(), container, 0.003, 14); return m; };
    const sleeve = (a: THREE.Vector3, b: THREE.Vector3, why: string) => { const m = mesh(cylinderBetween(a, b, 0.008, 0.008, 8), imat('rubber'), 'line_grommet'); m.userData.passThrough = why; return m; };
    // front circuit: master (front) → through the footwell front wall → tee in the front bay → unions → hoses
    const f0 = mc[0];
    const wallA = V(0.03, f0.y, 1.4), wallB = V(0.03, f0.y, 1.585);
    g53.add(line([f0, f0.clone().add(V(0.004, 0, 0.006)), wallA.clone().add(V(0, 0, -0.004)), wallA]));
    g53.add(sleeve(wallA.clone().add(V(0, 0, -0.005)), wallB, 'the front brake line passes through a bulkhead union in the footwell front wall'));
    const tee = V(0.03, 0.41, 1.78);
    g53.add(line([wallB, V(0.03, wallB.y, 1.64), V(0.03, 0.405, 1.72), tee]));
    g53.add(mesh(roundedBox(0.02, 0.016, 0.02, 0.004, 0.001).translate(tee.x, tee.y, tee.z), imat('anodBlue'), 'brake_tee'));
    const skinX = (side: number, y: number, z: number) => { const d = castDist(shell, V(side * 1.2, y, z), V(-side, 0, 0), 1.2); return Number.isFinite(d) ? 1.2 - d : 0.19; };
    for (const c of corners.filter((k) => k.axle === 'front')) {
      const y = 0.5, z = 1.74, ux = c.side * (skinX(c.side, y, z) + 0.012);
      const inner = V(ux - c.side * 0.065, y, z);
      g53.add(line([tee, V(c.side * 0.09, 0.415, 1.78), V(c.side * 0.135, 0.475, 1.765), V(c.side * 0.142, 0.497, 1.745), inner]));
      const u = mesh(cylinderBetween(inner.clone().setX(ux - c.side * 0.07), V(ux + c.side * 0.008, y, z), 0.007, 0.007, 10), imat('anodBlue'), 'brake_union');
      u.userData.passThrough = 'the brake line union passes through the chassis side';
      g53.add(u);
      const hose = new Link(imat('wireBlack'), 'brake_hose', 0.0045, 0.0045, 6);
      hose.mesh.userData.exterior = 'flexible brake hose to the caliper';
      g53.add(hose.mesh);
      hoses.push({ link: hose, union: V(ux + c.side * 0.008, y, z), c });
    }
    // rear feed: master (rear) → down the cockpit's right side → into the right sidepod → under the electronics and
    // the oil cooler → along the engine's right side → the brake-by-wire unit (phase 7)
    // (from the rear master's back port, over the pedals)
    const r0 = mc[3];
    const pts1 = [r0, r0.clone().add(V(-0.006, 0.006, -0.004)), V(-0.004, 0.418, 1.338), V(-0.035, 0.44, 1.325), V(-0.072, 0.52, 1.27), V(-0.075, 0.4, 1.18), V(-0.07, 0.345, 1.12), V(-0.08, 0.3, 1.02), V(-0.09, 0.25, 0.9), V(-0.1, 0.24, 0.75), V(-0.185, 0.25, 0.6), V(-0.2, 0.25, 0.42), V(-0.2, 0.25, 0.35)];
    g53.add(conform(line(pts1)));
    g53.add(sleeve(V(-0.198, 0.25, 0.35), V(-0.32, 0.25, 0.35), 'the rear brake line passes through a grommet in the chassis side'));
    g53.add(line([V(-0.318, 0.25, 0.35), V(-0.312, 0.245, 0.2), V(-0.312, 0.2, 0.0), V(-0.31, 0.13, -0.15), V(-0.3, 0.12, -0.4), V(-0.23, 0.12, -0.65), V(-0.2, 0.13, -0.9), V(-0.2, 0.14, -1.15), V(-0.165, 0.2, -1.275)]));
    parts.push({ id: 53, node: g53, explode: V(0, 0.8, 0.35) });
  }

  // ---- motion + heat
  const heat = { front: 0, rear: 0 };
  let demoT = 0;
  const update = (s: { brake: number; speed: number; dt: number }) => {
    const dt = Math.min(0.1, Math.max(0, s.dt || 0));
    for (const c of corners) {
      if (!c.anchor) { c.anchor = byName('wheelAnchor_' + c.key); c.steer = byName('steerPivot_' + c.key); c.spin = byName('spinPivot_' + c.key); }
      const pos = c.anchor ? c.anchor.position : c.rest, steer = c.axle === 'front' && c.steer ? c.steer.rotation.y : 0;
      c.disc.position.copy(pos); c.disc.rotation.y = steer;
      (c.disc.userData.spinNode as THREE.Object3D).rotation.x = c.spin ? c.spin.rotation.x : 0;
      c.cal.position.copy(pos); c.cal.rotation.y = steer;
    }
    if (garage) g52.children.forEach((p, i) => { p.position.copy(corners[i].cal.position); p.rotation.y = corners[i].cal.rotation.y; });
    for (const h of hoses) {
      const local = V(-0.135 * h.c.side, 0.12, -0.1).applyAxisAngle(new THREE.Vector3(0, 1, 0), h.c.cal.rotation.y).add(h.c.cal.position);
      h.link.set(h.union, local);
    }
    // heat: brake pressure × speed in, speed-dependent cooling out (front discs work harder)
    let target: { front: number; rear: number } | null = null;
    if (garage) {
      demoT += dt;
      const ph = (demoT % 6) / 6;   // 1 s hard stop every 6 s, then cooling
      if (ph < 0.17) target = { front: 1, rear: 0.8 };
    }
    for (const axle of ['front', 'rear'] as const) {
      const share = axle === 'front' ? 1 : 0.75;
      const v = Math.abs(s.speed || 0);
      const inRate = garage ? (target ? 1.6 * target[axle] : 0) : s.brake * Math.min(1.3, v / 60) * 0.9 * share;
      const outRate = (0.08 + v * 0.0025) * (garage ? 3 : 1);
      heat[axle] = THREE.MathUtils.clamp(heat[axle] + (inRate - outRate * heat[axle]) * dt, 0, 1);
      const hold = (globalThis as { __brakeHeat?: number }).__brakeHeat;   // dev: fixed heat for screenshots
      if (import.meta.env.DEV && hold !== undefined) heat[axle] = hold * share;
      const t = heat[axle];
      const m = discMat[axle];
      // dull red → orange (kept below white after tone mapping)
      m.emissiveIntensity = t < 0.25 ? 0 : Math.pow((t - 0.25) / 0.75, 1.3) * 1.05;
      m.emissive.setRGB(1, 0.1 + 0.3 * t, 0.015 + 0.03 * t);
    }
  };
  update({ brake: 0, speed: 0, dt: 0 });
  void merge;
  return { parts, update };
}
