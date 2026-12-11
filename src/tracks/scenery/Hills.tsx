/**
 * Rolling forested hills around a countryside circuit (Shamolgoh, Chimgan, Greenwood) instead of the old cone
 * "mountains": one ring-shaped height field (a few thousand vertices, one draw call) whose height grows from the
 * flat ground near the circuit into soft hills further out, coloured as woodland (darker valleys, lighter crests,
 * autumn patches on Chimgan) — and simple low-poly trees on the near slopes, so the hills read as forest.
 */
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { BuiltTrack } from '../buildTrack';
import type { TrackEnvironment } from '../types';
import type { Quality } from '../../game/store';
import { getTerrain } from '../terrain';
import { buildChunks, rng, tintMaterial, type Item } from './helpers';
import { broadleaf, conifer } from './Themes';

/** Smooth value noise (hash on a grid, smoothstep blend), 0…1. */
function noise2(seed: number) {
  const h = (ix: number, iz: number) => {
    let n = (ix * 374761393 + iz * 668265263 + seed * 2147483647) | 0;
    n = (n ^ (n >>> 13)) * 1274126177;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const f = (x: number, z: number) => {
    const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
    const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
    const a = h(ix, iz), b = h(ix + 1, iz), c = h(ix, iz + 1), d = h(ix + 1, iz + 1);
    return (a + (b - a) * sx) * (1 - sz) + (c + (d - c) * sx) * sz;
  };
  // three octaves
  return (x: number, z: number) => f(x, z) * 0.57 + f(x * 2.1 + 17, z * 2.1 - 9) * 0.29 + f(x * 4.3 - 31, z * 4.3 + 5) * 0.14;
}

const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function RollingHills({ track, env, quality }: { track: BuiltTrack; env: TrackEnvironment; quality: Quality }) {
  const terrain = getTerrain(track);
  const theme = track.data.theme;
  const obj = useMemo(() => {
    const { minX, maxX, minZ, maxZ } = track.bounds;
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
    const Ri = Math.hypot(maxX - minX, maxZ - minZ) / 2 + 260, Ro = Ri + 3200;
    const base = terrain.outer.y;
    const peak = theme === 'mountain' ? 260 : theme === 'forest' ? 170 : 130;
    const n = noise2(theme.length * 13 + 7);
    const height = (x: number, z: number, r: number) => {
      const env0 = smooth(Ri, Ri + 700, r) * (0.55 + 0.45 * smooth(Ri + 400, Ro * 0.8, r));
      const v = n(x / 900, z / 900);
      return base - 2 + env0 * peak * (0.25 + 1.1 * v * v);
    };
    // the ring: radial rows denser near the circuit
    const RAD = 30, ANG = 180;
    const pos = new Float32Array((RAD + 1) * ANG * 3), col = new Float32Array((RAD + 1) * ANG * 3);
    const greens = theme === 'mountain'
      ? ['#4a7a3a', '#5a8a40', '#7d8a3c', '#9a7a3a', '#3f6a34']
      : ['#3f7034', '#4a7d3a', '#568a42', '#3a6630', '#62944a'];
    const pal = greens.map((c) => new THREE.Color(c));
    const cA = new THREE.Color(), lightTop = new THREE.Color(env.fogColor);
    for (let j = 0; j <= RAD; j++) {
      const r = Ri - 60 + (Ro - Ri + 60) * Math.pow(j / RAD, 1.6);
      for (let k = 0; k < ANG; k++) {
        const a = (k / ANG) * Math.PI * 2;
        const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
        const y = height(x, z, r);
        const o = (j * ANG + k) * 3;
        pos[o] = x; pos[o + 1] = y; pos[o + 2] = z;
        // woodland colour: patches by noise, lighter on the crests, a touch of haze far out
        const pv = n(x / 260 + 50, z / 260 - 20);
        cA.copy(pal[Math.min(pal.length - 1, Math.floor(pv * pal.length))]);
        cA.multiplyScalar(0.85 + 0.35 * smooth(base, base + peak, y));
        cA.lerp(lightTop, 0.25 * smooth(Ri + 800, Ro, r));
        col[o] = cA.r; col[o + 1] = cA.g; col[o + 2] = cA.b;
      }
    }
    const idx: number[] = [];
    for (let j = 0; j < RAD; j++) for (let k = 0; k < ANG; k++) {
      const a = j * ANG + k, b = j * ANG + ((k + 1) % ANG), c = (j + 1) * ANG + k, d = (j + 1) * ANG + ((k + 1) % ANG);
      // (counter-clockwise seen from above: the faces look up)
      idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const ring = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
    ring.name = 'hills';
    ring.receiveShadow = false;
    // forest on the near slopes: the circuit's own low-poly trees (the simple far version), instanced in chunks
    const r = rng(91);
    const count = { low: 500, medium: 1400, high: 2800 }[quality];
    const trees: Item[] = [];
    for (let k = 0; k < count; k++) {
      const a = r() * Math.PI * 2, rr = Ri + 120 + Math.pow(r(), 1.4) * 1300;
      const x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr;
      const c = new THREE.Color(env.treeColor).lerp(pal[k % pal.length], 0.4);
      if (theme === 'mountain' && r() < 0.3) c.lerp(new THREE.Color(['#c46a24', '#d9a521', '#a8321e'][k % 3]), 0.6);
      trees.push({ x, y: height(x, z, rr), z, yaw: r() * 6.28, s: 1.1 + r() * 0.8, color: c });
    }
    trees.sort((p, q) => Math.atan2(p.z - cz, p.x - cx) - Math.atan2(q.z - cz, q.x - cx));
    const geo = env.treeStyle === 'broadleaf' ? broadleaf(false) : conifer(false);
    const forest = buildChunks(geo, tintMaterial({ rough: 0.95 }), trees, 400, false);
    const group = new THREE.Group();
    group.add(ring, forest);
    return group;
  }, [track, env, quality, theme, terrain]);
  useEffect(() => () => {
    obj.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); if (m.name === 'hills') (m.material as THREE.Material).dispose(); } });
  }, [obj]);
  return <primitive object={obj} />;
}
