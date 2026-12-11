/**
 * Crash effects: debris (carbon and livery-coloured pieces that fly off and stay on the track), sparks (bright
 * streak points at the contact, also while scraping along a wall) and dust puffs on heavy hits.
 * One InstancedMesh for debris, one Points cloud for sparks, one for dust — fixed pools, no allocations per frame.
 */
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { smokeTex, sparkTex } from '../tracks/textures';
import type { Session } from './session';
import { projectOnTrack, type TrackProjection } from '../tracks/buildTrack';

const MAX_DEBRIS = 260, MAX_SPARKS = 400, MAX_DUST = 80;
const proj: TrackProjection = { i: 0, f: 0, s: 0, d: 0, y: 0 };

interface Piece { x: number; y: number; z: number; vx: number; vy: number; vz: number; rx: number; ry: number; spin: number; ground: number; life: number; s: number }

export function ImpactFX({ session }: { session: Session }) {
  const built = useMemo(() => {
    const debris = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.2 }), MAX_DEBRIS);
    debris.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // Allocate colours before pre-warm; the first crash must not change shader variants.
    debris.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_DEBRIS * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
    debris.count = 0; debris.frustumCulled = false;
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_SPARKS * 3), 3));
    sparkGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_SPARKS * 3), 3));
    const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ size: 0.14, map: sparkTex(), alphaTest: 0.01, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    sparks.frustumCulled = false;
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_DUST * 3), 3));
    const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ size: 1.2, map: smokeTex(), alphaTest: 0.02, color: '#b9ad97', transparent: true, opacity: 0.35, depthWrite: false }));
    dust.frustumCulled = false;
    sparkGeo.setDrawRange(0, 0); dustGeo.setDrawRange(0, 0);
    for (const g of [sparkGeo, dustGeo]) for (const a of Object.values(g.attributes)) (a as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    return { debris, sparks, dust };
  }, []);
  useEffect(() => () => {
    built.debris.dispose();
    for (const mesh of [built.debris, built.sparks, built.dust]) { mesh.geometry.dispose(); mesh.material.dispose(); }
  }, [built]);
  const st = useRef({
    pieces: [] as Piece[], next: 0,
    sp: Array.from({ length: MAX_SPARKS }, () => ({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, life: 0 })), spNext: 0,
    du: Array.from({ length: MAX_DUST }, () => ({ x: 0, y: -999, z: 0, vx: 0, vz: 0, life: 0 })), duNext: 0,
    lastHit: new Map<number, number>(),
  });
  const m4 = useMemo(() => new THREE.Matrix4(), []);
  const q = useMemo(() => new THREE.Quaternion(), []);
  const e = useMemo(() => new THREE.Euler(), []);
  const v3 = useMemo(() => new THREE.Vector3(), []);
  const sc = useMemo(() => new THREE.Vector3(), []);
  const col = useMemo(() => new THREE.Color(), []);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 20), S = st.current, t = session.track;
    // new impacts: sparks for every hit (also scrapes), debris and dust from the damage model
    for (const rc of session.cars) {
      const c = rc.car, im = c.impact;
      if (im && S.lastHit.get(rc.id) !== im.seq) {
        S.lastHit.set(rc.id, im.seq);
        const n = Math.min(60, 6 + Math.round(im.dv * 3));
        for (let k = 0; k < n; k++) {
          const p = S.sp[S.spNext++ % MAX_SPARKS];
          const a = Math.random() * Math.PI * 2, sp = 2 + Math.random() * (3 + im.speed * 0.25);
          p.x = im.x; p.y = c.y + 0.15 + Math.random() * 0.2; p.z = im.z;
          // along the car's travel, away from the struck surface
          p.vx = Math.sin(c.yaw) * im.speed * 0.6 + Math.cos(a) * sp - im.nx * 2; p.vz = Math.cos(c.yaw) * im.speed * 0.6 + Math.sin(a) * sp - im.nz * 2;
          p.vy = 1 + Math.random() * 3; p.life = 0.35 + Math.random() * 0.35;
        }
      }
      const d = rc.damage;
      while (d.debris.length) {
        const ev = d.debris.pop()!;
        projectOnTrack(t, ev.x, ev.z, c.trackIdx, proj);
        for (let k = 0; k < Math.min(ev.n, MAX_DEBRIS); k++) {
          const slot = S.next++ % MAX_DEBRIS;
          const a = Math.random() * Math.PI * 2, sp = 1.5 + Math.random() * (2 + ev.speed * 0.15);
          // (the pool's objects are reused: no garbage per piece — a crash must not end in a collector pause)
          const p = S.pieces[slot] ?? (S.pieces[slot] = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, spin: 0, ground: 0, life: 0, s: 0 });
          p.x = ev.x; p.y = c.y + 0.4; p.z = ev.z;
          p.vx = Math.sin(c.yaw) * ev.speed * 0.55 + Math.cos(a) * sp - ev.nx * 3; p.vy = 2 + Math.random() * 4; p.vz = Math.cos(c.yaw) * ev.speed * 0.55 + Math.sin(a) * sp - ev.nz * 3;
          p.rx = Math.random() * 6; p.ry = Math.random() * 6; p.spin = 4 + Math.random() * 10; p.ground = proj.y + 0.03; p.life = 90; p.s = 0.06 + Math.random() * 0.22;
          built.debris.setColorAt(slot, col.set(Math.random() < 0.55 ? '#16181d' : rc.color));
        }
        if (built.debris.instanceColor) built.debris.instanceColor.needsUpdate = true;
        if (ev.n >= 10) for (let k = 0; k < 6; k++) {
          const p = S.du[S.duNext++ % MAX_DUST];
          p.x = ev.x + (Math.random() - 0.5) * 2; p.y = c.y + 0.6 + Math.random(); p.z = ev.z + (Math.random() - 0.5) * 2;
          p.vx = (Math.random() - 0.5) * 3; p.vz = (Math.random() - 0.5) * 3; p.life = 1.6;
        }
      }
    }
    // debris: ballistic, then lying on the track (90 s)
    let n = 0;
    for (let k = 0; k < S.pieces.length; k++) {
      const p = S.pieces[k];
      if (!p) continue;
      p.life = Math.max(0, p.life - dt);
      if (p.life <= 0) {
        // Ring-buffer holes must be hidden even if later slots are still alive.
        m4.makeScale(0, 0, 0); built.debris.setMatrixAt(k, m4); continue;
      }
      if (p.y > p.ground) {
        p.vy -= 9.81 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rx += p.spin * dt; p.ry += p.spin * 0.7 * dt;
        if (p.y <= p.ground) { p.y = p.ground; p.vx *= 0.3; p.vz *= 0.3; p.spin = 0; }
      }
      e.set(p.rx, p.ry, 0); q.setFromEuler(e);
      m4.compose(v3.set(p.x, p.y, p.z), q, sc.set(p.s * 2.2, p.s * 0.3, p.s * 1.4));
      built.debris.setMatrixAt(k, m4);
      n = Math.max(n, k + 1);
    }
    built.debris.count = n;
    if (n > 0) built.debris.instanceMatrix.needsUpdate = true;
    // sparks
    const pos = built.sparks.geometry.attributes.position as THREE.BufferAttribute, cl = built.sparks.geometry.attributes.color as THREE.BufferAttribute;
    let sparkCount = 0;
    for (let k = 0; k < MAX_SPARKS; k++) {
      const p = S.sp[k];
      if (p.life > 0) {
        p.life -= dt; p.vy -= 9.81 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        const f = Math.max(0, p.life / 0.6);
        pos.setXYZ(sparkCount, p.x, p.y, p.z); cl.setXYZ(sparkCount++, 1, 0.55 + 0.4 * f, 0.15 * f);
      }
    }
    built.sparks.geometry.setDrawRange(0, sparkCount);
    if (sparkCount > 0) { pos.needsUpdate = true; cl.needsUpdate = true; }
    const dp = built.dust.geometry.attributes.position as THREE.BufferAttribute;
    let dustCount = 0;
    for (let k = 0; k < MAX_DUST; k++) {
      const p = S.du[k];
      if (p.life > 0) { p.life -= dt; p.x += p.vx * dt; p.z += p.vz * dt; p.y += 0.6 * dt; dp.setXYZ(dustCount++, p.x, p.y, p.z); }
    }
    built.dust.geometry.setDrawRange(0, dustCount);
    if (dustCount > 0) dp.needsUpdate = true;
  });

  return (
    <>
      <primitive object={built.debris} />
      <primitive object={built.sparks} />
      <primitive object={built.dust} />
    </>
  );
}
