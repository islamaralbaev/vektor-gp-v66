// which source meshes have triangles inside a box (finds small modelled badges)
import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const d = await io.read('scripts/src-models/safety_car_source.glb');
const [x0, y0, z0, x1, y1, z1] = process.argv.slice(2).map(Number);
for (const n of d.getRoot().listNodes()) {
  const m = n.getMesh(); if (!m) continue;
  const w = n.getWorldMatrix();
  for (const p of m.listPrimitives()) {
    const P = p.getAttribute('POSITION').getArray(), I = p.getIndices()?.getArray() ?? Uint32Array.from({ length: P.length / 3 }, (_, i) => i);
    let c = 0;
    for (let t = 0; t < I.length; t += 3) {
      let x = 0, y = 0, z = 0;
      for (let k = 0; k < 3; k++) { const v = I[t + k]; const px = P[3*v], py = P[3*v+1], pz = P[3*v+2];
        x += (w[0]*px + w[4]*py + w[8]*pz + w[12]) / 3; y += (w[1]*px + w[5]*py + w[9]*pz + w[13]) / 3; z += (w[2]*px + w[6]*py + w[10]*pz + w[14]) / 3; }
      if (x > x0 && x < x1 && y > y0 && y < y1 && z > z0 && z < z1) c++;
    }
    if (c) console.log(n.getName(), p.getMaterial().getName(), c);
  }
}
