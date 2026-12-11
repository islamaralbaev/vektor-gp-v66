/**
 * PHASE 7 — Rear section (parts 43–49) of Bolid 2026 v2, in car body space (+Z forward, +Y up, +X = the car's left).
 * The rear axle is at z −1.713; behind the gearbox (ends z −1.6) and the differential the model has a narrow crash box
 * (x ±0.05 … 0.09, y 0.35 … 0.51) that carries the wing pylon and ends at the rain light (z −2.67).
 *
 *   43 Rear wing          the model's wing (main plane, end plates, beam wing) and pylon + titanium pylon bolts into
 *                         the crash structure and the wing's mounting brackets
 *   44 Rear suspension    per side: upright with a hub-carrier ring (the driveshaft passes through), upper / lower
 *                         wishbones from clevises on the bodywork, toe link, pushrod through a gaiter to a rocker on the
 *                         gearbox flank (turns in the y-z plane), damper along the casing, heave damper behind the casing
 *   45 Rear brake system  rear brake-cooling ducts and drums on the uprights, caliper mounting bosses
 *                         (discs / calipers / pads for all four wheels follow in phase 8)
 *   46 Brake-by-wire      rear brake pressure modulator (valve block + motor + controller) on the gearbox's right flank,
 *                         lines to unions on the bodywork, flexible hoses to the uprights
 *   47 Diffuser           the model's diffuser + titanium stays from the crash structure to its roof
 *   48 Exhaust outlet     tailpipe from the downpipe flange into the model's exhaust tube (above the crash box), with
 *                         the wastegate pipes joining it, and an inconel outlet tip
 *   49 Rear crash structure  carbon crash box fitted inside the model's (ray casts), bolted to the gearbox; rain light
 *
 * Moving: uprights / ducts follow each rear wheel's travel; wishbones, pushrods, toe links and brake hoses re-aim;
 * the rockers turn. Garage only.
 */
import * as THREE from 'three';
import { imat } from './materials';
import { cylinderBetween, merge, roundedBox, tube } from './shapes';
import { castDist, surfaces, type Surface } from './fit';
import { fitShell, type BuiltPart, type TubSeg } from './cockpit';
import { Link, SlotLink } from './front';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, name = '') => { const o = new THREE.Mesh(g, m); o.name = name; return o; };
const lod = (high: THREE.Object3D, low: THREE.Object3D, dist = 3) => { const l = new THREE.LOD(); l.addLevel(high, 0); l.addLevel(low, dist); return l; };

// rear upright pick-ups (left corner, x = outwards; the right one mirrors x), wheel-centre space
const UBJ = V(-0.15, 0.2, 0), LBJ = V(-0.155, -0.17, 0), PUSH = V(-0.16, -0.12, 0.02), TOE = V(-0.15, 0.09, -0.11);
const CAL = V(-0.13, 0.12, -0.08);   // brake hose union on the caliper boss
const mirror = (p: THREE.Vector3, side: number) => V(p.x * side, p.y, p.z);

function buildUpright(side: number, low: boolean) {
  const S = (x: number, y: number, z: number) => V(x * side, y, z);
  const r = low ? 6 : 10;
  const ti = imat('titanium'), steel = imat('steel');
  const g = new THREE.Group();
  // hub-carrier ring around the driveshaft's outer joint
  g.add(mesh(new THREE.TorusGeometry(0.058, 0.014, low ? 6 : 10, low ? 14 : 26).rotateY(Math.PI / 2).translate(-0.15 * side, 0, 0), imat('aluminium'), 'hub_carrier'));
  g.add(mesh(merge([
    cylinderBetween(S(-0.152, 0.065, 0), mirror(UBJ, side), 0.02, 0.012, r),
    cylinderBetween(S(-0.155, -0.065, 0), mirror(LBJ, side), 0.022, 0.014, r),
    cylinderBetween(S(-0.15, 0.04, -0.05), mirror(TOE, side), 0.014, 0.01, r),
    cylinderBetween(S(-0.157, -0.06, 0.03), mirror(PUSH, side), 0.012, 0.01, r),
    cylinderBetween(S(-0.15, 0.06, -0.04), mirror(CAL, side), 0.016, 0.014, r),
  ]), ti, 'upright'));
  for (const p of [UBJ, LBJ, TOE, PUSH]) {
    const s = mesh(new THREE.SphereGeometry(p === PUSH ? 0.011 : 0.014, r, low ? 4 : 8), steel, 'ball_joint');
    s.position.copy(mirror(p, side));
    g.add(s);
  }
  return g;
}

/** rear brake duct: inlet scoop low at the front of the upright, drum band and back plate inside the rim */
function buildRearDuct(side: number, low: boolean) {
  const S = (x: number, y: number, z: number) => V(x * side, y, z);
  const c = imat('carbonDS'), seg = low ? 14 : 30;
  const band = new THREE.CylinderGeometry(0.19, 0.19, 0.09, seg, 1, true).rotateZ(Math.PI / 2).translate(-0.08 * side, 0, 0);
  const plate = new THREE.RingGeometry(0.08, 0.19, seg, 1).rotateY(Math.PI / 2).translate(-0.125 * side, 0, 0);
  const scoop = new THREE.CylinderGeometry(0.03, 0.022, 0.1, low ? 8 : 14, 1, true).rotateX(Math.PI / 2).translate(-0.2 * side, 0.1, 0.1);
  const hose = cylinderBetween(S(-0.2, 0.1, 0.05), S(-0.125, 0.1, 0.02), 0.018, 0.018, low ? 6 : 10, true);
  const g = new THREE.Group();
  const duct = mesh(merge([band, plate, scoop, hose]), c, 'rear_brake_duct');
  duct.userData.xray = true;
  g.add(duct);
  g.add(mesh(roundedBox(0.03, 0.06, 0.05, 0.008, 0.001).translate(-0.12 * side, 0.1, -0.06), imat('titanium'), 'caliper_boss'));
  return g;
}

export interface RearParts { parts: BuiltPart[]; update(): void; adopt: { node: THREE.Object3D; id: number; v: THREE.Vector3 }[] }

interface Corner { key: 'RL' | 'RR'; side: number; rest: THREE.Vector3; up: THREE.Group; duct: THREE.Group; anchor: THREE.Object3D | null }

export function buildRear(body: THREE.Object3D, byName: (n: string) => THREE.Object3D | null, shell: Surface[], anchorsPos: Partial<Record<'RL' | 'RR', THREE.Vector3>>): RearParts {
  const parts: BuiltPart[] = [];
  const adopt: RearParts['adopt'] = [];
  const steel = imat('steel'), ti = imat('titanium'), carbon = imat('carbon'), inc = imat('inconel');

  // ---- the model's simple rear suspension and its pick-up bars are replaced
  for (const k of ['RL', 'RR']) { const o = byName('suspension_' + k); if (o) { o.visible = false; o.userData.replaced = true; } }
  // (its pieces around the wheel were moved onto the uprights when the car was built: they are replaced by the ducts
  // and uprights below too — left visible they stayed behind in the exploded view like a copy of parts 44 / 45)
  for (const k of ['RL', 'RR']) {
    const a = byName('uprightPivot_' + k);
    a?.traverse((o) => { if (/^suspension_R[LR]_/.test(o.name)) { o.visible = false; o.userData.replaced = true; } });
  }
  for (const n of ['chassis_20', 'chassis_21', 'engine_cover_12']) { const o = byName(n); if (o) { o.visible = false; o.userData.replaced = true; } }

  // ---- 49 rear crash structure (inside the model's crash box) + bolts to the gearbox, rain light
  {
    const seg: TubSeg = { z0: -2.64, z1: -1.8, yc: 0.43, xMax: 0.085, yMax: 0.505, yMinAt: () => 0.362, frac: 0.5, rearPlate: true, frontPlate: true, wall: 0.01, inset: 0.003, closed: true };
    const hi = mesh(fitShell(shell, [seg], false).geometry, carbon, 'rear_crash_structure');
    const lo = mesh(fitShell(shell, [seg], true).geometry, carbon, 'rear_crash_structure_lod');
    hi.userData.xray = true; lo.userData.xray = true;
    const g = new THREE.Group();
    g.add(lod(hi, lo));
    for (const [x, y] of [[0.045, 0.375], [-0.045, 0.375], [0.045, 0.335], [-0.045, 0.335]]) {
      const b = mesh(cylinderBetween(V(x, y, -1.598), V(x, y, -1.81), 0.0065, 0.0065, 8), steel, 'crash_structure_bolt');
      b.userData.passThrough = 'the crash structure is bolted to the gearbox casing through the bodywork bulkhead';
      g.add(b);
    }
    parts.push({ id: 49, node: g, explode: V(0, 0.1, -0.85) });
    const rl = byName('rain_light');
    if (rl) adopt.push({ node: rl, id: 49, v: V(0, 0.1, -0.85) });
  }

  // ---- 43 rear wing: the model's wing + pylon; pylon bolts and wing brackets
  {
    const g = new THREE.Group();
    for (const z of [-1.95, -2.05, -2.15]) {
      const b = mesh(cylinderBetween(V(0.03, 0.47, z), V(0.03, 0.54, z), 0.005, 0.005, 8), ti, 'pylon_bolt');
      const b2 = mesh(cylinderBetween(V(-0.03, 0.47, z), V(-0.03, 0.54, z), 0.005, 0.005, 8), ti, 'pylon_bolt');
      b.userData.passThrough = b2.userData.passThrough = 'the wing pylon is bolted down into the crash structure';
      g.add(b, b2);
    }
    for (const z of [-2.08, -2.26]) {
      const br = mesh(roundedBox(0.05, 0.03, 0.04, 0.006, 0.001), ti, 'wing_bracket');
      br.position.set(0, 0.805, z);
      br.userData.passThrough = 'bracket joining the pylon to the main plane';
      g.add(br);
    }
    parts.push({ id: 43, node: g, explode: V(0, 0.75, -0.45) });
    const wing = byName('rear_wing'), pylon = byName('engine_cover_9');
    if (wing) adopt.push({ node: wing, id: 43, v: V(0, 0.75, -0.45) });
    if (pylon) adopt.push({ node: pylon, id: 43, v: V(0, 0.75, -0.45) });
  }

  // ---- 48 exhaust outlet: tailpipe from the downpipe flange into the model's exhaust tube
  {
    const g = new THREE.Group();
    g.add(mesh(tube([V(0, 0.465, -1.545), V(0, 0.48, -1.6), V(0, 0.545, -1.655), V(0, 0.578, -1.685)], 0.032, 40, 14), inc, 'tailpipe'));
    const inTube = mesh(cylinderBetween(V(0, 0.578, -1.682), V(0, 0.5875, -1.82), 0.028, 0.028, 14), inc, 'tailpipe');
    inTube.userData.passThrough = 'the tailpipe slides into the exhaust tube moulded in the engine cover';
    g.add(inTube);
    // the outlet tip at the tube's end
    const tip = mesh(cylinderBetween(V(0, 0.5875, -2.395), V(0, 0.5875, -2.438), 0.03, 0.031, 18, true), inc, 'outlet_tip');
    tip.userData.passThrough = 'the outlet tip sits in the exhaust tube\'s mouth';
    g.add(tip);
    parts.push({ id: 48, node: g, explode: V(0, 0.45, -0.3) });
    const tubeNode = byName('engine_cover_3');
    if (tubeNode) adopt.push({ node: tubeNode, id: 48, v: V(0, 0.45, -0.3) });
  }

  // ---- 47 diffuser: the model's diffuser + stays from the crash structure to its roof
  {
    const g = new THREE.Group();
    const dif = surfaces(body, [byName('diffuser')]);
    for (const [x, z] of [[0.045, -2.12], [-0.045, -2.12], [0.045, -2.38], [-0.045, -2.38]]) {
      const top = 0.34 - castDist(dif, V(x, 0.34, z), V(0, -1, 0), 0.4);
      if (!Number.isFinite(top) || top > 0.34) continue;
      const s = mesh(cylinderBetween(V(x, top + 0.003, z), V(x, 0.352, z), 0.006, 0.006, 8), ti, 'diffuser_stay');
      s.userData.exterior = 'stay between the crash structure and the diffuser roof';
      g.add(s);
    }
    parts.push({ id: 47, node: g, explode: V(0, -0.02, -0.95) });
    const d = byName('diffuser');
    if (d) adopt.push({ node: d, id: 47, v: V(0, -0.02, -0.95) });
  }

  // ---- corners (44 uprights, 45 ducts) in each rear wheel's frame
  const corners: Corner[] = [];
  const g44 = new THREE.Group(), g45 = new THREE.Group(), g46 = new THREE.Group();
  const extrasMove: { obj: THREE.Object3D; v: THREE.Vector3 }[] = [];
  for (const [key, side] of [['RL', 1], ['RR', -1]] as const) {
    const rest = (anchorsPos[key] ?? V(0.777 * side, 0.363, -1.713)).clone();
    const up = new THREE.Group();
    up.add(lod(buildUpright(side, false), buildUpright(side, true)));
    up.position.copy(rest);
    g44.add(up);
    const duct = new THREE.Group();
    duct.add(lod(buildRearDuct(side, false), buildRearDuct(side, true)));
    duct.position.copy(rest);
    const mover = new THREE.Group(); mover.add(duct); g45.add(mover);
    extrasMove.push({ obj: mover, v: V(0.45 * side, 0.1, -0.15) });
    for (const o of [up, duct]) o.traverse((m) => { if ((m as THREE.Mesh).isMesh) m.userData.exterior = 'inside the wheel'; });
    corners.push({ key, side, rest, up, duct, anchor: null });
  }
  const atCorner = (c: Corner, p: THREE.Vector3) => mirror(p, c.side).add(c.up.position);
  const slotEnds = (a: THREE.Vector3, b: THREE.Vector3): [THREE.Vector3, THREE.Vector3] => {
    const L = a.distanceTo(b), dir = b.clone().sub(a).normalize(), d = castDist(shell, a, dir, L);
    if (!Number.isFinite(d)) return [a.clone().lerp(b, 0.97), a.clone().lerp(b, 0.98)];
    let e = d;
    for (let k = 0; k < 4; k++) { const t = castDist(shell, a.clone().addScaledVector(dir, e + 0.002), dir, 0.05); if (!Number.isFinite(t)) break; e += 0.002 + t; }
    return [a.clone().addScaledVector(dir, Math.max(0, d - 0.025)), a.clone().addScaledVector(dir, Math.min(L * 0.98, e + 0.025))];
  };
  const skinX = (side: number, y: number, z: number) => {
    let x = 0;
    for (const dy of [-0.014, 0, 0.014]) for (const dz of [-0.016, 0, 0.016]) {
      const d = castDist(shell, V(side * 1.2, y + dy, z + dz), V(-side, 0, 0), 1.2);
      if (Number.isFinite(d)) x = Math.max(x, 1.2 - d);
    }
    return x;
  };

  // ---- 44 wishbones + toe link (clevises on the bodywork)
  const legs: { link: Link; inner: THREE.Vector3; c: Corner; joint: THREE.Vector3 }[] = [];
  const pickups: [number, number, THREE.Vector3][] = [[0.52, -1.3, UBJ], [0.52, -1.62, UBJ], [0.24, -1.25, LBJ], [0.24, -1.6, LBJ], [0.45, -1.86, TOE]];
  for (const c of corners) for (const [y, z, joint] of pickups) {
    const x = skinX(c.side, y, z);
    const cx = c.side * (x + 0.015);
    const clevis = mesh(roundedBox(0.022, 0.026, 0.032, 0.005, 0.001), ti, 'wishbone_clevis');
    clevis.position.set(cx, y, z);
    clevis.userData.exterior = 'bolted to the outside of the bodywork';
    g44.add(clevis);
    for (const dz of [-0.009, 0.009]) {
      const bolt = mesh(cylinderBetween(V(cx, y, z + dz), V(cx - c.side * 0.05, y, z + dz), 0.003, 0.003, 6), steel, 'clevis_bolt');
      bolt.userData.passThrough = 'clevis bolts run through the bodywork into the gearbox casing / crash structure';
      g44.add(bolt);
    }
    const link = joint === TOE ? new Link(steel, 'toe_link', 0.009, 0.009, 10) : new Link(carbon, 'wishbone_leg', 0.016, 0.0055, 10);
    link.mesh.userData.exterior = 'between the bodywork and the upright';
    g44.add(link.mesh);
    legs.push({ link, inner: V(cx, y, z), c, joint });
  }

  // ---- rockers on the gearbox flanks (turn about X), dampers forward along the casing, heave damper behind it
  const ARM_PUSH = V(0, -0.04, 0.012), ARM_DAMP = V(0, 0.03, 0.03), ARM_HEAVE = V(0, 0.035, -0.115);
  const rockers: { g: THREE.Group; c: CornerState; pivot: THREE.Vector3; push: SlotLink; damper: [Link, Link]; dMount: THREE.Vector3 }[] = [];
  type CornerState = Corner;
  for (const c of corners) {
    const pivot = V(0.152 * c.side, 0.335, -1.5);
    const g = new THREE.Group();
    g.position.copy(pivot);
    const shape = new THREE.Shape();
    // corners at the push (down), damper (up-forward) and heave (up-back) arms, in (z, y)
    shape.moveTo(0.012, -0.04); shape.lineTo(0.03, 0.03); shape.lineTo(-0.115, 0.035); shape.closePath();
    const rg = new THREE.ExtrudeGeometry(shape, { depth: 0.01, bevelEnabled: true, bevelSize: 0.007, bevelThickness: 0.002, bevelSegments: 2, curveSegments: 4 });
    // shape in the (z, y) plane: extrude along x
    rg.translate(0, 0, -0.005).rotateY(Math.PI / 2);
    g.add(mesh(rg, ti, 'rocker'));
    g.add(mesh(cylinderBetween(V(-0.016, 0, 0), V(0.016, 0, 0), 0.01, 0.01, 12), steel, 'rocker_pivot'));
    g44.add(g);
    const tb = mesh(cylinderBetween(pivot, pivot.clone().setX(0.125 * c.side), 0.007, 0.007, 8), steel, 'torsion_bar');
    tb.userData.embedded = 'casing';
    g44.add(tb);
    const a = atCorner(c, PUSH), b = pivot.clone().add(ARM_PUSH);
    const [p1, p2] = slotEnds(a, b);
    const push = new SlotLink(p1, p2, new Link(carbon, 'pushrod', 0.0095, 0.0095, 10), new Link(imat('rubber'), 'pushrod_gaiter', 0.016, 0.016, 10, true), new Link(carbon, 'pushrod', 0.0095, 0.0095, 10), 'the pushrod enters the bodywork through a gaiter');
    push.outer.mesh.userData.exterior = 'pushrod from the upright to the bodywork';
    g44.add(...push.meshes());
    const dMount = V(0.155 * c.side, 0.35, -1.3);
    const shaft = new Link(steel, 'damper_shaft', 0.0055, 0.0055, 8), dbody = new Link(imat('anodBlue'), 'damper', 0.015, 0.015, 12);
    g44.add(shaft.mesh, dbody.mesh);
    const mount = mesh(roundedBox(0.024, 0.024, 0.02, 0.005, 0.001), imat('anodGold'), 'damper_mount');
    mount.position.copy(dMount).add(V(0, 0, 0.012));
    g44.add(mount);
    rockers.push({ g, c, pivot, push, damper: [shaft, dbody], dMount });
  }
  const heave = [new Link(steel, 'heave_shaft', 0.005, 0.005, 8), new Link(imat('anodRed'), 'heave_damper', 0.013, 0.013, 12)];
  g44.add(heave[0].mesh, heave[1].mesh);
  parts.push({ id: 44, node: g44, explode: V(0, 0.55, -0.2) });
  parts.push({ id: 45, node: g45, explode: V(0, 0, 0) });

  // ---- 46 brake-by-wire: modulator on the gearbox's right flank, lines to unions on the bodywork, hoses to the uprights
  const hoses: { link: Link; union: THREE.Vector3; c: Corner }[] = [];
  {
    const at = V(-0.165, 0.24, -1.33);
    const unit = new THREE.Group();
    unit.add(mesh(roundedBox(0.04, 0.07, 0.1, 0.008, 0.002), imat('aluminium'), 'bbw_valve_block'));
    unit.add(mesh(cylinderBetween(V(0, 0.035, 0.02), V(0, 0.07, 0.02), 0.014, 0.014, 12), imat('anodGold'), 'bbw_motor'));
    unit.add(mesh(roundedBox(0.03, 0.04, 0.05, 0.006, 0.001).translate(0, -0.005, -0.075), imat('carbonMatte'), 'bbw_controller'));
    unit.position.copy(at);
    g46.add(unit);
    for (const c of corners) {
      const y = 0.2, z = -1.42;
      const ux = c.side * (skinX(c.side, y, z) + 0.012);
      const union = V(ux, y, z);
      const u = mesh(cylinderBetween(union.clone().setX(ux - c.side * 0.07), union.clone().setX(ux + c.side * 0.008), 0.007, 0.007, 10), imat('anodBlue'), 'brake_union');
      u.userData.passThrough = 'the brake line union passes through the bodywork';
      g46.add(u);
      // hard line from the modulator to the union (the left one runs under the gearbox casing)
      const inner = union.clone().setX(ux - c.side * 0.065);
      const pts = c.side < 0
        ? [at.clone().add(V(0, -0.02, -0.05)), V(-0.138, 0.205, -1.415), inner]
        : [at.clone().add(V(0.02, -0.035, -0.02)), V(-0.1, 0.085, -1.37), V(0.1, 0.085, -1.4), V(0.137, 0.13, -1.42), inner];
      g46.add(mesh(tube(pts, 0.0035, 40, 6), steel, 'bbw_line'));
      const hose = new Link(imat('wireBlack'), 'brake_hose', 0.0045, 0.0045, 6);
      hose.mesh.userData.exterior = 'flexible brake hose to the upright';
      g46.add(hose.mesh);
      hoses.push({ link: hose, union: union.clone().setX(ux + c.side * 0.008), c });
    }
    parts.push({ id: 46, node: g46, explode: V(-0.5, 0.35, -0.3) });
  }

  // ---- motion
  const travelOf = (c: Corner) => (c.anchor ? c.anchor.position.y - ((c.anchor.userData.rest as number | undefined) ?? c.rest.y) : 0);
  const update = () => {
    for (const c of corners) {
      if (!c.anchor) c.anchor = byName('wheelAnchor_' + c.key);
      const pos = c.anchor ? c.anchor.position : c.rest;
      c.up.position.copy(pos); c.duct.position.copy(pos);
    }
    for (const l of legs) l.link.set(l.inner, atCorner(l.c, l.joint));
    const heaveEnds: THREE.Vector3[] = [];
    for (const r of rockers) {
      // wheel up → pushrod pushes the lower arm up/forward: the rocker turns about X
      const th = THREE.MathUtils.clamp(travelOf(r.c), -0.04, 0.04) * 9;
      r.g.rotation.x = th;
      const arm = (v: THREE.Vector3) => v.clone().applyAxisAngle(new THREE.Vector3(1, 0, 0), th).add(r.pivot);
      r.push.set(atCorner(r.c, PUSH), arm(ARM_PUSH));
      const top = arm(ARM_DAMP), mid = top.clone().lerp(r.dMount, 0.45);
      r.damper[0].set(top, mid); r.damper[1].set(mid.clone().lerp(top, 0.15), r.dMount);
      heaveEnds.push(arm(ARM_HEAVE));
    }
    if (heaveEnds.length === 2) {
      const m = heaveEnds[0].clone().lerp(heaveEnds[1], 0.42);
      heave[0].set(heaveEnds[0], m); heave[1].set(m.clone().lerp(heaveEnds[0], 0.1), heaveEnds[1]);
    }
    for (const h of hoses) h.link.set(h.union, atCorner(h.c, CAL));
  };
  update();
  for (const e of extrasMove) adopt.push({ node: e.obj, id: -1, v: e.v });
  return { parts, update, adopt };
}
