/** Optional viewport/permission UI checks. Chromium emulation is not Safari or an iPhone hardware test. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
const {chromium} = await import(process.env.VGP_PLAYWRIGHT_MODULE ?? 'playwright');
const port=5198, url=`http://127.0.0.1:${port}`;
const vite=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{env:{...process.env,VGP_FROZEN:'1'},stdio:'pipe'});
let serverLog='';vite.stdout.on('data',d=>serverLog+=d);vite.stderr.on('data',d=>serverLog+=d);
const pause=ms=>new Promise(r=>setTimeout(r,ms));let browser;
const results=[];
try {
 for(let i=0;i<200;i++){try{if((await fetch(url)).ok)break;}catch{}await pause(100);}
 browser=await chromium.launch({executablePath:process.env.VGP_CHROMIUM,headless:true,args:['--no-sandbox','--single-process','--no-zygote','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader','--mute-audio']});
 const context=await browser.newContext({viewport:{width:844,height:390},hasTouch:true,isMobile:true,deviceScaleFactor:1,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'});
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  window.__motionOutcome='denied';window.__motionRequests=0;
  Object.defineProperty(window,'DeviceMotionEvent',{configurable:true,value:class extends Event {static async requestPermission(){window.__motionRequests++;return window.__motionOutcome;}}});
 });
 await page.goto(url);await page.waitForFunction(()=>window.__vgp,{timeout:60000});
 await page.evaluate(()=>{const st=window.__vgp.store.useGame.getState();st.updateSettings({lang:'en',quality:'low',touch:{...st.settings.touch,enabled:true}});});
 const fits=async(selector,name)=>{
  const b=await page.locator(selector).evaluate(el=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height,overflow:el.scrollWidth>el.clientWidth+2};});
  const v=page.viewportSize();assert(b.x>=-1&&b.y>=-1&&b.x+b.w<=v.width+1&&b.y+b.h<=v.height+1&&!b.overflow,name+JSON.stringify(b));results.push({name,viewport:v});
 };
 await fits('.menu','landscape menu');
 await page.evaluate(()=>window.__vgp.store.useGame.getState().setSettingsOpen(true));
 await page.getByRole('tab',{name:'Controls',exact:true}).click();
 await page.getByRole('button',{name:'Tilt',exact:true}).last().click();
 await page.getByText('Motion access was not granted.',{exact:false}).waitFor();
 assert.equal(await page.evaluate(()=>window.__vgp.store.useGame.getState().settings.touch.steer),'buttons');
 results.push({name:'Denied motion permission selects buttons; error is visible'});
 await page.evaluate(()=>window.__motionOutcome='granted');
 await page.getByRole('button',{name:'Tilt',exact:true}).last().click();
 await page.waitForFunction(()=>window.__vgp.store.useGame.getState().settings.touch.steer==='tilt');
 assert.equal(await page.evaluate(()=>window.__motionRequests),2);
 results.push({name:'Granted motion permission enables tilt, requested from a tap'});
 await fits('.settings','phone controls dialog');
 await page.evaluate(()=>{const style=document.documentElement.style;style.setProperty('--safe-l','44px');style.setProperty('--safe-r','20px');});
 await fits('.settings','notch inset emulation');
 await page.setViewportSize({width:1194,height:834});await fits('.settings','iPad-size settings');
 await page.evaluate(()=>{window.__vgp.store.useGame.getState().setSettingsOpen(false);window.__vgp.store.useGame.getState().setScreen('lobby');});
 await fits('.mp-screen','iPad-size multiplayer');
 await page.setViewportSize({width:844,height:240});
 const address=page.locator('.mp-connect input').last();await address.fill('192.168.1.10:3000');await address.focus();await page.locator('.mp-connect .btn.primary').scrollIntoViewIfNeeded();await fits('.mp-screen','keyboard-size viewport');
 assert.deepEqual(errors,[]);
 mkdirSync('verification/v66-ios',{recursive:true});writeFileSync('verification/v66-ios/ui-results.json',JSON.stringify({checks:results,pageErrors:errors,engine:'Chromium software WebGL with iPhone UA and permission stubs; not real iOS/WebKit'},null,2));
 console.log('PASS: '+results.map(x=>x.name).join('; '));
} catch(e){console.error(serverLog.slice(-1000));console.error(e);process.exitCode=1;} finally {vite.kill();await Promise.race([browser?.close(),pause(3000)]);process.exit(process.exitCode??0);}
