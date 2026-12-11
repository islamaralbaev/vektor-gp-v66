// CPU regression tests: real Three.js buffers, controlled React frame hooks; no GPU required.
import { build } from 'esbuild';
import assert from 'node:assert/strict';
const out = 'scripts/regression/.effects-test.mjs';
await build({stdin:{contents:`
import { ImpactFX } from '../../src/game/ImpactFX';
import { SkidMarks } from '../../src/tracks/scenery/SkidMarks';
import { applyImpact, freshDamage } from '../../src/physics/damage';
export { ImpactFX, SkidMarks, applyImpact, freshDamage };
`,resolveDir:new URL('.',import.meta.url).pathname,loader:'ts'},outfile:out,bundle:true,platform:'node',format:'esm',packages:'external',jsx:'automatic',plugins:[{name:'harness',setup(b){
b.onResolve({filter:/^three$/},()=>({path:'three',external:true}));
b.onResolve({filter:/^(react|@react-three\/fiber)$|\/textures$|\/buildTrack$|\/session$/},a=>({path:a.path,namespace:'mock'}));
b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:a.path==='react'?`export const useMemo=f=>f(); export const useRef=x=>({current:x}); export const useEffect=f=>{const c=f();if(c)globalThis.cleanups.push(c)};`:a.path==='@react-three/fiber'?`export const useFrame=f=>globalThis.frames.push(f);`:a.path.endsWith('/textures')?`import {Texture} from 'three';export const smokeTex=()=>new Texture();`:a.path.endsWith('/session')?`export const getSession=()=>globalThis.session;`:`export const projectOnTrack=(t,x,z,i,p)=>{p.y=0};export const bankOffset=()=>0;`,loader:'js'}));
}}]});
globalThis.frames=[];globalThis.cleanups=[];
const {ImpactFX,SkidMarks,applyImpact,freshDamage}=await import('./.effects-test.mjs');
const damage=freshDamage();
const car={y:0,yaw:0,trackIdx:0};
const session={track:{},cars:[{id:1,color:'#ff0000',car,damage}]};
const tree=ImpactFX({session});
const [debris,sparks,dust]=tree.props.children.map(x=>x.props.object);
assert(debris.instanceColor,'colours allocated before first crash');
const tick=()=>frames[0]({},1/60);
damage.debris.push({x:1,z:1,nx:0,nz:1,n:3,speed:20});tick();
for(let i=0;i<60;i++)tick();
damage.debris.push({x:3,z:3,nx:0,nz:1,n:3,speed:20});tick();
for(let i=0;i<5350;i++)tick();
assert.equal(debris.instanceMatrix.array[0],0,'expired earlier slot hidden while later slots survive');
for(let i=0;i<40000;i++){
 if(i%3===0){car.impact={seq:i,dv:12,speed:30,x:2,z:3,nx:1,nz:0};damage.debris.push({x:2,z:3,nx:1,nz:0,n:26,speed:30});}
 tick();assert(debris.count<=260);assert(sparks.geometry.drawRange.count<=400);assert(dust.geometry.drawRange.count<=80);
}
for(let i=0;i<5500;i++)tick();
assert.equal(debris.count,0);assert.equal(sparks.geometry.drawRange.count,0);assert.equal(dust.geometry.drawRange.count,0);
const d=freshDamage();for(let i=0;i<100000;i++)applyImpact(d,{dv:30,dvn:30,angle:90,fwd:2,left:1,x:0,z:0,nx:0,nz:1,speed:30},i/60,()=>0.5);
assert.equal(d.debris.length,8,'headless/paused renderer event queue is bounded');
const {Vector3}=await import('three');
globalThis.frames=[];
const skidTree=SkidMarks({track:{brakeZones:[]}});
const marks=skidTree.props.children[0].props.object;
globalThis.session={spec:{},cars:[{id:1,car:{x:0,z:0,y:0,yaw:0,u:30,wheelSlip:[0,0,0,0],wheelRatio:[1,1,1,1]}}]};
const camera={position:new Vector3()};frames[0]({camera},1/60);
globalThis.session.cars[0].car.x=100;frames[0]({camera},1/60);
assert.equal(marks.count,0,'teleport must not draw a 100m skid quad');
globalThis.session.cars[0].car.x=102;frames[0]({camera},1/60);
assert.equal(marks.count,4,'normal wheelspin still draws four marks');
for(const clean of cleanups)clean();
console.log('PASS: >10 simulated minutes of repeated impacts; bounded buffers/queue, expiry holes, teleport skids, cleanup. GPU rendering not tested.');
