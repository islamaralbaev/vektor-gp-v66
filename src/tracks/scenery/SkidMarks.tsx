/**
 * Skid marks: a few hundred pre-laid streaks in the braking zones (a circuit
 * that has been raced on), plus new marks laid by every car near the camera, per tyre, whenever that tyre's slip
 * angle is far beyond its peak or it locks / spins (slip ratio). Big slides also smoke. Ring buffer, one draw call each.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { BuiltTrack } from '../buildTrack';
import { bankOffset } from '../buildTrack';
import { getSession } from '../../game/session';
import { rng } from './helpers';
import { smokeTex } from '../textures';
import { peakSlip, peakSlipRear } from '../../physics/model';

/** Wheel positions of the visible car (body frame, m): front / rear axle from the centre, half tracks. */
const A = 1.836, B = 1.564;

const MAX = 2600;

export function SkidMarks({ track }: { track: BuiltTrack }) {
  const mesh = useMemo(() => {
    const geo = new THREE.PlaneGeometry(0.32, 1).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color: '#0b0b0c', transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const m = new THREE.InstancedMesh(geo, mat, MAX);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.count = 0;
    m.frustumCulled = false;
    m.renderOrder = 1;
    return m;
  }, []);
  const state = useRef({ next: 0, used: 0, lastX: 0, lastZ: 0 });
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3(), e: new THREE.Euler() }), []);
  const put = (x: number, y: number, z: number, yaw: number, len: number) => {
    const S = state.current;
    tmp.e.set(0, yaw, 0); tmp.q.setFromEuler(tmp.e);
    tmp.p.set(x, y, z); tmp.s.set(1, 1, len);
    tmp.m.compose(tmp.p, tmp.q, tmp.s);
    mesh.setMatrixAt(S.next, tmp.m);
    S.next = (S.next + 1) % MAX;
    S.used = Math.min(MAX, S.used + 1);
    mesh.count = S.used;
    mesh.instanceMatrix.needsUpdate = true;
  };
  // pre-seed marks along the racing line in braking zones
  useMemo(() => {
    const r = rng(7);
    for (const b of track.brakeZones) {
      const len = (b.end - b.start + track.length) % track.length;
      const streaks = 4 + Math.floor(r() * 5);
      for (let k = 0; k < streaks; k++) {
        const s0 = b.start + r() * len * 0.8, l = 6 + r() * 30;
        for (const w of [-0.8, 0.8]) for (let s = s0; s < s0 + l; s += 1) {
          const i = Math.floor((s % track.length) / track.spacing) % track.n;
          const d = track.racing.offset[i] + w + (r() - 0.5) * 0.3;
          put(track.px[i] + track.nx[i] * d, track.py[i] + 0.034 + bankOffset(track, i, d), track.pz[i] + track.nz[i] * d, Math.atan2(track.tx[i], track.tz[i]), 1.05);
        }
      }
    }
  }, [track]);
  // per car and wheel: where the last mark ended
  const last = useMemo(() => new Map<number, { x: number[]; z: number[] }>(), []);
  const smoke = useMemo(() => new TyreSmoke(), []);
  useEffect(() => () => {
    mesh.dispose(); mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose();
    smoke.points.geometry.dispose(); (smoke.points.material as THREE.Material).dispose();
  }, [mesh, smoke]);
  useFrame(({ camera }, dt) => {
    const s = getSession();
    smoke.update(Math.min(dt, 0.1));
    if (!s) return;
    const pk = peakSlip(s.spec), pkR = peakSlipRear(s.spec);
    for (const rc of s.cars) {
      if (rc.kind === 'remote' || rc.gone) continue;
      const c = rc.car;
      if ((c.x - camera.position.x) ** 2 + (c.z - camera.position.z) ** 2 > 160 * 160) { last.delete(rc.id); continue; }
      let L = last.get(rc.id);
      if (!L) { L = { x: [NaN, NaN, NaN, NaN], z: [NaN, NaN, NaN, NaN] }; last.set(rc.id, L); }
      const fast = Math.abs(c.u) > 4;
      const sy = Math.sin(c.yaw), cy = Math.cos(c.yaw);
      for (let w = 0; w < 4; w++) {
        const lx = w < 2 ? A : -B, ly = (w % 2 === 0 ? 1 : -1) * (w < 2 ? 0.82 : 0.8);
        const x = c.x + sy * lx + cy * ly, z = c.z + cy * lx - sy * ly;
        // each tyre by itself: its slip angle far past the peak, or locked / spinning (slip ratio)
        const a = Math.abs(c.wheelSlip[w]) / (w < 2 ? pk : pkR), ratio = Math.abs(c.wheelRatio[w]);
        const marking = fast && (a > 1.25 || ratio > 0.4);
        const moved = Math.hypot(x - L.x[w], z - L.z[w]);
        if (!marking || !Number.isFinite(moved) || moved > 8) { L.x[w] = x; L.z[w] = z; continue; }
        if (moved < 0.8) continue;
        const yaw = Math.atan2(x - L.x[w], z - L.z[w]);
        put((x + L.x[w]) / 2, c.y + 0.035, (z + L.z[w]) / 2, yaw, moved + 0.1);
        L.x[w] = x; L.z[w] = z;
        // smoke when well beyond the peak (big slides, lock-ups, wheelspin)
        if (a > 1.8 || ratio > 0.5) smoke.emit(x, c.y + 0.25, z, Math.min(1, Math.max(a - 1.8, ratio - 0.5) + 0.4));
      }
    }
  });
  return <group><primitive object={mesh} /><primitive object={smoke.points} /></group>;
}

/** Tyre smoke: a ring buffer of soft sprites that rise, grow and fade (one draw call). */
class TyreSmoke {
  static N = 420;
  pos = new Float32Array(TyreSmoke.N * 3);
  age = new Float32Array(TyreSmoke.N).fill(1);
  size = new Float32Array(TyreSmoke.N);
  vel = new Float32Array(TyreSmoke.N * 3);
  next = 0;
  points: THREE.Points;
  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aAge', new THREE.BufferAttribute(this.age, 1));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: smokeTex() } },
      vertexShader: `attribute float aAge; attribute float aSize; varying float vA;
        void main() { vA = aAge; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = aAge >= 1.0 || mv.z > -0.5 ? 0.0 : min(96.0, aSize * (1.0 + 2.5 * aAge) * 420.0 / max(1.0, -mv.z)); }`,
      fragmentShader: `uniform sampler2D map; varying float vA;
        void main() { vec4 t = texture2D(map, gl_PointCoord); float a = t.a * (1.0 - vA) * 0.55; if (a < 0.01) discard;
          gl_FragColor = vec4(vec3(0.86, 0.87, 0.88), a); }`,
      transparent: true, depthWrite: false,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
  }
  emit(x: number, y: number, z: number, amount: number) {
    const i = this.next;
    this.next = (this.next + 1) % TyreSmoke.N;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = (Math.random() - 0.5) * 0.8; this.vel[i * 3 + 1] = 0.6 + Math.random() * 0.6; this.vel[i * 3 + 2] = (Math.random() - 0.5) * 0.8;
    this.age[i] = 0;
    this.size[i] = 0.5 + amount * 0.7;
  }
  update(dt: number) {
    let any = false;
    for (let i = 0; i < TyreSmoke.N; i++) {
      if (this.age[i] >= 1) continue;
      any = true;
      this.age[i] = Math.min(1, this.age[i] + dt / 1.6);
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
    }
    if (!any) return;
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true; g.attributes.aAge.needsUpdate = true; g.attributes.aSize.needsUpdate = true;
  }
}
