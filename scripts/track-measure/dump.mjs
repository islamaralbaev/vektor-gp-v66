import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import fs from 'fs';
const [src, out] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'draco3d.decoder': await draco3d.createDecoderModule()});
const doc = await io.read(src);
const meta = [];
for (const n of doc.getRoot().listNodes()) {
  const m = n.getMesh(); if (!m) continue;
  const w = n.getWorldMatrix();
  for (const p of m.listPrimitives()) {
    const pos = p.getAttribute('POSITION'), idx = p.getIndices();
    const cnt = idx ? idx.getCount() : pos.getCount();
    const f = new Float32Array(cnt * 3); const v = [0,0,0];
    for (let i = 0; i < cnt; i++) {
      pos.getElement(idx ? idx.getScalar(i) : i, v);
      f[i*3] = w[0]*v[0]+w[4]*v[1]+w[8]*v[2]+w[12];
      f[i*3+1] = w[1]*v[0]+w[5]*v[1]+w[9]*v[2]+w[13];
      f[i*3+2] = w[2]*v[0]+w[6]*v[1]+w[10]*v[2]+w[14];
    }
    const ex = n.getExtras() ?? {};
    const key = ex.original_name ?? n.getName();   // files keep the original Object_N names the scripts use
    fs.writeFileSync(`${out}/${key}.bin`, Buffer.from(f.buffer));
    const mat = p.getMaterial();
    meta.push({ name: key, named: n.getName(), category: ex.category, mat: mat?.getName(), tris: cnt/3, color: mat?.getBaseColorFactor(), tex: mat?.getBaseColorTexture()?.getURI() || mat?.getBaseColorTexture()?.getName(), alpha: mat?.getAlphaMode(), emissive: mat?.getEmissiveFactor() });
  }
}
fs.writeFileSync(`${out}/meta.json`, JSON.stringify(meta, null, 1));
console.log(meta.length);
