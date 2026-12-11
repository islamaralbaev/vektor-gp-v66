import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() });
for (const f of ['car_v2','car_v2_lod1','car_v2_lod2']) {
  const d = await io.read('public/models/cars/v2/parts/'+f+'.glb');
  let m=0,t=0; const mats=new Set(); const per=[];
  for (const me of d.getRoot().listMeshes()) { let mt=0; for (const p of me.listPrimitives()) { m++; const i=p.getIndices(); const c=(i?i.getCount():p.getAttribute('POSITION').getCount())/3; t+=c; mt+=c; mats.add(p.getMaterial()?.getName()); } per.push([me.getName(), mt]); }
  per.sort((a,b)=>b[1]-a[1]);
  console.log(f,'prims',m,'tris',t,'mats',[...mats].join(','),'top',JSON.stringify(per.slice(0,8)));
}
