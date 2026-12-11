import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import { xcodePlan } from './commands.mjs';
const root = fileURLToPath(new URL('../../', import.meta.url));
process.chdir(root);
const at = (name) => readFileSync(name, 'utf8');
const pkg = JSON.parse(at('package.json'));
const lock = JSON.parse(at('package-lock.json'));
assert.equal(pkg.dependencies['@capacitor/ios'], '8.6.0');
assert.equal(lock.packages['node_modules/@capacitor/ios'].version, lock.packages['node_modules/@capacitor/core'].version);
const swift = at('ios/App/CapApp-SPM/Package.swift');
assert(swift.includes('exact: "8.6.0"'));
for (const plugin of ['@capacitor-community/keep-awake', '@capacitor/app', '@capacitor/haptics', '@capacitor/splash-screen']) {
  assert(swift.includes('node_modules/' + plugin));
  assert(existsSync('node_modules/' + plugin + '/Package.swift'));
}
assert.equal(JSON.parse(at('ios/App/App/capacitor.config.json')).server.url, undefined, 'bundle offline game; no live-reload server');
const sim = xcodePlan('simulator', {}, root);
assert(sim.includes('CODE_SIGNING_ALLOWED=NO') && sim.includes('iphonesimulator'));
assert.throws(() => xcodePlan('archive', {}, root), /VGP_APPLE_TEAM_ID/);
const signed = xcodePlan('archive', {VGP_APPLE_TEAM_ID:'ABCDEFGHIJ'}, root);
assert(signed.includes('DEVELOPMENT_TEAM=ABCDEFGHIJ') && !signed.includes('CODE_SIGNING_ALLOWED=NO'));
const unsigned = xcodePlan('archive', {VGP_IOS_UNSIGNED:'1'}, root);
assert(unsigned.includes('CODE_SIGNING_ALLOWED=NO') && !unsigned.some(x=>x.startsWith('DEVELOPMENT_TEAM=')));
assert.throws(() => xcodePlan('export', {}, root), /VGP_EXPORT_OPTIONS/);
assert(xcodePlan('export', {VGP_EXPORT_OPTIONS:'ExportOptions.plist'}, root).includes('-exportArchive'));
const work = 'scripts/ios/.work';mkdirSync(work,{recursive:true});
await build({entryPoints:['src/native/motion.ts'],outfile:work+'/motion.mjs',bundle:true,platform:'node',format:'esm',packages:'external',logLevel:'error'});
const {requestMotionAccess,useMotionAccess} = await import('./.work/motion.mjs');
globalThis.window = {};
assert.equal(await requestMotionAccess(), false);assert.equal(useMotionAccess.getState().status, 'unavailable');
window.DeviceMotionEvent = {requestPermission:async()=> 'denied'};
assert.equal(await requestMotionAccess(), false);assert.equal(useMotionAccess.getState().status, 'denied');
window.DeviceMotionEvent.requestPermission = async()=> {throw Error('gesture missing');};
assert.equal(await requestMotionAccess(),false);
window.DeviceMotionEvent.requestPermission = async()=> 'granted';
assert.equal(await requestMotionAccess(),true);assert.equal(useMotionAccess.getState().status,'granted');
window.DeviceMotionEvent = {};
assert.equal(await requestMotionAccess(),true,'Android/browser with motion but no permission API stays supported');
console.log('PASS: pinned iOS runtime, SPM plugins, offline config, signed/unsigned command plans, motion grant/denial/unsupported handling.');
// Exercise real platform.ts with native bridges replaced by observable stubs.
for (const platform of ['ios','android']) {
 globalThis.calls = {exit:0,awake:0,splash:0,audio:[],events:{},dom:{},paused:false};
 globalThis.document = {documentElement:{classList:{toggle(){}},style:{setProperty(){}}},addEventListener:(name,fn)=>calls.dom[name]=fn,hidden:false};
 globalThis.window = {innerHeight:390,addEventListener(){}};
 const mocks = {
  '@capacitor/core':`export const Capacitor={isNativePlatform:()=>true,getPlatform:()=>${JSON.stringify(platform)}};`,
  '@capacitor/app':`export const App={exitApp:async()=>{calls.exit++},addListener:async(name,fn)=>{calls.events[name]=fn;return{remove(){}}}};`,
  '@capacitor/haptics':'export const ImpactStyle={Light:1,Medium:2,Heavy:3};export const Haptics={vibrate:async()=>{},impact:async()=>{}};',
  '@capacitor/splash-screen':'export const SplashScreen={hide:async()=>{calls.splash++}};',
  '@capacitor-community/keep-awake':'export const KeepAwake={keepAwake:async()=>{calls.awake++},allowSleep:async()=>{}};',
  '../net/client':'export const net={disconnect(){}};',
  '../audio/engineAudio':'export const holdAudio=x=>calls.audio.push(x);export const getAudioContext=()=>null;',
  '../game/store':`const state={screen:'drive',settings:{haptics:false},setPaused:x=>calls.paused=x,setExitAsk:()=>{}};export const useGame={getState:()=>state,subscribe:()=>()=>{}};`,
 };
 const output=work+'/platform-'+platform+'.mjs';
 await build({entryPoints:['src/native/platform.ts'],outfile:output,bundle:true,platform:'node',format:'esm',logLevel:'error',plugins:[{name:'native-harness',setup(b){
  b.onResolve({filter:/.*/},a=>a.importer.endsWith('/platform.ts')&&mocks[a.path]?{path:a.path,namespace:'native'}:undefined);
  b.onLoad({filter:/.*/,namespace:'native'},a=>({contents:mocks[a.path]}));
 }}]});
 const mod=await import('./.work/platform-'+platform+'.mjs');mod.initPlatform();mod.exitApp();
 assert.equal(calls.exit,platform==='android'?1:0,'iOS never calls Android exit API');
 assert.equal('backButton' in calls.events,platform==='android');
 calls.events.appStateChange({isActive:false});assert.equal(calls.paused,true);assert.equal(calls.audio.at(-1),true);
 calls.events.appStateChange({isActive:true});assert.equal(calls.audio.at(-1),false);assert(calls.awake>0);
 assert.equal(calls.splash,1);
 console.log(`PASS: ${platform} app lifecycle, background audio/pause, foreground wake lock, exit/back API guards (mocked bridges).`);
}
const python = spawnSync('python3', ['scripts/ios/config-check.py'], {cwd:root,encoding:'utf8'});
if(python.error)throw Error('Structural plist tests need Python 3 (standard library only); native build does not.');
process.stdout.write(python.stdout);process.stderr.write(python.stderr);assert.equal(python.status,0);
