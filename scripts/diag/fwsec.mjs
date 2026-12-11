import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule(), 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(process.argv[2]);
const X = +(process.argv[3] ?? 0.5);
const mul = (m, v) => [m[0]*v[0]+m[4]*v[1]+m[8]*v[2]+m[12], m[1]*v[0]+m[5]*v[1]+m[9]*v[2]+m[13], m[2]*v[0]+m[6]*v[1]+m[10]*v[2]+m[14]];
for (const n of doc.getRoot().listNodes()) {
  const name = n.getName(); if (!/^fw_|^nose$/.test(name) || !n.getMesh()) continue;
  const M = n.getWorldMatrix();
  const pts = [];
  for (const prim of n.getMesh().listPrimitives()) { const a = prim.getAttribute('POSITION'); for (let i = 0; i < a.getCount(); i++) { const w = mul(M, a.getElement(i, [])); if (Math.abs(w[0] - X) < 0.03) pts.push(w); } }
  if (!pts.length) { console.log(name, 'none at x', X); continue; }
  // sort by z: the profile at that x: leading (max z, forward) and trailing (min z)
  pts.sort((a, b) => b[2] - a[2]);
  const lead = pts[0], trail = pts[pts.length - 1];
  const ymin = Math.min(...pts.map(p => p[1])), ymax = Math.max(...pts.map(p => p[1]));
  console.log(name.padEnd(14), 'n', pts.length, 'z', trail[2].toFixed(3), '..', lead[2].toFixed(3), ' y', ymin.toFixed(3), '..', ymax.toFixed(3), ' lead y', lead[1].toFixed(3), ' trail y', trail[1].toFixed(3));
}
