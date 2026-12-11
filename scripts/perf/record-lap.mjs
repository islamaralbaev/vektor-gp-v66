/**
 * Records one lap (the AI drives the player's car) as PNG frames for a pop-in check:
 *   node scripts/perf/record-lap.mjs <url> <track> <quality> <outDir> [stepsPerFrame=8] [w=480] [h=270]
 * Every frame is a real draw (software WebGL here, so slow); `stepsPerFrame` simulation steps between frames (8 = 2×
 * real time at 15 frames/s of video).
 */
import { createRequire } from 'module';
import fs from 'fs';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');
const [url, track, quality, outDir, stepsS, wS, hS] = process.argv.slice(2);
const STEPS = +(stepsS ?? 8), W = +(wS ?? 480), H = +(hS ?? 270);
fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
await page.goto(url);
await page.waitForFunction(() => !!window.__vgp, null, { timeout: 60000 });
await page.evaluate(([track, quality]) => {
  const g = window.__vgp.store.useGame.getState();
  g.updateSettings({ quality, qualityAuto: false, perfOverlay: false });
  g.setCamera?.('chase');
  g.startSession('timetrial', track);
}, [track, quality]);
await page.waitForFunction(() => window.__vgp.store.useGame.getState().screen === 'drive' && !!window.__vgp.session.getSession() && !!window.__three, null, { timeout: 400000 });
// frames by hand until the scene is pre-warmed (headless Chromium without a GPU presents ~1 frame/s)
await page.evaluate(async () => {
  const three = window.__three.getState ? window.__three.getState() : window.__three;
  three.setFrameloop('never');
  const s = window.__vgp.session.getSession();
  for (let k = 0; k < 3000 && !(s.ready ?? !!window.__vgp.rig.playerRig.parts); k++) { three.advance(performance.now() / 1000, true); await new Promise((r) => setTimeout(r, 0)); }
});
await page.evaluate((STEPS) => {
  const { session, driver } = window.__vgp;
  const s = session.getSession();
  const me = new driver.AIDriver({ id: s.player.id, car: s.car, spec: s.player.spec, track: s.track, difficulty: 'hard', personality: { brake: 0, consistency: 0.8, aggression: 0.4 }, aggression: 0.4, calib: 0.97, seed: 7 });
  const inp = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
  let fr = 0;
  s.controller = (ss) => {
    if (fr++ % 3 === 0) me.plan({ others: [], time: ss.wallTime, started: true, far: false }, 3 / 60);
    me.control(1 / 60, inp);
    return { throttle: inp.throttle, brake: inp.brake, steer: inp.steer, hybrid: inp.hybrid };
  };
  window.vgpPerf.perf.virtualSteps = STEPS;
  const three = window.__three.getState ? window.__three.getState() : window.__three;
  three.setFrameloop('never');
  // the car starts on the grid: drive from there, the frames from the line on
  document.querySelectorAll('.hud, .touch-controls').forEach((e) => { e.style.opacity = '0.85'; });
}, STEPS);
let k = 0, startLap = -1;
for (;;) {
  const st = await page.evaluate(() => {
    const three = window.__three.getState ? window.__three.getState() : window.__three;
    const s = window.__vgp.session.getSession();
    if (s.comparison) { s.comparison = null; window.__vgp.store.useGame.getState().setPaused(false); }
    three.advance(performance.now() / 1000, true);
    return { laps: s.player.timer.completedLaps.length, s: s.car.s, t: s.wallTime };
  });
  if (startLap < 0) { if (st.laps >= 1) startLap = st.laps; else continue; }
  if (st.laps > startLap) break;
  await page.screenshot({ path: `${outDir}/f${String(k++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 80 });
  if (k > 6000) break;
}
console.log(track, 'frames', k);
await browser.close();
