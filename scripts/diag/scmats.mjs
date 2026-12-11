import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const d = await io.read(process.argv[2]);
for (const m of d.getRoot().listMaterials()) {
  const ex = m.listExtensions().map(e=>e.extensionName.replace('KHR_materials_','')).join('+');
  console.log(m.getName().replace('AstonMartin_VantageV8Reward_2018','AM_').padEnd(36), m.getBaseColorFactor().map(x=>x.toFixed(2)).join(','), 'met', m.getMetallicFactor().toFixed(2), 'rgh', m.getRoughnessFactor().toFixed(2), m.getAlphaMode(), 'em', m.getEmissiveFactor().map(x=>x.toFixed(1)).join(','), m.getBaseColorTexture()?'TEX':'', m.getNormalTexture()?'NRM':'', m.getMetallicRoughnessTexture()?'MR':'', m.getEmissiveTexture()?'EMT':'', ex);
}
const sets = new Map();
for (const mesh of d.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) { const k = p.listSemantics().sort().join(',') + ' ' + p.getMode(); sets.set(k, (sets.get(k)||0)+1); }
console.log(sets);
