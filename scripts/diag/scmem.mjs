import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() });
let G = 0, T = 0;
for (const l of [0, 1, 2]) {
  const d = await io.read(`public/models/safety_car/sc_lod${l}.glb`);
  let g = 0, t = 0;
  for (const m of d.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
    const n = p.getAttribute('POSITION').getCount();
    for (const s of p.listSemantics()) g += n * p.getAttribute(s).getElementSize() * 4; // three uses float32
    g += p.getIndices().getCount() * (n > 65535 ? 4 : 2);
  }
  for (const x of d.getRoot().listTextures()) { const [w, h] = x.getSize(); t += w * h * 4 * 4 / 3; }
  console.log(l, (g / 1048576).toFixed(2), (t / 1048576).toFixed(2)); G += g; T += t;
}
console.log('jami', (G / 1048576).toFixed(2), (T / 1048576).toFixed(2));
