/**
 * All in-race cameras. Offsets live in cameras.ts.
 *  - Orqa (yaqin/uzoq): spring-damper chase camera, never behind a barrier, FOV widens with speed.
 *  - T-kamera / Burun: rigid onboard cameras on the chassis (pitch, roll, vibration, no lag).
 *  - Kokpit: driver's eyes with head movement (lateral G, braking, vibration); helmet hidden.
 *  - TV: closest trackside camera with zoom.
 */
import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { isLookingBack } from '../input/controls';
import * as THREE from 'three';
import { useGame, type CameraMode } from '../game/store';
import { getSession } from '../game/session';
import { projectOnTrack, type TrackProjection } from '../tracks/buildTrack';
import { COCKPIT, TCAM, NOSE, CHASE, SWITCH_FADE_S } from './cameras';
import { cockpitEye, tcamPos, nosePos } from './onboard';
import { CAR_SCALE, PLAYER_DRIVER_LAYER } from '../cars/carConfig';
import { carViews, playerRig, placeCarRoot } from './playerRig';

const tmp = new THREE.Vector3();
const look = new THREE.Vector3();
const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
const Y = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);
const proj: TrackProjection = { i: 0, f: 0, s: 0, d: 0, y: 0 };

const wrap = (a: number) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

function fade() {
  // a short black dip over the canvas (the HUD stays on top); opacity rests at 0 in CSS
  document.getElementById('cam-fade')?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: SWITCH_FADE_S * 1000, easing: 'ease-out' });
}

const backBox = new THREE.Box3();
/** v61: the Safety car's own cameras (SC frame: +X left, +Y up, +Z forward; left-hand drive) */
const SC_CAMS = {
  cockpit: { pos: [0.38, 1.08, -0.3], fov: 72 },
  roof: { pos: [0, 1.75, -1.25], fov: 62 },
  bumper: { pos: [0, 0.45, 2.3], fov: 66 },
};

export function CameraRig() {
  const st = useRef({
    init: false, mode: '' as CameraMode | '',
    pos: new THREE.Vector3(), vel: new THREE.Vector3(), yaw: 0, tv: -1,
    head: new THREE.Vector3(), fov: 60, halo: false, haloRef: null as THREE.Material | null, hidHelmet: null as THREE.Object3D | null,
  });
  useFrame((state, rawDt) => {
    const s = getSession();
    if (!s) return;
    const dt = Math.min(rawDt, 1 / 30);
    const cam = state.camera as THREE.PerspectiveCamera;
    const gs = useGame.getState();
    const mode = gs.camera;
    const cs = gs.settings.cam;
    // the followed car: the player, or any car for a classroom spectator
    // v61 watching the Safety car: its own pose (chase / TV as for any car, in-car / roof / bumper views below)
    const scW = s.watchSc && s.watching && s.rc?.sc && (s.rc.sc.phase !== 'gone' || s.rc.sc.park) ? s.rc.sc : null;
    const scPose = scW ? s.rc!.scRenderPose(s.renderAlpha) : null;
    const r = scPose ? { x: scPose.x, y: scPose.y, z: scPose.z, yaw: scPose.yaw, steer: 0 } : s.focus.render;
    const c = scW ? scW.car : s.focus.car;
    const m = st.current;
    const speed = scW ? scW.v : Math.hypot(c.u, c.v);
    // v61: the onboard cameras on any car being watched (its own shown instance), not only the player's
    const parts = scW ? null : s.focus === s.player && !s.spectator ? playerRig.parts : s.watching ? carViews.get(s.focus.id) ?? null : null;
    // (from another car's cockpit its own driver's helmet would fill the view: hidden while there)
    const otherCockpit = !!parts && parts !== playerRig.parts && mode === 'cockpit';
    if (m.hidHelmet && (m.hidHelmet !== parts?.parts.helmet || !otherCockpit)) { m.hidHelmet.visible = true; m.hidHelmet = null; }
    if (otherCockpit && parts.parts.helmet && parts.parts.helmet.visible) { parts.parts.helmet.visible = false; m.hidHelmet = parts.parts.helmet; }
    if (scW && (mode === 'cockpit' || mode === 'tcam' || mode === 'nose')) {
      // the SC's own fixed cameras: the driver's eye (left-hand drive), on the roof behind the light bar, on the bumper
      const sy = Math.sin(r.yaw), cy = Math.cos(r.yaw);
      const pitch = -(scPose!.a ?? 0) * 0.002;
      const off = mode === 'cockpit' ? SC_CAMS.cockpit : mode === 'tcam' ? SC_CAMS.roof : SC_CAMS.bumper;
      const toW = (x: number, y: number, z: number, out: THREE.Vector3) => out.set(r.x + x * cy + z * sy, r.y + y, r.z - x * sy + z * cy);
      toW(off.pos[0], off.pos[1], off.pos[2], cam.position);
      toW(off.pos[0], off.pos[1] - 0.25 + pitch * 30, off.pos[2] + 30, look);
      cam.up.set(0, 1, 0);
      cam.lookAt(look);
      if (cam.fov !== off.fov || cam.near !== 0.05) { cam.fov = off.fov; cam.near = 0.05; cam.updateProjectionMatrix(); }
      cam.layers.enableAll();
      m.init = false;
      return;
    }
    // dev only: a fixed inspection camera relative to the followed car (automated close-up checks)
    if (import.meta.env.DEV || import.meta.env.VITE_TEST_HOOKS) {
      const fc = (window as unknown as { __freeCam?: { pos: number[]; target: number[]; fov?: number; world?: boolean; sc?: boolean } }).__freeCam;
      if (fc) {
        // v60 tests: { sc: true } puts the camera relative to the Safety car instead of the followed car
        const scp = fc.sc ? s.rc?.scRenderPose(s.renderAlpha) : null;
        const r = scp ?? s.focus.render;
        const sy = Math.sin(r.yaw), cy = Math.cos(r.yaw);
        const toW = (v: number[]) => fc.world ? new THREE.Vector3(v[0], v[1], v[2]) : new THREE.Vector3(r.x + v[0] * cy + v[2] * sy, r.y + v[1], r.z - v[0] * sy + v[2] * cy);
        cam.position.copy(toW(fc.pos));
        cam.lookAt(toW(fc.target));
        if (fc.fov && cam.fov !== fc.fov) { cam.fov = fc.fov; cam.updateProjectionMatrix(); }
        cam.layers.enableAll();
        return;
      }
    }
    // in the garage (free practice) and while the car is pushed in / rolls out: a fixed view from the garage's
    // front corner onto the car
    if (s.focus === s.player && s.garageView) {
      const sy = Math.sin(r.yaw), cy = Math.cos(r.yaw);
      cam.position.set(r.x + sy * 6.2 + cy * 4.4, r.y + 2.2, r.z + cy * 6.2 - sy * 4.4);
      look.set(r.x - sy * 0.6, r.y + 0.55, r.z - cy * 0.6);
      cam.up.set(0, 1, 0);
      cam.lookAt(look);
      if (cam.fov !== 56) { cam.fov = 56; cam.updateProjectionMatrix(); }
      cam.layers.enableAll();
      m.init = false;
      return;
    }
    // pit stop with "Pit kamerasi: Kinematik": a fixed view from the pit wall side onto the car in its box
    // ("Haydovchi ko'zidan", the default: the player's own camera stays on)
    if (s.focus === s.player && s.pitPhase === 'service' && useGame.getState().settings.pitCam === 'cinematic' && s.track.pit) {
      const sy = Math.sin(r.yaw), cy = Math.cos(r.yaw), side = -s.track.pit.side;
      cam.position.set(r.x + cy * side * 5.5 + sy * 3.2, r.y + 1.7, r.z - sy * side * 5.5 + cy * 3.2);
      look.set(r.x, r.y + 0.5, r.z);
      cam.up.set(0, 1, 0);
      cam.lookAt(look);
      if (cam.fov !== 58) { cam.fov = 58; cam.updateProjectionMatrix(); }
      cam.layers.enableAll();
      m.init = false;
      return;
    }
    if (!m.init || m.mode !== mode) {
      if (m.init) fade();
      m.init = true;
      m.tv = -1;
      m.yaw = r.yaw;
      m.vel.set(0, 0, 0);
      const ch = mode === 'chaseFar' ? CHASE.far : CHASE.near;
      // chase state is an offset from the car, so speed itself never makes the camera trail further back
      m.pos.set(-Math.sin(r.yaw) * (ch.back + CHASE.rearOffset), ch.up, -Math.cos(r.yaw) * (ch.back + CHASE.rearOffset));
      m.head.set(0, 0, 0);
    }
    m.mode = mode;
    // the player's own driver is on its own layer: every camera shows it except the cockpit eye (inside the helmet)
    const inCockpit = mode === 'cockpit' && !!parts;
    if (inCockpit) cam.layers.disable(PLAYER_DRIVER_LAYER); else cam.layers.enable(PLAYER_DRIVER_LAYER);
    if (parts && parts === playerRig.parts) {
      // from inside, the halo reads as bare dark carbon (outside views keep the livery colour)
      const hm = parts.materials.halo;
      if (m.halo !== inCockpit || m.haloRef !== hm) {
        m.halo = inCockpit;
        m.haloRef = hm;
        hm.color.set(m.halo ? COCKPIT.haloColor : s.build.livery.haloColor);
      }
    }
    const shakeAmt = cs.shake;
    let fov = m.fov, near = 0.1;

    if ((mode === 'tcam' || mode === 'cockpit' || mode === 'nose') && parts) {
      const body = parts.body;
      // the car views update after this rig, so pose the root from this frame's render pose first
      placeCarRoot(parts.root, r, c, s.track);
      body.updateWorldMatrix(true, false);
      const cfg = mode === 'tcam' ? TCAM : mode === 'nose' ? NOSE : null;
      if (mode === 'cockpit') {
        const H = COCKPIT.head;
        const g = 9.81;
        const want = new THREE.Vector3(0, 0, 0);
        if (cs.headMove) {
          want.x = THREE.MathUtils.clamp(-(c.ay / g) * H.lateralPerG, -H.lateralMax, H.lateralMax);
          want.z = THREE.MathUtils.clamp(Math.max(0, -c.ax / g) * H.brakePerG, 0, H.brakeMax);
        }
        m.head.lerp(want, 1 - Math.exp(-dt * H.smoothing));
        const vib = cs.headMove ? (H.vibSpeed * Math.min(1, speed / 83) + H.vibKerb * Math.min(1, Math.abs(c.bump) * 20)) * shakeAmt : 0;
        // eye from the model (helmet → visor) + seat sliders + head movement, metres → model units
        cockpitEye(parts, tmp);
        const k = 1 / CAR_SCALE;
        tmp.x += (m.head.x + (Math.random() - 0.5) * vib) * k;
        tmp.y += (cs.seatY + (Math.random() - 0.5) * vib) * k;
        tmp.z += (cs.seatZ + m.head.z) * k;
        fov = cs.fov.cockpit;
        near = COCKPIT.near;
      } else if (mode === 'tcam') {
        fov = cs.fov.tcam;
        tcamPos(parts, cam.aspect, fov, tmp);
        near = TCAM.near;
      } else {
        nosePos(parts, tmp);
        fov = cs.fov.nose;
        near = NOSE.near;
      }
      body.localToWorld(tmp);
      cam.position.copy(tmp);
      // chassis orientation, turned to look along +Z, then the camera's own pitch
      body.getWorldQuaternion(qa);
      qb.setFromAxisAngle(Y, Math.PI);
      qa.multiply(qb);
      const pitch = THREE.MathUtils.degToRad(mode === 'cockpit' ? COCKPIT.pitchDeg : cfg!.pitchDeg);
      qb.setFromAxisAngle(X, pitch);
      qa.multiply(qb);
      cam.quaternion.copy(qa);
      m.fov = fov;
    } else if (mode === 'chase' || mode === 'chaseFar' || ((mode === 'tcam' || mode === 'cockpit' || mode === 'nose') && !parts)) {
      const ch = mode === 'chaseFar' ? CHASE.far : CHASE.near;
      m.yaw += wrap(r.yaw - m.yaw) * (1 - Math.exp(-dt * CHASE.yawFollow));
      const fx = Math.sin(m.yaw), fz = Math.cos(m.yaw);
      const target = tmp.set(-fx * (ch.back + CHASE.rearOffset), ch.up, -fz * (ch.back + CHASE.rearOffset));
      // spring–damper on the offset (lags in yaw and height, not in distance)
      const k = CHASE.spring, cdamp = 2 * Math.sqrt(k) * CHASE.damping;
      const ax = k * (target.x - m.pos.x) - cdamp * m.vel.x;
      const ay = k * (target.y - m.pos.y) - cdamp * m.vel.y;
      const az = k * (target.z - m.pos.z) - cdamp * m.vel.z;
      m.vel.x += ax * dt; m.vel.y += ay * dt; m.vel.z += az * dt;
      m.pos.x += m.vel.x * dt; m.pos.y += m.vel.y * dt; m.pos.z += m.vel.z * dt;
      // never behind a barrier: march from the car to the camera, stop at the last clear point
      const t = s.track;
      let best = 1;
      const ox = r.x, oz = r.z;
      for (let k2 = 1; k2 <= 10; k2++) {
        const f = k2 / 10;
        projectOnTrack(t, ox + m.pos.x * f, oz + m.pos.z * f, c.trackIdx, proj);
        const lim = proj.d >= 0 ? t.wallL[proj.i] : t.wallR[proj.i];
        if (Math.abs(proj.d) > lim - CHASE.wallMargin) { best = Math.max(0.35, (k2 - 1) / 10); break; }
      }
      // (v61: pulled in close by a wall, the camera used to sit low inside the rear wing / under the car: the nearer it
      // has to come, the higher it goes — over the rear wing, looking down onto the car)
      const lift = (1 - best) * 1.8;
      cam.position.set(ox + m.pos.x * best, r.y + m.pos.y + lift, oz + m.pos.z * best);
      const shake = (c.bump * 0.6 + c.hit * 0.012) * shakeAmt;
      cam.position.x += (Math.random() - 0.5) * shake;
      cam.position.y += (Math.random() - 0.5) * shake;
      look.set(r.x + Math.sin(r.yaw) * ch.lookAhead, r.y + ch.lookUp, r.z + Math.cos(r.yaw) * ch.lookAhead);
      cam.up.set(0, 1, 0);
      cam.lookAt(look);
      const kmh = speed * 3.6;
      fov = cs.fov.chase + (CHASE.fovFast - CHASE.fov0) * Math.min(1, kmh / CHASE.fastKmh);
      m.fov += (fov - m.fov) * Math.min(1, dt * 4);
      fov = m.fov;
    } else {
      // TV: closest trackside camera, switch with hysteresis, zoom to keep the car framed
      const cams = s.track.tvCams;
      let best = 0, bestD = Infinity;
      for (let k = 0; k < cams.length; k++) {
        const d = (cams[k].x - r.x) ** 2 + (cams[k].z - r.z) ** 2;
        if (d < bestD) { bestD = d; best = k; }
      }
      if (m.tv < 0) m.tv = best;
      const cur = cams[m.tv];
      const curD = (cur.x - r.x) ** 2 + (cur.z - r.z) ** 2;
      if (best !== m.tv && bestD < curD * 0.6) { m.tv = best; fade(); }
      const p = cams[m.tv];
      cam.position.set(p.x, p.y, p.z);
      look.set(r.x, r.y + 0.6, r.z);
      cam.up.set(0, 1, 0);
      cam.lookAt(look);
      const dist = Math.sqrt((p.x - r.x) ** 2 + (p.z - r.z) ** 2 + p.y * p.y);
      fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(9 / dist)), 5, 50);
      m.fov = fov;
    }
    // "Orqaga qarash" (B held / the touch button / gamepad R3): the same camera turned round, released → the normal
    // view again in the same frame (the camera above keeps running, so nothing jumps or fades)
    //  - T-cam: from its place on the airbox, back over the rear wing;
    //  - cockpit / nose: from the driver's head (a little above the helmet), back over the engine cover;
    //  - chase / TV: in front of the car, looking back at it and at the cars behind
    if (s.focus === s.player && isLookingBack()) {
      const fx = Math.sin(r.yaw), fz = Math.cos(r.yaw);
      if (mode === 'tcam' && parts) {
        look.set(cam.position.x - fx * 30, cam.position.y - 1.4, cam.position.z - fz * 30);
        fov = 62;
      } else if ((mode === 'cockpit' || mode === 'nose') && parts) {
        cam.layers.enable(PLAYER_DRIVER_LAYER);
        const helmet = backBox.setFromObject(parts.parts.helmet ?? parts.body);
        // from the driver's head, raised just over the roll hoop / airbox so the view goes back over the engine cover
        cam.position.set((helmet.min.x + helmet.max.x) / 2 + fx * 0.1, helmet.max.y + 0.42, (helmet.min.z + helmet.max.z) / 2 + fz * 0.1);
        look.set(cam.position.x - fx * 30, cam.position.y - 2.1, cam.position.z - fz * 30);
        fov = 66; near = 0.05;
      } else {
        cam.position.set(r.x + fx * 6.2, r.y + 1.8, r.z + fz * 6.2);
        look.set(r.x - fx * 10, r.y + 0.5, r.z - fz * 10);
        fov = 60;
      }
      cam.up.set(0, 1, 0);
      cam.lookAt(look);
    }
    if (Math.abs(cam.fov - fov) > 0.01 || cam.near !== near) {
      cam.fov = fov;
      cam.near = near;
      cam.updateProjectionMatrix();
    }
  });
  return null;
}
