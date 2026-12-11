/**
 * Atmosphere effects: night sky with stars, fireworks (Neon Bay finish),
 * wind-blown sand and heat haze (desert), low mist banks (forest).
 * All particle counts scale with graphics quality.
 */
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { BuiltTrack } from '../buildTrack';
import { fullThrottleRuns } from '../buildTrack';
import type { TrackEnvironment } from '../types';
import type { Quality } from '../../game/store';
import { smokeTex } from '../textures';
import { getSession } from '../../game/session';
import { rng } from './helpers';

export function NightSky({ quality }: { quality: Quality }) {
  const stars = useMemo(() => {
    const r = rng(8);
    const n = { low: 600, medium: 1200, high: 2200 }[quality];
    const pos = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) {
      const a = r() * Math.PI * 2, e = Math.asin(0.08 + r() * 0.92);
      pos.set([Math.cos(a) * Math.cos(e) * 4000, Math.sin(e) * 4000, Math.sin(a) * Math.cos(e) * 4000], k * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const p = new THREE.Points(g, new THREE.PointsMaterial({ color: '#dfe8ff', size: 2.2, sizeAttenuation: false, fog: false }));
    p.frustumCulled = false;
    return p;
  }, [quality]);
  const group = useRef<THREE.Group>(null);
  useFrame(({ camera }) => group.current?.position.copy(camera.position));
  return (
    <group ref={group}>
      <color attach="background" args={['#070a14']} />
      <primitive object={stars} />
      <mesh position={[1500, 1900, -2400]}><sphereGeometry args={[90, 24, 12]} /><meshBasicMaterial color="#f4f1e6" fog={false} /></mesh>
    </group>
  );
}

/** Fireworks over the start line whenever the session's `celebrate` counter changes. */
export function Fireworks({ track, quality }: { track: BuiltTrack; quality: Quality }) {
  const N = { low: 300, medium: 700, high: 1200 }[quality];
  const sys = useMemo(() => {
    const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 3, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, map: smokeTex(), fog: false }));
    pts.frustumCulled = false;
    const vel = new Float32Array(N * 3), life = new Float32Array(N);
    return { pts, vel, life, pos, col };
  }, [N]);
  const state = useRef({ last: -1, queue: [] as number[], t: 0 });
  const r = useMemo(() => rng(99), []);
  useFrame((_, dt) => {
    const s = getSession();
    const S = state.current;
    S.t += dt;
    if (s) {
      if (S.last < 0) S.last = s.celebrate;
      if (s.celebrate !== S.last) { S.last = s.celebrate; for (let k = 0; k < 8; k++) S.queue.push(S.t + k * 0.45 + r() * 0.3); }
    }
    // launch due bursts
    while (S.queue.length && S.queue[0] <= S.t) {
      S.queue.shift();
      const i = Math.floor((r() * 300) / track.spacing) % track.n;
      const side = r() < 0.5 ? 1 : -1;
      const cx = track.px[i] + track.nx[i] * (track.wallL[i] + 60) * side, cz = track.pz[i] + track.nz[i] * (track.wallR[i] + 60) * side;
      const cy = track.py[i] + 70 + r() * 50;
      const hue = r();
      const per = Math.floor(N / 6);
      let placed = 0;
      for (let k = 0; k < N && placed < per; k++) {
        if (sys.life[k] > 0) continue;
        const a = r() * Math.PI * 2, e = Math.acos(2 * r() - 1), sp = 18 + r() * 10;
        sys.pos.set([cx, cy, cz], k * 3);
        sys.vel.set([Math.sin(e) * Math.cos(a) * sp, Math.cos(e) * sp, Math.sin(e) * Math.sin(a) * sp], k * 3);
        const c = new THREE.Color().setHSL((hue + r() * 0.08) % 1, 1, 0.6);
        sys.col.set([c.r, c.g, c.b], k * 3);
        sys.life[k] = 1.6 + r() * 0.8;
        placed++;
      }
    }
    let any = false;
    for (let k = 0; k < N; k++) {
      if (sys.life[k] <= 0) { sys.pos[k * 3 + 1] = -9999; continue; }
      any = true;
      sys.life[k] -= dt;
      sys.vel[k * 3 + 1] -= 9.8 * dt * 0.5;
      sys.vel[k * 3] *= 0.985; sys.vel[k * 3 + 2] *= 0.985;
      sys.pos[k * 3] += sys.vel[k * 3] * dt; sys.pos[k * 3 + 1] += sys.vel[k * 3 + 1] * dt; sys.pos[k * 3 + 2] += sys.vel[k * 3 + 2] * dt;
      const fade = Math.min(1, sys.life[k]);
      sys.col[k * 3] *= 0.995 + 0.005 * fade; sys.col[k * 3 + 1] *= 0.995; sys.col[k * 3 + 2] *= 0.995;
    }
    sys.pts.visible = any;
    sys.pts.geometry.attributes.position.needsUpdate = true;
    sys.pts.geometry.attributes.color.needsUpdate = true;
  });
  return <primitive object={sys.pts} />;
}

/** Wind-blown sand around the camera. */
export function SandParticles({ quality }: { quality: Quality }) {
  const N = { low: 250, medium: 600, high: 1100 }[quality];
  const pts = useMemo(() => {
    const r = rng(4);
    const pos = new Float32Array(N * 3);
    for (let k = 0; k < N; k++) pos.set([(r() - 0.5) * 160, r() * 6, (r() - 0.5) * 160], k * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const p = new THREE.Points(g, new THREE.PointsMaterial({ color: '#e8cf9e', size: 0.22, transparent: true, opacity: 0.7, depthWrite: false }));
    p.frustumCulled = false;
    return p;
  }, [N]);
  useFrame(({ camera }, dt) => {
    const a = pts.geometry.attributes.position.array as Float32Array;
    for (let k = 0; k < N; k++) {
      a[k * 3] += 9 * dt; a[k * 3 + 2] += 3 * dt; a[k * 3 + 1] += Math.sin(a[k * 3] * 0.1 + k) * 0.6 * dt;
      // wrap inside a 160 m box around the camera
      const lx = a[k * 3] - camera.position.x, lz = a[k * 3 + 2] - camera.position.z;
      if (lx > 80) a[k * 3] -= 160; else if (lx < -80) a[k * 3] += 160;
      if (lz > 80) a[k * 3 + 2] -= 160; else if (lz < -80) a[k * 3 + 2] += 160;
      if (a[k * 3 + 1] < camera.position.y - 4 || a[k * 3 + 1] > camera.position.y + 6) a[k * 3 + 1] = camera.position.y - 2 + Math.random() * 6;
    }
    pts.geometry.attributes.position.needsUpdate = true;
  });
  return <primitive object={pts} />;
}

/** Heat haze: shimmering, faintly bright layers hovering over the longest straight. */
export function HeatHaze({ track }: { track: BuiltTrack }) {
  const { mesh, mat } = useMemo(() => {
    const run = fullThrottleRuns(track)[0];
    const quads: number[] = [];
    const uvs: number[] = [];
    if (run) {
      for (let s = run.start + 60; s < run.start + run.len - 40; s += 70) {
        const i = Math.floor((s % track.length) / track.spacing) % track.n;
        const w = track.hw[i] + 3;
        const P = (d: number, h: number) => [track.px[i] + track.nx[i] * d, track.py[i] + h, track.pz[i] + track.nz[i] * d];
        const a = P(-w, 0.05), b = P(w, 0.05), c = P(w, 1.6), d = P(-w, 1.6);
        quads.push(...a, ...b, ...c, ...a, ...c, ...d);
        uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(quads, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform float uTime; varying vec2 vUv;
        void main(){
          float w = sin(vUv.x * 40.0 + uTime * 3.0 + sin(vUv.y * 12.0 - uTime * 4.0) * 2.0);
          float a = (0.5 + 0.5 * w) * (1.0 - vUv.y) * smoothstep(0.0, 0.2, vUv.y) * 0.13;
          gl_FragColor = vec4(vec3(1.0, 0.97, 0.9), a);
        }`,
    });
    return { mesh: new THREE.Mesh(g, mat), mat };
  }, [track]);
  useFrame((_, dt) => { mat.uniforms.uTime.value += dt; });
  return <primitive object={mesh} />;
}

/** Low mist banks drifting beside the track (forest). */
export function Mist({ track, env, quality }: { track: BuiltTrack; env: TrackEnvironment; quality: Quality }) {
  const pts = useMemo(() => {
    const r = rng(21);
    const n = Math.round({ low: 60, medium: 140, high: 260 }[quality] * (env.mist ?? 0.5));
    const pos = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) {
      const i = Math.floor(r() * track.n);
      const sgn = r() < 0.5 ? 1 : -1;
      const d = ((sgn > 0 ? track.wallL[i] : track.wallR[i]) + 9 + r() * 34) * sgn;
      pos.set([track.px[i] + track.nx[i] * d, track.py[i] + 1 + r() * 3, track.pz[i] + track.nz[i] * d], k * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const p = new THREE.Points(g, new THREE.PointsMaterial({ map: smokeTex(), size: 16, color: '#e6ece6', transparent: true, opacity: 0.28, depthWrite: false }));
    p.frustumCulled = false;
    return p;
  }, [track, env, quality]);
  useFrame(({ clock }) => { pts.position.x = Math.sin(clock.elapsedTime * 0.05) * 6; });
  return <primitive object={pts} />;
}
