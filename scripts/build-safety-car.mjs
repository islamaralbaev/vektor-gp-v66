/**
 * v60 — the Safety car model for the game, built from the source model
 *   scripts/src-models/safety_car_source.glb
 *   ("2021 | Aston Martin Vantage F1 Safety Car" by kevin, CC-BY-4.0 — kept unchanged as the build input)
 *
 *   npm run model:safety-car
 *
 * What the script does (the game never ships the source):
 *   1. brand removal — every badge / emblem / plate / logo strip node and every material whose texture carries a
 *      maker's logo or name is deleted; the one kept atlas with a small marking (the light atlas) is painted over;
 *      every material and node is renamed to a neutral name ("sc_*"), so no name in the file names a maker;
 *   2. the parts nobody can see from outside go: interior, engine bay, seat belts, carpet, dashboard displays,
 *      suspension / underbody — the windows become dark tinted glass (opaque, so the empty cabin is not seen);
 *   3. our own colour scheme — pearl-silver body, graphite second tone, Vektor red stripe (was lime); the
 *      "SAFETY CAR" side lettering is a canvas decal added in the game (src/game/safetyCarModel.ts);
 *   4. one primitive per material (86 meshes → ~16 materials), wheels kept as 4 separate nodes (they spin and
 *      steer), the light bar lamps keep their own material (they flash);
 *   5. textures ≤ 512 px, WebP; geometry Draco-compressed;
 *   6. three LODs: LOD0 ≈ 40k triangles, LOD1 ≈ 12k, LOD2 ≈ 3k (LOD2 = one node, wheels merged in).
 *
 * Output: public/models/safety_car/sc_lod0.glb, sc_lod1.glb, sc_lod2.glb (+ build report in scripts/src-models/
 * safety_car_build.json: names of every mesh / material / texture of each file, triangle counts, sizes).
 *
 * Car frame: +Z forward (nose), +Y up, +X = the car's left, ground at y = 0 — the same frame as our cars.
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { draco, weld, join, simplify, dedup, prune, flatten, textureCompress } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const SRC = path.join(ROOT, 'scripts', 'src-models', 'safety_car_source.glb');
const OUT = path.join(ROOT, 'public', 'models', 'safety_car');
const REPORT = path.join(ROOT, 'scripts', 'src-models', 'safety_car_build.json');

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});
await MeshoptSimplifier.ready;

/* ------------------------------------------------------------------ 1+2: what goes */
// brand: badges, emblems, the manufacturer plate, the logo strip on the rear wing, the centre caps (their atlas holds a logo)
const BRAND_NODES = ['badges', 'emblems', 'Object_52', 'number_plate', 'rear_wing_logo_strip',
  'centre_cap_FL', 'centre_cap_FR', 'centre_cap_RL', 'centre_cap_RR'];
// never shipped: engine bay, underbody, the inner window skin, the dashboard displays (their atlases carry the
// maker's screens) and the two textured interior strips
const HIDDEN_NODES = ['engine_bay', 'suspension_underbody', 'window_inner', 'Object_8', 'Object_34', 'Object_35', 'Object_36',
  'Object_62', 'Object_63', 'Object_65', 'Object_66', 'Object_68'];
// v61: the cabin — kept (simplified, plain materials) in LOD0 for the in-car camera; LOD1 / LOD2 drop it (dark
// opaque windows there). The steering-wheel badge was part of `emblems` (gone above).
const CABIN_NODES = ['interior', 'interior_2', 'interior_rear', 'interior_metal', 'dashboard', 'seat_belts', 'carpet',
  'Object_21', 'Object_32', 'Object_42', 'Object_44', 'Object_47'];
// any material left whose name / texture still points at a brand → the build fails (checked below)
const BRANDED_TEX_MATERIALS = /Badge|ManufacturerPlate|Wheel1A|Material\.024|emblem|digital|display|INT_DISPLAY|interior_|Engine|carpet/i;

/* ------------------------------------------------------------------ 3+4: our materials */
// name → { from: source material names, look }   (colours are linear-space factors, as glTF stores them)
const srgb = (h) => { const c = parseInt(h.slice(1), 16); return [16, 8, 0].map((s) => { const v = ((c >> s) & 255) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); };
const MATS = {
  // v61: the real Safety car's colours — the source's own racing green and lime stripe (colour only, no marks)
  sc_paint: { from: ['body'], srcColor: true, metal: 0.45, rough: 0.3 },
  sc_paint_dark: { from: ['AstonMartin_VantageV8Reward_2018Coloured_Material', 'body2', 'AstonMartin_VantageV8Reward_2018Base_Material'], color: '#14161a', metal: 0.3, rough: 0.4 },
  sc_stripe: { from: ['vertt'], srcColor: true, metal: 0.2, rough: 0.35 },
  sc_int: { from: ['AstonMartin_VantageV8Reward_2018InteriorA_Material', 'AstonMartin_VantageV8Reward_2018InteriorColourZoneA_Material',
    'AstonMartin_VantageV8Reward_2018SeatBelt_Material', 'Material.001', 'carpet'], match: /Interior|SeatBelt/, color: '#1d1f24', metal: 0.05, rough: 0.75 },
  sc_carbon: { from: ['AstonMartin_VantageV8Reward_2018Carbon1M_Material', 'body_carbon', 'carbon2'], keepTex: true, metal: 0.2, rough: 0.4 },
  sc_trim: { from: ['black', 'AstonMartin_VantageV8Reward_2018Grille3A_Material', 'AstonMartin_VantageV8Reward_2018Grille4A_Material',
    'AstonMartin_VantageV8Reward_2018Grille5A_Material', 'AstonMartin_VantageV8Reward_2018Grille6A_Material', 'Material_2',
    'aiF1', 'metal_black', 'Material_8'], color: '#111317', metal: 0.1, rough: 0.6 },
  sc_grille: { from: ['AstonMartin_VantageV8Reward_2018Grille1A_Material', 'AstonMartin_VantageV8Reward_2018Grille2A_Material'], keepTex: true, metal: 0.2, rough: 0.5 },
  sc_chrome: { from: ['Materialc', 'Materialc.001', 'Materialc.002', 'Materialc.003', 'Materialc.004', 'mirrors', 'int_metal'], color: '#c8ccd2', metal: 1, rough: 0.25 },
  sc_window: { from: ['AstonMartin_VantageV8Reward_2018Window_Material'], color: '#0b0e13', metal: 0.6, rough: 0.06, opaque: true },
  sc_lens: { from: ['AstonMartin_VantageV8Reward_2018GlassA_Material'], color: '#e8eef5', alpha: 0.35, metal: 0, rough: 0.05 },
  sc_lights: { from: ['AstonMartin_VantageV8Reward_2018LightA_Material'], keepTex: true, metal: 0.3, rough: 0.3 },
  sc_tail: { from: ['light_red'], color: '#8a0c0c', alpha: 0.85, metal: 0, rough: 0.15 },
  sc_disc: { from: ['EXT_Disc'], keepTex: true, metal: 0.6, rough: 0.4 },
  sc_lamp: { from: ['safety_light'], color: '#ffb300', metal: 0, rough: 0.4 },
  sc_lamp_glass: { from: ['safety_glass'], color: '#ffd27a', alpha: 0.45, metal: 0, rough: 0.05 },
  sc_bar: { from: ['safety_black_plastic'], color: '#15171b', metal: 0.1, rough: 0.5 },
  sc_tyre: { from: ['Tyre'], color: '#16171a', metal: 0, rough: 0.9 },
  sc_rim: { from: ['rim_black', 'rim_spoke', 'center_blur'], color: '#2b2e33', metal: 0.7, rough: 0.35 },
};
// LOD1 / LOD2 (> 40 m) fold the small dark parts together: fewer draw calls where nobody sees the difference
const LOD2_FOLD = { sc_carbon: 'sc_trim', sc_grille: 'sc_trim', sc_bar: 'sc_trim', sc_rim: 'sc_tyre', sc_disc: 'sc_trim', sc_chrome: 'sc_paint', sc_lamp_glass: 'sc_lamp', sc_lens: 'sc_lights' };

const NODE_NAMES = { lightbar_housing: 'sc_lightbar', lightbar_glass: 'sc_lightbar_glass', lightbar_lamps: 'sc_lightbar_lamps' };

/* ------------------------------------------------------------------ helpers */
const tris = (doc) => doc.getRoot().listMeshes().reduce((s, m) => s + m.listPrimitives().reduce((a, p) => a + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0), 0);

/** the light atlas carries a tiny homologation marking strip (two symbols) — paint it with the strip's grey */
async function cleanLightAtlas(tex) {
  const img = tex.getImage();
  const meta = await sharp(img).metadata();
  const sx = meta.width / 512, sy = meta.height / 512;
  const patch = await sharp({ create: { width: Math.round(150 * sx), height: Math.round(22 * sy), channels: 3, background: { r: 150, g: 150, b: 150 } } }).png().toBuffer();
  tex.setImage(await sharp(img).composite([{ input: patch, left: Math.round(342 * sx), top: Math.round(182 * sy) }]).png().toBuffer());
}

// the wing badges on the nose and on the boot lid are modelled into the two body meshes as small separate pieces
// (≈14 × 3 cm, on the centre line at the very front / back) — those connected pieces are cut out
const BADGE_PIECES = { body_paint: true, body_paint_2: true };
const isBadgePiece = (c, s) => Math.abs(c[0]) < 0.05 && Math.abs(c[2]) > 2.1 && s[0] < 0.2 && s[1] < 0.06 && s[2] < 0.06;
function cutBadgePieces(doc, node) {
  for (const p of node.getMesh().listPrimitives()) {
    const P = p.getAttribute('POSITION').getArray(), I = p.getIndices().getArray();
    const key = (v) => `${Math.round(P[3 * v] * 1e4)},${Math.round(P[3 * v + 1] * 1e4)},${Math.round(P[3 * v + 2] * 1e4)}`;
    const id = new Map(), par = [];
    const f = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
    const cv = (v) => { const k = key(v); if (!id.has(k)) { id.set(k, par.length); par.push(par.length); } return id.get(k); };
    for (let t = 0; t < I.length; t += 3) { const a = f(cv(I[t])), b = f(cv(I[t + 1])); par[b] = a; par[f(cv(I[t + 2]))] = f(a); }
    const box = new Map();
    for (let t = 0; t < I.length; t += 3) {
      const r = f(cv(I[t])); let b = box.get(r); if (!b) box.set(r, (b = { mn: [9, 9, 9], mx: [-9, -9, -9] }));
      for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) { const x = P[3 * I[t + k] + j]; b.mn[j] = Math.min(b.mn[j], x); b.mx[j] = Math.max(b.mx[j], x); }
    }
    const keep = [];
    let cut = 0;
    for (let t = 0; t < I.length; t += 3) {
      const b = box.get(f(cv(I[t])));
      const c = b.mn.map((x, j) => (x + b.mx[j]) / 2), sz = b.mn.map((x, j) => b.mx[j] - x);
      if (isBadgePiece(c, sz)) { cut++; continue; }
      keep.push(I[t], I[t + 1], I[t + 2]);
    }
    p.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(keep)).setBuffer(doc.getRoot().listBuffers()[0]));
    cutLog.push(`${node.getName()}: ${cut} badge triangles cut`);
  }
}
const cutLog = [];

async function loadClean(lod = 0) {
  const doc = await io.read(SRC);
  const root = doc.getRoot();
  for (const n of root.listNodes()) if (BRAND_NODES.includes(n.getName()) || HIDDEN_NODES.includes(n.getName()) || (lod > 0 && CABIN_NODES.includes(n.getName()))) {
    for (const c of [n, ...n.listChildren()]) { c.getMesh()?.dispose(); c.dispose(); }
  }
  cutLog.length = 0;
  for (const n of root.listNodes()) if (BADGE_PIECES[n.getName()]) cutBadgePieces(doc, n);
  // materials → ours
  const made = {};
  const src = Object.fromEntries(root.listMaterials().map((m) => [m.getName(), m]));
  for (const [name, d] of Object.entries(MATS)) {
    const m = doc.createMaterial(name).setDoubleSided(false);
    const s = src[d.from[0]];
    if (d.keepTex && s?.getBaseColorTexture()) m.setBaseColorTexture(s.getBaseColorTexture());
    const c = d.srcColor && s ? s.getBaseColorFactor().slice(0, 3) : d.color ? srgb(d.color) : [1, 1, 1];
    // LOD0 windows: tinted see-through glass (the cabin is there); LOD1 / LOD2: dark and opaque
    const alpha = name === 'sc_window' && lod === 0 ? 0.55 : d.alpha;
    m.setBaseColorFactor([...c, alpha ?? 1]);
    m.setAlphaMode(alpha !== undefined && alpha < 1 ? 'BLEND' : 'OPAQUE');
    m.setMetallicFactor(d.metal).setRoughnessFactor(d.rough);
    made[name] = m;
  }
  const map = {};
  for (const [name, d] of Object.entries(MATS)) for (const f of d.from) map[f] = name;
  for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) {
    const old = p.getMaterial()?.getName() ?? '';
    const to = map[old] ?? Object.entries(MATS).find(([, d]) => d.match?.test(old))?.[0];
    if (!to) throw new Error(`material not mapped: ${old} (mesh ${mesh.getName()})`);
    p.setMaterial(made[to]);
    if (!made[to].getBaseColorTexture()) p.setAttribute('TEXCOORD_0', null);
  }
  // drop every source material + texture no longer used (with their extensions: clearcoat / specular)
  for (const m of root.listMaterials()) if (!m.getName().startsWith('sc_')) m.dispose();
  await doc.transform(prune());
  // the light atlas: paint over the small marking strip
  for (const t of root.listTextures()) if (made.sc_lights.getBaseColorTexture() === t) await cleanLightAtlas(t);
  // neutral names for every node / mesh / texture
  for (const n of root.listNodes()) {
    const nm = n.getName();
    if (NODE_NAMES[nm]) n.setName(NODE_NAMES[nm]);
    else if (/^wheel_(FL|FR|RL|RR)$/.test(nm)) n.setName('sc_' + nm);
    else if (nm === 'safety_car') n.setName('sc_root');
    else n.setName('sc_part');
  }
  for (const t of root.listTextures()) {
    const user = root.listMaterials().find((m) => m.getBaseColorTexture() === t);
    t.setName((user?.getName() ?? 'sc') + '_tex').setURI('');
  }
  for (const s of root.listScenes()) s.setName('sc');
  root.getAsset().extras = {};
  return { doc, made };
}

/**
 * v61: the brake discs (one source mesh for all four corners) go onto their wheels, so they turn with them: each
 * connected piece joins the nearest wheel node, in that wheel's frame.
 */
function discsToWheels(doc) {
  const root = doc.getRoot();
  const node = root.listNodes().find((n) => n.getMesh()?.listPrimitives().some((p) => p.getMaterial()?.getName() === 'sc_disc') && !/^sc_wheel_/.test(n.getParentNode()?.getName() ?? ''));
  if (!node) return;
  const wheels = root.listNodes().filter((n) => /^sc_wheel_(FL|FR|RL|RR)$/.test(n.getName()));
  const W = node.getWorldMatrix();
  const buf = root.listBuffers()[0];
  for (const p of node.getMesh().listPrimitives()) {
    const P = p.getAttribute('POSITION').getArray(), I = p.getIndices().getArray();
    const per = new Map(wheels.map((w) => [w, []]));
    for (let t = 0; t < I.length; t += 3) {
      let cx = 0, cz = 0;
      for (let k = 0; k < 3; k++) { const v = I[t + k]; cx += (W[0] * P[3 * v] + W[4] * P[3 * v + 1] + W[8] * P[3 * v + 2] + W[12]) / 3; cz += (W[2] * P[3 * v] + W[6] * P[3 * v + 1] + W[10] * P[3 * v + 2] + W[14]) / 3; }
      let best = wheels[0], bd = 1e9;
      for (const w of wheels) { const wt = w.getTranslation(); const d = (wt[0] - cx) ** 2 + (wt[2] - cz) ** 2; if (d < bd) { bd = d; best = w; } }
      per.get(best).push(I[t], I[t + 1], I[t + 2]);
    }
    for (const [w, idx] of per) {
      if (!idx.length) continue;
      const wt = w.getTranslation();
      const used = [...new Set(idx)], remap = new Map(used.map((v, i) => [v, i]));
      const out = {};
      for (const sem of p.listSemantics()) {
        const a = p.getAttribute(sem), k = a.getElementSize(), src = a.getArray(), dst = new Float32Array(used.length * k);
        used.forEach((v, i) => {
          if (sem === 'POSITION') {
            const x = src[3 * v], y = src[3 * v + 1], z = src[3 * v + 2];
            dst[3 * i] = W[0] * x + W[4] * y + W[8] * z + W[12] - wt[0]; dst[3 * i + 1] = W[1] * x + W[5] * y + W[9] * z + W[13] - wt[1]; dst[3 * i + 2] = W[2] * x + W[6] * y + W[10] * z + W[14] - wt[2];
          } else if (sem === 'NORMAL') {
            const x = src[3 * v], y = src[3 * v + 1], z = src[3 * v + 2];
            dst[3 * i] = W[0] * x + W[4] * y + W[8] * z; dst[3 * i + 1] = W[1] * x + W[5] * y + W[9] * z; dst[3 * i + 2] = W[2] * x + W[6] * y + W[10] * z;
          } else for (let c = 0; c < k; c++) dst[i * k + c] = src[v * k + c];
        });
        out[sem] = doc.createAccessor().setType(a.getType()).setArray(dst).setBuffer(buf);
      }
      const np = doc.createPrimitive().setMaterial(p.getMaterial()).setIndices(doc.createAccessor().setType('SCALAR').setArray(Uint32Array.from(idx, (v) => remap.get(v))).setBuffer(buf));
      for (const [sem, a] of Object.entries(out)) np.setAttribute(sem, a);
      const m = doc.createMesh('sc_disc').addPrimitive(np);
      w.addChild(doc.createNode('sc_disc').setMesh(m));
    }
  }
  node.getMesh().dispose(); node.dispose();
}

/** move every mesh node except the wheels (and their children) directly under the root, so join() can merge them */
function groupForJoin(doc, keepWheels) {
  const root = doc.getRoot();
  const scRoot = root.listNodes().find((n) => n.getName() === 'sc_root');
  if (keepWheels) discsToWheels(doc);
  for (const n of root.listNodes()) {
    if (!n.getMesh()) continue;
    const parent = n.getParentNode();
    if (keepWheels && parent && /^sc_wheel_/.test(parent.getName())) { n.setName(parent.getName() + '_mesh'); continue; }
    if (parent && parent !== scRoot) {
      // bake the parent's transform (wheel nodes are pure translations)
      const t = parent.getTranslation(), l = n.getTranslation();
      n.setTranslation([t[0] + l[0], t[1] + l[1], t[2] + l[2]]);
      parent.removeChild(n); scRoot.addChild(n);
    }
    n.setName('sc_body');
  }
  if (!keepWheels) for (const n of root.listNodes()) if (/^sc_wheel_/.test(n.getName()) && n.listChildren().length === 0) n.dispose();
}

async function simplifyTo(doc, target, error) {
  if (tris(doc) <= target) return;
  // ratio is a vertex ratio; search it until the triangle count is within 3 % of the target
  const bytes = await io.writeBinary(doc);
  let lo = 0.0, hi = 1.0, best = null;
  for (let k = 0; k < 14; k++) {
    const r = (lo + hi) / 2;
    const d = await io.readBinary(bytes);
    await d.transform(simplify({ simplifier: MeshoptSimplifier, ratio: r, error, lockBorder: false }));
    const n = tris(d);
    best = { r, n, d };
    if (Math.abs(n - target) / target < 0.03) break;
    if (n > target) hi = r; else lo = r;
  }
  return best;
}

/**
 * LOD1 / LOD2: meshopt's simplifier stops at every normal / UV seam (the car is full of hard edges), so these two
 * LODs are simplified on POSITION-welded triangles: every primitive gets a share of the triangle budget (≥ 8, so
 * no part vanishes), then the normals are rebuilt with a 50° crease (hard edges stay hard).
 */
function seamlessSimplify(doc, target) {
  const prims = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives());
  const count = (p) => p.getIndices().getCount() / 3;
  // the budget follows what is seen from 40+ m: the paint and the glass keep more, rims / discs / atlases less
  const W = { sc_paint: 2.2, sc_paint_dark: 1.2, sc_window: 4, sc_stripe: 2, sc_tail: 1, sc_lamp: 3, sc_bar: 0.8, sc_rim: 0.22, sc_disc: 0.25, sc_lights: 0.5, sc_carbon: 0.5, sc_trim: 0.6, sc_tyre: 1, sc_chrome: 0.8, sc_grille: 0.5, sc_lens: 1, sc_lamp_glass: 2 };
  const wt = (p) => count(p) * (W[p.getMaterial().getName()] ?? 1);
  const total = prims.reduce((a, p) => a + wt(p), 0);
  const cosCrease = Math.cos((50 * Math.PI) / 180);
  for (const p of prims) {
    const n = count(p);
    const budget = Math.max(p.getMaterial().getName() === 'sc_window' ? 96 : 8, Math.round((target * wt(p)) / total));
    if (n <= budget) continue;
    const pos = p.getAttribute('POSITION').getArray(), uvA = p.getAttribute('TEXCOORD_0')?.getArray();
    const idx = p.getIndices().getArray();
    const nv = pos.length / 3;
    // weld by position (0.1 mm)
    const key = new Map(), canon = new Uint32Array(nv);
    for (let v = 0; v < nv; v++) {
      const k = `${Math.round(pos[3 * v] * 1e4)},${Math.round(pos[3 * v + 1] * 1e4)},${Math.round(pos[3 * v + 2] * 1e4)}`;
      let c = key.get(k); if (c === undefined) { c = v; key.set(k, v); } canon[v] = c;
    }
    const ci = [];
    for (let t = 0; t < idx.length; t += 3) {
      const a = canon[idx[t]], b = canon[idx[t + 1]], c = canon[idx[t + 2]];
      if (a !== b && b !== c && a !== c) ci.push(a, b, c);
    }
    let [res] = MeshoptSimplifier.simplify(new Uint32Array(ci), new Float32Array(pos), 3, Math.min(ci.length, budget * 3), 1, []);
    let P0 = pos, rep = null;
    // meshopt stops where the mesh is open / non-manifold: finish with vertex clustering (cell size searched)
    // thin glass and the stripe tear when clustered: they keep meshopt's (seam-safe) result
    if (res.length / 3 > budget * 1.2 && !['sc_window', 'sc_stripe', 'sc_lens'].includes(p.getMaterial().getName())) ({ res, P0, rep } = cluster(res, pos, budget));
    if (process.env.SCDBG) console.log(p.getMaterial().getName(), n, budget, res.length / 3);
    // face normals, crease-aware corner normals, non-indexed output (weld() re-indexes it afterwards)
    const nt = res.length / 3, fn = new Float32Array(nt * 3), area = new Float32Array(nt);
    const faces = new Map();
    for (let t = 0; t < nt; t++) {
      const [a, b, c] = [res[3 * t], res[3 * t + 1], res[3 * t + 2]];
      const ux = P0[3 * b] - P0[3 * a], uy = P0[3 * b + 1] - P0[3 * a + 1], uz = P0[3 * b + 2] - P0[3 * a + 2];
      const vx = P0[3 * c] - P0[3 * a], vy = P0[3 * c + 1] - P0[3 * a + 1], vz = P0[3 * c + 2] - P0[3 * a + 2];
      let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      const l = Math.hypot(x, y, z) || 1; area[t] = l;
      fn[3 * t] = x / l; fn[3 * t + 1] = y / l; fn[3 * t + 2] = z / l;
      for (const v of [a, b, c]) { let f = faces.get(v); if (!f) faces.set(v, (f = [])); f.push(t); }
    }
    const P = new Float32Array(nt * 9), N = new Float32Array(nt * 9), U = uvA ? new Float32Array(nt * 6) : null;
    for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
      const v = res[3 * t + k], o = 9 * t + 3 * k;
      P[o] = P0[3 * v]; P[o + 1] = P0[3 * v + 1]; P[o + 2] = P0[3 * v + 2];
      let x = 0, y = 0, z = 0;
      for (const f of faces.get(v)) if (fn[3 * f] * fn[3 * t] + fn[3 * f + 1] * fn[3 * t + 1] + fn[3 * f + 2] * fn[3 * t + 2] > cosCrease) {
        x += fn[3 * f] * area[f]; y += fn[3 * f + 1] * area[f]; z += fn[3 * f + 2] * area[f];
      }
      const l = Math.hypot(x, y, z) || 1; N[o] = x / l; N[o + 1] = y / l; N[o + 2] = z / l;
      if (U) { const w = rep ? rep[v] : v; U[6 * t + 2 * k] = uvA[2 * w]; U[6 * t + 2 * k + 1] = uvA[2 * w + 1]; }
    }
    const buf = doc.getRoot().listBuffers()[0];
    p.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(P).setBuffer(buf));
    p.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(N).setBuffer(buf));
    if (U) p.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(U).setBuffer(buf));
    const ii = new Uint32Array(nt * 3); for (let i = 0; i < ii.length; i++) ii[i] = i;
    p.setIndices(doc.createAccessor().setType('SCALAR').setArray(ii).setBuffer(buf));
  }
}

/** grid vertex clustering: every vertex snaps to the mean of its cell; collapsed / duplicate triangles go */
function cluster(tri, pos, budget) {
  let lo = 0.002, hi = 1.5, best = null;
  const run = (h) => {
    const cell = new Map(), id = new Map();
    const used = new Set(tri);
    for (const v of used) {
      const k = `${Math.floor(pos[3 * v] / h)},${Math.floor(pos[3 * v + 1] / h)},${Math.floor(pos[3 * v + 2] / h)}`;
      let c = cell.get(k); if (!c) cell.set(k, (c = { i: cell.size, x: 0, y: 0, z: 0, n: 0, rep: v }));
      c.x += pos[3 * v]; c.y += pos[3 * v + 1]; c.z += pos[3 * v + 2]; c.n++; id.set(v, c);
    }
    const P = new Float32Array(cell.size * 3);
    for (const c of cell.values()) { P[3 * c.i] = c.x / c.n; P[3 * c.i + 1] = c.y / c.n; P[3 * c.i + 2] = c.z / c.n; }
    const out = [], seen = new Set();
    for (let t = 0; t < tri.length; t += 3) {
      const a = id.get(tri[t]).i, b = id.get(tri[t + 1]).i, c = id.get(tri[t + 2]).i;
      if (a === b || b === c || a === c) continue;
      const k = [a, b, c].sort((x, y) => x - y).join(',');
      if (seen.has(k)) continue; seen.add(k); out.push(a, b, c);
    }
    const rep = new Uint32Array(cell.size); for (const c of cell.values()) rep[c.i] = c.rep;
    return { res: new Uint32Array(out), P0: P, rep };
  };
  for (let k = 0; k < 18; k++) {
    const h = Math.sqrt(lo * hi), r = run(h);
    if (r.res.length / 3 > budget) lo = h; else { hi = h; best = r; }
  }
  return best ?? run(hi);
}

/**
 * LOD0: meshopt on the full vertices (normal / UV seams kept — close up the shading matters), but with a weighted
 * budget per material: the paint (big smooth panels, where a coarse mesh shows as dents) keeps most of its triangles,
 * the rims / discs / atlas parts give theirs up. The error bound is raised step by step until the target is met.
 */
function weightedSimplify(doc, target) {
  const W = { sc_int: 0.25, sc_paint: 6, sc_paint_dark: 3, sc_window: 3, sc_stripe: 3, sc_lens: 2, sc_tail: 1.5, sc_lamp: 2, sc_rim: 0.25, sc_disc: 0.3, sc_lights: 0.8, sc_carbon: 0.7, sc_trim: 0.7, sc_tyre: 0.6, sc_chrome: 0.8, sc_grille: 0.5, sc_bar: 1, sc_lamp_glass: 1.5 };
  const prims = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives());
  const count = (p) => p.getIndices().getCount() / 3;
  const wt = (p) => count(p) * (W[p.getMaterial().getName()] ?? 1);
  const total = prims.reduce((a, p) => a + wt(p), 0);
  const buf = doc.getRoot().listBuffers()[0];
  for (const p of prims) {
    const n = count(p);
    const budget = Math.max(12, Math.min(n, Math.round((target * wt(p)) / total)));
    if (n <= budget) continue;
    const pos = p.getAttribute('POSITION').getArray();
    const idx = Uint32Array.from(p.getIndices().getArray());
    let res = idx;
    for (const err of [0.002, 0.005, 0.01, 0.02, 0.04]) { [res] = MeshoptSimplifier.simplify(idx, new Float32Array(pos), 3, budget * 3, err, []); if (res.length / 3 <= budget * 1.1) break; }
    // compact: only the vertices still used
    const remap = new Map(), order = [];
    for (const v of res) if (!remap.has(v)) { remap.set(v, order.length); order.push(v); }
    for (const sem of p.listSemantics()) {
      const a = p.getAttribute(sem), k = a.getElementSize(), src = a.getArray();
      const dst = new src.constructor(order.length * k);
      order.forEach((v, i) => { for (let c = 0; c < k; c++) dst[i * k + c] = src[v * k + c]; });
      p.setAttribute(sem, doc.createAccessor().setType(a.getType()).setArray(dst).setNormalized(a.getNormalized()).setBuffer(buf));
    }
    p.setIndices(doc.createAccessor().setType('SCALAR').setArray(Uint32Array.from(res, (v) => remap.get(v))).setBuffer(buf));
  }
}

async function buildLod(lod, target) {
  const { doc, made } = await loadClean(lod);
  if (lod >= 1) {
    // v60 optimisation: LOD1 (40–120 m) folds the same small parts as LOD2 → 14 draw calls instead of 25
    for (const [from, to] of Object.entries(LOD2_FOLD)) {
      for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) if (p.getMaterial() === made[from]) {
        p.setMaterial(made[to]);
        if (!made[to].getBaseColorTexture()) p.setAttribute('TEXCOORD_0', null);
        else if (!p.getAttribute('TEXCOORD_0')) p.setMaterial(made.sc_trim);
      }
    }
  }
  groupForJoin(doc, lod < 2);
  await doc.transform(weld({}), join({ keepNamed: false }), dedup(), prune());
  // after join the static body is one mesh: name its node; the light bar lamps stay findable by material name
  let res = null;
  if (lod === 0) weightedSimplify(doc, target);
  else seamlessSimplify(doc, target);
  const out = res ? res.d : doc;
  if (lod === 2) await out.transform(flatten());
  await out.transform(
    weld({}), join({ keepNamed: true }), dedup(), prune(),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: lod === 0 ? [512, 512] : lod === 1 ? [256, 256] : [128, 128], quality: 82 }),
    draco({ method: 'edgebreaker', quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }),
  );
  // neutral, predictable names: node + mesh = sc_<material> (body) / sc_wheel_XX_<material> (wheels)
  for (const n of out.getRoot().listNodes()) {
    const m = n.getMesh(); if (!m) continue;
    const mat = m.listPrimitives()[0].getMaterial().getName().replace(/^sc_/, '');
    const parent = n.getParentNode()?.getName() ?? '';
    const nm = /^sc_wheel_/.test(parent) ? `${parent}_${mat}` : `sc_${mat}`;
    n.setName(nm); m.setName(nm);
  }
  return { doc: out, ratio: res?.r ?? 1 };
}

/* ------------------------------------------------------------------ build */
fs.mkdirSync(OUT, { recursive: true });
const report = { source: path.relative(ROOT, SRC), sourceBytes: fs.statSync(SRC).size, lods: [] };
{
  const s = await io.read(SRC);
  report.sourceTriangles = tris(s);
  report.sourceMeshes = s.getRoot().listMeshes().length;
  report.sourceMaterials = s.getRoot().listMaterials().length;
}
for (const [lod, target] of [[0, 52000], [1, 12000], [2, 3000]]) {
  const { doc, ratio } = await buildLod(lod, target);
  const file = path.join(OUT, `sc_lod${lod}.glb`);
  await io.write(file, doc);
  const r = doc.getRoot();
  const t0 = performance.now();
  const back = await io.read(file);       // decode time (Draco) as a rough load-time figure
  const decodeMs = performance.now() - t0;
  const entry = {
    lod, file: path.relative(ROOT, file), bytes: fs.statSync(file).size, triangles: tris(back), ratio: +ratio.toFixed(4), decodeMs: +decodeMs.toFixed(1),
    nodes: r.listNodes().map((n) => n.getName()),
    meshes: r.listMeshes().map((m) => ({ name: m.getName(), primitives: m.listPrimitives().map((p) => p.getMaterial()?.getName()) })),
    materials: r.listMaterials().map((m) => m.getName()),
    textures: r.listTextures().map((t) => ({ name: t.getName(), mime: t.getMimeType(), size: t.getSize() })),
  };
  // brand guard: nothing in the file may carry a maker's name
  const all = JSON.stringify(entry);
  if (/aston|vantage|martin|\bAM_|aiF1|badge|emblem|plate|logo/i.test(all)) throw new Error('brand word left in ' + entry.file);
  for (const m of entry.materials) if (BRANDED_TEX_MATERIALS.test(m)) throw new Error('branded material left: ' + m);
  if (entry.bytes > 2 * 1024 * 1024) throw new Error(`${entry.file} is over 2 MB`);
  report.lods.push(entry);
  console.log(`LOD${lod}: ${entry.triangles} tris, ${(entry.bytes / 1024).toFixed(0)} KB, ${entry.meshes.length} meshes, ${entry.materials.length} materials, decode ${entry.decodeMs} ms`);
}
{ const t0 = performance.now(); await io.read(SRC); report.sourceDecodeMs = +(performance.now() - t0).toFixed(1); }
report.badgeCuts = [...cutLog];
console.log(cutLog.join('; '));
fs.writeFileSync(REPORT, JSON.stringify(report, null, 1));
console.log('source:', report.sourceTriangles, 'tris', (report.sourceBytes / 1048576).toFixed(1), 'MB, read', report.sourceDecodeMs, 'ms');
