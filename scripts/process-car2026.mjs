/**
 * Builds public/models/car_2026.glb (+ _lod1, _lod2) from the uploaded 2026 car
 * (scripts/src-models/car_2026_source.glb, CC-BY-4.0, see extras.credit).
 *
 *   npm run model:car
 *
 * Output frame ("car units"): +Z forward, +Y up, +X = the car's LEFT, origin on the ground under the
 * centre of gravity (front axle at (1 − frontWeight) · wheelbase). One car unit is the size at which the
 * tyre outer radius is 0.3635; the game scales the whole car by CAR_SCALE (src/cars/carConfig.ts).
 *
 * Nodes (the runtime loader looks for these names, so a future design can use the same ones):
 *   body, halo, mirror_L, mirror_R, front_wing, rear_wing, driver_helmet, driver_body, steering_wheel,
 *   rim_FL/FR/RL/RR (stripped at load and reused in the wheel assemblies),
 *   wheel_FL/FR/RL/RR (empties at the hub centres).
 * Tyres are not exported: the game builds them procedurally per compound.
 * Materials: paint (livery), carbon, carbon_plain, rim, halo, mirror_glass, rain_light, helmet, visor,
 *   suit, glove, wheel_body, wheel_grip, wheel_screen (UVs for the live display).
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplifyPrimitive, prune, dedup, draco } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import draco3d from 'draco3dgltf';
import * as THREE from 'three';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const SRC = path.join(ROOT, 'src-models', 'car_2026_source.glb');
// stage 1 only: the cleaned one-piece car, input of scripts/build-car-v2.mjs (not shipped with the game)
const OUT = path.join(ROOT, 'src-models', 'car-stage1');
const TYRE_R = 0.3635;       // tyre outer radius in car units
const FRONT_WEIGHT = 0.46;   // BASE_CAR.frontWeight

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

// parts of the source model by node name
const RUBBER = ['Body387', 'Body391'];                 // tyres (front, rear): only used for anchors and sizes
const RIM_FRONT = ['Body388', 'Body389'];              // wheel cover + barrel
const RIM_REAR = ['Body392', 'Body393'];
const HALO = [];                                       // (the hoop is part of the body shell, see HALO_HOOP)
const COCKPIT = ['Body286', 'Body81'];                 // cockpit lining and headrest
const MIRRORS = ['Body186', 'Body187', 'Body185'];     // housings and stalks
const REAR_WING = ['Body203', 'Body408', 'Body122', 'Body407', 'Body128', 'Body139'];
const LIGHT = ['Body260'];                             // rain light
const PAINT = ['FRONT NOSE'];                          // main bodywork shell
const OVERDENSE = ['Body19', 'Body260', 'Body17', 'Body18', 'Body205'];  // tiny parts with 50–110k triangles

const nodeKey = (n) => (n || '').split('_')[0];

async function build(lod) {
  const src = await io.read(SRC);
  const sroot = src.getRoot();

  // ---------- 1. all triangles in source world space ----------
  const parts = [];
  for (const node of sroot.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const W = node.getWorldMatrix();
    const nm = new THREE.Matrix3().getNormalMatrix(new THREE.Matrix4().fromArray(W));
    for (const prim of mesh.listPrimitives()) {
      const P = prim.getAttribute('POSITION').getArray();
      const N = prim.getAttribute('NORMAL')?.getArray();
      const I = prim.getIndices()?.getArray() ?? Uint32Array.from({ length: P.length / 3 }, (_, i) => i);
      const pos = new Float32Array(P.length), nor = new Float32Array(P.length);
      const v = new THREE.Vector3();
      for (let i = 0; i < P.length; i += 3) {
        v.set(P[i], P[i + 1], P[i + 2]).applyMatrix4(new THREE.Matrix4().fromArray(W));
        pos[i] = v.x; pos[i + 1] = v.y; pos[i + 2] = v.z;
        if (N) { v.set(N[i], N[i + 1], N[i + 2]).applyMatrix3(nm).normalize(); nor[i] = v.x; nor[i + 1] = v.y; nor[i + 2] = v.z; }
      }
      parts.push({ name: nodeKey(node.getName()) === 'FRONT NOSE' ? 'FRONT NOSE' : nodeKey(node.getName()), pos, nor, idx: Uint32Array.from(I) });
    }
  }

  // ---------- 2. wheel centres and sizes from the tyres ----------
  const corner = {};   // FL, FR, RL, RR boxes
  for (const p of parts.filter((q) => RUBBER.includes(q.name))) {
    const front = p.name === 'Body387';
    for (let i = 0; i < p.pos.length; i += 3) {
      const k = (front ? 'F' : 'R') + (p.pos[i] > 0 ? 'L' : 'R');   // +X = left
      const b = (corner[k] ??= new THREE.Box3());
      b.expandByPoint(new THREE.Vector3(p.pos[i], p.pos[i + 1], p.pos[i + 2]));
    }
  }
  const rawR = (corner.FL.max.y - corner.FL.min.y) / 2;
  const k = TYRE_R / rawR;
  const zF = corner.FL.getCenter(new THREE.Vector3()).z, zR = corner.RL.getCenter(new THREE.Vector3()).z;
  const ground = Math.min(corner.FL.min.y, corner.RL.min.y);
  const wheelbase = (zF - zR) * k;
  const zOrigin = (zF * k) - (1 - FRONT_WEIGHT) * wheelbase;   // front axle at +(1−fw)·wb
  const X = (x, y, z) => [x * k, (y - ground) * k, z * k - zOrigin];
  for (const p of parts) for (let i = 0; i < p.pos.length; i += 3) {
    const t = X(p.pos[i], p.pos[i + 1], p.pos[i + 2]);
    p.pos[i] = t[0]; p.pos[i + 1] = t[1]; p.pos[i + 2] = t[2];
  }
  const anchors = {}, tyreWidth = {};
  for (const [c, b] of Object.entries(corner)) {
    const ctr = b.getCenter(new THREE.Vector3());
    anchors[c] = X(ctr.x, ctr.y, ctr.z);
    tyreWidth[c] = (b.max.x - b.min.x) * k;
  }

  // ---------- 3. classify triangles ----------
  const groups = new Map();  // node → material → { pos, nor, idx }
  const add = (node, mat, p, t) => {
    const g = (groups.get(node) ?? groups.set(node, new Map()).get(node));
    const m = (g.get(mat) ?? g.set(mat, { part: p, tris: [] }).get(mat));
    if (m.part !== p) { // one bucket per source part so indices stay valid
      const key = mat + '#' + p.name + '#' + parts.indexOf(p);
      const m2 = (g.get(key) ?? g.set(key, { part: p, tris: [], mat }).get(key));
      m2.tris.push(t);
      return;
    }
    m.tris.push(t);
  };
  const fwZ = anchors.FL[2] + 0.48;   // front wing: ahead of the front wheels, low
  for (const p of parts) {
    if (RUBBER.includes(p.name)) continue;
    for (let t = 0; t < p.idx.length; t += 3) {
      const a = p.idx[t] * 3, b = p.idx[t + 1] * 3, c = p.idx[t + 2] * 3;
      const cx = (p.pos[a] + p.pos[b] + p.pos[c]) / 3, cy = (p.pos[a + 1] + p.pos[b + 1] + p.pos[c + 1]) / 3, cz = (p.pos[a + 2] + p.pos[b + 2] + p.pos[c + 2]) / 3;
      const side = cx > 0 ? 'L' : 'R';
      // face normal (for the mirror glass)
      const e1 = [p.pos[b] - p.pos[a], p.pos[b + 1] - p.pos[a + 1], p.pos[b + 2] - p.pos[a + 2]];
      const e2 = [p.pos[c] - p.pos[a], p.pos[c + 1] - p.pos[a + 1], p.pos[c + 2] - p.pos[a + 2]];
      const fn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const fl = Math.hypot(...fn) || 1;
      if (RIM_FRONT.includes(p.name)) add('rim_F' + side, 'rim', p, t);
      else if (RIM_REAR.includes(p.name)) add('rim_R' + side, 'rim', p, t);
      else if (HALO.includes(p.name)) add('halo', 'halo', p, t);
      else if (COCKPIT.includes(p.name)) add('body', 'cockpit', p, t);
      else if (MIRRORS.includes(p.name)) add('mirror_' + side, p.name === 'Body186' && fn[2] / fl < -0.6 ? 'mirror_glass' : 'carbon', p, t);
      else if (REAR_WING.includes(p.name)) add('rear_wing', 'carbon', p, t);
      else if (LIGHT.includes(p.name)) add('body', 'rain_light', p, t);
      else if (p.name === 'FRONT NOSE') {
        // halo centre pillar is modelled into the nose: give it the halo material
        // the halo hoop and its centre pillar are modelled into the body shell: hoop at y≈0.89–0.95 round
        // the opening (the cockpit sides are much lower, ≈0.71), pillar in front of the opening
        const pillar = Math.abs(cx) < 0.07 && cy > 0.82 && cz > HALO_PILLAR_Z[0] && cz < HALO_PILLAR_Z[1];
        const hoop = cy > HALO_HOOP.y && Math.abs(cx) < HALO_HOOP.x && cz > HALO_HOOP.z[0] && cz < HALO_HOOP.z[1];
        if (pillar || hoop) add('halo', 'halo', p, t);
        else add('body', 'paint', p, t);
      } else if (cz > fwZ && cy < 0.47) add('front_wing', 'carbon_plain', p, t);
      else add('body', p.name === 'floor' ? 'carbon' : 'carbon', p, t);
    }
  }

  // ---------- 4. new document ----------
  const doc = new (src.constructor)();
  const buffer = doc.createBuffer();
  const root = doc.getRoot();
  const scene = doc.createScene('car');
  root.setDefaultScene(scene);
  const top = doc.createNode('car_2026');
  scene.addChild(top);
  const MAT = {};
  const material = (name) => MAT[name] ??= doc.createMaterial(name).setBaseColorFactor(MAT_COLORS[name] ?? [0.1, 0.1, 0.1, 1]).setRoughnessFactor(MAT_ROUGH[name] ?? 0.6).setMetallicFactor(MAT_METAL[name] ?? 0);
  const nodes = {};
  const nodeFor = (name) => nodes[name] ??= (() => { const n = doc.createNode(name); top.addChild(n); return n; })();
  const primFrom = (pos, nor, idx, uv) => {
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(nor)).setBuffer(buffer))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(pos.length / 3 > 65535 ? new Uint32Array(idx) : new Uint16Array(idx)).setBuffer(buffer));
    if (uv) prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(uv)).setBuffer(buffer));
    return prim;
  };
  for (const [nodeName, mats] of groups) {
    const mesh = doc.createMesh(nodeName);
    for (const [key, g] of mats) {
      const matName = g.mat ?? key;
      const p = g.part, remap = new Map(), pos = [], nor = [], idx = [];
      for (const t of g.tris) for (let q = 0; q < 3; q++) {
        const v = p.idx[t + q];
        let r = remap.get(v);
        if (r === undefined) { r = remap.size; remap.set(v, r); pos.push(p.pos[v * 3], p.pos[v * 3 + 1], p.pos[v * 3 + 2]); nor.push(p.nor[v * 3], p.nor[v * 3 + 1], p.nor[v * 3 + 2]); }
        idx.push(r);
      }
      const prim = primFrom(pos, nor, idx).setMaterial(material(matName));
      prim.setExtras({ src: p.name, overdense: OVERDENSE.includes(p.name) });
      mesh.addPrimitive(prim);
    }
    nodeFor(nodeName).setMesh(mesh);
  }
  for (const [c, a] of Object.entries(anchors)) nodeFor('wheel_' + c).setTranslation(a);

  // ---------- 5. driver and steering wheel (the source car has an empty cockpit) ----------
  const kit = driverKit(anchors, lod);
  for (const [nodeName, pieces] of Object.entries(kit.nodes)) {
    const mesh = doc.createMesh(nodeName);
    for (const pc of pieces) mesh.addPrimitive(primFrom(pc.pos, pc.nor, pc.idx, pc.uv).setMaterial(material(pc.mat)));
    const n = nodeFor(nodeName).setMesh(mesh);
    if (kit.pivots[nodeName]) { n.setTranslation(kit.pivots[nodeName].t); n.setRotation(kit.pivots[nodeName].q); }
  }

  top.setExtras({
    source: 'scripts/process-car2026.mjs', lod,
    tyreRadius: TYRE_R, wheelbase: +wheelbase.toFixed(4),
    anchors: Object.fromEntries(Object.entries(anchors).map(([c, a]) => [c, a.map((v) => +v.toFixed(4))])),
    tyreWidth: Object.fromEntries(Object.entries(tyreWidth).map(([c, w]) => [c, +w.toFixed(4)])),
    credit: {
      title: 'NEW F1 CAR 2026 redesign', author: 'Abu Saif (https://sketchfab.com/abuhossain844)', license: 'CC-BY-4.0',
      source: 'https://sketchfab.com/3d-models/new-f1-car-2026-redesign-1a8f78437e554d638959f59b9ba1eadc',
      changes: 'rescaled and re-centred, split into named parts, tyres replaced by procedural ones, driver and steering wheel added, simplified',
    },
  });

  // ---------- 6. simplify ----------
  await MeshoptSimplifier.ready;
  await doc.transform(weld(), dedup());
  for (const mesh of root.listMeshes()) {
    const kitPart = ['driver_helmet', 'driver_body', 'steering_wheel'].includes(mesh.getName());
    if (kitPart) continue;
    const thin = ['front_wing', 'rear_wing', 'halo', 'mirror_L', 'mirror_R'].includes(mesh.getName());
    for (const prim of mesh.listPrimitives()) {
      const dense = prim.getExtras().overdense;
      const ratio = dense ? [0.03, 0.01, 0.002][lod] : thin ? [0.3, 0.12, 0.025][lod] : [0.16, 0.05, 0.007][lod];
      const error = dense ? [0.01, 0.03, 0.12][lod] : thin ? [0.0015, 0.005, 0.02][lod] : [0.003, 0.01, 0.06][lod];
      simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio, error, lockBorder: thin && lod < 2 });
    }
  }
  await doc.transform(prune({ keepLeaves: true, keepAttributes: true }), draco({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }));
  const file = path.join(OUT, lod === 0 ? 'car_2026.glb' : `car_2026_lod${lod}.glb`);
  await io.write(file, doc);
  writeEmbeddedJson(file);
  let tris = 0;
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) tris += (p.getIndices()?.getCount() ?? 0) / 3;
  console.log(`lod${lod}: ${Math.round(tris)} triangles, ${(fs.statSync(file).size / 1024).toFixed(0)} KB · scale ${k.toFixed(4)} · wheelbase ${wheelbase.toFixed(3)} · anchors ${JSON.stringify(Object.fromEntries(Object.entries(anchors).map(([c, a]) => [c, a.map((v) => +v.toFixed(3))])))} · widths ${JSON.stringify(tyreWidth)}`);
}

// the halo's centre pillar lies in the nose mesh between these z (car units)
const HALO_PILLAR_Z = [0.72, 1.0];
const HALO_HOOP = { y: 0.82, x: 0.42, z: [0.05, 1.0] };
const MAT_COLORS = {
  paint: [0.8, 0.8, 0.8, 1], carbon: [0.035, 0.037, 0.042, 1], carbon_plain: [0.05, 0.052, 0.058, 1], rim: [0.06, 0.06, 0.065, 1],
  halo: [0.03, 0.032, 0.036, 1], cockpit: [0.025, 0.025, 0.028, 1], mirror_glass: [0.6, 0.65, 0.7, 1], rain_light: [0.3, 0.02, 0.02, 1],
  helmet: [0.9, 0.9, 0.9, 1], visor: [0.02, 0.02, 0.025, 1], suit: [0.75, 0.75, 0.78, 1], glove: [0.85, 0.86, 0.88, 1],
  wheel_body: [0.03, 0.03, 0.035, 1], wheel_grip: [0.015, 0.015, 0.016, 1], wheel_screen: [0.02, 0.02, 0.02, 1],
};
const MAT_ROUGH = { paint: 0.35, carbon: 0.45, carbon_plain: 0.55, halo: 0.4, mirror_glass: 0.05, helmet: 0.25, visor: 0.08, suit: 0.85, glove: 0.8, wheel_grip: 0.9, rim: 0.4 };
const MAT_METAL = { mirror_glass: 0.9, rim: 0.3, visor: 0.4 };

/**
 * Driver (helmet, torso, arms) and steering wheel, built with three.js geometry in car units.
 * Cockpit (car units): opening z≈0.17…0.74, halo top bar y≈0.94, cockpit lip y≈0.88, centre pillar z≈0.74…0.98.
 */
function driverKit(anchors, lod) {
  const seg = lod === 0 ? 1 : lod === 1 ? 0.6 : 0.35;
  const S = (n) => Math.max(6, Math.round(n * seg));
  const out = { driver_helmet: [], driver_body: [], steering_wheel: [] };
  const push = (node, mat, geo, m4) => {
    geo = geo.index ? geo : geo;
    if (m4) geo.applyMatrix4(m4);
    geo.computeVertexNormals();
    const g = geo.index ? geo : geo.toNonIndexed();
    out[node].push({ mat, pos: Array.from(g.attributes.position.array), nor: Array.from(g.attributes.normal.array), idx: Array.from(g.index ? g.index.array : g.attributes.position.array.map((_, i) => i).slice(0, g.attributes.position.count)), uv: g.attributes.uv && (mat === 'wheel_screen' || mat === 'helmet') ? Array.from(g.attributes.uv.array) : null });
  };
  const M = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
  const H = HELMET;
  // helmet shell (slightly long front-to-back) + visor band + chin
  push('driver_helmet', 'helmet', new THREE.SphereGeometry(H.r, S(40), S(28)), M(H.c[0], H.c[1], H.c[2], 0, 0, 0, 1, 0.97, 1.12));
  push('driver_helmet', 'visor', new THREE.SphereGeometry(H.r * 1.012, S(32), S(10), Math.PI * 0.18, Math.PI * 0.64, Math.PI * 0.36, Math.PI * 0.2), M(H.c[0], H.c[1], H.c[2], 0, 0, 0, 1, 0.97, 1.12));
  push('driver_helmet', 'helmet', new THREE.CylinderGeometry(H.r * 0.55, H.r * 0.7, 0.09, S(20)), M(H.c[0], H.c[1] - H.r * 0.95, H.c[2] - 0.01));
  // torso and shoulders (mostly hidden by the cockpit sides), upper arms angled to the wheel
  push('driver_body', 'suit', new THREE.CapsuleGeometry(0.15, 0.22, S(8), S(18)), M(H.c[0], H.c[1] - 0.42, H.c[2] - 0.02, -0.35, 0, 0, 1.25, 1, 0.8));
  for (const sx of [-1, 1]) {
    const sh = new THREE.Vector3(sx * 0.2, H.c[1] - 0.28, H.c[2] + 0.02);
    const hand = new THREE.Vector3(sx * WHEEL.grip, WHEEL.c[1] - 0.02, WHEEL.c[2] - 0.07);
    const mid = sh.clone().lerp(hand, 0.5);
    const dir = hand.clone().sub(sh);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    const arm = new THREE.CapsuleGeometry(0.045, dir.length() - 0.09, S(6), S(12));
    push('driver_body', 'suit', arm, new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)));
  }
  // steering wheel in its own frame: origin at the wheel centre, local −Z towards the driver, tilted
  const W = WHEEL;
  push('steering_wheel', 'wheel_body', new THREE.BoxGeometry(W.w * 0.62, W.h, 0.035, 2, 2, 1));
  push('steering_wheel', 'wheel_body', new THREE.BoxGeometry(W.w * 0.5, 0.03, 0.03), M(0, W.h * 0.55, 0));
  for (const sx of [-1, 1]) {
    push('steering_wheel', 'wheel_grip', new THREE.CapsuleGeometry(0.026, W.h * 0.75, S(6), S(14)), M(sx * W.grip, -0.005, 0.005, 0, 0, sx * 0.12));
    // gloves wrapped round the grips (thumb on the front face)
    push('steering_wheel', 'glove', new THREE.CapsuleGeometry(0.025, 0.045, S(6), S(14)), M(sx * W.grip, 0.0, -0.01, 0, 0, sx * 0.12, 1, 1, 0.8));
    push('steering_wheel', 'glove', new THREE.CapsuleGeometry(0.009, 0.026, S(4), S(8)), M(sx * (W.grip - 0.026), 0.026, -0.024, 0, 0, -sx * 0.9));
    // knobs and buttons
    for (let b = 0; b < 3; b++) push('steering_wheel', 'wheel_grip', new THREE.CylinderGeometry(0.009, 0.009, 0.012, S(10)), M(sx * (0.07 + b * 0.0), -0.035 + b * 0.025, -0.022, Math.PI / 2, 0, 0));
  }
  // display: plane facing the driver (−Z), with UVs for the CanvasTexture
  const screen = new THREE.PlaneGeometry(W.w * 0.36, W.h * 0.48);
  push('steering_wheel', 'wheel_screen', screen, M(0, 0.008, -0.0185, 0, Math.PI, 0));
  const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(W.tiltDeg * Math.PI / 180, 0, 0));
  return {
    nodes: out,
    pivots: { steering_wheel: { t: W.c, q: tilt.toArray() } },
  };
}
// cockpit placements in car units (helmet top just under the halo top bar, visor at the cockpit lip)
const HELMET = { c: [0, 0.855, 0.25], r: 0.125 };
const WHEEL = { c: [0, 0.62, 0.86], w: 0.27, h: 0.135, grip: 0.115, tiltDeg: 24 };

function writeEmbeddedJson(glbFile) {
  const buf = fs.readFileSync(glbFile);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen;
  const binLen = buf.readUInt32LE(binStart);
  const bin = buf.subarray(binStart + 8, binStart + 8 + binLen);
  json.buffers[0].uri = 'data:application/octet-stream;base64,' + bin.toString('base64');
  fs.writeFileSync(glbFile.replace(/\.glb$/, '.gltf.json'), JSON.stringify(json));
}

fs.mkdirSync(OUT, { recursive: true });
const only = process.argv[2] !== undefined ? [+process.argv[2]] : [0, 1, 2];
for (const lod of only) await build(lod);
