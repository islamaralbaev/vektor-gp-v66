import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() });
for (const f of ['car_v2','car_v2_lod1','car_v2_lod2']) {
  const d = await io.read('public/models/cars/v2/parts/'+f+'.glb');
  const out = [];
  for (const me of d.getRoot().listMeshes()) if (/susp|diffuser/.test(me.getName())) out.push(me.getName() + ':' + me.listPrimitives().map((p) => { const i = p.getIndices(); return ((i ? i.getCount() : p.getAttribute('POSITION').getCount()) / 3) + (i ? '' : 'n'); }).join('+'));
  console.log(f, out.join('  '));
}
