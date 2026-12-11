/**
 * Car Builder (garage): 3D studio with the car on a turntable, parts with
 * live stats, a livery editor and five save slots with thumbnails and share
 * codes.
 */
import { SceneActivity } from './SceneActivity';
import { Suspense, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls, Environment, Lightformer, ContactShadows } from '@react-three/drei';
import * as THREE from 'three';
import { useGame } from '../game/store';
import { useT } from '../i18n/useT';
import type { StringKey } from '../i18n/strings';
import { animateCar, setWheelDebug } from '../cars/carModel';
import { setAeroDebug } from '../cars/variants';
import { setXRay } from '../cars/activeAero';
import { setBodyView, PANELS, GROUPS, type InteriorRig } from '../cars/interior';
import { warmUp } from '../game/warmup';
import { PART_BY_ID, type InteriorGroup } from '../cars/interior/catalog';
import { useCarInstance } from '../cars/CarView';
import { CompoundPicker } from './TyreUI';
import {
  CATEGORIES, BUDGET, MIN_WEIGHT, STAT_IDS, LOWER_BETTER, summarize, ratings, type CategoryId, type Effects,
} from '../cars/parts';
import {
  PALETTES, PATTERNS, COLOR_SLOTS, FONTS, STICKER_SLOTS, HELMET_DESIGNS, STICKER_SPONSORS, MAX_LAYERS,
  randomLivery, defaultBuild, buildToCode, buildFromCode, normalizeBuild, type CarBuild, type Livery, type StickerSlot,
} from '../cars/build';
import {
  MAX_SLOTS, loadCars, saveCars, loadActiveCarId, saveActiveCarId, loadDraft, saveDraft, loadCareer, isUnlocked,
  unlockPart, lockedParts, type SavedCar, type CareerProgress,
} from '../cars/garageSave';
import { getAudioContext, uiClick } from '../audio/engineAudio';

type Tab = 'parts' | 'livery' | 'save';
type Focus = { pos: [number, number, number]; target: [number, number, number] };

const FOCUS: Partial<Record<CategoryId, Focus>> = {
  nose: { pos: [3.2, 1.5, 5.4], target: [0, 0.3, 1.6] },
  frontWing: { pos: [2.6, 1.0, 5.8], target: [0, 0.15, 2.4] },
  sidepods: { pos: [5.2, 1.6, 0.6], target: [0, 0.35, -0.3] },
  cover: { pos: [3.8, 2.6, -2.6], target: [0, 0.6, -1.0] },
  rearWing: { pos: [2.8, 1.8, -5.6], target: [0, 0.7, -2.1] },
  floor: { pos: [3.4, 0.7, -4.6], target: [0, 0.2, -1.8] },
  suspension: { pos: [3.6, 0.9, 3.2], target: [0.6, 0.35, 1.5] },
  brakes: { pos: [3.0, 0.7, 2.8], target: [0.8, 0.35, 1.9] },
  rims: { pos: [3.0, 0.7, -0.5], target: [0.8, 0.35, -1.6] },
  mirrors: { pos: [2.2, 1.6, 2.4], target: [0.3, 0.7, 0.3] },
};
const HOME: Focus = { pos: [6.6, 2.5, 6.4], target: [0, 0.4, 0] };
/** Active aero preview cameras (rear wing from the side and from behind, the front wing actuator close-up). */
const AERO_VIEWS: Record<'side' | 'rear' | 'front', Focus> = {
  side: { pos: [2.1, 1.02, -2.42], target: [0, 0.93, -2.42] },
  rear: { pos: [0.55, 1.45, -4.3], target: [0, 0.9, -2.4] },
  front: { pos: [0.75, 0.62, 3.35], target: [0.05, 0.28, 2.78] },
};
FOCUS.aeroMech = AERO_VIEWS.side;

// --------------------------------------------------------------- 3D studio
function StudioCar(props: { build: CarBuild; lod: 'low' | 'high'; physical: boolean; spin: boolean; hold: MutableRefObject<number> }) {
  return <Suspense fallback={null}><StudioCarView {...props} /></Suspense>;
}

function StudioCarView({ build, lod, physical, spin, hold }: { build: CarBuild; lod: 'low' | 'high'; physical: boolean; spin: boolean; hold: MutableRefObject<number> }) {
  // the studio shows the detailed model (Medium LOD on Low settings); paint and tyres update in place
  const tyre = useGame((s) => s.tyreChoice);
  // parts change the geometry (variants), so a new part choice rebuilds the instance
  const partsKey = JSON.stringify([build.parts, build.model]);
  // (no interior here: it is built on demand when "Ichki tuzilish" opens — opening the garage stays instant)
  const parts = useCarInstance(build, lod === 'low' ? 1 : 0, { physical, shadows: false, compound: tyre }, [lod, physical, partsKey]);
  const aeroOpenSetting = useGame((s) => s.garageAero);
  const aeroLoop = useGame((s) => s.garageAeroLoop);
  const xray = useGame((s) => s.garageXRay);
  useEffect(() => { setXRay((n) => parts.body.getObjectByName(n) ?? null, xray); }, [parts, xray]);
  useEffect(() => { parts.repaint(build); }, [parts, build]);
  useEffect(() => { if (tyre !== parts.compound) parts.setCompound(tyre); }, [parts, tyre]);
  const wheelDbg = useGame((s) => s.settings.wheelDebug);
  useEffect(() => { setWheelDebug(parts, !!wheelDbg); }, [parts, wheelDbg]);
  const aeroDbg = useGame((s) => s.settings.aeroDebug);
  useEffect(() => { setAeroDebug(parts.aero, !!aeroDbg); }, [parts, aeroDbg]);
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as Record<string, unknown>;
    w.__car = parts;
    w.__aeroClip = (steps?: number) => import('../cars/aeroClipCheck').then((m) => m.aeroClipCheck(parts, steps));
  }, [parts]);
  // "Ichki tuzilish": see-through body, hidden panels, group filter, highlight; the exploded view animates in useFrame
  const inter = useGame((s) => s.interior);
  const byName = (n: string) => parts.body.getObjectByName(n) ?? null;
  // build the interior when the view first opens (a phase per frame, progress in the panel); kept for this instance
  const [rig, setRig] = useState<InteriorRig | null>(null);
  const { gl, camera, scene } = useThree();
  // a new car (a part change): its shaders and textures before the next frames need them
  useEffect(() => { void warmUp(gl, parts.root, camera, scene); }, [parts, gl, camera, scene]);
  useEffect(() => {
    setRig(parts.interior ?? null);
    if (!inter.on || parts.interior || !parts.attachInterior) return;
    let dead = false;
    const setI = useGame.getState().setInterior;
    setI({ loading: 0 });
    parts.attachInterior((f) => { if (!dead) setI({ loading: f }); }, () => dead).then(async (r) => {
      if (dead) return;
      // compile the interior's ~40 materials before it shows (in parallel where the driver can), not on its first frame
      const root = parts.body.getObjectByName('interior');
      if (root) { root.visible = false; setI({ loading: 0.99 }); await warmUp(gl, root, camera, scene); if (dead) return; root.visible = true; }
      setI({ loading: null });
      setRig(r);
    });
    return () => { dead = true; useGame.getState().setInterior({ loading: null }); };
  }, [parts, inter.on]);
  useEffect(() => { setBodyView(byName, inter.on, inter.hidden); return () => setBodyView(byName, false); }, [parts, rig, inter.on, inter.hidden.join(',')]);
  useEffect(() => { rig?.setFilter(inter.on ? (inter.filter as InteriorGroup | null) : null); }, [rig, inter.on, inter.filter]);
  useEffect(() => { rig?.setXRay(inter.on); }, [rig, inter.on]);
  useEffect(() => { rig?.highlight(inter.on ? inter.sel : null); }, [rig, inter.on, inter.sel]);
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as Record<string, unknown>;
    w.__interior = rig;
    w.__interiorFit = () => import('../cars/interior/fitCheck').then((m) => m.interiorFitCheck(parts));
    (w as unknown as Record<string, unknown>).__chassisInfo = () => import('../cars/interior/fitCheck').then((m) => m.chassisInfo(parts));
    w.__wellProfile = () => import('../cars/interior/fitCheck').then((m) => m.wellProfile(parts));
    w.__fitLib = () => import('../cars/interior/fit');
    w.__assembly = (only?: string[]) => import('../cars/interior/assemblyCheck').then((m) => m.assemblyCheck(parts, only));
    w.__assemblyIds = () => import('../cars/interior/assemblyCheck').then((m) => m.assemblyIds(parts));
  }, [parts, rig]);
  const explodeT = useRef(0);
  const table = useRef<THREE.Group>(null!);
  const t = useRef(0);
  useFrame((_, dt) => {
    t.current += dt;
    const g = table.current;
    if (hold.current > 0) {
      hold.current -= dt;
      g.rotation.y += (Math.round(g.rotation.y / (Math.PI * 2)) * Math.PI * 2 - g.rotation.y) * Math.min(1, dt * 3);
    } else if (spin) g.rotation.y += dt * 0.25;
    const want = inter.on && inter.explode ? 1 : 0;
    if (explodeT.current !== want) {
      explodeT.current = Math.max(0, Math.min(1, explodeT.current + Math.sign(want - explodeT.current) * dt / 0.9));
      parts.interior?.setExplode(explodeT.current);
    }
    // preview loop: open, hold, close, hold (1.4 s each half)
    const aeroOpen = aeroLoop ? Math.floor(t.current / 1.4) % 2 === 0 : aeroOpenSetting;
    // (dev: window.__aeroHold = 0..1 freezes the flap travel for screenshots)
    const frozen = import.meta.env.DEV ? (window as unknown as { __aeroHold?: number }).__aeroHold : undefined;
    // (dev: window.__tyrePose = a physics snapshot (per-wheel loads, forces, slip, steer, roll) shows the tyre model v2
    // visuals on the garage car — deforming tyres, Ackermann, roll / pitch — for screenshots)
    const tp = import.meta.env.DEV ? (window as unknown as { __tyrePose?: Record<string, number[] & number> }).__tyrePose : undefined;
    if (tp) {
      animateCar(parts, {
        steer: tp.steerAngle, steerW: tp.wheelSteer, speed: 0, yawRate: 0, lockF: 0, lockR: 0, spin: 0, ax: tp.ax, ay: tp.ay,
        rollDeg: tp.rollDeg, pitchDeg: tp.pitchDeg, wheelOmega: [0, 0, 0, 0], tyres: { load: tp.wheelLoad, fy: tp.wheelFy, alpha: tp.wheelSlip }, dt: 0.1,
      });
      return;
    }
    // (dev: window.__poseHold freezes the car's pose for fit checks at extreme steering / travel)
    if (import.meta.env.DEV && (window as unknown as { __poseHold?: boolean }).__poseHold) return;
    // "Ichki tuzilish": a wider steering sweep and a slow pitch (suspension travel) so the front suspension works
    const inView = inter.on && !inter.explode;
    const steerAmp = inView ? 0.3 : 0.12;
    animateCar(parts, { steer: aeroLoop || frozen !== undefined ? 0 : Math.sin(t.current * 0.6) * steerAmp, speed: 0, yawRate: 0, lockF: 0, lockR: 0, spin: 0, ax: inView ? Math.sin(t.current * 1.3) * 12 : 0, ay: 0, aeroOpen, aeroT: frozen, dt: Math.min(dt, 0.1) });
  });
  return (
    <group ref={table}>
      <primitive object={parts.root} onClick={(e: ThreeEvent<MouseEvent>) => {
        // pick an interior part (the see-through bodywork is skipped)
        if (!useGame.getState().interior.on || e.delta > 6) return;
        const hit = e.intersections.find((h: THREE.Intersection) => h.object.visible && h.object.userData.interiorPart);
        e.stopPropagation();
        useGame.getState().setInterior({ sel: hit ? (hit.object.userData.interiorPart as number) : null });
      }} />
      <mesh rotation-x={-Math.PI / 2} position-y={-0.004} receiveShadow>
        <circleGeometry args={[3.7, 64]} />
        <meshStandardMaterial color="#22262e" roughness={0.45} metalness={0.5} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={0.001}>
        <ringGeometry args={[3.62, 3.7, 96]} />
        <meshBasicMaterial color={build.livery.accent} toneMapped={false} />
      </mesh>
      <ContactShadows key={parts.root.uuid} frames={1} position={[0, 0.003, 0]} scale={7.5} far={1.2} blur={2.2} opacity={0.75} resolution={512} />
    </group>
  );
}

function CameraRigG({ focus, controls }: { focus: Focus | null; controls: MutableRefObject<{ target: THREE.Vector3; update: () => void } | null> }) {
  const { camera } = useThree();
  const anim = useRef(0);
  const goal = useRef<Focus | null>(null);
  useEffect(() => { goal.current = focus; anim.current = focus ? 1.1 : 0; }, [focus]);
  useFrame((_, dt) => {
    const g = goal.current, c = controls.current;
    if (!g || !c || anim.current <= 0) return;
    anim.current -= dt;
    const k = Math.min(1, dt * 4);
    camera.position.lerp(new THREE.Vector3(...g.pos), k);
    c.target.lerp(new THREE.Vector3(...g.target), k);
    c.update();
  });
  return null;
}

/** Centre the car in the free space between the side panels on wide screens. */
function ViewOffset() {
  const { camera, size } = useThree();
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const wide = size.width > 980 && size.height > 560;
    const left = wide ? Math.min(410, size.width * 0.36) + 14 : 0;
    const right = wide ? Math.min(300, size.width * 0.28) + 14 : 0;
    const shift = (left - right) / 2;
    if (shift) cam.setViewOffset(size.width, size.height, -shift, 0, size.width, size.height);
    else cam.clearViewOffset();
    cam.updateProjectionMatrix();
  }, [camera, size]);
  return null;
}

function Capture({ api }: { api: MutableRefObject<(() => string | null) | null> }) {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    api.current = () => {
      try {
        const cam = (camera as THREE.PerspectiveCamera).clone();
        cam.clearViewOffset();
        cam.position.set(4.6, 1.7, 4.4);
        cam.lookAt(0, 0.35, 0.1);
        cam.aspect = 16 / 9;
        cam.updateProjectionMatrix();
        const size = gl.getSize(new THREE.Vector2());
        gl.setSize(480, 270, false);
        gl.render(scene, cam);
        // copy straight from the GL canvas (same task, so the buffer is still valid)
        const c = document.createElement('canvas');
        c.width = 240; c.height = 135;
        c.getContext('2d')!.drawImage(gl.domElement, 0, 0, gl.domElement.width, gl.domElement.height, 0, 0, 240, 135);
        gl.setSize(size.x, size.y, false);
        gl.render(scene, camera);
        return c.toDataURL('image/jpeg', 0.78);
      } catch { return null; }
    };
    // dev: a still of the studio from any camera (automated part screenshots)
    if (import.meta.env.DEV) void import('../cars/wheelClearance').then(({ wheelClearance }) => {
      (window as unknown as Record<string, unknown>).__wheelClearance = (o?: { compression?: number; steps?: number }) => {
        const inst = (window as unknown as { __car?: Parameters<typeof wheelClearance>[0] }).__car;
        return inst ? wheelClearance(inst, o) : null;
      };
    });
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__garageShot = (pos: number[], target: number[], w = 640, h = 400, fov = 30) => {
      const cam = new THREE.PerspectiveCamera(fov, w / h, 0.05, 100);
      cam.position.set(pos[0], pos[1], pos[2]);
      cam.lookAt(target[0], target[1], target[2]);
      const size = gl.getSize(new THREE.Vector2());
      gl.setSize(w, h, false);
      gl.render(scene, cam);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d')!.drawImage(gl.domElement, 0, 0, gl.domElement.width, gl.domElement.height, 0, 0, w, h);
      gl.setSize(size.x, size.y, false);
      gl.render(scene, camera);
      return c.toDataURL('image/png');
    };
    return () => { api.current = null; };
  }, [gl, scene, camera, api]);
  return null;
}

function Studio({ build, quality, spin, focus, hold, capture }: {
  build: CarBuild; quality: 'low' | 'medium' | 'high'; spin: boolean; focus: Focus | null;
  hold: MutableRefObject<number>; capture: MutableRefObject<(() => string | null) | null>;
}) {
  const covered = useGame((s) => s.settingsOpen || !!s.setupScreen);
  const controls = useRef<{ target: THREE.Vector3; update: () => void } | null>(null);
  const lod = quality === 'low' ? 'low' : 'high';
  return (
    <Canvas
      className="garage-canvas"
      dpr={quality === 'high' ? [1, 2] : [1, 1.5]}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      camera={{ fov: 34, position: HOME.pos, near: 0.1, far: 80 }}
      onCreated={(st) => {
        // checking every shader's info log makes the browser wait for each compile (a stall per new material); dev only
        st.gl.debug.checkShaderErrors = import.meta.env.DEV;
        if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__three = st;
      }}
    >
      <SceneActivity covered={covered} />
      <color attach="background" args={['#0e1015']} />
      <fog attach="fog" args={['#0e1015', 14, 34]} />
      <ambientLight intensity={0.15} />
      <spotLight position={[0, 8, 1]} angle={0.55} penumbra={0.7} intensity={140} decay={2} color="#ffffff" />
      <spotLight position={[-6, 3.5, -3]} angle={0.7} penumbra={1} intensity={70} color={build.livery.primary} />
      <pointLight position={[6, 2.5, 4]} intensity={20} color="#a9c8ff" />
      <Environment resolution={quality === 'low' ? 64 : 256} frames={1}>
        <Lightformer form="rect" intensity={3} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[8, 3, 1]} />
        <Lightformer form="rect" intensity={1.6} position={[-6, 2, 0]} rotation-y={Math.PI / 2} scale={[8, 1.2, 1]} />
        <Lightformer form="rect" intensity={1.6} position={[6, 2, 0]} rotation-y={-Math.PI / 2} scale={[8, 1.2, 1]} />
        <Lightformer form="ring" intensity={1.2} color="#9fd0ff" position={[0, 2, -7]} scale={3} />
        <Lightformer form="rect" intensity={0.8} color="#ffd9a8" position={[0, 1, 7]} rotation-y={Math.PI} scale={[6, 1, 1]} />
      </Environment>
      {/* studio floor and walls */}
      <mesh rotation-x={-Math.PI / 2} position-y={-0.02}>
        <circleGeometry args={[30, 48]} />
        <meshStandardMaterial color="#14171d" roughness={0.6} metalness={0.3} />
      </mesh>
      <gridHelper args={[40, 40, '#262b35', '#1a1e26']} position-y={-0.015} />
      {Array.from({ length: 7 }, (_, i) => (
        <mesh key={i} position={[-9 + i * 3, 3.2, -10]}>
          <boxGeometry args={[2.7, 6.4, 0.2]} />
          <meshStandardMaterial color={i % 2 ? '#1a1d24' : '#16191f'} />
        </mesh>
      ))}
      <mesh position={[0, 6.1, -9.85]}>
        <boxGeometry args={[21, 0.1, 0.05]} />
        <meshBasicMaterial color={build.livery.accent} toneMapped={false} />
      </mesh>
      <StudioCar build={build} lod={lod} physical={quality !== 'low'} spin={spin} hold={hold} />
      <OrbitControls
        ref={controls as never}
        enablePan={false}
        minDistance={3.2}
        maxDistance={11}
        maxPolarAngle={1.5}
        target={HOME.target}
        enableDamping
        makeDefault
        onStart={() => { hold.current = Math.max(hold.current, 0.01); }}
      />
      <CameraRigG focus={focus} controls={controls} />
      <Capture api={capture} />
      <ViewOffset />
    </Canvas>
  );
}

// --------------------------------------------------------------- panels
const FX_KEYS: (keyof Effects)[] = ['power', 'clA', 'cdA', 'grip', 'brake', 'wear', 'fuel', 'rel', 'shift', 'bal'];
const FX_GOOD: Record<keyof Effects, 1 | -1 | 0> = { clA: 1, cdA: -1, bal: 0, power: 1, brake: 1, grip: 1, wear: -1, fuel: -1, rel: 1, shift: -1 };

function FxChips({ fx, t }: { fx: Effects; t: (k: StringKey) => string }) {
  const list = FX_KEYS.filter((k) => fx[k]).sort((a, b) => Math.abs(fx[b]! * (b === 'rel' ? 0.01 : 1)) - Math.abs(fx[a]! * (a === 'rel' ? 0.01 : 1))).slice(0, 3);
  if (!list.length) return <span className="fx muted">—</span>;
  return (
    <span className="fxs">
      {list.map((k) => {
        const v = fx[k]!;
        const good = FX_GOOD[k] === 0 ? 0 : Math.sign(v) === FX_GOOD[k] ? 1 : -1;
        return <span key={k} className={'fx ' + (good > 0 ? 'good' : good < 0 ? 'bad' : '')}>{v > 0 ? '+' : '−'}{t(`g.fx.${k}` as StringKey)}</span>;
      })}
    </span>
  );
}

/** Tyres fitted for the next session (the compound shows on the car in the studio). */
function TyreSection({ t }: { t: (k: StringKey) => string }) {
  const tyre = useGame((s) => s.tyreChoice);
  const setTyre = useGame((s) => s.setTyreChoice);
  return (
    <section className="g-tyres">
      <h3>{t('tyre.title')}</h3>
      <CompoundPicker value={tyre} onChange={setTyre} />
    </section>
  );
}

function StatsPanel({ build, preview, t }: { build: CarBuild; preview: CarBuild | null; t: (k: StringKey) => string }) {
  const sum = useMemo(() => summarize(build.parts), [build.parts]);
  const r = useMemo(() => ratings(sum), [sum]);
  const psum = useMemo(() => (preview ? summarize(preview.parts) : null), [preview]);
  const pr = useMemo(() => (psum ? ratings(psum) : null), [psum]);
  const cost = (psum ?? sum).cost;
  return (
    <div className="g-stats">
      <h3>{t('g.stats')}</h3>
      {STAT_IDS.map((id) => {
        const cur = r[id].bar, next = pr ? pr[id].bar : cur;
        const up = next > cur, down = next < cur;
        return (
          <div className="g-stat" key={id}>
            <div className="g-stat-head">
              <span>{t(`g.stat.${id}` as StringKey)}{LOWER_BETTER[id] && <em title={t('g.lowerBetter')}> ↓</em>}</span>
              <span className="num">{(pr ?? r)[id].label}</span>
            </div>
            <div className="g-bar">
              <i style={{ width: Math.min(cur, next) + '%' }} />
              {up && <b className="up" style={{ left: cur + '%', width: next - cur + '%' }} />}
              {down && <b className="down" style={{ left: next + '%', width: cur - next + '%' }} />}
            </div>
          </div>
        );
      })}
      <div className="g-weight">
        <span>{t('g.minWeight')}: {MIN_WEIGHT} kg</span>
        {(psum ?? sum).ballast > 0 && <span>+{Math.round((psum ?? sum).ballast)} kg {t('g.ballast')}</span>}
      </div>
      <div className="g-budget">
        <div className="g-stat-head"><span>{t('g.budget')}</span><span className="num">{cost} / {BUDGET}</span></div>
        <div className={'g-bar budget' + (cost > BUDGET ? ' over' : '')}><i style={{ width: Math.min(100, (cost / BUDGET) * 100) + '%' }} /></div>
        {cost > BUDGET && <div className="g-warn">{t('g.overBudget')}</div>}
      </div>
    </div>
  );
}

function PartsTab({ build, setParts, setPreview, career, mode, onUnlock, lang, t, onView }: {
  build: CarBuild; setParts: (cat: CategoryId, id: string) => void; setPreview: (p: CarBuild | null) => void; onView: (v: Focus) => void;
  career: CareerProgress; mode: 'quick' | 'career'; onUnlock: (cat: CategoryId, id: string) => void; lang: 'uz' | 'en'; t: (k: StringKey) => string;
}) {
  let group = '';
  return (
    <div className="g-parts">
      {CATEGORIES.map((cat) => {
        const head = cat.group !== group ? (group = cat.group, <h4 className="g-group" key={'g' + cat.group}>{t(`g.group.${cat.group}` as StringKey)}</h4>) : null;
        return (
          <div key={cat.id}>
            {head}
            <div className="g-cat">
              <div className="g-cat-name">{cat.name[lang]}</div>
              {cat.id === 'aeroMech' && <AeroPreviewTools onView={onView} t={t} />}
              <div className="g-opts">
                {cat.options.map((o) => {
                  const locked = mode === 'career' && !isUnlocked(career, cat.id, o.id);
                  const sel = build.parts[cat.id] === o.id;
                  return (
                    <div key={o.id} className={'g-opt' + (sel ? ' sel' : '') + (locked ? ' locked' : '')}
                      onMouseEnter={() => !sel && setPreview({ ...build, parts: { ...build.parts, [cat.id]: o.id } })}
                      onMouseLeave={() => setPreview(null)}>
                      <button aria-pressed={sel} disabled={locked} onClick={() => setParts(cat.id, o.id)}
                        onFocus={() => !sel && setPreview({ ...build, parts: { ...build.parts, [cat.id]: o.id } })} onBlur={() => setPreview(null)}>
                        <span className="g-opt-name">{o.name[lang]}</span>
                        {o.desc && <span className="g-opt-desc">{o.desc[lang]}</span>}
                        <span className="g-opt-meta">{o.cost} {t('g.points')} · {o.weight} kg</span>
                        <FxChips fx={o.fx} t={t} />
                      </button>
                      {locked && (
                        <button className="g-unlock" disabled={career.points < o.unlock} onClick={() => onUnlock(cat.id, o.id)}>
                          🔒 {t('g.unlock')} · {o.unlock}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** "Ichki tuzilish" controls (exploded view, group filter, body panels) and the info card of the picked part. */
function InteriorPanel({ lang, t }: { lang: 'uz' | 'en'; t: (k: StringKey) => string }) {
  const it = useGame((s) => s.interior);
  const set = useGame((s) => s.setInterior);
  const info = it.sel ? PART_BY_ID.get(it.sel) : null;
  const built = new Set(GROUPS.map((g) => g.id as string));
  return (
    <div className="g-interior">
      {it.loading !== null && <div className="gi-loading" role="status">{t('g.interiorLoading')} {Math.round(it.loading * 100)}%<span style={{ width: `${Math.round(it.loading * 100)}%` }} /></div>}
      <div className="gi-row">
        <button className="gi-explode" aria-pressed={it.explode} onClick={() => set({ explode: !it.explode })}>{t('g.exploded')}</button>
        <span className="gi-hint">{t('g.interiorHint')}</span>
      </div>
      <div className="gi-row gi-chips" aria-label={t('g.groups')}>
        <button aria-pressed={!it.filter} onClick={() => set({ filter: null })}>{t('g.all')}</button>
        {GROUPS.map((g) => (
          <button key={g.id} aria-pressed={it.filter === g.id} disabled={!built.has(g.id)} title={built.has(g.id) ? '' : t('g.notBuilt')}
            onClick={() => set({ filter: it.filter === g.id ? null : g.id })}>{lang === 'uz' ? g.nameUz : g.nameEn}</button>
        ))}
      </div>
      <div className="gi-row gi-chips gi-panels" aria-label={t('g.panels')}>
        <span>{t('g.panels')}:</span>
        {PANELS.map((p) => {
          const hid = it.hidden.includes(p.id);
          return <button key={p.id} aria-pressed={hid} onClick={() => set({ hidden: hid ? it.hidden.filter((x) => x !== p.id) : [...it.hidden, p.id] })}>{hid ? '◌ ' : '● '}{lang === 'uz' ? p.nameUz : p.nameEn}</button>;
        })}
      </div>
      {info && (
        <div className="gi-card" role="dialog" aria-label={info.nameUz}>
          <button className="gi-close" aria-label="×" onClick={() => set({ sel: null })}>×</button>
          <div className="gi-num">№ {info.id}</div>
          <h3>{info.nameUz}</h3>
          <div className="gi-en">{info.nameEn}</div>
          <p>{info.functionUz}</p>
          <div className="gi-group">{GROUPS.find((g) => g.id === info.group)?.[lang === 'uz' ? 'nameUz' : 'nameEn']}</div>
        </div>
      )}
    </div>
  );
}

/** Active aero preview: open / close in a loop, side / rear / front close-up cameras and the X-ray of the nose. */
function AeroPreviewTools({ onView, t }: { onView: (v: Focus) => void; t: (k: StringKey) => string }) {
  const loop = useGame((s) => s.garageAeroLoop);
  const xray = useGame((s) => s.garageXRay);
  const set = useGame((s) => s.setGarageView);
  return (
    <div className="g-aero-tools">
      <button className="g-aero-play" aria-pressed={loop} onClick={() => set({ loop: !loop })}>{loop ? '■' : '▶'} {t('g.aeroPreview')}</button>
      <button onClick={() => onView(AERO_VIEWS.side)}>{t('g.view.side')}</button>
      <button onClick={() => onView(AERO_VIEWS.rear)}>{t('g.view.rear')}</button>
      <button onClick={() => { onView(AERO_VIEWS.front); set({ xray: true }); }}>{t('g.view.front')}</button>
      <button aria-pressed={xray} onClick={() => set({ xray: !xray })}>{t('g.xray')}</button>
    </div>
  );
}

function ColorInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="g-color">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
      <span>{label}</span>
    </label>
  );
}

function LiveryTab({ build, setLivery, lang, t }: { build: CarBuild; setLivery: (fn: (l: Livery) => Livery) => void; lang: 'uz' | 'en'; t: (k: StringKey) => string }) {
  const l = build.livery;
  const slotLabel = (c: string) => t(`g.${c}` as StringKey);
  return (
    <div className="g-livery">
      <button className="g-btn g-random" onClick={() => setLivery((cur) => randomLivery(undefined, cur))}>🎲 {t('g.random')}</button>
      <h4>{t('g.palettes')}</h4>
      <div className="g-palettes">
        {PALETTES.map((p) => (
          <button key={p.id} className="g-pal" title={p.name[lang]} onClick={() => setLivery((cur) => ({ ...cur, primary: p.colors[0], secondary: p.colors[1], accent: p.colors[2] }))}>
            <span className="g-pal-sw">{p.colors.map((c) => <i key={c} style={{ background: c }} />)}</span>
            <span>{p.name[lang]}</span>
          </button>
        ))}
      </div>
      <h4>{t('g.colors')}</h4>
      <div className="g-row">
        <ColorInput label={t('g.primary')} value={l.primary} onChange={(v) => setLivery((c) => ({ ...c, primary: v }))} />
        <ColorInput label={t('g.secondary')} value={l.secondary} onChange={(v) => setLivery((c) => ({ ...c, secondary: v }))} />
        <ColorInput label={t('g.accent')} value={l.accent} onChange={(v) => setLivery((c) => ({ ...c, accent: v }))} />
      </div>
      <h4>{t('g.layers')}</h4>
      {l.layers.map((ly, i) => (
        <div className="g-layer" key={i}>
          <select aria-label={t('g.layers')} value={ly.type} onChange={(e) => setLivery((c) => ({ ...c, layers: c.layers.map((x, k) => (k === i ? { ...x, type: e.target.value as typeof x.type } : x)) }))}>
            {PATTERNS.map((p) => <option key={p} value={p}>{t(`g.pat.${p}` as StringKey)}</option>)}
          </select>
          <select aria-label={t('g.colors')} value={ly.color} onChange={(e) => setLivery((c) => ({ ...c, layers: c.layers.map((x, k) => (k === i ? { ...x, color: e.target.value as typeof x.color } : x)) }))}>
            {COLOR_SLOTS.map((s) => <option key={s} value={s}>{slotLabel(s)}</option>)}
          </select>
          <input aria-label={t('g.opacity')} type="range" min={0.1} max={1} step={0.05} value={ly.opacity}
            onChange={(e) => setLivery((c) => ({ ...c, layers: c.layers.map((x, k) => (k === i ? { ...x, opacity: +e.target.value } : x)) }))} />
          <button className="g-x" aria-label={t('g.delete')} onClick={() => setLivery((c) => ({ ...c, layers: c.layers.filter((_, k) => k !== i) }))}>×</button>
        </div>
      ))}
      {l.layers.length < MAX_LAYERS && (
        <button className="g-btn small" onClick={() => setLivery((c) => ({ ...c, layers: [...c.layers, { type: 'stripes', color: 'accent', opacity: 1 }] }))}>{t('g.addLayer')}</button>
      )}
      <h4>{t('g.number')}</h4>
      <div className="g-row">
        <input className="g-num" type="number" min={0} max={99} value={l.number}
          onChange={(e) => setLivery((c) => ({ ...c, number: Math.max(0, Math.min(99, Math.round(+e.target.value) || 0)) }))} />
        <div className="seg g-fonts">
          {FONTS.map((f) => <button key={f} aria-pressed={l.font === f} className={'font-' + f} onClick={() => setLivery((c) => ({ ...c, font: f }))}>{t(`g.font.${f}` as StringKey)}</button>)}
        </div>
      </div>
      <h4>{t('g.driver')}</h4>
      <input className="g-text" maxLength={14} value={l.driver} onChange={(e) => setLivery((c) => ({ ...c, driver: e.target.value.slice(0, 14) }))} />
      <h4>{t('g.stickers')}</h4>
      {STICKER_SLOTS.map((slot: StickerSlot) => {
        const s = l.stickers[slot];
        const value = s.kind === 'sponsor' ? 's' + s.sponsor : s.kind;
        return (
          <div className="g-sticker" key={slot}>
            <span>{t(`g.st.${slot}` as StringKey)}</span>
            <select value={value} onChange={(e) => {
              const v = e.target.value;
              setLivery((c) => ({ ...c, stickers: { ...c.stickers, [slot]: v === 'none' ? { ...s, kind: 'none' } : v === 'text' ? { ...s, kind: 'text', text: s.text || 'VEKTOR' } : { ...s, kind: 'sponsor', sponsor: +v.slice(1) } } }));
            }}>
              <option value="none">{t('g.st.none')}</option>
              {STICKER_SPONSORS.map((sp, k) => <option key={sp.name} value={'s' + k}>{sp.name}</option>)}
              <option value="text">{t('g.st.text')}</option>
            </select>
            {s.kind === 'text' && (
              <input className="g-text" maxLength={14} value={s.text} onChange={(e) => setLivery((c) => ({ ...c, stickers: { ...c.stickers, [slot]: { ...s, text: e.target.value.slice(0, 14) } } }))} />
            )}
          </div>
        );
      })}
      <h4>{t('g.helmet')}</h4>
      <div className="g-row">
        <ColorInput label={t('g.primary')} value={l.helmet.color} onChange={(v) => setLivery((c) => ({ ...c, helmet: { ...c.helmet, color: v } }))} />
        <ColorInput label={t('g.secondary')} value={l.helmet.color2} onChange={(v) => setLivery((c) => ({ ...c, helmet: { ...c.helmet, color2: v } }))} />
        <select aria-label={t('g.helmet.design')} value={l.helmet.design} onChange={(e) => setLivery((c) => ({ ...c, helmet: { ...c.helmet, design: e.target.value as typeof c.helmet.design } }))}>
          {HELMET_DESIGNS.map((d) => <option key={d} value={d}>{t(`g.hd.${d}` as StringKey)}</option>)}
        </select>
      </div>
      <h4>{t('g.rimColor')} · {t('g.haloColor')}</h4>
      <div className="g-row">
        <ColorInput label={t('g.rimColor')} value={l.rimColor} onChange={(v) => setLivery((c) => ({ ...c, rimColor: v }))} />
        <ColorInput label={t('g.haloColor')} value={l.haloColor} onChange={(v) => setLivery((c) => ({ ...c, haloColor: v }))} />
      </div>
    </div>
  );
}

function SaveTab({ build, slots, activeId, slotId, onSaveTo, onLoad, onDelete, onUse, onImport, t }: {
  build: CarBuild; slots: SavedCar[]; activeId: string | null; slotId: string | null;
  onSaveTo: (id: string | null) => void; onLoad: (c: SavedCar) => void; onDelete: (id: string) => void; onUse: (id: string | null) => void;
  onImport: (b: CarBuild) => void; t: (k: StringKey) => string;
}) {
  const [code, setCode] = useState('');
  const [status, setStatus] = useState('');
  const [imp, setImp] = useState('');
  return (
    <div className="g-save">
      <h4>{t('g.slots')} ({slots.length}/{MAX_SLOTS})</h4>
      <div className="g-slots">
        {slots.map((c) => (
          <div key={c.id} className={'g-slot' + (c.id === slotId ? ' cur' : '')}>
            {c.thumb ? <img src={c.thumb} alt={c.build.name} /> : <div className="g-thumb-none" />}
            <div className="g-slot-name">{c.build.name}{c.id === activeId && <span className="badge">{t('g.active')}</span>}</div>
            <div className="g-slot-btns">
              <button onClick={() => onLoad(c)}>{t('g.load')}</button>
              <button onClick={() => onSaveTo(c.id)}>{t('g.overwrite')}</button>
              <button onClick={() => onUse(c.id)} disabled={c.id === activeId}>{t('g.use')}</button>
              <button className="danger" onClick={() => onDelete(c.id)}>{t('g.delete')}</button>
            </div>
          </div>
        ))}
        {slots.length < MAX_SLOTS && (
          <button className="g-slot empty" onClick={() => onSaveTo(null)}>
            <span>+</span>{t('g.saveHere')}
          </button>
        )}
      </div>
      <div className="g-row">
        <button className="g-btn small" onClick={() => onUse(null)} disabled={activeId === null}>{t('menu.teamCar')}{activeId === null ? ' ✓' : ''}</button>
      </div>
      <h4>{t('g.share')}</h4>
      <div className="g-row">
        <button className="g-btn small" onClick={async () => {
          const c = await buildToCode(build);
          setCode(c);
          try { await navigator.clipboard.writeText(c); setStatus(t('g.copied')); } catch { setStatus(''); }
        }}>{t('g.copy')}</button>
        {status && <span className="g-ok">{status}</span>}
      </div>
      {code && <textarea className="g-code" readOnly value={code} onFocus={(e) => e.currentTarget.select()} />}
      <h4>{t('g.import')}</h4>
      <textarea className="g-code" value={imp} placeholder="VGC1.…" onChange={(e) => setImp(e.target.value)} />
      <div className="g-row">
        <button className="g-btn small" disabled={!imp.trim()} onClick={async () => {
          const b = await buildFromCode(imp);
          if (b) { onImport(b); setImp(''); setStatus(t('g.imported')); } else setStatus(t('g.badCode'));
        }}>{t('g.importBtn')}</button>
      </div>
    </div>
  );
}

// --------------------------------------------------------------- screen
export function CarBuilder() {
  const t = useT();
  const settings = useGame((s) => s.settings);
  const setScreen = useGame((s) => s.setScreen);
  const lang = settings.lang;
  const [build, setBuild] = useState<CarBuild>(() => loadDraft());
  const [preview, setPreview] = useState<CarBuild | null>(null);
  const [tab, setTab] = useState<Tab>('parts');
  const [mode, setMode] = useState<'quick' | 'career'>('quick');
  const [career, setCareer] = useState<CareerProgress>(() => loadCareer());
  const [slots, setSlots] = useState<SavedCar[]>(() => loadCars());
  const [activeId, setActiveId] = useState<string | null>(() => loadActiveCarId());
  const [slotId, setSlotId] = useState<string | null>(null);
  const [spin, setSpin] = useState(true);
  const garageAero = useGame((s) => s.garageAero);
  const interior = useGame((s) => s.interior);
  const [focus, setFocus] = useState<Focus | null>(null);
  const [toast, setToast] = useState('');
  const hold = useRef(0);
  const capture = useRef<(() => string | null) | null>(null);
  const click = () => { getAudioContext(); uiClick(settings.volume.menus * settings.volume.master); };

  useEffect(() => { const id = setTimeout(() => saveDraft(build), 300); return () => clearTimeout(id); }, [build]);
  useEffect(() => { if (!toast) return; const id = setTimeout(() => setToast(''), 2200); return () => clearTimeout(id); }, [toast]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && (e.target as HTMLElement)?.tagName !== 'INPUT') setScreen('menu'); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setScreen]);

  const sum = useMemo(() => summarize(build.parts), [build.parts]);
  const locked = useMemo(() => lockedParts(build, career), [build, career]);

  const setParts = (cat: CategoryId, id: string) => {
    click();
    setPreview(null);
    setBuild((b) => ({ ...b, parts: { ...b.parts, [cat]: id } }));
    setFocus(FOCUS[cat] ?? HOME);
    hold.current = 5;
  };
  const setLivery = (fn: (l: Livery) => Livery) => setBuild((b) => ({ ...b, livery: fn(b.livery) }));

  const persist = (list: SavedCar[]) => { setSlots(list); saveCars(list); };
  const saveTo = (id: string | null) => {
    click();
    if (sum.overBudget) { setToast(t('g.overBudget')); return; }
    const thumb = capture.current?.() ?? null;
    const now = new Date().toISOString();
    const clean = normalizeBuild(build);
    if (id) {
      persist(slots.map((c) => (c.id === id ? { ...c, build: clean, thumb: thumb ?? c.thumb, updated: now } : c)));
      setSlotId(id);
    } else {
      if (slots.length >= MAX_SLOTS) { setToast(t('g.full')); return; }
      const nid = Math.random().toString(36).slice(2, 10);
      persist([...slots, { id: nid, build: clean, thumb, updated: now }]);
      setSlotId(nid);
    }
    setToast(t('g.saved'));
  };
  const quickSave = () => saveTo(slotId && slots.some((c) => c.id === slotId) ? slotId : null);
  const use = (id: string | null) => { click(); setActiveId(id); saveActiveCarId(id); };
  const saveAndUse = () => {
    if (sum.overBudget) { setToast(t('g.overBudget')); return; }
    const existing = slotId && slots.some((c) => c.id === slotId) ? slotId : null;
    if (!existing && slots.length >= MAX_SLOTS) { setToast(t('g.full')); return; }
    const id = existing ?? Math.random().toString(36).slice(2, 10);
    const thumb = capture.current?.() ?? null;
    const clean = normalizeBuild(build);
    const now = new Date().toISOString();
    persist(existing ? slots.map((c) => (c.id === id ? { ...c, build: clean, thumb: thumb ?? c.thumb, updated: now } : c)) : [...slots, { id, build: clean, thumb, updated: now }]);
    setSlotId(id);
    use(id);
    setToast(t('g.saved'));
  };

  return (
    <div className="garage">
      <Studio build={build} quality={settings.quality} spin={spin} focus={focus} hold={hold} capture={capture} />
      <header className="g-top">
        <button className="g-back" onClick={() => { click(); setScreen('menu'); }}>‹ {t('g.back')}</button>
        <h2>{t('g.title')}</h2>
        <input className="g-name" aria-label={t('g.name')} maxLength={20} value={build.name} onChange={(e) => setBuild((b) => ({ ...b, name: e.target.value.slice(0, 20) }))} />
        <div className="seg g-mode">
          <button aria-pressed={mode === 'quick'} onClick={() => setMode('quick')} title={t('g.mode.quickHint')}>{t('g.mode.quick')}</button>
          <button aria-pressed={mode === 'career'} onClick={() => setMode('career')} title={t('g.pointsHint')}>{t('g.mode.career')} · {career.points} {t('g.points')}</button>
        </div>
        <button className="g-spin" aria-pressed={spin} onClick={() => setSpin(!spin)}>⟳ {t('g.rotate')}</button>
      </header>
      <div className="g-tools">
        <button className="g-spin" aria-pressed={garageAero} onClick={() => { click(); useGame.getState().setGarageAero(!garageAero); }}>{t('g.aero')}</button>
        <button className="g-spin" aria-pressed={interior.on} onClick={() => { click(); setSpin(false); useGame.getState().setInterior({ on: !interior.on, sel: null }); }}>{t('g.interior')}</button>
        <button className="g-spin" onClick={() => { click(); useGame.getState().openSetup(useGame.getState().trackId, null); }}>⚙ {t('setup.button')}</button>
      </div>
      {interior.on && <InteriorPanel lang={lang} t={t} />}
      <aside className="g-left">
        <div className="g-tabs" role="tablist">
          {(['parts', 'livery', 'save'] as Tab[]).map((k) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => { setTab(k); if (k !== 'parts') { setFocus(HOME); } }}>{t(`g.tab.${k}` as StringKey)}</button>
          ))}
        </div>
        <div className="g-scroll">
          {tab === 'parts' && <PartsTab build={build} setParts={setParts} setPreview={setPreview} career={career} mode={mode} lang={lang} t={t}
            onView={(v) => { click(); setSpin(false); hold.current = 3; setFocus({ ...v }); }}
            onUnlock={(cat, id) => { const c = unlockPart(cat, id); if (c) { setCareer(c); click(); } }} />}
          {mode === 'career' && tab === 'parts' && <p className="g-hint">{t('g.pointsHint')}</p>}
          {tab === 'livery' && <LiveryTab build={build} setLivery={setLivery} lang={lang} t={t} />}
          {tab === 'parts' && <TyreSection t={t} />}
          {tab === 'save' && <SaveTab build={build} slots={slots} activeId={activeId} slotId={slotId} t={t}
            onSaveTo={saveTo}
            onLoad={(c) => { click(); setBuild(c.build); setSlotId(c.id); }}
            onDelete={(id) => { click(); persist(slots.filter((c) => c.id !== id)); if (activeId === id) use(null); if (slotId === id) setSlotId(null); }}
            onUse={use}
            onImport={(b) => { setBuild(b); setSlotId(null); }} />}
        </div>
      </aside>
      <aside className="g-right">
        <StatsPanel build={build} preview={preview} t={t} />
        {locked.length > 0 && <div className="g-warn">{t('g.careerLocked')}</div>}
        <div className="g-actions">
          <button className="g-btn" onClick={quickSave} disabled={sum.overBudget}>{t('g.save')}</button>
          <button className="g-btn primary" onClick={saveAndUse} disabled={sum.overBudget}>{t('g.use')}</button>
          <button className="g-btn small ghost" onClick={() => { setBuild(defaultBuild(t('g.new') + ' ' + (slots.length + 1))); setSlotId(null); }}>{t('g.new')}</button>
        </div>
      </aside>
      {toast && <div className="g-toast" role="status">{toast}</div>}
    </div>
  );
}
