/** Optional browser harness. VGP_PLAYWRIGHT_MODULE and VGP_CHROMIUM may point at existing test tools. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const {chromium}=await import(process.env.VGP_PLAYWRIGHT_MODULE ?? 'playwright');
const webPort=5199,netPort=33003,origin=`http://127.0.0.1:${webPort}`;
const vite=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(webPort),'--strictPort'],{env:{...process.env,VGP_FROZEN:'1'},stdio:'pipe'});
const netServer=spawn(process.execPath,['server/index.mjs'],{env:{...process.env,PORT:String(netPort)},stdio:'pipe'});
let log='';for(const p of [vite,netServer]){p.stdout.on('data',d=>log+=d);p.stderr.on('data',d=>log+=d);}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let browser;
const checks=[];mkdirSync('../android-tools/screenshots',{recursive:true});
try {
 for(let i=0;i<200;i++){try{if((await fetch(origin)).ok)break;}catch{}await sleep(100);}
 browser=await chromium.launch({executablePath:process.env.VGP_CHROMIUM,headless:true,args:['--no-sandbox','--single-process','--no-zygote','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader','--mute-audio']});
 const context=await browser.newContext({viewport:{width:844,height:390},hasTouch:true,isMobile:true,deviceScaleFactor:1});
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin);await page.waitForFunction(()=>window.__vgp,{timeout:60000});
 await page.evaluate(()=>window.__vgp.store.useGame.getState().updateSettings({quality:'low'}));
 async function inspect(name,selector){
  await page.locator(selector).waitFor();await page.waitForTimeout(150);
  const bounds=await page.locator(selector).evaluate(el=>{const b=el.getBoundingClientRect();return{x:b.x,y:b.y,width:b.width,height:b.height,scrollWidth:el.scrollWidth,clientWidth:el.clientWidth};});
  const view=page.viewportSize();assert(bounds.x>=-1&&bounds.y>=-1&&bounds.x+bounds.width<=view.width+1&&bounds.y+bounds.height<=view.height+1,name+' fits viewport: '+JSON.stringify(bounds));
  assert(bounds.scrollWidth<=bounds.clientWidth+2,name+' has no horizontal overflow: '+JSON.stringify(bounds));
  checks.push({name,viewport:view,bounds});
  await page.screenshot({path:`../android-tools/screenshots/${name}.png`});
 }
 await inspect('phone-menu','.menu');
 const cols=await page.locator('.menu').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length);assert.equal(cols,2,'landscape retains two PC-style columns');
 await page.evaluate(()=>window.__vgp.store.useGame.getState().openSetup('chorsu_v2','practice'));
 await inspect('phone-setup','.setup-panel');
 await page.evaluate(()=>window.__vgp.store.useGame.getState().closeSetup());
 await page.evaluate(()=>window.__vgp.store.useGame.getState().setSettingsOpen(true));await inspect('phone-settings','.settings');
 await page.evaluate(()=>{window.__vgp.store.useGame.getState().setSettingsOpen(false);window.__vgp.store.useGame.getState().setScreen('garage');});
 await inspect('phone-garage','.garage');
 await page.waitForFunction(()=>window.__three);
 await page.evaluate(()=>window.__vgp.store.useGame.getState().setSettingsOpen(true));
 await page.waitForFunction(()=>window.__three.get().frameloop==='never');
 await page.evaluate(()=>window.__vgp.store.useGame.getState().setSettingsOpen(false));
 await page.waitForFunction(()=>window.__three.get().frameloop==='always');
 checks.push({name:'covered studio render stopped/resumed',frameloop:'never → always'});
 await page.evaluate(()=>window.__vgp.store.useGame.getState().setScreen('lobby'));
 await page.locator('.mp-connect input').first().fill('Mobile tester');
 await page.locator('.mp-connect input').last().fill(`127.0.0.1:${netPort}`);
 await page.locator('.mp-connect .btn.primary').click();await page.locator('.mp-actions').waitFor();
 await inspect('phone-create','.mp-screen');
 const actions=await page.locator('.mp-actions .btn').evaluateAll(els=>els.map(e=>({x:e.getBoundingClientRect().x,y:e.getBoundingClientRect().y,h:e.getBoundingClientRect().height})));
 assert.equal(actions[0].y,actions[1].y,'create/join side by side');assert(actions.every(a=>a.h>=44),'touch buttons at least44px');
 await page.locator('.mp-code').fill('0047');await page.locator('form .btn.primary').click();await page.locator('.mp-code-big').waitFor();
 assert.equal((await page.locator('.mp-code-big b').textContent()).trim(),'0047');
 await inspect('phone-lobby','.mp-screen');
 await page.setViewportSize({width:1024,height:768});await inspect('tablet-lobby','.mp-screen');
 await page.setViewportSize({width:390,height:844});await inspect('portrait-lobby','.mp-screen');
 await page.locator('.mp-lobby .btn.ghost').click();await page.locator('.mp-actions').waitFor();
 await page.locator('.mp-actions .btn').last().click();const code=page.locator('.mp-code');assert.equal(await code.getAttribute('inputmode'),'numeric');assert.equal(await code.getAttribute('type'),'text');
 await code.fill('0000');await page.locator('form .btn.primary').click();await page.locator('[role="alert"]').waitFor();assert((await page.locator('[role="alert"]').textContent()).includes('xona yo‘q'),'missing room differs from connection failure');
 await page.setViewportSize({width:844,height:240});await code.focus();await code.scrollIntoViewIfNeeded();await page.locator('form .btn').scrollIntoViewIfNeeded();
 checks.push({name:'keyboard-sized viewport',inputMode:'numeric',submitReachable:true,physicalKeyboardTest:false});
 await page.setViewportSize({width:844,height:390});
 await page.evaluate(async()=>{window.__vgp.store.useGame.setState({mode:'practice'});(await import('/scripts/net/ui-fixture.tsx')).showOverlay('pause');});
 await inspect('phone-pause','.pause');
 await page.evaluate(async()=>{const f=await import('/scripts/net/ui-fixture.tsx');f.hideOverlay();f.showOverlay('results');});
 await inspect('phone-results','.results-card');
 await page.evaluate(async()=>{(await import('/scripts/net/ui-fixture.tsx')).hideOverlay();window.__vgp.store.useGame.getState().setScreen('menu');window.__vgp.store.useGame.getState().setPanel('race');});
 await inspect('phone-race-settings','.overlay .panel');
 await page.evaluate(()=>window.__vgp.store.useGame.getState().setPanel('none'));
 await page.setViewportSize({width:1440,height:900});await page.evaluate(()=>{window.__vgp.netc.net.disconnect();window.__vgp.store.useGame.getState().setScreen('menu');});await inspect('desktop-menu','.menu');
 assert.equal(errors.length,0,JSON.stringify(errors));
 writeFileSync('../android-tools/ui-results.json',JSON.stringify({checks,pageErrors:errors,renderer:'headless software WebGL; not an Android device or FPS benchmark'},null,2));
 console.log('PASS:',checks.map(c=>c.name).join(', '),'; numeric codes, actual UI create0047, missing-room error, touch targets, no page errors.');
} catch(e){console.error(log.slice(-1800));console.error(e);process.exitCode=1;} finally {
 vite.kill();netServer.kill();
 await Promise.race([browser?.close(),sleep(3000)]);
 // Single-process software GL can keep its driver thread alive in restricted CI.
 process.exit(process.exitCode ?? 0);
}
