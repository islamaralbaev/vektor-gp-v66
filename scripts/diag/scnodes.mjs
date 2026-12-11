import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import { getBounds } from '@gltf-transform/core';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() });
const d = await io.read(process.argv[2]);
const r = d.getRoot();
for (const n of r.listNodes()) {
  const m = n.getMesh(); if (!m) { console.log('N', n.getName(), 'children', n.listChildren().length, 't', n.getTranslation().map(x=>x.toFixed(2)).join(',')); continue; }
  let tris = 0; const mats = [];
  for (const p of m.listPrimitives()) { const i = p.getIndices(); tris += (i ? i.getCount() : p.getAttribute('POSITION').getCount()) / 3; mats.push(p.getMaterial()?.getName()); }
  const b = getBounds(n);
  console.log(n.getName().padEnd(24), String(tris).padStart(6), mats.join(','), 'c', b.min.map((x,k)=>((x+b.max[k])/2).toFixed(2)).join(','), 'sz', b.max.map((x,k)=>(x-b.min[k]).toFixed(2)).join(','));
}
const out = '/tmp/scglb/tex'; const fs = await import('fs'); fs.mkdirSync(out, { recursive: true });
r.listTextures().forEach((t, k) => { const uses = r.listMaterials().filter((m) => [m.getBaseColorTexture(), m.getEmissiveTexture(), m.getNormalTexture(), m.getMetallicRoughnessTexture()].includes(t)).map((m) => m.getName()); fs.writeFileSync(`${out}/t${k}.png`, t.getImage()); console.log('TEX', k, t.getSize().join('x'), uses.join(',')); });
