/**
 * Cockpit details for the onboard cameras (the geometry is all in the car GLB):
 *  - the steering wheel's screen (wheel_screen) shows a live display — gear, speed, delta, battery,
 *    energy mode, rev LEDs green → red → blue — redrawn at 20 Hz for the player's car
 *  - real mirrors: a low-res rear camera rendered into a texture on the mirror glass
 *    (30 Hz on High, 15 Hz on Medium, a static texture on Low)
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { isLookingBack } from '../input/controls';
import { useGame } from '../game/store';
import { getSession } from '../game/session';
import { COCKPIT, MIRRORS } from './cameras';
import { warmPasses } from '../game/prewarm';
import { playerRig } from './playerRig';
import { CAR_SCALE } from '../cars/carConfig';

function drawDisplay(ctx: CanvasRenderingContext2D) {
  const s = getSession();
  if (!s) return;
  const c = s.car, spec = s.spec;
  ctx.fillStyle = '#050608';
  ctx.fillRect(0, 0, 256, 128);
  // rev LEDs: green → red → blue
  const lo = spec.upshiftRpm - 1900, hi = spec.upshiftRpm + 150;
  const f = Math.max(0, Math.min(1, (c.rpm - lo) / (hi - lo)));
  const on = Math.round(f * 15);
  const flash = c.rpm > spec.maxRpm - 100 && Math.floor(performance.now() / 70) % 2 === 0;
  for (let k = 0; k < 15; k++) {
    const lit = flash || k < on;
    ctx.fillStyle = lit ? (flash ? '#3d7bff' : k < 5 ? '#22e06b' : k < 10 ? '#ff2a2a' : '#3d7bff') : '#1a1d23';
    ctx.beginPath(); ctx.arc(14 + k * 16.4, 11, 6, 0, Math.PI * 2); ctx.fill();
  }
  // gear, speed, delta, battery
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = 'bold 68px Arial, sans-serif';
  ctx.fillText(c.gear === -1 ? 'R' : String(c.gear), 128, 74);
  ctx.textAlign = 'left';
  ctx.font = 'bold 30px Arial, sans-serif';
  ctx.fillText(String(Math.round(Math.abs(c.u) * 3.6)), 8, 66);
  ctx.font = '14px Arial, sans-serif';
  ctx.fillStyle = '#9aa1ad';
  ctx.fillText('KM/S', 10, 92);
  const d = s.liveDelta();
  ctx.textAlign = 'right';
  ctx.font = 'bold 22px Arial, sans-serif';
  ctx.fillStyle = d === null ? '#9aa1ad' : d > 0 ? '#ff4b3f' : '#22e06b';
  ctx.fillText(d === null ? '--.--' : (d > 0 ? '+' : '−') + Math.abs(d).toFixed(2), 250, 52);
  ctx.fillStyle = c.hybridActive ? '#ffd23f' : '#cfd5de';
  ctx.font = 'bold 20px Arial, sans-serif';
  ctx.fillText(`${Math.round(c.battery * 100)}%`, 250, 90);
  ctx.fillStyle = '#ffd23f';
  ctx.fillRect(176, 108, 74 * c.battery, 8);
  if (c.wingOpen || c.wingAvailable) {
    ctx.fillStyle = c.wingOpen ? '#22e06b' : '#2fd4ff';
    ctx.fillRect(8, 108, 60, 12);
  }
  // energy mode (LOW / MID / QUALY, OVERTAKE overrides)
  const mode = c.overtakeOn ? 'OVERTAKE' : (['LOW', 'MID', 'QUALY', 'OFF'] as const)[c.energyMode];
  ctx.textAlign = 'center';
  ctx.font = 'bold 15px Arial, sans-serif';
  ctx.fillStyle = c.overtakeOn ? '#ff8a1f' : c.energyMode === 2 ? '#c38bff' : c.energyMode === 0 ? '#7f8a99' : c.energyMode === 3 ? '#4b5563' : '#2fd4ff';
  ctx.fillText(mode, 124, 114);
}

/** Live display on the player's steering wheel (visible from the cockpit and the TV pod). */
export function CockpitWheel() {
  const camera = useGame((s) => s.camera);
  const disp = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 128;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    return { canvas, ctx: canvas.getContext('2d')!, tex, mat };
  }, []);
  useEffect(() => () => { disp.tex.dispose(); disp.mat.dispose(); }, [disp]);
  const last = useRef(0);
  useFrame((state) => {
    const screen = playerRig.parts?.parts.wheelScreen;
    if (!screen) return;
    if (screen.material !== disp.mat) screen.material = disp.mat;
    if (camera !== 'cockpit' && camera !== 'tcam') return;
    const t = state.clock.elapsedTime;
    if (t - last.current > 1 / COCKPIT.displayHz) { last.current = t; drawDisplay(disp.ctx); disp.tex.needsUpdate = true; }
  });
  return null;
}

/** Rear-view mirrors from a low-resolution backwards camera. */
export function Mirrors({ quality }: { quality: 'low' | 'medium' | 'high' }) {
  const { gl, scene } = useThree();
  const camera = useGame((s) => s.camera);
  // the car's own small mirrors show a real rear image only with "Ko'zgularda aks" on (default off: no extra render
  // pass — the glass then shows a plain sky / road reflection)
  const reflect = useGame((s) => s.settings.mirrorReflect);
  const hz = reflect ? MIRRORS.hz[quality] : 0;
  const rt = useMemo(() => (hz ? new THREE.WebGLRenderTarget(MIRRORS.size[0], MIRRORS.size[1], { samples: 0 }) : null), [hz]);
  const staticTex = useMemo(() => {
    if (hz) return null;
    const c = document.createElement('canvas');
    c.width = 64; c.height = 32;
    const g = c.getContext('2d')!;
    const grad = g.createLinearGradient(0, 0, 0, 32);
    grad.addColorStop(0, '#aac4dd'); grad.addColorStop(0.5, '#c9d6e2'); grad.addColorStop(0.52, '#4a4f57'); grad.addColorStop(1, '#2d3036');
    g.fillStyle = grad; g.fillRect(0, 0, 64, 32);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [hz]);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ map: rt ? rt.texture : staticTex, toneMapped: !!rt }), [rt, staticTex]);
  // (a 256×128 mirror shows nothing useful beyond ~200 m: a short far plane culls most of a big circuit)
  const cam = useMemo(() => new THREE.PerspectiveCamera(MIRRORS.fov, MIRRORS.size[0] / MIRRORS.size[1], 0.3, 220), []);
  // particles / effects stay out of the mirror image (refreshed every 2 s: new emitters appear during a race)
  const fx = useRef<{ list: THREE.Object3D[]; at: number }>({ list: [], at: -10 });
  useEffect(() => () => { rt?.dispose(); staticTex?.dispose(); mat.dispose(); }, [rt, staticTex, mat]);
  useEffect(() => {
    if (!rt) return;
    const pass = { target: rt, camera: cam };
    warmPasses.add(pass);
    return () => { warmPasses.delete(pass); };
  }, [rt, cam]);
  const applied = useRef<THREE.Object3D | null>(null);
  const last = useRef(0);
  useFrame((state) => {
    const parts = playerRig.parts;
    if (!parts) return;
    // put the mirror material (with planar UVs) on the player's mirror glass once per car
    if (applied.current !== parts.root) {
      applied.current = parts.root;
      for (const m of parts.parts.mirrorGlass) {
        const g = m.geometry;
        if (!g.getAttribute('uv') || !g.userData.mirrorUv) {
          const p = g.getAttribute('position') as THREE.BufferAttribute;
          const idx = g.getIndex();
          // bounds of the glass triangles (the vertex buffer may be shared with the housing)
          const bb = new THREE.Box3(), v = new THREE.Vector3();
          const n = idx ? idx.count : p.count;
          for (let i = 0; i < n; i++) bb.expandByPoint(v.fromBufferAttribute(p, idx ? idx.getX(i) : i));
          const uv = new Float32Array(p.count * 2);
          for (let i = 0; i < p.count; i++) {
            // one rear image for both mirrors: the car's left mirror shows the left half (behind, +X)
            const fx = (p.getX(i) - bb.min.x) / Math.max(1e-4, bb.max.x - bb.min.x);
            const side = bb.min.x > 0 ? 0 : 0.5;
            uv[i * 2] = side + (1 - fx) * 0.5;
            uv[i * 2 + 1] = (p.getY(i) - bb.min.y) / Math.max(1e-4, bb.max.y - bb.min.y);
          }
          g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
          g.userData.mirrorUv = true;
        }
        m.material = mat;
      }
    }
    const onboard = camera === 'cockpit' || camera === 'tcam';
    if (!rt || !onboard || isLookingBack() || !getSession()?.ready) return;  // (v56: nothing behind the loading curtain)
    const t = state.clock.elapsedTime;
    if (t - last.current < 1 / hz) return;
    last.current = t;
    if (t - fx.current.at > 2) {
      fx.current.at = t;
      fx.current.list = [];
      scene.traverse((o) => { if ((o as THREE.Points).isPoints || o.userData.fx || (o as THREE.Mesh).material === mat) fx.current.list.push(o); });
    }
    const body = parts.body;
    body.updateWorldMatrix(true, false);
    cam.position.set(MIRRORS.pos[0] / CAR_SCALE, MIRRORS.pos[1] / CAR_SCALE, MIRRORS.pos[2] / CAR_SCALE);
    body.localToWorld(cam.position);
    body.getWorldQuaternion(cam.quaternion); // camera looks down −Z = backwards for the car
    cam.rotateX(-0.04);
    const prev = gl.getRenderTarget();
    // the shadow map from the main pass is still valid: do not render it again for the mirror
    const sh = gl.shadowMap.autoUpdate;
    gl.shadowMap.autoUpdate = false;
    const hidden = fx.current.list.filter((o) => o.visible);
    // LOD can change between cache refreshes; always exclude the current mirror glass.
    for (const m of parts.parts.mirrorGlass) if (m.visible && !hidden.includes(m)) hidden.push(m);
    for (const o of hidden) o.visible = false;
    try {
      gl.setRenderTarget(rt);
      gl.render(scene, cam);
    } finally {
      gl.setRenderTarget(prev);
      for (const o of hidden) o.visible = true;
      gl.shadowMap.autoUpdate = sh;
    }
  });
  return null;
}
