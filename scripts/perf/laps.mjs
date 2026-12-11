/**
 * Spike report: drives N laps (the AI drives the player's car) on a track in a mode in headless Chromium and writes
 * the performance monitor's report.
 *   node scripts/perf/laps.mjs <url> <track> <mode: timetrial|practice|race> <laps> <quality> <out.json> [width] [height]
 * No GPU here (software WebGL): frames are uniformly slow, so spikes are judged relative to the typical frame time
 * (REL, default 1.5 = the same ratio as 25 ms to a 16.7 ms frame); causes (shader compiles, uploads, GC, …) are exact.
 */
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');
import fs from 'fs';

const [url, track, mode, lapsS, quality, out, wS, hS] = process.argv.slice(2);
const laps = +lapsS, W = +(wS ?? 640), H = +(hS ?? 360);
const REL = +(process.env.REL ?? 0);
const STEPS = +(process.env.STEPS ?? 1);
const browser = await chromium.launch({ args: ['--enable-precise-memory-info', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
await page.addInitScript(([quality]) => {
  try {
    const k = 'vektor-gp-settings';
    void k;
    window.__perfQuality = quality;
  } catch { /* */ }
}, [quality]);
await page.addInitScript(([d, st]) => { window.__draw = d; window.__stacks = st; }, [!!process.env.DRAW, !!process.env.STACKS]);
await page.goto(url);
await page.waitForFunction(() => !!window.__vgp, null, { timeout: 60000 });
const t0 = Date.now();
await page.evaluate(([track, mode, quality, REL, STEPS]) => {
  const { store } = window.__vgp;
  const g = store.useGame.getState();
  g.updateSettings({ quality, qualityAuto: false, damage: 'full', perfOverlay: true });
  if (mode === 'race') g.setRaceSetup?.({ ...g.raceSetup, aiCount: 19, laps: 3, difficulty: 'hard' });
  window.vgpPerf.perf.relative = REL;
  window.vgpPerf.perf.cpuMode = true;
  window.vgpPerf.perf.virtualSteps = STEPS;
  g.startSession(mode, track);
}, [track, mode, quality, REL, STEPS]);
// the session exists and the car model is in
await page.waitForFunction(() => window.__vgp.store.useGame.getState().screen === 'drive' && !!window.__vgp.session.getSession() && !!window.__three, null, { timeout: 400000 });
// frames by hand until the scene is pre-warmed (headless Chromium without a GPU presents ~1 frame/s)
await page.evaluate(async () => {
  const three = window.__three.getState ? window.__three.getState() : window.__three;
  three.setFrameloop('never');
  const s = window.__vgp.session.getSession();
  for (let k = 0; k < 3000 && !(s.ready ?? !!window.__vgp.rig.playerRig.parts); k++) { three.advance(performance.now() / 1000, true); await new Promise((r) => setTimeout(r, 0)); }
  // (software GPU: the pre-warm's draws are still queued in the GPU process — drain them here, not in the first driving frame)
  window.__three.gl?.getContext?.().getError?.(); (three.gl ?? window.vgpPerf.perf.gl).getContext().getError();
});
const loadMs = Date.now() - t0;
await page.evaluate(() => {
  const { session, driver } = window.__vgp;
  const s = session.getSession();
  const me = window.__me = new driver.AIDriver({ id: s.player.id, car: s.car, spec: s.player.spec, track: s.track, difficulty: 'hard', personality: { brake: 0, consistency: 0.8, aggression: 0.4 }, aggression: 0.4, calib: 0.97, seed: 7 });
  const inp = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
  let fr = 0;
  s.controller = (ss) => {
    if (fr++ % 3 === 0) me.plan({ others: ss.cars.filter((o) => o !== ss.player).map((o) => ({ id: o.id, car: o.car, progress: 0 })), time: ss.wallTime, started: !ss.race || !!ss.race.started, far: false }, 3 / 60);
    me.control(1 / 60, inp);
    return { throttle: inp.throttle, brake: inp.brake, steer: inp.steer, hybrid: inp.hybrid };
  };
  if (s.pitPhase === 'garage') s.leaveGarage();
  // no GPU here: skip the rasteriser (every draw call would take the software renderer ~0.5 ms); everything before
  // the draw — scene update, shader compile + link, texture and buffer uploads, state changes — still happens
  if (!window.__draw) {
    const gl = window.vgpPerf.perf.gl.getContext();
    for (const k of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) gl[k] = () => {};
  }
  if (window.__stacks) {
    const gl = window.vgpPerf.perf.gl.getContext();
    const seen = window.__seen = {};
    { const P = window.__vgp.THREE.BufferGeometry.prototype; const o = P.setAttribute; P.setAttribute = function (n, v) { if (n === 'position') { const st = 'GEO ' + new Error().stack.split('\n').slice(2, 11).map((l) => l.trim().replace(/https?:\/\/[^/]+\/assets\//, '').replace(/\(index[^:]*:/, '(')).join(' < '); seen[st] = (seen[st] ?? 0) + 1; } return o.call(this, n, v); };
      const C = P.copy; P.copy = function (g) { const st = 'COPY ' + new Error().stack.split('\n').slice(2, 11).map((l) => l.trim().replace(/https?:\/\/[^/]+\/assets\//, '').replace(/\(index[^:]*:/, '(')).join(' < '); seen[st] = (seen[st] ?? 0) + 1; return C.call(this, g); }; }
    for (const k of ['bufferData', 'texImage2D', 'texSubImage2D', 'linkProgram', 'texStorage2D']) { const o = gl[k].bind(gl); gl[k] = (...a) => { const s = k + ' ' + (a[a.length - 1] && a[a.length - 1].width ? a[a.length - 1].width + 'x' + a[a.length - 1].height + ' ' : '') + (typeof a[3] === 'number' && a.length > 6 ? a[3] + 'x' + a[4] + ' ' : '') + new Error().stack.split('\n').slice(2, 16).map((l) => l.trim().replace(/https?:\/\/[^/]+\/assets\//, '')).join(' < '); seen[s] = (seen[s] ?? 0) + 1; return o(...a); }; }
    { const T = window.__vgp.THREE; const R = T.WebGLRenderer.prototype; void R;
      const objs = window.__vgpPerfObjs = new WeakSet();
      const gl3 = window.vgpPerf.perf.gl; const info = gl3.info; void info;
      // which object's geometry gets its first upload: the object being projected
      const orig = gl3.render.bind(gl3);
      gl3.render = (scene, cam) => {
        { const props = gl3.properties; scene.traverseVisible((o) => { const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []; for (const m of ms) { const pr = props.get(m); if (!pr.currentProgram) { let n = o.name || o.type, p = o.parent; for (let i = 0; i < 5 && p; i++, p = p.parent) n += ' < ' + (p.name || p.type); const key = 'NEWMAT ' + m.type + ' ' + (m.name || '') + ' :: ' + n + ' :: ' + (scene.name || scene.type) + ' t=' + window.__vgp.session.getSession().wallTime.toFixed(2); seen[key] = (seen[key] ?? 0) + 1; } }
            for (const k of ['map', 'normalMap', 'roughnessMap', 'emissiveMap', 'alphaMap']) { for (const m of ms) { const t = m[k]; if (t && t.isTexture && !props.get(t).__webglTexture) { let n = o.name || o.type, p = o.parent; for (let i = 0; i < 5 && p; i++, p = p.parent) n += ' < ' + (p.name || p.type); const key = 'NEWTEX ' + k + ' ' + (t.image?.width ?? '?') + 'x' + (t.image?.height ?? '?') + ' ' + m.type + ' :: ' + n; seen[key] = (seen[key] ?? 0) + 1; } } } }); }
        scene.traverseVisible((o) => { const g = o.geometry; if (g && g.attributes) { for (const k in g.attributes) { const at = g.attributes[k]; if (!window.__atts) window.__atts = new WeakMap(); const w = window.__atts; if (!w.has(at)) { w.set(at, 1); if (window.__vgp.session.getSession().wallTime > 0.5) { let n = o.name || o.type, p = o.parent; for (let i = 0; i < 4 && p; i++, p = p.parent) n += ' < ' + (p.name || p.type); const key = 'NEWATTR ' + k + ' ' + at.count + ' ' + n; seen[key] = (seen[key] ?? 0) + 1; } } } }
          if (o.isInstancedMesh) { const w = window.__atts ?? (window.__atts = new WeakMap()); if (!w.has(o.instanceMatrix)) { w.set(o.instanceMatrix, 1); if (window.__vgp.session.getSession().wallTime > 0.5) { let n = o.name || o.type, p = o.parent; for (let i = 0; i < 4 && p; i++, p = p.parent) n += ' < ' + (p.name || p.type); const key = 'NEWINST ' + n; seen[key] = (seen[key] ?? 0) + 1; } } } });
        scene.traverseVisible((o) => { if (o.geometry && !objs.has(o.geometry)) { objs.add(o.geometry); if (window.__vgp.session.getSession().wallTime > 0.5) { let n = o.name || o.type, p = o.parent; for (let i = 0; i < 4 && p; i++, p = p.parent) n += ' < ' + (p.name || p.type); const key = 'NEWGEO ' + n; seen[key] = (seen[key] ?? 0) + 1; } } });
        return orig(scene, cam);
      };
    }
  }
});
// frames are advanced by hand (headless Chromium without a GPU presents ~1 frame/s; the render loop itself is what
// is measured): one simulation step per frame as at 60 FPS; after each frame the GPU process is drained
// (gl.getError is a synchronous round trip), so a stall inside a frame is the frame's own (a shader compile, an upload)
const deadline = Date.now() + +(process.env.MAX_MIN ?? 40) * 60000;
let last = '';
for (;;) {
  const st = await page.evaluate(async ([laps]) => {
    const three = window.__three.getState ? window.__three.getState() : window.__three;
    if (three.frameloop !== 'never') three.setFrameloop('never');
    const gl = window.vgpPerf.perf.gl.getContext();
    if (!window.__draw) gl.canvas.style.display = 'none';   // (not presented: the compositor would wait for the software GPU)
    const s = window.__vgp.session.getSession();
    const t0 = performance.now();
    let n = 0;
    while (performance.now() - t0 < 8000 && s.player.timer.completedLaps.length < laps) {
      // (time trial: the lap comparison pauses the game — carry on)
      if (s.comparison) { s.comparison = null; window.__vgp.store.useGame.getState().setPaused(false); }
      three.advance(performance.now() / 1000, true);
      gl.getError();
      // (the test driver stuck against a wall: put the car back on the track — the run is about frames, not driving)
      if (n % 60 === 0) {
        // (no pit stops for the test driver; back out of the garage if the session put the car there)
        window.__me.pit = null;
        if (s.pitPhase === 'garage') s.leaveGarage();
        const c = s.car, moving = Math.abs(c.u) > 2 || s.pitPhase !== 'track' || (s.race && !s.race.started);
        window.__stuckT = moving ? s.wallTime : (window.__stuckT ?? s.wallTime);
        if (s.wallTime - window.__stuckT > 8) { if (Math.abs(c.s - (window.__lastResetS ?? -999)) < 25) c.s = (c.s + 40) % s.track.length; window.__lastResetS = c.s; s.resetCar(); const m = window.__me; m.ot = null; m.laneD = null; m.extra = 0; m.em = null; m.emergency = false; m.trafficLimit = Infinity; window.__stuckT = s.wallTime; window.__resets = (window.__resets ?? 0) + 1; }
      }
      if (++n % 30 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    return { n, laps: s.player.timer.completedLaps.length, t: s.wallTime, s: s.car.s, v: s.car.u, phase: s.pitPhase, typ: window.vgpPerf.perf.typical, sp: window.vgpPerf.perf.spikes.length };
  }, [laps]);
  const line = `${track} ${mode} lap ${st.laps} t ${st.t.toFixed(0)} s ${st.s.toFixed(0)} v ${(st.v * 3.6).toFixed(0)} ${st.phase} frames ${st.n} typ ${st.typ.toFixed(1)} spikes ${st.sp}`;
  if (process.env.VERBOSE && line !== last) console.log(line);
  last = line;
  if (st.laps >= laps || Date.now() > deadline) break;
}
const rep = await page.evaluate(() => {
  const r = window.vgpPerf.report();
  const p = window.vgpPerf.perf, s = window.__vgp.session.getSession();
  return { ...r, km: (s.car.odometer ?? 0) / 1000, resets: window.__resets ?? 0, cpuAvg: p.drivenFrames ? p.cpuSum / p.drivenFrames : 0, cpuMax: p.cpuMax, calls: p.calls, triangles: p.triangles, textures: p.textures, geometries: p.geometries, programs: p.programsTotal, heapMB: p.heapMB, typical: p.typical, laps: s.player.timer.completedLaps.length, simT: s.wallTime, length: s.track.length, sectors: Array.from(s.track.sectorS) };
});
if (process.env.STACKS) for (const [k, n] of await page.evaluate(() => Object.entries(window.__seen).sort((a, b) => b[1] - a[1]).slice(0, 25))) if (/^NEW/.test(k) || process.env.ALLST) console.log(n, k.slice(0, 1500), '\n');
if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
fs.writeFileSync(out, JSON.stringify({ track, mode, quality, loadMs, W, H, REL, ...rep }, null, 1));
console.log(`${track} ${mode} ${quality}: laps ${rep.laps}, frames ${rep.frames}, main thread ${rep.cpuAvg.toFixed(1)} ms/frame (max ${rep.cpuMax.toFixed(0)}), spikes >25: ${rep.spikes25}, >33: ${rep.spikes33}, loading-phase: ${rep.loading}, calls ${rep.calls}, tris ${rep.triangles}, programs ${rep.programs}`);
await browser.close();
