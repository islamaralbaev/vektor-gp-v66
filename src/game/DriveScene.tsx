import { SafetyCarModel, MarshalLights } from './RaceControlFX';
import { warmUp } from './warmup';
import { loadPhase, loadTimes, loadWithin } from './loadProgress';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useGame, isTouch, type Quality, type Sharpness } from './store';
import { getSession, DT, type Session, type Pose } from './session';
import { TrackScene, sunDirection } from '../tracks/TrackScene';
import { net } from '../net/client';
import { getEnv } from '../tracks/env';
import { DebugOverlay } from './DebugOverlay';
import { roadUniforms } from '../tracks/wetRoad';
import type { TrackEnvironment } from '../tracks/types';
import { setAeroDebug, updateAero } from '../cars/variants';
import { autoAeroWant } from '../physics/activeAero';
import { carLights, fitCarLeds, type CarLeds } from '../cars/carLights';
import { ScEngineSound } from '../audio/scAudio';
import { CarLightHalos, lightEnv, lightInputOf, litCars } from './carLightsFX';
import { animateCar, createCar, createSharedLivery, setWheelDebug, type CarAnimInput } from '../cars/carModel';
import { useCarGltfs, useCarInstance } from '../cars/CarView';
import { lodForQuality, LOD_DIST, CAR_SCALE, type CarLod } from '../cars/carConfig';
import { CORNERS } from '../cars/wheels';
import { checkCars } from '../cars/carCheck';
import { garageLook, damageLook } from '../cars/carExtras';
import { ImpactFX } from './ImpactFX';
import { PitCrews } from './PitCrews';
import { mergeStaticParts, buildFarAll } from '../cars/mergeStatic';
import type { RaceCar } from './race';
import { carViews, setPlayerParts, playerRig, placeCarRoot } from '../camera/playerRig';
import { CameraRig } from '../camera/CameraRig';
import { CockpitWheel, Mirrors } from '../camera/Cockpit';
import { MaxAnisotropy, SpeedBlur, MainRender } from '../camera/RenderFX';
import { CarAudio, getAudioContext } from '../audio/engineAudio';
import { SURFACE_IDS, ZONE_BITS, projectOnTrack, inWingZone, type TrackProjection } from '../tracks/buildTrack';
import { prepareScene, drawEverything, drawFromTrack } from './prewarm';
import { setLodScale, getLodScale } from '../tracks/scenery/helpers';
import { instrumentGL, perf, perfFrame, perfMark } from './perf';
import { skipWhenHidden } from './skipHidden';
import { bindCanvas, resetHealth, useGfx, watchdog } from './gfxGuard';
import { garagePose, pointAt } from './pit';
import { garageRooms, bayOffset } from '../tracks/garages';
import { planStands } from '../tracks/scenery/stands/plan';
import { TEAMS, MY_TEAM } from '../data/teams';
import { teamBuild } from '../cars/build';

const QUALITY = {
  // Low: no shadows, far-LOD AI cars — but the full resolution (v64: it drew at 0.75 and looked like 240p; the pixels
  // were never what made Low cheap)
  low: { dpr: [1, 1] as [number, number], aa: true, shadow: 0 },
  medium: { dpr: [1, 1.5] as [number, number], aa: true, shadow: 0 },
  high: { dpr: [1, 2] as [number, number], aa: true, shadow: 2048 },
};
// phones (touch screens with 2–3× pixel density): the pixel ratio is capped lower — the screen is small, the GPU is
// not, and 3× would mean 9× the pixels of 1×
// v52 "Tasvir aniqligi": the old caps (Avto) made phones blurry — Low drew at 0.75 px per CSS px, a quarter of a
// 2.6× screen's width; "Tiniq" (default) draws every quality at least at 1 px per CSS px, "Maksimal" at the screen's own
// v64: Low on a phone was drawn at 1.25 px per CSS px ("Tiniq") or 0.75 ("Avto"), and the dynamic resolution took it
// lower still — on a 2340×1080 screen that is 975×450 down to 440×200: "144p". Now 1.75 / 1.25, never under 1.25 / 1.
const PHONE_DPR_CAP: Record<Sharpness, Record<Quality, number>> = {
  auto: { low: 1.25, medium: 1.5, high: 1.75 },
  sharp: { low: 1.75, medium: 1.75, high: 2 },
  max: { low: 3, medium: 3, high: 3 },
};
const qualityFor = (q: Quality, sh: Sharpness) => {
  if (!isTouch && sh !== 'max') return QUALITY[q];
  const cap = Math.min(PHONE_DPR_CAP[sh][q], sh === 'max' ? Math.max(1, window.devicePixelRatio || 1) : 9);
  const lo = sh === 'auto' ? Math.min(QUALITY[q].dpr[0], cap) : Math.min(cap, Math.max(1, QUALITY[q].dpr[0]));
  return { ...QUALITY[q], dpr: [lo, cap] as [number, number] };
};

export function DriveScene({ session }: { session: Session }) {
  const quality = useGame((s) => s.settings.quality);
  const sharp = useGame((s) => s.settings.sharpness ?? 'sharp');
  const q = qualityFor(quality, sharp);
  const epoch = useGfx((g) => g.epoch);
  return (
    <Canvas
      key={quality + sharp + epoch}
      className="drive-canvas"
      shadows={q.shadow > 0}
      dpr={q.dpr}
      gl={{ antialias: q.aa, powerPreference: 'high-performance', stencil: false }}
      camera={{ fov: 62, near: 0.1, far: 6000, position: [0, 5, -10] }}
      onCreated={(st) => {
        // checking every shader's info log makes the browser wait for each compile (a stall per new material); dev only
        st.gl.debug.checkShaderErrors = import.meta.env.DEV;
        instrumentGL(st.gl);
        // v62: a lost context / a picture never drawn is noticed (gfxGuard) instead of a black screen
        resetHealth();
        bindCanvas(st.gl.domElement);
        if (import.meta.env.DEV || import.meta.env.VITE_TEST_HOOKS) (window as unknown as Record<string, unknown>).__three = st;
      }}
    >
      <Scene session={session} shadowSize={q.shadow} />
    </Canvas>
  );
}

function Scene({ session, shadowSize }: { session: Session; shadowSize: number }) {
  const quality = useGame((s) => s.settings.quality);
  const showLine = useGame((s) => s.settings.assists.racingLine);
  const ghostOn = useGame((s) => s.settings.ghost);
  const tod = useGame((s) => s.settings.timeOfDay);
  const debug = useGame((s) => s.settings.debug);
  const env = useMemo(() => getEnv(session.track.data, session.timeOfDay ?? tod), [session.track, session.timeOfDay, tod]);
  return (
    <>
      <PerfProbe session={session} />
      <DynamicResolution session={session} />
      <SimLoop />
      <Suspense fallback={null}><TrackScene track={session.track} env={env} quality={quality} showLine={showLine} /><Warmup session={session} /></Suspense>
      <SunLight session={session} size={shadowSize} env={env} />
      <CarLightHalos session={session} night={!!env.night} />
      {session.cars.map((rc) => <RaceCarModel key={rc.id} session={session} rc={rc} quality={quality} />)}
      {(session.mode === 'timetrial' ? !!session.ghost : ghostOn && !session.race) && <GhostCar session={session} />}
      {session.race && session.track.pit && <PitCrews session={session} />}
      {session.rc && <SafetyCarModel session={session} night={env.night} />}
      {session.rc && <MarshalLights session={session} />}
      {session.mode === 'practice' && session.pitBox && garageRooms(session.track).length > 0 && <Suspense fallback={null}><ParkedTeammate session={session} quality={quality} /></Suspense>}
      {debug && <DebugOverlay track={session.track} spec={session.spec} />}
      <CameraRig />
      <CockpitWheel />
      <Mirrors quality={quality} />
      <MaxAnisotropy />
      {quality === 'high' ? <SpeedBlur /> : <MainRender />}
      <AudioDriver />
      <ImpactFX session={session} />
      {import.meta.env.DEV && <CarCheck session={session} />}
    </>
  );
}

/**
 * Pre-warm behind the loading curtain (see prewarm.ts): waits for the track and every car (all LODs), then draws
 * everything once and the view from 10 points around the lap; only then the session is `ready` (the curtain lifts and
 * the simulation starts). One step per frame, so the page stays alive.
 */

function Warmup({ session }: { session: Session }) {
  const { gl, scene, camera } = useThree();
  const st = useRef({ frames: 0, step: -1, t0: 0, failed: false, early: false });
  useFrame(() => {
    const w = st.current;
    if (session.ready || w.failed) return;
    w.frames++;
    if (w.step < 0) {
      loadPhase('cars');
      // v56: the track's shaders start compiling now, while the cars are still being built (compileAsync =
      // KHR_parallel_shader_compile: the driver compiles in its own threads, the page keeps working)
      if (!w.early) { w.early = true; try { void warmUp(gl, scene, camera, scene); } catch { /* */ } }
      let cars = 0, pending = 0;
      scene.traverse((o) => { if (o.name === 'carLods') { cars++; if (o.userData.pending) pending++; } });
      loadWithin((cars - pending) / Math.max(1, session.cars.length));
      // (cars load in their own Suspense: wait for them, but not forever)
      if ((cars < session.cars.length || pending > 0) && (session.mode === 'mp' || w.frames < 900)) { w.t0 = w.frames; return; }
      // (a few more frames: the ghost car, the parked team-mate and scenery in their own Suspense)
      if (w.frames - w.t0 < 6 && (session.mode === 'mp' || w.frames < 900)) return;
      w.step = 0; w.t0 = performance.now();
      loadTimes.waitFrames = w.frames;
      loadPhase('shaders');
      return;
    }
    // (v53: 6 views around the lap and 8 settle frames — was 10 and 24; Low: 4 views)
    const POINTS = useGame.getState().settings.quality === 'low' ? 4 : 6;
    if (w.step === 3) loadPhase('frames');
    if (w.step >= 3) loadWithin((w.step - 3) / (POINTS + 8));
    try {
      if (w.step === 0) { prepareScene(gl, scene, useGame.getState().settings.quality); session.world?.warm(); }
      else if (w.step === 1 || w.step === 2) drawEverything(gl, scene, camera);   // (twice: uploads made by the first draw are used by the second)
      else if (w.step < 3 + POINTS) drawFromTrack(gl, scene, camera as THREE.PerspectiveCamera, session.track, w.step - 3, POINTS);
    } catch (e) {
      console.error('pre-warm', e);
      if (session.mode === 'mp') { w.failed = true; net.send({ type: 'loadFailed' }); return; }
      w.step = 99;
    }
    w.step++;
    // (then a few more frames behind the curtain: the garbage the build left is collected before time runs)
    if (w.step >= 3 + POINTS + 8) {
      session.ready = true;
      loadPhase('done');
      perfMark.note('tayyor');
      if (import.meta.env.DEV) console.info(`[pre-warm] ${(performance.now() - w.t0).toFixed(0)} ms`);
    }
  }, -900);
  return null;
}

/** The performance monitor's frame tick (first thing in every frame) and where on the lap the frame happened. */
function PerfProbe({ session }: { session: Session }) {
  useFrame((state) => {
    // LOD distances follow the size on screen: the drawing buffer's height against 1080 lines (0.8 … 1.5)
    setLodScale(Math.max(0.8, Math.min(1.5, (state.size.height * state.gl.getPixelRatio()) / 1080)));
    // (first the frame that just ended is closed with the position it started at, then this frame's start is noted)
    perfFrame(performance.now());
    const w = perf.where, f = session.focus, t = session.track;
    w.t = session.wallTime; w.s = f.car.s; w.lap = f.timer.completedLaps.length + 1;
    w.sector = f.car.s < t.sectorS[0] ? 0 : f.car.s < t.sectorS[1] ? 1 : 2;
    w.driving = session.ready && session.pitPhase === 'track' && (!session.race || session.race.started) && Math.abs(f.car.u) > 3 && !useGame.getState().paused;
  }, -1000);
  return null;
}

/**
 * Dynamic resolution: when frames take longer than 18 ms for a second, the render scale drops a step (down to 0.75 of
 * the quality's pixel ratio); it is raised again a step at a time while there is headroom. With vsync a frame never
 * takes less than the refresh interval, so "headroom" is tested: after a quiet period one step up is tried, and if
 * the frame time rises again it goes back down and waits longer before the next try.
 */
function DynamicResolution({ session }: { session: Session }) {
  const base = useRef(0);
  const st = useRef({ sum: 0, n: 0, t: 0, scale: 1, quiet: 0, wait: 5, tried: -1, slow: 0, hold: 0 });
  const setDpr = useThree((s) => s.setDpr);
  useEffect(() => () => { perf.scale = 1; }, []);
  useFrame((state, dt) => {
    if (!session.ready || perf.virtualSteps > 0 || dt > 0.25) return;
    if (!base.current) base.current = state.gl.getPixelRatio();
    const w = st.current;
    // a crash or a spin (debris, sparks, smoke, a swinging camera) makes a few frames slow: no resize then — a canvas
    // resize reallocates the frame buffers and render targets (a stall, and on some GPUs a frame of stale image)
    const fc = session.focus.car;
    if (fc.hit > 0.5 || Math.abs(Math.atan2(fc.v, Math.max(1, Math.abs(fc.u)))) > 0.3) w.hold = 3;
    if (w.hold > 0) { w.hold -= dt; w.sum = 0; w.n = 0; w.t = 0; w.slow = 0; return; }
    w.sum += dt; w.n++; w.t += dt;
    if (w.t < 1) return;
    const avg = (w.sum / w.n) * 1000;
    w.sum = 0; w.n = 0; w.t = 0;
    let scale = w.scale;
    // v52: "Tiniq" lowers the resolution only below ~38 FPS and never under 1 px per CSS px; "Maksimal" never
    const sh = useGame.getState().settings.sharpness ?? 'sharp';
    if (sh === 'max') return;
    // (v64: never under 1.25 px per CSS px with "Tiniq", 1 with "Avto" — below that the picture turns to mush)
    const minPx = sh === 'sharp' ? 1.25 : 1;
    const floor = Math.min(1, Math.max(0.6, minPx / Math.max(1e-3, base.current)));
    // (two slow seconds in a row before a step down: one heavy moment is not a reason to resize)
    w.slow = avg > (sh === 'sharp' ? 26 : 18) ? w.slow + 1 : 0;
    if (w.slow >= 2) {
      w.slow = 0;
      // (a step up that did not hold: wait twice as long before trying again)
      if (w.tried === w.scale) w.wait = Math.min(60, w.wait * 2);
      scale = Math.max(floor, w.scale - 0.125); w.quiet = 0; w.tried = -1;
    } else if (w.scale < 1 && ++w.quiet >= w.wait) { scale = Math.min(1, w.scale + 0.125); w.quiet = 0; w.tried = scale; }
    else if (w.tried === w.scale && w.quiet >= 3) w.tried = -1;
    if (scale !== w.scale) {
      w.scale = scale; perf.scale = scale;
      perfMark.note(`o‘lcham ×${scale.toFixed(2)}`);
      setDpr(base.current * scale);
    }
  });
  return null;
}

/** Fixed-timestep simulation: always 60 Hz regardless of display refresh rate. */
function SimLoop() {
  const acc = useRef(0);
  useFrame((_, delta) => {
    const s = getSession();
    if (!s) return;
    watchdog(s.ready);
    roadUniforms.uWet.value = s.wet * (1 - 0.3 * s.dryLine);
    roadUniforms.uDry.value = s.dryLine;
    // (behind the loading curtain: time does not run yet; multiplayer follows the server's clock)
    const paused = (useGame.getState().paused || !s.ready) && s.mode !== 'mp';
    if (!paused) {
      // (automated checks: a fixed number of steps per rendered frame, whatever the machine's speed)
      // (v59 watching: ×2 / ×4 — more steps per frame)
      const scale = s.watching ? s.timeScale : 1;
      acc.current += perf.virtualSteps > 0 ? perf.virtualSteps * DT + 1e-6 - acc.current : Math.min(delta, 0.1) * scale;
      let steps = 0;
      const t0 = performance.now();
      // at most 4 steps per frame; after a slow frame the backlog is dropped (no "spiral of death": catching up
      // would make the next frames slow too)
      while (acc.current >= DT && steps < 4 * scale) {
        s.step();
        acc.current -= DT;
        steps++;
        if (useGame.getState().paused && s.mode !== 'mp') { acc.current = 0; break; }
      }
      if (acc.current >= DT) acc.current = acc.current % DT;
      perfMark.substeps(steps, performance.now() - t0);
    }
    s.updateRender(paused ? 1 : acc.current / DT);
  }, -10);
  return null;
}

/** Sun + sky light that follow the car (tight shadow frustum) and dim inside covered sections. */
function SunLight({ session, size, env }: { session: Session; size: number; env: TrackEnvironment }) {
  const light = useRef<THREE.DirectionalLight>(null!);
  const hemi = useRef<THREE.HemisphereLight>(null!);
  const fill = useRef<THREE.PointLight>(null);
  const dir = useMemo(() => sunDirection(env), [env]);
  const shade = useRef(1);
  const { scene } = useThree();
  useEffect(() => {
    const l = light.current;
    scene.add(l.target);
    return () => { scene.remove(l.target); };
  }, [scene]);
  useFrame((_, dt) => {
    const r = session.render;
    const l = light.current;
    l.position.set(r.x + dir.x * 120, r.y + dir.y * 120, r.z + dir.z * 120);
    l.target.position.set(r.x, r.y, r.z);
    l.target.updateMatrixWorld();
    // light-to-shadow transition under the bazaar roofs
    const covered = (session.track.zoneBits[session.focus.car.trackIdx] & ZONE_BITS.tunnel) !== 0;
    shade.current += ((covered ? 0.45 : 1) - shade.current) * Math.min(1, dt * 3.5);
    l.intensity = env.sunIntensity * (covered ? 0.6 : 1);
    hemi.current.intensity = env.ambient * shade.current;
    // evening: warm street-light fill that travels with the car
    if (fill.current) fill.current.position.set(r.x - Math.sin(r.yaw) * 4, r.y + 11, r.z - Math.cos(r.yaw) * 4);
  });
  return (
    <>
      <hemisphereLight ref={hemi} args={[env.skyLight ?? '#dfefff', env.groundColor, env.ambient]} />
      {env.lightsOn && <pointLight ref={fill} color="#ffd9a0" intensity={520} distance={60} decay={2} />}
      <directionalLight
        ref={light}
        color={env.sunColor ?? '#ffffff'}
        intensity={env.sunIntensity}
        castShadow={size > 0}
        shadow-mapSize-width={size || 512}
        shadow-mapSize-height={size || 512}
        shadow-camera-left={-45}
        shadow-camera-right={45}
        shadow-camera-top={45}
        shadow-camera-bottom={-45}
        shadow-camera-near={10}
        shadow-camera-far={300}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
      />
    </>
  );
}

/**
 * Any car on track (player, AI or remote): ONE car instance, rebuilt from another LOD only when the
 * camera crosses a LOD distance (with hysteresis). AI cars share one livery texture per car.
 */
function RaceCarModel({ session, rc, quality }: { session: Session; rc: RaceCar; quality: 'low' | 'medium' | 'high' }) {
  return <Suspense fallback={null}><RaceCarView session={session} rc={rc} quality={quality} /></Suspense>;
}

const ONBOARD = new Set(['tcam', 'cockpit', 'nose']);

/** How many AI cars may show their detailed model at once (the nearest ones to the camera); the rest: the far LOD. */
const DETAILED_AI = { low: 1, medium: 3, high: 5 };
/** Each car's rank by distance to the camera (0 = nearest AI car), worked out once per rendered frame. */
const rankCache = { frame: -1, rank: new Map<RaceCar, number>(), list: [] as { c: RaceCar; d: number }[] };
const byD = (a: { d: number }, b: { d: number }) => a.d - b.d;
function nearRank(session: Session, rc: RaceCar, cam: THREE.Vector3, frame: number) {
  if (rankCache.frame !== frame) {
    rankCache.frame = frame;
    rankCache.rank.clear();
    // (no allocation per frame: the same records, sorted in place)
    const list = rankCache.list;
    let n = 0;
    for (const c of session.cars) {
      if (c === session.player || c.gone || c.cleared) continue;
      const e = list[n] ?? (list[n] = { c, d: 0 });
      e.c = c; e.d = (c.render.x - cam.x) ** 2 + (c.render.z - cam.z) ** 2; n++;
    }
    list.length = n;
    list.sort(byD);
    for (let i = 0; i < n; i++) rankCache.rank.set(list[i].c, i);
  }
  return rankCache.rank.get(rc) ?? 99;
}

function RaceCarView({ session, rc, quality }: { session: Session; rc: RaceCar; quality: 'low' | 'medium' | 'high' }) {
  const gltfs = useCarGltfs(rc.build.model);
  const isPlayer = rc === session.player;
  // (v65: Low draws the cars as Medium does — the same models; only shadows and the realistic materials are off)
  const near: CarLod = isPlayer ? lodForQuality(quality) : 1;
  const [lod, setLod] = useState<CarLod>(near);
  const livery = useMemo(() => (isPlayer ? undefined : createSharedLivery(rc.build, 512)), [rc.build, isPlayer]);
  useEffect(() => () => { livery?.texture.dispose(); }, [livery]);
  // Every LOD this car can show is built ONCE, up front (from the loading screen), and the camera distance only
  // switches which one is visible. Rebuilding a car when it crossed a LOD distance cost a long frame each time
  // (cars passing 22 / 60 m from the camera all race long, the player's car on every camera change).
  // (the first LOD now; the others one per car a little later, staggered, so neither the start nor the race stalls)
  const lods = useMemo(() => [...new Set<CarLod>([near, Math.max(near, 1) as CarLod, 2])], [near]);
  const build = (l: CarLod) => {
    const i = createCar(gltfs[l], rc.build, {
      lod: l, livery, player: isPlayer, compound: rc.tyres.compound, interior: isPlayer && l === near ? 'race' : undefined,
      physical: quality !== 'low' && isPlayer, shadows: quality === 'high' && l < 2,
      // the race version: closed bodywork on the cars that are seen close (the far LOD is too small for it to show)
      sealed: l < 2,
    });
    i.root.visible = false;
    // v61: the 2026 safety lights (RIS + endplate LEDs, mirror amber) — before the static parts are merged
    const leds = fitCarLeds(i.body, i.parts);
    if (leds) i.root.userData.leds = leds;
    // the distant / Low car and every other car than the player's: rigid bodywork merged into one mesh per material
    // (≈ 150 → ≈ 40 draw calls per car)
    // (v58: the player's car too — its bodywork was ~250 separate meshes; everything that moves or breaks stays apart)
    {
      const mg = mergeStaticParts(i, l === 2 && !isPlayer);
      // v59: and, for the far car, the whole car as ~12 meshes for beyond ~120 m
      const fa = l === 2 && !isPlayer ? buildFarAll(i) : null;
      const d0 = i.dispose;
      i.dispose = () => { d0(); mg.geos.forEach((g) => g.dispose()); fa?.geos.forEach((g) => g.dispose()); };
      if (fa) i.root.userData.farAll = fa.group;
    }
    // v61: a hidden LOD (and the parts hidden behind the whole-car far version) costs no matrix updates
    skipWhenHidden(i.root);
    for (const ch of i.root.children) skipWhenHidden(ch);
    return i;
  };
  // (every LOD is built here, behind the loading curtain — never while driving)
  const insts = useMemo(() => new Map<CarLod, ReturnType<typeof createCar>>(lods.map((l) => [l, build(l)])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    // (the three scenes one by one: `gltfs` is a new array on every render, and as a dependency it rebuilt the
    // whole car — every LOD — each time the component re-rendered, i.e. at every LOD switch)
    [gltfs[0], gltfs[1], gltfs[2], near, rc.build, livery, isPlayer, quality, rc]);
  useEffect(() => () => { for (const i of insts.values()) i.dispose(); }, [insts]);
  const holder = useMemo(() => { const g = new THREE.Group(); g.name = 'carLods'; for (const i of insts.values()) g.add(i.root); return g; }, [insts]);
  const inst = insts.get(lod) ?? insts.get(near)!;
  const wheelDbg = useGame((s) => s.settings.wheelDebug);
  useEffect(() => { setWheelDebug(inst, !!wheelDbg); }, [inst, wheelDbg]);
  const aeroDbg = useGame((s) => s.settings.aeroDebug);
  useEffect(() => { setAeroDebug(inst.aero, !!aeroDbg); }, [inst, aeroDbg]);
  useEffect(() => {
    inst.root.userData.carId = rc.id;
    carViews.set(rc.id, inst);
    if (isPlayer) setPlayerParts(inst);
    return () => { if (isPlayer && playerRig.parts === inst) setPlayerParts(null); };
  }, [inst, isPlayer, rc.id]);
  const { camera, gl } = useThree();
  // the LOD shown is decided every frame from a ref (the React state above only re-runs the effects that need the
  // current instance): a state update from inside the frame loop could leave the frame using the old instance
  const lodRef = useRef<CarLod>(near);
  const anim = useRef<CarAnimInput>({ steer: 0, speed: 0, yawRate: 0, lockF: 0, lockR: 0, spin: 0, ax: 0, ay: 0, dt: 0 });
  const animTy = useRef<NonNullable<CarAnimInput['tyres']>>({ load: [], fy: [], alpha: [] } as unknown as NonNullable<CarAnimInput['tyres']>);
  useFrame((_, dt) => {
    const lod = lodRef.current;
    const inst = insts.get(lod) ?? insts.get(near)!;
    const r = rc.render, c = rc.car;
    placeCarRoot(inst.root, r, c, session.track);
    for (const i of insts.values()) i.root.visible = i === inst && !rc.gone && !rc.cleared;
    // garage (on stands, blankets) and damage look
    if (rc.lift) inst.root.position.y += rc.lift;
    garageLook(inst, rc.color, rc.tyres.compound, !!rc.blankets, rc.lift ?? 0);
    damageLook(inst, useGame.getState().settings.damage !== 'off' ? rc.damage : null);
    // LOD by camera distance (the player's car stays detailed in the onboard views)
    const d = camera.position.distanceTo(inst.root.position);
    // (v61: and the car being watched in an onboard view)
    const onboard = (isPlayer || (session.watching && session.focus === rc && !session.watchSc)) && ONBOARD.has(useGame.getState().camera);
    // (hysteresis: a car hovering at a LOD distance does not flip back and forth; distances by size on screen)
    const k = getLodScale(), h = 6 * (lod > near ? -1 : 1);
    // AI cars: the detailed model only for the nearest DETAILED_AI of them (inside the LOD distance), the others the far LOD
    const ranked = isPlayer || nearRank(session, rc, camera.position, gl.info.render.frame) < DETAILED_AI[quality];
    const want: CarLod = onboard ? near : !ranked ? 2 : d < LOD_DIST[0] * k + h ? near : d < LOD_DIST[1] * k + h ? (Math.max(near, 1) as CarLod) : 2;
    if (want !== lod && insts.has(want)) { lodRef.current = want; setLod(want); perfMark.lod(); }
    // v58: the far car's smallest pieces go beyond ~90 m (with a little hysteresis)
    const small = inst.root.userData.farSmall as THREE.Object3D[] | undefined;
    if (small?.length) { const show = d < (small[0].visible ? 95 : 85) * k; if (small[0].visible !== show) for (const o of small) o.visible = show; }
    // v59: beyond ~120 m an intact far car is the merged whole-car version (one mesh per material)
    const farAll = inst.root.userData.farAll as THREE.Group | undefined;
    if (farAll) {
      const dm = rc.damage, intact = !dm.wheelOff.some(Boolean) && !dm.coverOff.some(Boolean) && !dm.mirrorOff[0] && !dm.mirrorOff[1] && dm.fwL < 0.5 && dm.fwR < 0.5 && dm.rw < 0.5 && !rc.wheelsOff && !rc.lift;
      const use = intact && d > (farAll.visible ? 115 : 125) * k;
      if (farAll.visible !== use) {
        farAll.visible = use;
        const ud = farAll.userData as { was?: Map<THREE.Object3D, boolean> };
        if (use) { ud.was = new Map(); for (const ch of inst.root.children) if (ch !== farAll) { ud.was.set(ch, ch.visible); ch.visible = false; } }
        else { for (const [ch, v] of ud.was ?? []) ch.visible = v; ud.was = undefined; }
      }
    }
    // tyres: compound changes (pit stop) and wear
    if (inst.compound !== rc.tyres.compound) inst.setCompound(rc.tyres.compound);
    // pit stop: the wheels pulled off the hubs (and the new ones pushed on)
    const off = rc.wheelsOff ?? 0;
    for (const k of CORNERS) {
      const u = inst.wheels[k].unit, ud = u.userData;
      if (ud.anchor === undefined) { ud.anchor = u.parent; inst.root.updateMatrixWorld(true); ud.side = Math.sign(inst.root.worldToLocal(u.getWorldPosition(wv)).x) || 1; }
      if (u.parent !== ud.anchor) continue;   // knocked off in a crash
      u.position.x = off * 0.55 * ud.side / CAR_SCALE;
    }
    CORNERS.forEach((k, i) => { inst.wheels[k].tyreMat.userData.uWear.value = rc.tyres.wearW?.[i] ?? rc.tyres.wear; });
    // tyre model v2 (local cars): per-wheel steer / spin, body roll and pitch, and the deforming tyres (not on the
    // distant LOD: round tyres there)
    const local = rc.kind !== 'remote';
    // (one input record per car, refilled every frame: no garbage)
    const a = anim.current, ty = animTy.current;
    a.steer = r.steer; a.speed = c.u; a.yawRate = c.r; a.lockF = c.lockF; a.lockR = c.lockR; a.spin = c.spin; a.ax = c.ax; a.ay = c.ay;
    a.steerW = local ? c.wheelSteer : undefined; a.wheelOmega = local ? c.wheelOmega : undefined;
    a.rollDeg = local ? c.rollDeg : undefined; a.pitchDeg = local ? c.pitchDeg : undefined;
    ty.load = c.wheelLoad; ty.fy = c.wheelFy; ty.alpha = c.wheelSlip;
    a.tyres = local && lod < 2 ? ty : undefined;
    a.wheelInput = isPlayer ? rc.input.steer : undefined; a.aeroOpen = c.wingOpen;
    // the flaps follow the physics' own travel (remote cars: their own animation from the open bit)
    a.aeroT = rc.kind === 'remote' ? undefined : c.aeroT; a.throttle = c.throttle; a.brake = c.brake; a.dt = Math.min(dt, 0.1);
    animateCar(inst, a);
    // v61 safety lights: one decision for every car (player, AI, remote), blinking on the race clock
    const leds = inst.root.userData.leds as CarLeds | undefined;
    if (leds) {
      const st = carLights(lightInputOf(session, rc), session.wallTime);
      leds.set(st.rear, st.amber, lightEnv.night, rc.damage.mirrorOff);
      litCars.set(rc, { leds, st, root: inst.root });
    }
  });
  return <primitive object={holder} />;
}

const wv = new THREE.Vector3();
const ghostProj: TrackProjection = { i: 0, f: 0, s: 0, d: 0, y: 0 };

function GhostCar({ session }: { session: Session }) {
  return <Suspense fallback={null}><GhostCarView session={session} /></Suspense>;
}

function GhostCarView({ session }: { session: Session }) {
  const inst = useCarInstance(session.build, 2, { ghost: true }, [session.build]);
  useEffect(() => { inst.root.userData.ghost = true; }, [inst]);
  const { camera } = useThree();
  const pose = useRef<Pose>({ x: 0, y: 0, z: 0, yaw: 0 });
  const lastPos = useRef({ x: 0, z: 0 });
  useFrame((_, dt) => {
    const p = session.ghostPose(pose.current);
    inst.root.visible = !!p;
    if (!p) return;
    inst.root.position.set(p.x, p.y, p.z);
    inst.root.rotation.y = p.yaw;
    // the recorded lap has no aero state: the ghost opens its flaps where a car would (straights in the zones)
    projectOnTrack(session.track, p.x, p.z, ghostProj.i, ghostProj);
    const sp = Math.hypot(p.x - lastPos.current.x, p.z - lastPos.current.z) / Math.max(1e-3, dt);
    lastPos.current.x = p.x; lastPos.current.z = p.z;
    updateAero(inst.aero, inWingZone(session.track, ghostProj.s) && autoAeroWant(session.track, ghostProj.s, sp, inst.aero.t > 0.5), Math.min(dt, 0.1));
    // fade out when the camera gets very close (or sits inside it)
    const d = camera.position.distanceTo(inst.root.position);
    (inst.materials.paint as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.clamp((d - 2.5) / 8, 0.04, 0.34);
  });
  return <primitive object={inst.root} />;
}

/** Dev: exactly one car mesh per car (logs errors; window.__carCheck() runs it on demand). */
function CarCheck({ session }: { session: Session }) {
  const { scene } = useThree();
  useEffect(() => {
    const run = () => checkCars(scene, session.cars.filter((c) => !c.gone && !c.cleared).length);
    (window as unknown as Record<string, unknown>).__carCheck = run;
    const id = setInterval(run, 5000);
    return () => clearInterval(id);
  }, [scene, session]);
  return null;
}

function AudioDriver() {
  const engineSound = useGame((st) => st.settings.engineSound ?? 'v2026v2');
  const audio = useRef<CarAudio | null>(null);
  const camera = useThree((st) => st.camera);
  const prev = useRef(new Map<number, number>());
  const standPts = useRef<{ track: unknown; pts: number[] }>({ track: null, pts: [] });
  const R = useMemo(() => ({ right: new THREE.Vector3(), d: new THREE.Vector3() }), []);
  useEffect(() => {
    const c = getAudioContext();
    if (c) audio.current = new CarAudio(c, engineSound);
    return () => { audio.current?.stop(); audio.current = null; };
  }, [engineSound]);
  // v61: the Safety car's engine (the real onboard recording) — races with race control only
  const scSound = useRef<ScEngineSound | null>(null);
  const scPrev = useRef<number | null>(null);
  const hasRc = !!getSession()?.rc;
  useEffect(() => {
    const c = getAudioContext();
    if (c && hasRc) scSound.current = new ScEngineSound(c);
    return () => { scSound.current?.stop(); scSound.current = null; };
  }, [hasRc]);
  useFrame((_, dt) => {
    const s = getSession();
    const a = audio.current;
    if (!s || !a) return;
    const st = useGame.getState();
    const c = s.car;
    let rumble = 0;
    for (const id of c.surface) { const n = SURFACE_IDS[id]; if (n === 'sausage') rumble = Math.max(rumble, 0.65); else if (n === 'kerb') rumble = Math.max(rumble, 0.5); else if (n === 'gravel' || n === 'sand') rumble = Math.max(rumble, 0.8); else if (n === 'grass') rumble = Math.max(rumble, 0.3); }
    // (v62: a race that is over, or waiting behind the retirement screen, is silent)
    const on = s.ready && !s.spectator && (!st.paused || s.mode === 'mp') && st.screen === 'drive' && !s.ended && !(s.retire && !s.watching);
    // v59 watching the race: no engine of our own — the watched car and the rest are heard from the camera
    const watching = s.watching && !s.resultsNow;
    // v61: out of the race (crashed / left / disqualified) or watching: our car is silent for good, the rest is heard
    const ownOut = watching || !!s.retire || s.player.damage.retired || !!s.player.cleared;
    a.update({
      rpm: c.rpm, throttle: c.throttle, speed: Math.hypot(c.u, c.v),
      slip: Math.max(c.slipF, c.slipR, c.lockF * 0.3, c.spin * 0.25), surfaceRumble: rumble,
      shiftEvent: c.shiftEvent, hitEvent: c.hitEvent, hit: c.hit, limiter: c.rpm > s.spec.maxRpm - 50,
      maxRpm: s.spec.maxRpm, brake: c.brake, hybrid: c.hybridActive ? 1 : 0,
    }, st.settings.volume, on, !ownOut);
    // v53: the other cars nearby (2 voices on Low, 3 otherwise), panned and Doppler-shifted
    if (on && s.cars.length > 1 && dt > 0) {
      R.right.set(1, 0, 0).applyQuaternion(camera.quaternion);
      const list: { id: number; rpm: number; throttle: number; dist: number; pan: number; closing: number }[] = [];
      for (const rc of s.cars) {
        if (rc === s.player || rc.gone || rc.scripted || rc.cleared || (rc.damage.retired && Math.abs(rc.car.u) < 1)) continue;
        R.d.set(rc.render.x - camera.position.x, 0, rc.render.z - camera.position.z);
        const dist = R.d.length();
        const last = prev.current.get(rc.id);
        prev.current.set(rc.id, dist);
        if (dist > 600) continue;
        list.push({ id: rc.id, rpm: rc.car.rpm, throttle: rc.car.throttle, dist, pan: R.d.dot(R.right) / Math.max(1, dist), closing: last === undefined ? 0 : Math.max(-80, Math.min(80, (last - dist) / dt)) });
      }
      // (v59: the nearest 3 on Low, 4 otherwise, at full detail; the rest as one background — engineAudio.others)
      a.others(list, st.settings.quality === 'low' ? 3 : 4, st.settings.volume);
    } else a.others([], 0, st.settings.volume);
    // the Safety car heard from the camera (in-car: the cabin sound)
    const scS = scSound.current, sc = s.rc?.sc;
    if (scS) {
      const running = !!sc && (sc.phase !== 'gone' || sc.park === 'driving') && (sc.v > 0.3 || sc.phase === 'wait');
      let dist = 999, pan = 0, closing = 0;
      if (sc) {
        R.d.set(sc.car.x - camera.position.x, 0, sc.car.z - camera.position.z);
        dist = R.d.length();
        R.right.set(1, 0, 0).applyQuaternion(camera.quaternion);
        pan = R.d.dot(R.right) / Math.max(1, dist);
        closing = scPrev.current === null || dt <= 0 ? 0 : (scPrev.current - dist) / dt;
        scPrev.current = dist;
      }
      const onboard = s.watchSc && s.watching && useGame.getState().camera === 'cockpit';
      scS.update({
        rpm: sc?.rpm ?? 800, throttle: sc ? Math.max(0, Math.min(1, ((sc.a ?? 0) + 0.6) / 3)) : 0, dist, pan, closing, onboard,
        running: running && dist < 700, gear: sc?.gear ?? 1,
      }, st.settings.volume, on);
    }
    // start lights
    const race = s.race;
    if (race) a.lights(race.phase === 'lights' ? race.litCount : 0, race.phase === 'racing', st.settings.volume);
    if (s.rc) a.radio(s.rc.radioSeq, st.settings.volume);
    // crowd: louder by the grandstands (every circuit), the bazaar crowd in Chorsu
    if (standPts.current.track !== s.track) {
      const pts: number[] = [];
      for (const p of planStands(s.track)) for (let k = 0; k < p.px.length; k += 3) pts.push(p.px[k] + p.ox[k] * p.depth / 2, p.pz[k] + p.oz[k] * p.depth / 2);
      standPts.current = { track: s.track, pts };
    }
    let dmin = Infinity;
    const pts = standPts.current.pts;
    for (let k = 0; k < pts.length; k += 2) { const d = (pts[k] - c.x) ** 2 + (pts[k + 1] - c.z) ** 2; if (d < dmin) dmin = d; }
    const nearStand = Math.max(0, Math.min(1, 1 - (Math.sqrt(dmin) - 25) / 170));
    const bits = s.track.zoneBits[c.trackIdx];
    const chorsu = s.track.data.theme === 'chorsu' ? ((bits & ZONE_BITS.crowd) ? 1 : 0.45) : 0;
    a.setAmbience(on ? Math.max(0.18, chorsu, nearStand * 1.1) : 0, (bits & ZONE_BITS.echo) ? 1 : 0, st.settings.volume);
  });
  return null;
}

/**
 * Free practice: the teammate's car stands in the second bay of the team's garage (on stands, tyre blankets on) —
 * the player's livery with the next number and the teammate's name, like the teammate's car in a race.
 */
function ParkedTeammate({ session, quality }: { session: Session; quality: 'low' | 'medium' | 'high' }) {
  const box = session.pitBox!;
  const build = useMemo(() => {
    const team = TEAMS.find((t) => t.id === MY_TEAM)!;
    const b = teamBuild(team, 1);
    const own = session.build.livery;
    return { ...b, livery: { ...own, number: (own.number % 98) + 1, driver: team.drivers[1].split(' ').pop()!.toUpperCase() } };
  }, [session]);
  const inst = useCarInstance(build, 1, { sealed: true, shadows: quality === 'high' }, [build, quality]);
  useEffect(() => {
    const pose = garagePose(session.track, box, 1);
    const f = pointAt(session.track, box.gs + bayOffset(1), box.garageD);
    inst.root.position.set(pose.x, f.y + 0.11, pose.z);
    inst.root.rotation.set(0, pose.yaw, 0);
    garageLook(inst, build.livery.primary, 'medium', true, 0.11);
  }, [inst, session, box, build]);
  return <primitive object={inst.root} />;
}

