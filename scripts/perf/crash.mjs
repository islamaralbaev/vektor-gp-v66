/**
 * Crash / spin graphics check (headless Chromium, software WebGL):
 *   node scripts/perf/crash.mjs <url> <track> <quality> <out.json> [shotsDir]
 * Scenarios on the track's longest straight: A) into the wall at 150 km/h, B) at 250 km/h, C) a spin (brake balance 40 %,
 * no ABS, full brake at 250 km/h). Frames are advanced by hand (as scripts/perf/laps.mjs); per frame: main-thread
 * time, shader programs linked, texture / buffer uploads (counted on the WebGL context), GC, NaN in the car / camera
 * pose, WebGL errors and context loss. Screenshots (real draw) before / during / after each scenario.
 * Software GPU: spikes are judged relative to the typical frame (REL, default 1.5); the causes are exact.
 */
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');
import fs from 'fs';

const [url, track, quality, out, shots] = process.argv.slice(2);
const REL = +(process.env.REL ?? 1.5);
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--enable-precise-memory-info', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
const consoleMsgs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consoleMsgs.push(`${m.type()}: ${m.text()}`.slice(0, 300)); });
page.on('pageerror', (e) => consoleMsgs.push('PAGEERROR ' + e.message));
await page.goto(url);
await page.waitForFunction(() => !!window.__vgp, null, { timeout: 60000 });
await page.evaluate(() => {
  // which geometry gets NaN positions (three.js reports "Computed radius is NaN")
  const T = window.__vgp.THREE, P = T.BufferGeometry.prototype, o = P.computeBoundingSphere;
  window.__nanGeo = [];
  P.computeBoundingSphere = function () { o.call(this); if (this.boundingSphere && !Number.isFinite(this.boundingSphere.radius)) { const s = window.__vgp.session.getSession?.(); window.__nanGeo.push({ t: s ? +s.wallTime.toFixed(2) : -1, count: this.attributes.position?.count, name: this.name, stack: new Error().stack.split('\n').slice(2, 9).map((l) => l.trim()).join(' < ') }); } };
});
await page.evaluate(([track, quality, REL]) => {
  const g = window.__vgp.store.useGame.getState();
  g.updateSettings({ quality, qualityAuto: false, damage: 'full', perfOverlay: true, assists: { ...g.settings.assists, braking: true, traction: 2 } });
  window.vgpPerf.perf.relative = REL; window.vgpPerf.perf.cpuMode = true;
  g.startSession('timetrial', track);
}, [track, quality, REL]);
await page.waitForFunction(() => window.__vgp.store.useGame.getState().screen === 'drive' && !!window.__vgp.session.getSession() && !!window.__three, null, { timeout: 400000 });
await page.evaluate(async () => {
  const three = window.__three.getState ? window.__three.getState() : window.__three;
  three.setFrameloop('never');
  const s = window.__vgp.session.getSession();
  for (let k = 0; k < 3000 && !(s.ready ?? !!window.__vgp.rig.playerRig.parts); k++) { three.advance(performance.now() / 1000, true); await new Promise((r) => setTimeout(r, 0)); }
  const gl = window.vgpPerf.perf.gl.getContext();
  gl.getError();
  window.__lost = 0;
  gl.canvas.addEventListener('webglcontextlost', () => { window.__lost++; });
  // draw calls stubbed (software GPU), originals kept for the screenshots
  window.__realDraw = {};
  for (const k of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) { window.__realDraw[k] = gl[k].bind(gl); gl[k] = () => {}; }
  // count uploads / links on the context
  window.__cnt = { link: 0, tex: 0, texKB: 0, buf: 0, bufKB: 0 };
  for (const k of ['linkProgram']) { const o = gl[k].bind(gl); gl[k] = (...a) => { window.__cnt.link++; return o(...a); }; }
  for (const k of ['texImage2D', 'texSubImage2D', 'texStorage2D', 'compressedTexImage2D']) { const o = gl[k].bind(gl); gl[k] = (...a) => { window.__cnt.tex++; return o(...a); }; }
  for (const k of ['bufferData', 'bufferSubData']) { const o = gl[k].bind(gl); gl[k] = (...a) => { window.__cnt.buf++; const d = a[1]; window.__cnt.bufKB += (d && d.byteLength ? d.byteLength : 0) / 1024; return o(...a); }; }
  if (s.pitPhase === 'garage') s.leaveGarage();
});

/** set up one scenario: the car on the longest straight, heading `angle` rad to the left of the track, speed */
async function scenario(name, kmh, angle, mode, frames, shotAt) {
  await page.evaluate(([kmh, angle, mode]) => {
    const s = window.__vgp.session.getSession();
    const t = s.track;
    let best = 0, bestI = 0, run = 0;
    for (let k = 0; k < t.n * 2; k++) { const i = k % t.n; if (Math.abs(t.curv[i]) < 0.0015) { run++; if (run > best && run < t.n) { best = run; bestI = (k - run + 1 + t.n) % t.n; } } else run = 0; }
    const i = (bestI + 20) % t.n;
    const c = s.car;
    c.x = t.px[i]; c.z = t.pz[i]; c.y = t.py[i];
    c.yaw = Math.atan2(t.tx[i], t.tz[i]) + angle;
    c.u = kmh / 3.6; c.v = 0; c.r = 0; c.gear = kmh > 200 ? 8 : 6; c.rpm = 10500;
    c.trackIdx = i; c.s = i * t.spacing; c.d = 0;
    s.prev = Object.assign(s.prev ?? {}, { x: c.x, y: c.y, z: c.z, yaw: c.yaw });
    s.player.spec.brakeBias = mode === 'spin' ? 0.4 : 0.58;
    const st = window.__vgp.store.useGame.getState();
    st.updateSettings({ assists: { ...st.settings.assists, braking: mode !== 'spin', steering: mode !== 'spin', traction: mode === 'spin' ? 0 : 2 } });
    let f = 0;
    s.controller = () => {
      f++;
      if (mode === 'spin') return { throttle: 0, brake: c.u > 5 ? 1 : 0, steer: 0.08, hybrid: false };
      return { throttle: 0.6, brake: 0, steer: 0, hybrid: false };
    };
    window.vgpPerf.reset?.();
    window.__frames = []; window.__nan = 0; window.__glErr = 0; window.__hits = c.hitEvent;
  }, [kmh, angle, mode]);
  const snaps = {};
  for (let k = 0; k < frames; k++) {
    const shoot = shots && shotAt.includes(k);
    const r = await page.evaluate(([shoot]) => {
      const three = window.__three.getState ? window.__three.getState() : window.__three;
      const gl = window.vgpPerf.perf.gl.getContext();
      const saved = {};
      if (shoot) for (const k in window.__realDraw) { saved[k] = gl[k]; gl[k] = window.__realDraw[k]; }
      const c0 = { ...window.__cnt };
      const h0 = performance.memory ? performance.memory.usedJSHeapSize : 0;
      const t0 = performance.now();
      three.advance(performance.now() / 1000, true);
      const ms = performance.now() - t0;
      const e = gl.getError(); if (e) window.__glErr++;
      if (shoot) for (const k in saved) gl[k] = saved[k];
      const s = window.__vgp.session.getSession(), c = s.car, cam = three.camera;
      const bad = [c.x, c.z, c.yaw, c.u, c.v, c.r, cam.position.x, cam.position.y, cam.position.z].some((v) => !Number.isFinite(v));
      if (bad) window.__nan++;
      const h1 = performance.memory ? performance.memory.usedJSHeapSize : 0;
      const row = { ms: +ms.toFixed(2), link: window.__cnt.link - c0.link, tex: window.__cnt.tex - c0.tex, buf: window.__cnt.buf - c0.buf, bufKB: +(window.__cnt.bufKB - c0.bufKB).toFixed(1), gc: h1 < h0 - 1e6 ? +((h0 - h1) / 1e6).toFixed(1) : 0, kmh: Math.round(Math.hypot(c.u, c.v) * 3.6), beta: +(Math.atan2(c.v, Math.max(1, Math.abs(c.u))) * 57.3).toFixed(0), hit: c.hitEvent !== window.__hits ? 1 : 0, calls: window.vgpPerf.perf.calls };
      window.__hits = c.hitEvent;
      window.__frames.push(row);
      return row;
    }, [shoot]);
    if (shoot) { const f = `${shots}/${name}-${String(k).padStart(3, '0')}.png`; await page.screenshot({ path: f }); snaps[k] = f; }
    void r;
  }
  return page.evaluate(([name, snaps]) => {
    const F = window.__frames.slice(2);
    const ms = F.map((r) => r.ms).sort((a, b) => a - b);
    const typ = ms[Math.floor(ms.length / 2)];
    const p99 = ms[Math.floor(ms.length * 0.99)], max = ms[ms.length - 1];
    const spikes = F.filter((r) => r.ms > typ * 1.5 && r.ms > typ + 4).map((r, k) => ({ ...r }));
    return { name, frames: F.length, typicalMs: +typ.toFixed(2), p99Ms: +p99.toFixed(2), maxMs: +max.toFixed(2), relP99: +(p99 / typ).toFixed(2), relMax: +(max / typ).toFixed(2),
      programsLinked: F.reduce((a, r) => a + r.link, 0), texUploads: F.reduce((a, r) => a + r.tex, 0), bufUploads: F.reduce((a, r) => a + r.buf, 0), bufKB: +F.reduce((a, r) => a + r.bufKB, 0).toFixed(0),
      gcFrames: F.filter((r) => r.gc > 0).length, hits: F.reduce((a, r) => a + r.hit, 0), maxBeta: Math.max(...F.map((r) => Math.abs(r.beta))), nanFrames: window.__nan, glErrors: window.__glErr, contextLost: window.__lost,
      spikes: spikes.slice(0, 12), snaps, perfSpikes: (window.vgpPerf.report().list ?? []).slice(0, 12).map((x) => ({ ms: x.ms, cause: x.cause, sim: x.simMs, ai: x.aiMs, render: x.renderMs, marks: x.marks })) };
  }, [name, snaps]);
}

const res = [];
res.push(await scenario('A-devor-150', 150, 0.35, 'wall', 240, [10, 60, 75, 90, 200]));
res.push(await scenario('B-devor-250', 250, 0.3, 'wall', 240, [10, 40, 50, 60, 200]));
res.push(await scenario('C-spin', 250, 0, 'spin', 300, [10, 60, 90, 120, 280]));
const nanGeo = await page.evaluate(() => window.__nanGeo);
const report = { track, quality, REL, res, nanGeo, console: consoleMsgs.slice(0, 40) };
console.log('NaN geometries:', JSON.stringify(nanGeo, null, 1).slice(0, 3000));
fs.writeFileSync(out, JSON.stringify(report, null, 1));
for (const r of res) { for (const p of r.perfSpikes ?? []) console.log('   spike', JSON.stringify(p)); }
for (const r of res) console.log(`${r.name}: frames ${r.frames}, typical ${r.typicalMs} ms, p99 ${r.p99Ms} (${r.relP99}×), max ${r.maxMs} (${r.relMax}×), programs ${r.programsLinked}, tex uploads ${r.texUploads}, buffer uploads ${r.bufUploads} (${r.bufKB} KB), GC frames ${r.gcFrames}, hits ${r.hits}, β max ${r.maxBeta}°, NaN ${r.nanFrames}, GL errors ${r.glErrors}, context lost ${r.contextLost}`);
console.log('console errors/warnings:', consoleMsgs.length, consoleMsgs.slice(0, 10));
await browser.close();
