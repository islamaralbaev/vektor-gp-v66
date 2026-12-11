/**
 * "Bolid 2026 v2" (the game's only car): the cleaned one-piece car (scripts/src-models/car-stage1, from
 * scripts/process-car2026.mjs — a build input, not shipped) split into separate parts.
 *
 *   npm run model:car-v2
 *
 * Every triangle of v1 is kept exactly where it is (same vertices, normals, UVs and materials): the script only
 * decides which part it belongs to, so v2 with its default parts looks identical to v1. Where one v1 mesh holds
 * several parts (the bodywork shell = nose + chassis + sidepods + engine cover; the wing elements), it is cut along
 * the part boundaries (whole triangles, by their centre), both sides stay in place.
 *
 * Output:
 *   public/models/cars/v2/parts/car_v2.glb, car_v2_lod1.glb, car_v2_lod2.glb (+ .gltf.json copies)
 *     one GLB per LOD with one named node per part; each node's mesh is in the part's own frame (origin = pivot)
 *   src/cars/v2/assembly.ts — the part list: name, parent, local position / rotation (quaternion), pivot, kind
 * The game builds the car from assembly.ts (src/cars/carModel.ts) and takes the meshes from the GLB by name.
 *
 * Car units as v1: +Z forward, +Y up, +X = the car's left, ground at y = 0.
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { draco } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import * as THREE from 'three';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const IN = path.join(ROOT, 'scripts', 'src-models', 'car-stage1');   // from scripts/process-car2026.mjs
const OUT = path.join(ROOT, 'public', 'models', 'cars', 'v2', 'parts');
const ASSEMBLY = path.join(ROOT, 'src', 'cars', 'v2', 'assembly.ts');

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

/* ------------------------------------------------------------------ the part tree */
// [name, parent, kind]   kind: fixed | flap | anchor | rim
const TREE = [
  ['car_root', null, 'group'],
  ['chassis', 'car_root', 'fixed'],
  ['nose', 'car_root', 'fixed'],
  ['front_wing', 'car_root', 'group'],
  ['fw_mainplane', 'front_wing', 'fixed'],
  ['fw_flap1_L', 'front_wing', 'flap'], ['fw_flap2_L', 'front_wing', 'flap'],
  ['fw_flap1_R', 'front_wing', 'flap'], ['fw_flap2_R', 'front_wing', 'flap'],
  ['fw_endplates', 'front_wing', 'fixed'],
  ['halo', 'car_root', 'fixed'],
  ['driver_helmet', 'car_root', 'fixed'], ['driver_body', 'car_root', 'fixed'], ['steering_wheel', 'car_root', 'fixed'],
  ['mirror_L', 'car_root', 'fixed'], ['mirror_R', 'car_root', 'fixed'],
  ['sidepod_L', 'car_root', 'fixed'], ['sidepod_R', 'car_root', 'fixed'],
  ['engine_cover', 'car_root', 'fixed'],
  ['floor', 'car_root', 'fixed'], ['diffuser', 'car_root', 'fixed'],
  ['rear_wing', 'car_root', 'group'],
  ['rw_mainplane', 'rear_wing', 'fixed'],
  ['rw_flap', 'rear_wing', 'flap'],
  ['rw_endplates', 'rear_wing', 'fixed'],
  ['rw_pillar', 'rear_wing', 'fixed'],
  ['rain_light', 'car_root', 'fixed'],
  ['suspension_FL', 'car_root', 'fixed'], ['suspension_FR', 'car_root', 'fixed'],
  ['suspension_RL', 'car_root', 'fixed'], ['suspension_RR', 'car_root', 'fixed'],
  ['wheel_FL', 'car_root', 'anchor'], ['wheel_FR', 'car_root', 'anchor'], ['wheel_RL', 'car_root', 'anchor'], ['wheel_RR', 'car_root', 'anchor'],
  ['rim_FL', 'car_root', 'rim'], ['rim_FR', 'car_root', 'rim'], ['rim_RL', 'car_root', 'rim'], ['rim_RR', 'car_root', 'rim'],
];

/* ------------------------------------------------------------------ classification (car units) */
const AXLE_F = 2.0106, AXLE_R = -1.7127;
const FW_SRC = { Body377: 'fw_mainplane', Body402: 'fw_flap1', Body403: 'fw_flap2', Body404: 'fw_endplates', Body405: 'fw_endplates', Body79: 'nose', Body384: 'nose', Body399: 'nose' };
const RW_SRC = { Body122: 'rw_mainplane', Body407: 'rw_flap', Body408: 'rw_flap', Body203: 'rw_endplates', Body139: 'rw_endplates', Body128: 'rw_pillar' };
const DIFFUSER_SRC = new Set(['Body141', 'Body304', 'Body319', 'Body344']);

function bodyPart(src, mat, c) {
  const [x, y, z] = c, ax = Math.abs(x), side = x > 0 ? 'L' : 'R';
  if (mat === 'rain_light') return 'rain_light';
  if (src === 'floor') return z < -1.3 ? 'diffuser' : 'floor';
  if (DIFFUSER_SRC.has(src) || (src !== 'FRONT NOSE' && y < 0.42 && z < -1.55 && ax < 0.75)) return 'diffuser';
  if (src === 'FRONT NOSE') {
    if (z > 1.55 && ax < 0.5) return 'nose';
    if (ax > 0.36 && z > -1.45 && z < 0.95 && y > 0.06 && y < 0.75) return 'sidepod_' + side;
    if (z < -0.05 && ax <= 0.45 && y > 0.42) return 'engine_cover';
    return 'chassis';
  }
  // suspension arms, uprights and brake ducts round each wheel
  for (const [axle, za] of [['F', AXLE_F], ['R', AXLE_R]]) {
    if (ax > 0.2 && ax < 0.98 && Math.abs(z - za) < 0.45 && y > 0.1 && y < 0.72) return 'suspension_' + axle + side;
  }
  if (z < 0.08 && y > 0.55 && ax < 0.3) return 'engine_cover';   // airbox, roll hoop, fin
  if (z < -1.6 && y > 0.45 && ax < 0.15) return 'engine_cover';  // tail of the fin
  return 'chassis';
}

/* ------------------------------------------------------------------ read v1 */
async function readV1(file) {
  const doc = await io.read(file);
  const tris = [];        // { part, mat, a, b, c } with vertex records
  const copies = {};      // whole nodes copied as they are (driver, mirrors, rims, halo, steering)
  const anchors = {};
  let extras = {};
  for (const node of doc.getRoot().listNodes()) {
    const name = node.getName();
    if (name === 'car_2026') { extras = node.getExtras(); continue; }
    if (/^wheel_(FL|FR|RL|RR)$/.test(name)) { anchors[name] = new THREE.Vector3().fromArray(node.getWorldTranslation()); continue; }
    const mesh = node.getMesh();
    if (!mesh) continue;
    const W = new THREE.Matrix4().fromArray(node.getWorldMatrix());
    const N = new THREE.Matrix3().getNormalMatrix(W);
    for (const prim of mesh.listPrimitives()) {
      const P = prim.getAttribute('POSITION').getArray(), Nn = prim.getAttribute('NORMAL')?.getArray(), UV = prim.getAttribute('TEXCOORD_0')?.getArray();
      const I = prim.getIndices()?.getArray() ?? Uint32Array.from({ length: P.length / 3 }, (_, i) => i);
      const mat = prim.getMaterial()?.getName() ?? 'carbon';
      const src = prim.getExtras()?.src ?? name;
      const v = (i) => {
        const p = new THREE.Vector3(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).applyMatrix4(W);
        const n = Nn ? new THREE.Vector3(Nn[i * 3], Nn[i * 3 + 1], Nn[i * 3 + 2]).applyMatrix3(N).normalize() : new THREE.Vector3(0, 1, 0);
        return { p, n, uv: UV ? [UV[i * 2], UV[i * 2 + 1]] : null };
      };
      const cache = new Map();
      const get = (i) => { let r = cache.get(i); if (!r) { r = v(i); cache.set(i, r); } return r; };
      let fixedPart = null;
      if (['halo', 'driver_helmet', 'driver_body', 'mirror_L', 'mirror_R', 'rim_FL', 'rim_FR', 'rim_RL', 'rim_RR'].includes(name)) fixedPart = name;
      if (name === 'steering_wheel') {
        // the steering wheel keeps its own frame (column tilt): copied with its transform
        (copies.steering_wheel ??= { t: node.getTranslation(), r: node.getRotation(), prims: [] }).prims.push({ prim, mat });
        continue;
      }
      for (let t = 0; t < I.length; t += 3) {
        const a = get(I[t]), b = get(I[t + 1]), c = get(I[t + 2]);
        const ctr = [(a.p.x + b.p.x + c.p.x) / 3, (a.p.y + b.p.y + c.p.y) / 3, (a.p.z + b.p.z + c.p.z) / 3];
        let part = fixedPart;
        if (!part && name === 'front_wing') { part = FW_SRC[src] ?? 'fw_mainplane'; if (part === 'fw_flap1' || part === 'fw_flap2') part += ctr[0] > 0 ? '_L' : '_R'; }
        if (!part && name === 'rear_wing') part = RW_SRC[src] ?? 'rw_endplates';
        if (!part) part = bodyPart(src, mat, ctr);
        tris.push({ part, mat, src, v: [a, b, c] });
      }
    }
  }
  return { doc, tris, copies, anchors, extras };
}

/* ------------------------------------------------------------------ pivots */
function bboxOf(list) {
  const b = new THREE.Box3();
  for (const t of list) for (const v of t.v) b.expandByPoint(v.p);
  return b;
}
/**
 * Hinge on the leading edge: the foremost vertices (max z) in spanwise bins; the axis goes from the inboard to the
 * outboard end of that edge (sign so that it points to +X), the pivot is the middle of it.
 */
function hingeOf(list) {
  const bins = new Map();
  for (const t of list) for (const v of t.v) {
    const k = Math.round(v.p.x / 0.04);
    const cur = bins.get(k);
    if (!cur || v.p.z > cur.z) bins.set(k, v.p.clone());
  }
  const pts = [...bins.values()].sort((a, b) => a.x - b.x);
  const lo = pts[Math.min(1, pts.length - 1)], hi = pts[Math.max(0, pts.length - 2)];
  const axis = hi.clone().sub(lo).normalize();
  if (axis.x < 0) axis.negate();
  const pivot = lo.clone().add(hi).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), axis);
  return { pivot, q, axis, span: hi.distanceTo(lo) };
}

/* ------------------------------------------------------------------ build one LOD */
async function build(lod, fixedFrames = null) {
  const inFile = path.join(IN, lod === 0 ? 'car_2026.glb' : `car_2026_lod${lod}.glb`);
  const { doc: src, tris, copies, anchors, extras } = await readV1(inFile);
  const byPart = new Map();
  for (const t of tris) (byPart.get(t.part) ?? byPart.set(t.part, []).get(t.part)).push(t);

  // frames: groups at the origin, flaps on their hinges, fixed parts at their bounding-box centre
  // (computed on LOD 0; the other LODs reuse them so one assembly fits every LOD)
  for (const c of ['FL', 'FR', 'RL', 'RR']) if (!anchors['wheel_' + c] && extras.anchors?.[c]) anchors['wheel_' + c] = new THREE.Vector3().fromArray(extras.anchors[c]);
  const frames = fixedFrames ?? {};
  if (!fixedFrames) for (const [name, , kind] of TREE) {
    const list = byPart.get(name) ?? [];
    if (kind === 'group' || kind === 'rim') frames[name] = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
    else if (kind === 'anchor') frames[name] = { p: anchors[name] ?? new THREE.Vector3(), q: new THREE.Quaternion() };
    else if (kind === 'flap') { const h = hingeOf(list); frames[name] = { p: h.pivot, q: h.q, span: h.span }; }
    else if (name === 'steering_wheel') frames[name] = { p: new THREE.Vector3().fromArray(copies.steering_wheel.t), q: new THREE.Quaternion().fromArray(copies.steering_wheel.r) };
    else frames[name] = { p: list.length ? bboxOf(list).getCenter(new THREE.Vector3()) : new THREE.Vector3(), q: new THREE.Quaternion() };
  }
  // world matrix of each node (parents are groups at the origin, so local = world here)
  const worldOf = (name) => new THREE.Matrix4().compose(frames[name].p, frames[name].q, new THREE.Vector3(1, 1, 1));

  const doc = new (src.constructor)();
  const buffer = doc.createBuffer();
  const root = doc.getRoot();
  const scene = doc.createScene('car');
  root.setDefaultScene(scene);
  const top = doc.createNode('car_v2');
  scene.addChild(top);
  const mats = {};
  for (const m of src.getRoot().listMaterials()) {
    const n = doc.createMaterial(m.getName()).setBaseColorFactor(m.getBaseColorFactor()).setRoughnessFactor(m.getRoughnessFactor()).setMetallicFactor(m.getMetallicFactor());
    mats[m.getName()] = n;
  }
  const nodes = {};
  let total = 0;
  for (const [name, parent, kind] of TREE) {
    if (name === 'car_root') { nodes[name] = top; continue; }
    const n = doc.createNode(name);
    nodes[name] = n;
    (nodes[parent] ?? top).addChild(n);
    const f = frames[name];
    n.setTranslation(f.p.toArray()).setRotation(f.q.toArray());
    if (kind === 'group' || kind === 'anchor') continue;
    const mesh = doc.createMesh(name);
    if (name === 'steering_wheel') {
      for (const { prim, mat } of copies.steering_wheel.prims) {
        const p2 = doc.createPrimitive().setMaterial(mats[mat]);
        for (const sem of prim.listSemantics()) p2.setAttribute(sem, doc.createAccessor().setType(prim.getAttribute(sem).getType()).setArray(prim.getAttribute(sem).getArray().slice()).setBuffer(buffer));
        p2.setIndices(doc.createAccessor().setType('SCALAR').setArray(prim.getIndices().getArray().slice()).setBuffer(buffer));
        mesh.addPrimitive(p2);
        total += prim.getIndices().getCount() / 3;
      }
      n.setMesh(mesh);
      continue;
    }
    const list = byPart.get(name) ?? [];
    if (!list.length) { console.warn(`lod${lod}: part ${name} is empty`); continue; }
    const inv = worldOf(name).invert();
    const invN = new THREE.Matrix3().getNormalMatrix(inv);
    // one primitive per material (and source piece, so the indices stay small and the data identical)
    const groups = new Map();
    for (const t of list) { const k = t.mat + '|' + t.src; (groups.get(k) ?? groups.set(k, []).get(k)).push(t); }
    for (const [k, g] of groups) {
      const mat = k.split('|')[0];
      const pos = [], nor = [], uv = [], idx = [];
      const map = new Map();
      const hasUV = g.some((t) => t.v[0].uv);
      for (const t of g) for (const v of t.v) {
        let r = map.get(v);
        if (r === undefined) {
          r = map.size; map.set(v, r);
          const p = v.p.clone().applyMatrix4(inv), nn = v.n.clone().applyMatrix3(invN).normalize();
          pos.push(p.x, p.y, p.z); nor.push(nn.x, nn.y, nn.z);
          if (hasUV) uv.push(...(v.uv ?? [0, 0]));
        }
        idx.push(r);
      }
      const prim = doc.createPrimitive().setMaterial(mats[mat] ?? doc.createMaterial(mat))
        .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buffer))
        .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(nor)).setBuffer(buffer))
        .setIndices(doc.createAccessor().setType('SCALAR').setArray(pos.length / 3 > 65535 ? new Uint32Array(idx) : new Uint16Array(idx)).setBuffer(buffer));
      if (hasUV) prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(uv)).setBuffer(buffer));
      mesh.addPrimitive(prim);
      total += idx.length / 3;
    }
    n.setMesh(mesh);
  }
  top.setExtras({ ...extras, source: 'scripts/build-car-v2.mjs (from car_2026 v1)', lod, version: 'v2' });
  // finer quantisation than v1 so the re-encoded vertices stay within ~0.03 mm of v1
  await doc.transform(draco({ quantizePosition: 16, quantizeNormal: 12, quantizeTexcoord: 14 }));
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, lod === 0 ? 'car_v2.glb' : `car_v2_lod${lod}.glb`);
  await io.write(file, doc);
  writeEmbeddedJson(file);
  console.log(`lod${lod}: ${tris.length + 0} v1 triangles → ${Math.round(total)} v2 triangles in ${TREE.length - 1} parts, ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
  for (const [name] of TREE) { const l = byPart.get(name); if (l && lod === 0) process.stdout.write(`  ${name}:${l.length}`); }
  if (lod === 0) process.stdout.write('\n');
  return frames;
}

function writeAssembly(frames) {
  const r = (v) => +v.toFixed(5);
  const lines = TREE.map(([name, parent, kind]) => {
    const f = frames[name];
    const span = f.span ? `, span: ${r(f.span)}` : '';
    return `  { name: '${name}', parent: ${parent ? `'${parent}'` : 'null'}, kind: '${kind}', position: [${f.p.toArray().map(r).join(', ')}], rotation: [${f.q.toArray().map(r).join(', ')}]${span} },`;
  });
  const src = `/**
 * Bolid 2026 v2 — part assembly (generated by scripts/build-car-v2.mjs from the v1 model; npm run model:car-v2).
 *
 * Every part: its parent, its local position and rotation (quaternion x, y, z, w) in car units (+Z forward, +Y up,
 * +X left). The position is the part's pivot: flaps sit on their hinge line (the leading edge) with the local X axis
 * along the hinge, so a rotation about local X opens / closes them; fixed parts pivot at their bounding-box centre.
 * The meshes live in public/models/cars/v2/parts/car_v2*.glb under the same node names, in the part's own frame.
 *
 * kind: group (no mesh) · fixed · flap (active aero) · anchor (wheel hub, empty) · rim (re-used by the wheels)
 */
export type PartKind = 'group' | 'fixed' | 'flap' | 'anchor' | 'rim';
export interface AssemblyPart {
  name: string;
  parent: string | null;
  kind: PartKind;
  position: [number, number, number];
  rotation: [number, number, number, number];
  /** hinge length (flaps) */
  span?: number;
}

export const V2_ASSEMBLY: AssemblyPart[] = [
${lines.join('\n')}
];

/** Active aero: how far each flap turns in straight mode (degrees about its hinge; + lifts the trailing edge). */
export const V2_FLAPS: Record<string, number> = {
  rw_flap: 28,          // rear upper flap opens: gap to the main plane
  fw_flap2_L: -15, fw_flap2_R: -15,   // front upper element flatter
  fw_flap1_L: -10, fw_flap1_R: -10,   // front second element flatter
};
`;
  fs.mkdirSync(path.dirname(ASSEMBLY), { recursive: true });
  fs.writeFileSync(ASSEMBLY, src);
}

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

const frames0 = await build(0);
writeAssembly(frames0);
for (const lod of [1, 2]) await build(lod, frames0);
