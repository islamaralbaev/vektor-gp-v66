import assert from 'node:assert/strict';
import { build } from 'esbuild';
const mocks = {
  '../game/session': 'export const getBuiltTrack=()=>null; export const invalidateBuiltTrack=()=>{};',
  '../tracks/registry': 'export const setScratchTrack=()=>{}; export const getTrackData=()=>null;',
  '../cars/build': 'export const teamBuild=()=>null; export const normalizeBuild=x=>x;',
  '../cars/garageSave': 'export const playerBuild=()=>null;',
  '../game/race': 'export const aiLineup=()=>[];',
  '../data/teams': 'export const TEAMS=[];',
  '../game/store': 'export const useGame={getState:()=>({})};',
  '../data/tyres': "export const COMPOUNDS=['medium'];",
  './client': 'export const net={on:f=>{globalThis.receive=f;return ()=>{}},serverNow:()=>globalThis.clock,send:()=>{}};export const useNet={getState:()=>({room:null})};',
};
await build({entryPoints:['src/net/mpSession.ts'],outfile:'scripts/net/.interp.mjs',bundle:true,platform:'node',format:'esm',plugins:[{name:'session-harness',setup(b){
 b.onResolve({filter:/.*/},a=>a.importer.endsWith('/mpSession.ts') && mocks[a.path] ? {path:a.path,namespace:'mock'} : undefined);
 b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path]}));
}}]});
const {attachNet}=await import('./.interp.mjs');
let removed=null;
const rc={netId:'p2',kind:'remote',car:{wheelRotF:0,wheelRotR:0},tyres:{},timer:{},prev:{},render:{}};
const session={cars:[rc],track:{length:100,spacing:1,n:100},wallTime:0,race:null,world:{removeCar:c=>removed=c}};
const detach=attachNet(session);
const row=(s,yaw)=>['p2',0,0,0,yaw,0,0,s,0,0,1,5000,0,0,0];
receive({type:'states',t:1000,cars:[row(1,3.1)]});
receive({type:'states',t:1100,cars:[row(99,-3.1)]});
globalThis.clock=1150;session.remoteUpdate(session);
assert(Math.abs(rc.car.s)<1e-8,'backward start-line crossing takes short path');
assert(Math.abs(Math.abs(rc.car.yaw)-Math.PI)<1e-8,'yaw wraps through pi');
receive({type:'left',netIds:['p2']});
assert.equal(removed,rc.car,'departed collider removed');
assert.equal(session.cars.length,0);
session.remoteUpdate(session);detach();
console.log('PASS: reverse lap-wrap interpolation, yaw wrap, departed-car collider cleanup.');
