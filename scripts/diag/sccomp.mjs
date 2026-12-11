// connected components (by position) of one source mesh: size, centre, triangle count
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const d = await io.read('scripts/src-models/safety_car_source.glb');
const n = d.getRoot().listNodes().find((x) => x.getName() === process.argv[2]);
for (const p of n.getMesh().listPrimitives()) {
  const P = p.getAttribute('POSITION').getArray(), I = p.getIndices().getArray();
  const key = (v) => `${Math.round(P[3*v]*1e4)},${Math.round(P[3*v+1]*1e4)},${Math.round(P[3*v+2]*1e4)}`;
  const id = new Map(); const par = [];
  const f = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
  const cv = (v) => { const k = key(v); if (!id.has(k)) { id.set(k, par.length); par.push(par.length); } return id.get(k); };
  for (let t = 0; t < I.length; t += 3) { const a = f(cv(I[t])), b = f(cv(I[t+1])), c = f(cv(I[t+2])); par[b] = a; par[f(c)] = f(a); }
  const comps = new Map();
  for (let t = 0; t < I.length; t += 3) { const r = f(cv(I[t])); let c = comps.get(r); if (!c) comps.set(r, c = { n: 0, mn: [9,9,9], mx: [-9,-9,-9] });
    c.n++; for (let k = 0; k < 3; k++) { const v = I[t+k]; for (let j = 0; j < 3; j++) { c.mn[j] = Math.min(c.mn[j], P[3*v+j]); c.mx[j] = Math.max(c.mx[j], P[3*v+j]); } } }
  const list = [...comps.values()].sort((a, b) => b.n - a.n);
  console.log(process.argv[2], 'components', list.length);
  for (const c of list) console.log(String(c.n).padStart(6), 'c', c.mn.map((x, j) => ((x + c.mx[j]) / 2).toFixed(2)).join(','), 'sz', c.mn.map((x, j) => (c.mx[j] - x).toFixed(2)).join(','));
}
