/**
 * v60: checks of the shipped Safety car model (public/models/safety_car/sc_lod*.glb)
 *   npm run test:sc-model
 * size ≤ 2 MB each, triangle budgets, the nodes the game needs (4 wheels, lamps, paint), textures ≤ 512 px WebP,
 * and the brand check: no node / mesh / material / texture name and no texture image may carry a maker's name.
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import fs from 'node:fs';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() });
let fail = 0;
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) fail++; };
const BRAND = /aston|martin|vantage|\bamr?\b|aiF1|badge|emblem|logo|plate|f1/i;
const BUDGET = [[30000, 55000], [9000, 14000], [2000, 3600]];
for (const lod of [0, 1, 2]) {
  const f = `public/models/safety_car/sc_lod${lod}.glb`;
  const bytes = fs.statSync(f).size;
  const t0 = performance.now();
  const d = await io.read(f);
  const ms = performance.now() - t0;
  const r = d.getRoot();
  const tris = r.listMeshes().reduce((s, m) => s + m.listPrimitives().reduce((a, p) => a + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0), 0);
  ok(bytes <= 2 * 1024 * 1024, `LOD${lod}: ${(bytes / 1024).toFixed(0)} KB ≤ 2 MB (o‘qish ${ms.toFixed(0)} ms)`);
  ok(tris >= BUDGET[lod][0] && tris <= BUDGET[lod][1], `LOD${lod}: ${tris} uchburchak (${BUDGET[lod].join('…')})`);
  const names = [...r.listNodes().map((n) => n.getName()), ...r.listMeshes().map((m) => m.getName()), ...r.listMaterials().map((m) => m.getName()), ...r.listTextures().map((t) => t.getName() + ' ' + t.getURI())];
  const bad = names.filter((n) => BRAND.test(n));
  ok(bad.length === 0, `LOD${lod}: nomlarda brend yo‘q (${names.length} ta nom tekshirildi)${bad.length ? ': ' + bad.join(', ') : ''}`);
  ok(r.listMaterials().length <= 18, `LOD${lod}: ${r.listMaterials().length} material (≤ 18)`);
  for (const t of r.listTextures()) { const [w, h] = t.getSize(); ok(w <= 512 && h <= 512 && t.getMimeType() === 'image/webp', `LOD${lod}: tekstura ${t.getName()} ${w}×${h} ${t.getMimeType()}`); }
  const nn = r.listNodes().map((n) => n.getName());
  if (lod < 2) for (const w of ['FL', 'FR', 'RL', 'RR']) ok(nn.includes('sc_wheel_' + w), `LOD${lod}: g‘ildirak tuguni sc_wheel_${w}`);
  ok(r.listMaterials().some((m) => m.getName() === 'sc_lamp'), `LOD${lod}: chiroq paneli materiali sc_lamp`);
  ok(r.listMaterials().some((m) => m.getName() === 'sc_paint'), `LOD${lod}: kuzov bo‘yog‘i sc_paint`);
  ok(r.listMaterials().some((m) => m.getName() === 'sc_tail'), `LOD${lod}: orqa chiroqlar sc_tail`);
  // the model sits on the ground, nose at +Z
  let mn = [9, 9, 9], mx = [-9, -9, -9];
  for (const n of r.listNodes()) { const m = n.getMesh(); if (!m) continue; const w = n.getWorldMatrix(); for (const p of m.listPrimitives()) { const P = p.getAttribute('POSITION').getArray(); for (let i = 0; i < P.length; i += 3) { const v = [0, 1, 2].map((k) => w[k] * P[i] + w[4 + k] * P[i + 1] + w[8 + k] * P[i + 2] + w[12 + k]); for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], v[k]); mx[k] = Math.max(mx[k], v[k]); } } } }
  ok(Math.abs(mn[1]) < 0.03 && mx[2] - mn[2] > 4.2 && mx[2] - mn[2] < 4.7, `LOD${lod}: yerda turadi (y min ${mn[1].toFixed(3)}), uzunligi ${(mx[2] - mn[2]).toFixed(2)} m`);
}
const src = fs.statSync('scripts/src-models/safety_car_source.glb').size;
console.log(`manba: ${(src / 1048576).toFixed(1)} MB → jami ${(([0, 1, 2].reduce((a, l) => a + fs.statSync(`public/models/safety_car/sc_lod${l}.glb`).size, 0)) / 1024).toFixed(0)} KB`);
console.log(fail ? `${fail} ta xato` : 'hammasi OK');
process.exit(fail ? 1 : 0);
