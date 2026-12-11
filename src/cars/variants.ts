/**
 * Visible Car Builder variants and the moving active-aero flaps, built from the car model's own nodes.
 *
 * Variants: for every visual category the part on the default build is the untouched model; the other options are
 * modified copies of the same geometry (smooth displacement fields in car units, so there are no seams between
 * regions). Deformed geometries are cached and shared by every car with the same choice (garage, race, AI,
 * multiplayer, ghost).
 *
 * Active aero: the rear wing's two upper elements and the front wing's two upper flaps are moved into their own
 * pivot groups on their hinge lines (leading edges). Straight mode rotates them (rear ≈ 28°, front ≈ 12°, 0.25 s
 * eased) and lights a blue LED strip on both rear-wing endplates.
 *
 * Car units: +Z forward, +Y up, +X = the car's left, origin on the ground under the centre of gravity.
 */
import * as THREE from 'three';
import type { PartChoice } from './parts';
import { ACTIVE_AERO, type AeroMechId } from '../physics/carParams';
import { aeroAngleShare } from '../physics/model';
import { buildFrontActuators, buildRearMech, fitBetween, type AeroLink } from './activeAero';

const S = (a: number, b: number, t: number) => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };
const win = (v: number, a: number, b: number, f: number) => S(a - f, a, v) * (1 - S(b, b + f, v));
const isMesh = (o: THREE.Object3D): o is THREE.Mesh => (o as THREE.Mesh).isMesh === true;

type Field = (p: THREE.Vector3) => void;

/* ------------------------------------------------------------------ body regions */

const NOSE: Record<string, Field | null> = {
  stepped: null,
  long: (p) => { const w = S(1.55, 3.3, p.z) * (1 - S(0.35, 0.5, Math.abs(p.x))); p.x *= 1 - 0.42 * w; p.y -= 0.05 * w; p.z += 0.4 * w; },
  high: (p) => { const w = S(1.5, 3.3, p.z) * (1 - S(0.4, 0.55, Math.abs(p.x))); p.x *= 1 + 0.6 * w; p.y += 0.16 * w * S(0.05, 0.2, p.y); p.z -= 0.18 * w; },
};
const sidepodW = (p: THREE.Vector3) => S(0.3, 0.42, Math.abs(p.x)) * win(p.z, -1.25, 0.65, 0.25) * S(0.1, 0.16, p.y) * (1 - S(0.72, 0.8, p.y));
const SIDEPODS: Record<string, Field | null> = {
  bulky: null,
  slim: (p) => { const w = sidepodW(p); const ax = Math.abs(p.x); p.x = Math.sign(p.x) * (ax - 0.24 * w * S(0.35, 0.8, ax)); p.y -= 0.1 * w * S(0.3, 0.6, p.y); },
  undercut: (p) => { const w = sidepodW(p); const ax = Math.abs(p.x); p.x = Math.sign(p.x) * (ax - 0.3 * w * (1 - S(0.2, 0.5, p.y)) * S(0.38, 0.6, ax)); p.y += 0.05 * w * S(0.45, 0.65, p.y); },
};
const COVER: Record<string, Field | null> = {
  short: null,
  fin: (p) => {
    const w = (1 - S(0.025, 0.11, Math.abs(p.x))) * win(p.z, -2.0, -0.3, 0.15) * S(0.74, 0.88, p.y);
    p.y += 0.2 * w * (1 - S(-1.0, -0.3, p.z));
  },
  louvre: (p) => {
    // cooling louvres: a row of raised slats on both shoulders of the engine cover
    const ax = Math.abs(p.x);
    const w = S(0.1, 0.18, ax) * (1 - S(0.42, 0.52, ax)) * win(p.z, -1.5, -0.35, 0.12) * S(0.45, 0.58, p.y);
    p.y += 0.085 * Math.max(0, Math.sin((p.z + 3) * 24)) * w;
    p.x *= 1 + 0.08 * w;
  },
};
const FLOOR: Record<string, Field | null> = {
  standard: null,
  aggressive: (p) => {
    const ramp = Math.min(1, Math.max(0, (-1.25 - p.z) / 1.1));
    p.y += 0.14 * ramp * S(0.085, 0.13, p.y) * (1 - S(0.36, 0.44, p.y));
    const edge = S(0.72, 0.9, Math.abs(p.x)) * win(p.z, 0.6, 1.55, 0.15) * (1 - S(0.3, 0.4, p.y));
    p.x *= 1 + 0.05 * edge;
    p.y += 0.06 * edge * S(0.08, 0.12, p.y);
  },
  raised: (p) => {
    const low = 1 - S(0.3, 0.38, p.y);
    p.y += 0.06 * low;
    const ramp = Math.min(1, Math.max(0, (-1.25 - p.z) / 1.1));
    p.y -= 0.12 * ramp * S(0.14, 0.19, p.y) * (1 - S(0.36, 0.44, p.y));
  },
};

/* ------------------------------------------------------------------ wings */

const DEG = Math.PI / 180;

/* ------------------------------------------------------------------ geometry cache */

const cache = new Map<string, THREE.BufferGeometry>();
function deformed(g: THREE.BufferGeometry, key: string, m: THREE.Matrix4, field: Field) {
  const k = g.uuid + '|' + key;
  let out = cache.get(k);
  if (out) return out;
  out = g.clone();
  const inv = m.clone().invert(), a = out.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3();
  for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i).applyMatrix4(m); field(v); v.applyMatrix4(inv); a.setXYZ(i, v.x, v.y, v.z); }
  a.needsUpdate = true;
  out.computeBoundingBox(); out.computeBoundingSphere();
  out.userData.shared = true;
  cache.set(k, out);
  return out;
}

/** Matrix from a mesh's geometry space into `space` (car units). */
function meshToSpace(space: THREE.Object3D, m: THREE.Mesh) {
  space.updateMatrixWorld(true);
  return new THREE.Matrix4().multiplyMatrices(new THREE.Matrix4().copy(space.matrixWorld).invert(), m.matrixWorld);
}

/* ------------------------------------------------------------------ apply */

/** One moving flap: its pivot object (on the hinge, local X = hinge axis), rest orientation and full angle. */
export interface AeroFlap {
  obj: THREE.Object3D; base: THREE.Quaternion; deg: number; span: number;
  /** v62: the upper front flap rides on the one below it — its hinge is carried by the lower flap (a point of it), so
   *  the slot between the two stays closed while both turn flatter in straight mode */
  follow?: { lead: THREE.Object3D; anchor: THREE.Vector3; rest: THREE.Vector3; basePos: THREE.Vector3 };
}
export interface AeroRig {
  flaps: AeroFlap[];
  led: THREE.MeshBasicMaterial;
  t: number;          // 0 closed … 1 open (linear travel; the angle follows aeroAngleShare)
  /** seconds to open / close and the Macarena flip curve (v2 rear-wing mechanism) */
  time: number;
  flip: number;
  /** actuators / rods that follow the flaps */
  links: AeroLink[];
  /** "Aero debug": hinge lines + angle labels */
  debug: { lines: THREE.Object3D[]; labels: { sprite: THREE.Sprite; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; last: number }[] } | null;
}
export const AERO_REAR_DEG = 28;
export const AERO_FRONT_DEG = 12;
export const AERO_TIME = 0.25;

/** Blue LED strips on both rear-wing endplates (trailing edge), lit in straight mode. */
function addLed(parent: THREE.Object3D | null, wing: THREE.Object3D | null, ghost: boolean) {
  const led = new THREE.MeshBasicMaterial({ color: '#2f8cff', transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
  if (!parent || !wing || ghost) return led;
  parent.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(parent.matrixWorld).invert();
  const bb = new THREE.Box3();
  wing.traverse((o) => {
    if (!isMesh(o)) return;
    o.geometry.computeBoundingBox();
    bb.union(o.geometry.boundingBox!.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)));
  });
  const geo = new THREE.BoxGeometry(0.014, 0.34, 0.02);
  for (const sx of [1, -1]) {
    const strip = new THREE.Mesh(geo, led);
    strip.name = 'aero_led';
    strip.userData.carPart = 'aero';
    strip.position.set(sx * (bb.max.x + 0.008), bb.max.y - 0.19, bb.min.z + 0.03);
    strip.renderOrder = 2;
    parent.add(strip);
  }
  return led;
}

/**
 * Animate the flaps towards open/closed and the LED strips. `t` (0..1 travel) comes from the physics when the car is
 * driven (the aero forces follow the same angle); otherwise the rig runs its own 0.25 s / 0.4 s travel.
 */
export function updateAero(rig: AeroRig, open: boolean, dt: number, t?: number) {
  rig.t = t ?? Math.min(1, Math.max(0, rig.t + (open ? 1 : -1) * dt / rig.time));
  const e = aeroAngleShare(rig.flip, rig.t);
  // each flap turns about its own local X (hinge) axis: rear per mechanism,
  // front − turns the flap flatter
  for (const f of rig.flaps) f.obj.quaternion.copy(f.base).multiply(TMP_Q.setFromAxisAngle(X_AXIS, e * f.deg * DEG));
  for (const f of rig.flaps) {
    const fl = f.follow;
    if (!fl) continue;
    TMP_V.copy(fl.anchor).applyQuaternion(fl.lead.quaternion).add(fl.lead.position).sub(fl.rest);
    f.obj.position.copy(fl.basePos).add(TMP_V);
  }
  for (const l of rig.links) l.update();
  rig.led.opacity = e;
  if (rig.debug) {
    rig.debug.labels.forEach((l, k) => {
      const ang = e * rig.flaps[k].deg;
      if (Math.abs(ang - l.last) < 0.25) return;
      l.last = ang;
      drawLabel(l.ctx, `${rig.flaps[k].obj.name} ${ang.toFixed(1)}°`);
      l.tex.needsUpdate = true;
    });
  }
}
const TMP_V = new THREE.Vector3();
const TMP_Q = new THREE.Quaternion();
const X_AXIS = new THREE.Vector3(1, 0, 0);

function drawLabel(ctx: CanvasRenderingContext2D, text: string) {
  ctx.clearRect(0, 0, 256, 48);
  ctx.fillStyle = 'rgba(8,10,14,0.8)'; ctx.fillRect(0, 0, 256, 48);
  ctx.fillStyle = '#ffd23f'; ctx.font = 'bold 22px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 25, 248);
}

/** "Aero debug": each flap's hinge axis as a line and its current angle as a label. */
export function setAeroDebug(rig: AeroRig, on: boolean) {
  if (!on) {
    if (rig.debug) {
      for (const o of rig.debug.lines) { o.removeFromParent(); (o as THREE.Line).geometry.dispose(); }
      for (const l of rig.debug.labels) { l.sprite.removeFromParent(); l.tex.dispose(); l.sprite.material.dispose(); }
      rig.debug = null;
    }
    return;
  }
  if (rig.debug) return;
  const lines: THREE.Object3D[] = [], labels: NonNullable<AeroRig['debug']>['labels'] = [];
  const mat = new THREE.LineBasicMaterial({ color: '#ff3b2f', depthTest: false, transparent: true });
  for (const f of rig.flaps) {
    const h = f.span / 2 + 0.05;
    const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-h, 0, 0), new THREE.Vector3(h, 0, 0)]);
    const line = new THREE.Line(g, mat);
    line.renderOrder = 20; line.name = 'aero_hinge'; line.userData.carPart = 'debug';
    f.obj.add(line);
    lines.push(line);
    const c = document.createElement('canvas'); c.width = 256; c.height = 48;
    const ctx = c.getContext('2d')!;
    drawLabel(ctx, `${f.obj.name} 0.0°`);
    const tex = new THREE.CanvasTexture(c);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    sprite.scale.set(0.5, 0.094, 1);
    sprite.position.set(0, 0.12 + 0.07 * (labels.length % 2), 0);
    sprite.renderOrder = 21; sprite.userData.carPart = 'debug';
    f.obj.add(sprite);
    labels.push({ sprite, ctx, tex, last: -999 });
  }
  rig.debug = { lines, labels };
}

/* ------------------------------------------------------------------ v2: built from separate parts */

/** v2 wing options: angle changes of each element about its own hinge / pivot (degrees) and scales. */
interface WingV2 { flap1: number; flap2: number; main: number; mainScaleY: number; chord: number }
const REAR_WING_V2: Record<string, WingV2 | null> = {
  medium: null,
  high: { flap1: 0, flap2: 12, main: 7, mainScaleY: 1.3, chord: 1.1 },   // taller main plane, steeper flap
  low: { flap1: 0, flap2: -12, main: -6, mainScaleY: 0.75, chord: 0.7 }, // flatter and thinner
};
const FRONT_WING_V2: Record<string, WingV2 | null> = {
  balanced: null,
  high: { flap1: 8, flap2: 12, main: 4, mainScaleY: 1.15, chord: 1.12 },
  low: { flap1: -6, flap2: -9, main: -3, mainScaleY: 0.85, chord: 0.8 },
};
/** rotate about the local X axis through the origin (the part's pivot / hinge) and scale the chord */
const localTurn = (deg: number, chord = 1, scaleY = 1): Field => (p) => {
  const c = Math.cos(deg * DEG), s = Math.sin(deg * DEG);
  const y = p.y * scaleY * chord, z = p.z * chord;
  p.y = y * c - z * s; p.z = y * s + z * c;
};

/**
 * Bolid 2026 v2: every Car Builder slot is a separate part (see cars/v2/assembly.ts). The default option is the
 * original part; the others are modified copies of it. Body fields are applied to the body family together (the
 * part and the parts it touches) so nothing opens a gap; wing elements are turned about their own hinges, so the
 * flaps keep their pivots and active aero works on every option.
 */
export function applyVariantsV2(body: THREE.Object3D, byName: (n: string) => THREE.Object3D | null, parts: PartChoice, ghost: boolean, flapDeg: Record<string, number>): AeroRig {
  const mechId = ((parts.aeroMech in ACTIVE_AERO.mechanisms) ? parts.aeroMech : 'top') as AeroMechId;
  const meshesOf = (o: THREE.Object3D | null) => { const l: THREE.Mesh[] = []; o?.traverse((m) => { if (isMesh(m)) l.push(m); }); return l; };
  // body family: nose, chassis, sidepods, engine cover, floor, diffuser
  const fields: [string, Field][] = [];
  for (const [cat, table] of [['nose', NOSE], ['sidepods', SIDEPODS], ['cover', COVER], ['floor', FLOOR]] as const) {
    const f = table[parts[cat]];
    if (f) fields.push([cat + ':' + parts[cat], f]);
  }
  if (fields.length) {
    const key = 'v2|' + fields.map(([k]) => k).join(',');
    const field: Field = (p) => { for (const [, f] of fields) f(p); };
    for (const n of ['chassis', 'nose', 'sidepod_L', 'sidepod_R', 'engine_cover', 'floor', 'diffuser']) {
      for (const m of meshesOf(byName(n))) m.geometry = deformed(m.geometry, key, meshToSpace(body, m), field);
    }
  }
  // wings: each element in its own frame
  const wing = (v: WingV2 | null, key: string, main: string, f1: string[], f2: string[]) => {
    if (!v) return;
    for (const m of meshesOf(byName(main))) m.geometry = deformed(m.geometry, key + ':main', meshToSpace(byName(main)!, m), localTurn(v.main, 1, v.mainScaleY));
    for (const n of f1) for (const m of meshesOf(byName(n))) if (v.flap1) m.geometry = deformed(m.geometry, key + ':f1', meshToSpace(byName(n)!, m), localTurn(v.flap1, v.chord));
    for (const n of f2) for (const m of meshesOf(byName(n))) m.geometry = deformed(m.geometry, key + ':f2', meshToSpace(byName(n)!, m), localTurn(v.flap2, v.chord));
  };
  wing(REAR_WING_V2[parts.rearWing], 'v2rw:' + parts.rearWing, 'rw_mainplane', [], ['rw_flap']);
  wing(FRONT_WING_V2[parts.frontWing], 'v2fw:' + parts.frontWing, 'fw_mainplane', ['fw_flap1_L', 'fw_flap1_R'], ['fw_flap2_L', 'fw_flap2_R']);
  // mirrors
  for (const [n, side] of [['mirror_L', 1], ['mirror_R', -1]] as const) {
    const m = byName(n);
    if (!m) continue;
    if (parts.mirrors === 'halo') { m.position.y += 0.12; m.position.x -= side * 0.14; m.position.z -= 0.18; }
    else if (parts.mirrors === 'winglet') m.scale.set(1.35, 0.8, 1.1);
  }
  // active aero: the front flap nodes are already on their (leading-edge) hinges; the rear flap goes onto the
  // chosen mechanism's hinge with its actuator, the front actuators sit inside the nose
  const flaps: AeroFlap[] = [];
  for (const [n, deg] of Object.entries(flapDeg)) {
    if (n === 'rw_flap') continue;
    const o = byName(n);
    if (!o) continue;
    // clear of the nose and the endplates, along the flap's own hinge (it turns about that axis)
    if (!ghost) fitBetween(o, o, [byName('nose'), byName('fw_endplates')]);
    const b = new THREE.Box3();
    for (const m of meshesOf(o)) { m.geometry.computeBoundingBox(); b.union(m.geometry.boundingBox!); }
    flaps.push({ obj: o, base: o.quaternion.clone(), deg, span: b.max.x - b.min.x });
  }
  // v62: fw_flap2 (row 3) hangs on fw_flap1 (row 2) — its hinge point moves with flap1, no slot opens between them
  for (const side of ['L', 'R']) {
    const up = flaps.find((f) => f.obj.name === 'fw_flap2_' + side), lo = flaps.find((f) => f.obj.name === 'fw_flap1_' + side);
    if (!up || !lo || up.obj.parent !== lo.obj.parent) continue;
    const inv = lo.obj.quaternion.clone().invert();
    const anchor = up.obj.position.clone().sub(lo.obj.position).applyQuaternion(inv);
    up.follow = { lead: lo.obj, anchor, rest: up.obj.position.clone(), basePos: up.obj.position.clone() };
  }
  const links: AeroLink[] = [];
  const rear = buildRearMech(byName, mechId, ghost);
  if (rear) { flaps.unshift({ obj: rear.pivot, base: rear.pivot.quaternion.clone(), deg: rear.deg, span: rear.span }); links.push(...rear.links); }
  links.push(...buildFrontActuators(body, byName, ghost).links);
  const mech = ACTIVE_AERO.mechanisms[mechId];
  const led = addLed(byName('rear_wing'), byName('rw_endplates'), ghost);
  const rig: AeroRig = { flaps, led, t: 0, time: mech.time, flip: mech.flip, links, debug: null };
  for (const l of links) l.update();
  return rig;
}

/* ------------------------------------------------------------------ rims */

const rimCache = new Map<string, THREE.BufferGeometry>();
/** Modified copies of the model rim (centred, axle on X); `left` = outer face towards +X. */
export function rimVariant(g: THREE.BufferGeometry, id: string, key: string, left: boolean): THREE.BufferGeometry {
  if (id === 'model') return g;
  const k = key + '|' + id + '|' + (left ? 'L' : 'R');
  const hit = rimCache.get(k);
  if (hit) return hit;
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const R = Math.max(bb.max.y, -bb.min.y, bb.max.z, -bb.min.z);
  const out = left ? bb.max.x : bb.min.x, inner = left ? bb.min.x : bb.max.x;
  const map = (src: THREE.BufferGeometry, f: (p: THREE.Vector3) => void) => {
    const c = src.clone(), a = c.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3();
    for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i); f(v); a.setXYZ(i, v.x, v.y, v.z); }
    c.computeVertexNormals();
    return c;
  };
  const rotate = (p: THREE.Vector3, ang: number) => { const c = Math.cos(ang), s = Math.sin(ang); const y = p.y * c - p.z * s; p.z = p.y * s + p.z * c; p.y = y; };
  const rr = (p: THREE.Vector3) => Math.hypot(p.y, p.z) / R;
  // the model's wheel cover (the outer face of the rim): spokes and hubs are modified copies of it
  const face = outerFace(g, out);
  const dir = Math.sign(out - inner) || 1;
  /** a bar across the cover (two opposite spokes): the cover squashed across `ang`, standing proud of the face */
  const bar = (ang: number, width: number, lift: number, twist = 0) => map(face, (p) => {
    rotate(p, -ang); p.z *= width; rotate(p, ang);
    if (twist) rotate(p, twist * rr(p));
    p.x += dir * lift;
  });
  const hub = (scale: number, lift: number) => map(face, (p) => { p.y *= scale; p.z *= scale; p.x += dir * lift; });
  const bars = (n: number, width: number, lift: number, twist = 0) => Array.from({ length: n }, (_, k) => bar((k * Math.PI) / n, width, lift, twist));
  let parts: THREE.BufferGeometry[];
  switch (id) {
    case 'y5': parts = [g, ...bars(5, 0.17, 0.012, 0.35), hub(0.28, 0.02)]; break;          // five curved double spokes
    case 's10': parts = [g, ...bars(5, 0.07, 0.012), hub(0.22, 0.018)]; break;             // ten thin spokes
    case 'classic': parts = [g, ...bars(3, 0.2, 0.014), hub(0.36, 0.022)]; break;          // six wide spokes, big hub
    case 'turbine': parts = [g, ...bars(8, 0.06, 0.012, 1.4), hub(0.3, 0.02)]; break;      // curved turbine blades
    case 'mesh': parts = [g, ...bars(12, 0.035, 0.01), hub(0.62, 0.006), hub(0.2, 0.016)]; break;
    case 'disc': parts = [map(g, (p) => { p.x += (out - p.x) * 0.9 * (1 - S(0.8, 0.95, rr(p))); }), hub(0.9, 0.006), hub(0.18, 0.03)]; break;
    default: return g;
  }
  const merged = mergeGeos(parts);
  merged.userData.shared = true;
  rimCache.set(k, merged);
  return merged;
}

function mergeGeos(list: THREE.BufferGeometry[]) {
  if (list.length === 1) return list[0];
  let n = 0, ni = 0;
  for (const g of list) { n += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), idx = new Uint32Array(ni);
  let o = 0, oi = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array as Float32Array, o * 3);
    if (g.attributes.normal) nor.set(g.attributes.normal.array as Float32Array, o * 3);
    const I = g.index ? g.index.array : Array.from({ length: g.attributes.position.count }, (_, i) => i);
    for (let i = 0; i < I.length; i++) idx[oi + i] = I[i] + o;
    o += g.attributes.position.count; oi += I.length;
  }
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  m.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  m.setIndex(new THREE.BufferAttribute(idx, 1));
  return m;
}

/** Triangles of a rim on its outer face (within 3 cm of the outermost plane). */
function outerFace(g: THREE.BufferGeometry, out: number) {
  const pos = g.attributes.position, I = g.index ? g.index.array : Array.from({ length: pos.count }, (_, i) => i);
  const keep: number[] = [];
  for (let t = 0; t < I.length; t += 3) {
    let ok = true;
    for (let q = 0; q < 3; q++) if (Math.abs(pos.getX(I[t + q]) - out) > 0.03) { ok = false; break; }
    if (ok) keep.push(I[t], I[t + 1], I[t + 2]);
  }
  const f = g.clone();
  f.setIndex(keep);
  return f;
}
