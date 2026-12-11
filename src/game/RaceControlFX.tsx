/**
 * v58 race control in the 3D scene: the Safety car (v60: the 3D model, brand-free — see safetyCarModel.ts — with the
 * box model as fallback) with its light bar, and the
 * marshal light panels around the lap (one every 200 m mini-sector): yellow (blinking) where a yellow flag is out,
 * fast blinking for double yellow, every panel yellow during VSC / Safety car, green for a few seconds where a
 * yellow has just been withdrawn and at the restart.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGame } from './store';
import { makeHaloMesh } from '../cars/carLights';
import { loadSafetyCarScenes, makeScLodView, paintGlow, SC_LOD_M, SC_WHEEL_R, SC_WHEELBASE, type ScLodView } from './safetyCarModel';
import * as THREE from 'three';
import type { Session } from './session';
import { MINI } from './raceControl';



type Quality = 'low' | 'medium' | 'high';
const haloCol: number[][] = [];
const hv = new THREE.Vector3(), toCamV = new THREE.Vector3(), fwdV = new THREE.Vector3(), m4 = new THREE.Matrix4();

/**
 * v60 the Safety car: the 3D model (3 LODs, see safetyCarModel.ts) on Medium / High, the box model on Low or when
 * the model cannot load. Only the look changed — where the SC drives (pit exit, track, pit entry) is raceControl's.
 *   - pose: the SC's own interpolated pose; pitch from the road grade + braking / acceleration, roll from the
 *     banking + a little body roll in corners;
 *   - wheels spin with the speed, the front wheels steer with the yaw rate;
 *   - light bar: amber, left / right in turn while the SC is out; off on its in-lap ("SC bu aylana pitga kiradi");
 *     at night it also lights its surroundings (a small amber point light, Medium / High);
 *   - night: head and tail lights on.
 */
export function SafetyCarModel({ session, night = false }: { session: Session; night?: boolean }) {
  const quality: Quality = useGame((s) => s.settings.quality);
  const [views, setViews] = useState<ScLodView[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    // (v63: the old box-built Safety car is gone — Low draws the new model too, its simplified LODs only)
    let dead = false;
    loadSafetyCarScenes()
      .then((scenes) => { if (!dead) setViews(scenes.map((sc, i) => makeScLodView(sc, i, quality === 'high'))); })
      .catch((e) => { console.warn('[safety car] model failed to load, using the fallback', e); if (!dead) setFailed(true); });
    return () => { dead = true; };
  }, [quality]);
  const root = useMemo(() => { const g = new THREE.Group(); g.name = 'safety_car'; return g; }, []);
  // the lamp light exists for the whole race at night (Medium / High) so the scene's light count never changes
  // when the SC comes out (a change would recompile every material = a stall)
  const lamp = useMemo(() => (night && quality !== 'low' ? new THREE.PointLight('#ffae1a', 0, 24, 1.6) : null), [night, quality]);
  const halo = useMemo(() => makeHaloMesh(8), []);
  useEffect(() => {
    root.clear();
    if (views) for (const v of views) root.add(v.root);
    root.add(halo.mesh);
    if (lamp) { lamp.position.set(0, 1.9, -0.85); root.add(lamp); }
  }, [root, views, lamp, halo]);
  const st = useRef({ spin: 0, steer: 0, yaw: NaN, yawRate: 0, lod: -1 });
  const { camera } = useThree();
  useFrame((three, dt) => {
    const rc = session.rc, s = rc?.sc;
    // (v61: parked in its pit spot / driving down the pit lane it is drawn too — never appears out of nowhere)
    const on = !!s && (s.phase !== 'gone' || !!s.park);
    root.visible = on && !((import.meta.env.DEV || import.meta.env.VITE_TEST_HOOKS) && (window as unknown as { __scHide?: boolean }).__scHide);
    const w = window as unknown as { __vgpSc?: unknown };
    const vs = views;
    // (no model loaded — yet, or it failed: nothing is drawn rather than a stand-in)
    if (!vs) { root.visible = false; st.current.lod = -1; }
    if (import.meta.env.DEV || import.meta.env.VITE_TEST_HOOKS) w.__vgpSc = { mode: views ? 'model' : 'none', failed, lod: st.current.lod, views, root, on };
    if (!on) { st.current.yaw = NaN; return; }
    // v60: drawn between its last two 60 Hz steps (as every car)
    const pose = rc!.scRenderPose(session.renderAlpha)!;
    const k = st.current;
    const ddt = Math.max(1e-3, dt);
    if (Number.isFinite(k.yaw)) {
      let dy = pose.yaw - k.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
      k.yawRate += (Math.max(-2, Math.min(2, dy / ddt)) - k.yawRate) * Math.min(1, ddt * 8);
    }
    k.yaw = pose.yaw;
    const t = session.track, i = s!.car.trackIdx ?? 0;
    const grade = t.grade?.[i] ?? 0, bank = t.bank?.[i] ?? 0;
    const pitch = -Math.atan(grade) + Math.max(-0.03, Math.min(0.03, -pose.a * 0.004));
    const roll = bank + Math.max(-0.045, Math.min(0.045, pose.v * k.yawRate * 0.004));
    root.position.set(pose.x, pose.y, pose.z);
    root.rotation.set(pitch, pose.yaw, roll, 'YXZ');
    const time = three.clock.elapsedTime;
    const lights = s!.lights;
    const ph = Math.floor(time * 5) % 2 === 0;
    if (vs) {
      const views = vs;
      const d = camera.position.distanceTo(root.position);
      // (v65: the same model on every quality — Low only drops the night lamp and the shadows)
      const lod = d < SC_LOD_M[0] ? 0 : d < SC_LOD_M[1] ? 1 : 2;
      if (lod !== k.lod) { k.lod = lod; views.forEach((v, j) => { v.root.visible = j === lod; }); }
      const v = views[lod];
      k.spin = (k.spin + (pose.v * ddt) / SC_WHEEL_R) % (Math.PI * 2);
      const steerTo = pose.v > 1 ? Math.atan((SC_WHEELBASE * k.yawRate) / pose.v) : 0;
      k.steer += (Math.max(-0.5, Math.min(0.5, steerTo)) - k.steer) * Math.min(1, ddt * 10);
      for (const id of ['FL', 'FR', 'RL', 'RR'] as const) {
        const wh = v.wheels[id]; if (!wh) continue;
        wh.rotation.set(k.spin, id[0] === 'F' ? k.steer : 0, 0, 'YXZ');
      }
      // v61 lights (one additive overlay + one halo mesh): outer bar lamps steady, the centre one at 2 Hz (green
      // while the lapped cars are let through), wig-wag headlights, the tail sweeping from the centre out, STOP
      // lamps when braking; at night head / tail running lights
      const braking = pose.a < -1.5 && pose.v > 2;
      const ls = { on: lights, pass: lights && rc!.unlapping.size > 0, braking, night, t: session.wallTime };
      if (v.glow) paintGlow(v.glow, ls, haloCol);
      for (const m of v.head) { const hi = night ? (m.name === 'sc_lens' ? 1.2 : 0.8) : 0; if (m.emissiveIntensity !== hi) m.emissiveIntensity = hi; }
      const tailI = braking ? 2.5 : night ? 1.2 : 0.25;
      for (const m of v.tail) if (m.emissiveIntensity !== tailI) m.emissiveIntensity = tailI;
      // wheel blur: fades in from ~25 km/h, nearly covers the spokes above ~60 km/h (no strobing rims)
      if (v.blur) { const o = Math.max(0, Math.min(0.92, (pose.v - 7) / 10)); v.blur.mesh.visible = o > 0.01; v.blur.mat.opacity = o; }
      const arr = halo.halo.array as Float32Array;
      let n = 0;
      root.updateWorldMatrix(true, false);
      fwdV.set(0, 0, 1).transformDirection(root.matrixWorld);
      v.halo.forEach((a, j) => {
        const c = haloCol[j]; if (!c || c[0] + c[1] + c[2] < 0.05) return;
        hv.copy(a).applyMatrix4(root.matrixWorld);
        toCamV.copy(camera.position).sub(hv);
        const dist = toCamV.length(); toCamV.divideScalar(dist || 1);
        // the bar shows all round; the headlights to the front, the tail to the back
        const face = j < 3 ? 1 : j < 5 ? fwdV.dot(toCamV) + 0.2 : -fwdV.dot(toCamV) + 0.2;
        if (face <= 0.02) return;
        const f = Math.min(1, face * 1.5) * (night ? 1.3 : 0.9);
        m4.makeTranslation(a.x, a.y, a.z);
        halo.mesh.setMatrixAt(n, m4);
        arr[n * 4] = c[0] * f * 0.5; arr[n * 4 + 1] = c[1] * f * 0.5; arr[n * 4 + 2] = c[2] * f * 0.5;
        arr[n * 4 + 3] = (j < 3 ? 0.55 : 0.5) * (night ? 1.7 : 1) * Math.max(1, dist / 80);
        n++;
      });
      halo.mesh.count = n;
      if (n) { halo.mesh.instanceMatrix.needsUpdate = true; halo.halo.needsUpdate = true; }
    } else halo.mesh.count = 0;
    if (lamp) {
      lamp.intensity = lights ? (ph ? 26 : 18) : 0;
      lamp.position.x = 0;
    }
  });
  return <primitive object={root} />;
}

/** marshal light panels: a pole and a panel behind the barrier at every 200 m, alternating sides */
export function MarshalLights({ session }: { session: Session }) {
  const t = session.track;
  const rcl = session.rc!;
  const data = useMemo(() => {
    const n = rcl.nMini;
    const poleGeo = new THREE.BoxGeometry(0.12, 3.2, 0.12);
    const panelGeo = new THREE.BoxGeometry(1.0, 0.62, 0.1);
    const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: '#2b2f36', roughness: 0.7 }), n);
    const panels = new THREE.InstancedMesh(panelGeo, new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), n);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    for (let k = 0; k < n; k++) {
      const i = Math.floor((k * MINI) / t.spacing) % t.n;
      const side = k % 2 ? -1 : 1;
      const wall = side > 0 ? t.wallL?.[i] ?? t.hw[i] + 4 : t.wallR?.[i] ?? t.hw[i] + 4;
      const d = side * (Math.min(wall, t.hw[i] + 12) + 1.0);
      const x = t.px[i] + t.nx[i] * d, z = t.pz[i] + t.nz[i] * d, y = t.py[i];
      const yawTrack = Math.atan2(t.tx[i], t.tz[i]);
      e.set(0, yawTrack + Math.PI, 0); q.setFromEuler(e);
      m.compose(p.set(x, y + 1.6, z), q, one); poles.setMatrixAt(k, m);
      // the panel faces the oncoming cars, angled a little towards the track
      e.set(0, yawTrack + Math.PI + side * 0.35, 0); q.setFromEuler(e);
      m.compose(p.set(x, y + 3.1, z), q, one); panels.setMatrixAt(k, m);
      panels.setColorAt(k, new THREE.Color('#202328'));
    }
    poles.frustumCulled = false; panels.frustumCulled = false;
    return { poles, panels, n, last: '' , wasY: new Float64Array(n).fill(-1e9) };
  }, [t, rcl]);
  const col = useMemo(() => ({ off: new THREE.Color('#202328'), y: new THREE.Color('#ffc400'), yDim: new THREE.Color('#4a3a00'), g: new THREE.Color('#20e060') }), []);
  const tAcc = useRef(0);
  useFrame((st, dt) => {
    tAcc.current += dt;
    if (tAcc.current < 0.1) return;
    tAcc.current = 0;
    const now = st.clock.elapsedTime, sw = session.wallTime;
    const neutral = rcl.state !== 'green';
    const restartGreen = sw - rcl.greenAt < 6;
    let key = '';
    for (let k = 0; k < data.n; k++) {
      const y = rcl.yellow[k];
      if (y) data.wasY[k] = sw;
      const blink = y === 2 ? Math.floor(now * 4) % 2 : Math.floor(now * 2) % 2;
      let c = col.off;
      if (y || neutral) c = blink ? col.y : col.yDim;
      else if (restartGreen || sw - data.wasY[k] < 8) c = col.g;
      key += c === col.off ? '0' : c === col.y ? '1' : c === col.yDim ? '2' : '3';
      data.panels.setColorAt(k, c);
    }
    if (key !== data.last) { data.last = key; if (data.panels.instanceColor) data.panels.instanceColor.needsUpdate = true; }
  });
  return <><primitive object={data.poles} /><primitive object={data.panels} /></>;
}
