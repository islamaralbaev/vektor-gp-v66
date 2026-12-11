/**
 * Per-theme environments around the circuit: trees (with LOD), skylines of domes,
 * city blocks or skyscrapers, snowy mountains, dunes, harbour water with yachts
 * and bridges. Everything repeated is instanced in culled chunks.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { BuiltTrack } from '../buildTrack';
import type { TrackEnvironment, Landmark } from '../types';
import type { Quality } from '../../game/store';
import { getTerrain } from '../terrain';
import { windowsTex } from '../textures';
import { applyFade, fadeUniform, dropFade, buildChunks, distanceCull, lodCull, part, merge, M, TINT, rng, tintMaterial, type Item } from './helpers';
import { standBlocked } from './stands/plan';

const LOD_DIST: Record<Quality, number> = { low: 420, medium: 700, high: 5000 };

/* ---------------- tree geometries (vertex coloured, crown tinted per instance) ---------------- */

export function conifer(detail: boolean) {
  const parts = [part(new THREE.CylinderGeometry(0.25, 0.4, 3, 5), '#5b4632', M(0, 1.5, 0)), part(new THREE.ConeGeometry(2.8, 6, detail ? 8 : 5), TINT, M(0, 5.2, 0))];
  if (detail) parts.push(part(new THREE.ConeGeometry(2.0, 4.5, 8), TINT, M(0, 8, 0)));
  return merge(parts);
}
export function broadleaf(detail: boolean) {
  return merge([part(new THREE.CylinderGeometry(0.3, 0.45, 3.6, 5), '#6b5238', M(0, 1.8, 0)), part(new THREE.IcosahedronGeometry(3.4, detail ? 1 : 0), TINT, M(0, 5.6, 0, 0, 0, 0, 1, 0.85, 1))]);
}
export function palm(detail: boolean) {
  const parts = [part(new THREE.CylinderGeometry(0.22, 0.4, 9, 6), '#9c7a52', M(0, 4.5, 0, 0.08))];
  const n = detail ? 8 : 5;
  for (let k = 0; k < n; k++) parts.push(part(new THREE.ConeGeometry(0.6, 5, 4), TINT, M(Math.cos((k / n) * 6.28) * 2.2, 8.6, Math.sin((k / n) * 6.28) * 2.2, Math.sin((k / n) * 6.28) * 1.2, 0, -Math.cos((k / n) * 6.28) * 1.2, 1, 1, 0.25)));
  return merge(parts);
}

function treeKind(theme: string, env: TrackEnvironment) {
  if (theme === 'desert' || theme === 'harbour' || theme === 'night') return 'palm';
  return env.treeStyle === 'broadleaf' ? 'broadleaf' : 'conifer';
}

function treeColor(theme: string, env: TrackEnvironment, r: () => number) {
  const c = new THREE.Color(env.treeColor);
  if (theme === 'mountain') {
    // autumn mix
    const pal = ['#c46a24', '#d9a521', '#a8321e', '#2f5a2a', '#3d6b2e', '#e08b2a'];
    return new THREE.Color(pal[Math.floor(r() * pal.length)]);
  }
  return c.offsetHSL((r() - 0.5) * 0.04, 0, (r() - 0.5) * 0.14);
}

export function Trees({ track, env, quality }: { track: BuiltTrack; env: TrackEnvironment; quality: Quality }) {
  const terrain = getTerrain(track);
  const theme = track.data.theme;
  const obj = useMemo(() => {
    const r = rng(42);
    const kind = treeKind(theme, env);
    const items: Item[] = [];
    const dense = theme === 'forest' || theme === 'mountain';
    const base = { low: 300, medium: 800, high: 1600 }[quality] * env.treeDensity;
    const { minX, maxX, minZ, maxZ } = track.bounds;
    const blocked = (x: number, z: number, margin: number) => {
      for (let i = 0; i < track.n; i += 3) {
        const dx = x - track.px[i], dz = z - track.pz[i];
        let lim = Math.max(track.wallL[i], track.wallR[i]) + margin;
        if (track.pit?.mode[i]) lim = Math.max(lim, track.pit.outer[i] + 45);
        if (dx * dx + dz * dz < lim * lim) return true;
      }
      if (standBlocked(track, x, z, 4)) return true;
      for (const l of track.data.landmarks ?? []) if (l.kind !== 'water' && l.kind !== 'yachts' && Math.hypot(x - l.x, z - l.z) < 60) return true;
      for (const l of track.data.landmarks ?? []) if ((l.kind === 'water' || l.kind === 'yachts') && inRect(l, x, z)) return true;
      return false;
    };
    const add = (x: number, z: number) => {
      const sc = 0.7 + r() * 0.8;
      items.push({ x, y: terrain.heightAt(x, z), z, yaw: r() * 6.28, s: sc, color: treeColor(theme, env, r) });
    };
    // scattered trees
    let guard = 0;
    while (items.length < base && guard++ < base * 25) {
      const x = minX - 500 + r() * (maxX - minX + 1000), z = minZ - 500 + r() * (maxZ - minZ + 1000);
      if (!blocked(x, z, 22)) add(x, z);
    }
    // forests close to the track: tree walls lining the narrow sections
    if (dense) {
      const rows = quality === 'low' ? 1 : quality === 'medium' ? 2 : 3;
      for (let i = 0; i < track.n; i += 4) for (const sgn of [1, -1]) for (let row = 0; row < rows; row++) {
        if (r() < 0.25) continue;
        const wall = sgn > 0 ? track.wallL[i] : track.wallR[i];
        const d = (wall + 4 + row * 5 + r() * 3) * sgn;
        const x = track.px[i] + track.nx[i] * d, z = track.pz[i] + track.nz[i] * d;
        if (!blocked(x, z, 3.5 + row * 5)) add(x, z);
      }
    }
    // chunk spatially so frustum culling works: sort by grid cell
    items.sort((a, b) => Math.floor(a.x / 200) * 1000 + Math.floor(a.z / 200) - (Math.floor(b.x / 200) * 1000 + Math.floor(b.z / 200)));
    // v55: two clear tree shapes per circuit (the main kind + about a third of a second one) instead of one
    const second = kind === 'palm' ? 'broadleaf' : kind === 'broadleaf' ? 'conifer' : 'broadleaf';
    const share = kind === 'palm' ? 0.25 : 0.32;
    const sets: [string, Item[]][] = [[kind, []], [second, []]];
    const r2 = rng(77);
    for (const it of items) sets[r2() < share ? 1 : 0][1].push(it);
    const geo = (k: string, near: boolean) => (k === 'palm' ? palm(near) : k === 'broadleaf' ? broadleaf(near) : conifer(near));
    // (two materials: the near and the far model cross-fade in the shader, and the far one fades out at the cut-off)
    const fade = fadeUniform(quality === 'high' ? 260 : 140, LOD_DIST[quality]);
    const pairs = sets.filter(([, list]) => list.length).map(([k, list]) => {
      const hi = buildChunks(geo(k, true), tintMaterial({ rough: 0.95 }), list, 120, quality === 'high'), lo = buildChunks(geo(k, false), tintMaterial({ rough: 0.95 }), list, 120, false);
      applyFade(hi, 'hi', fade); applyFade(lo, 'lo', fade);
      return { hi, lo };
    });
    return { pairs, fade };
  }, [track, env, quality, theme, terrain]);
  useEffect(() => () => dropFade(obj.fade), [obj]);
  // LOD: detailed trees near the camera, simple ones further out, hidden far away on Low/Medium
  const frame = useRef(0);
  useFrame(({ camera }) => {
    if (frame.current++ % 15) return;
    for (const p of obj.pairs) lodCull(p.hi, p.lo, camera.position, quality === 'high' ? 260 : 140, LOD_DIST[quality]);
  });
  return (
    <group>
      {obj.pairs.map((p, k) => <group key={k}><primitive object={p.hi} /><primitive object={p.lo} /></group>)}
    </group>
  );
}

function inRect(l: Landmark, x: number, z: number) {
  const rot = l.rot ?? 0, w = (l.w as number) ?? 100, h = (l.h as number) ?? 100;
  const dx = x - l.x, dz = z - l.z;
  // local frame: +z along `rot`
  const lz = dx * Math.sin(rot) + dz * Math.cos(rot);
  const lx = dx * Math.cos(rot) - dz * Math.sin(rot);
  return Math.abs(lz) < w / 2 + 10 && Math.abs(lx) < h / 2 + 10;
}

/* ---------------- skylines & theme landmarks ---------------- */

export function ThemeScenery({ track, env, quality }: { track: BuiltTrack; env: TrackEnvironment; quality: Quality }) {
  const theme = track.data.theme;
  const lms = track.data.landmarks ?? [];
  return (
    <group>
      {(theme === 'harbour' || theme === 'city' || theme === 'night') && <CityBlocks track={track} env={env} quality={quality} />}
      {theme === 'night' && <Skyscrapers track={track} quality={quality} />}
      {theme === 'desert' && <Dunes track={track} quality={quality} />}
      {lms.filter((l) => l.kind === 'water').map((l, k) => <Water key={k} l={l} night={!!env.night} />)}
      {lms.filter((l) => l.kind === 'yachts').map((l, k) => <Yachts key={k} l={l} quality={quality} />)}
      {lms.filter((l) => l.kind === 'bridge').map((l, k) => <Bridge key={k} track={track} l={l} />)}
    </group>
  );
}

function CityBlocks({ track, env, quality }: { track: BuiltTrack; env: TrackEnvironment; quality: Quality }) {
  const terrain = getTerrain(track);
  const obj = useMemo(() => {
    const r = rng(9);
    const items: Item[] = [];
    const step = Math.round(30 / track.spacing);
    for (let i = 0; i < track.n; i += step) for (const sgn of [1, -1]) {
      if (r() < 0.2) continue;
      let wall = sgn > 0 ? track.wallL[i] : track.wallR[i];
      if (track.pit?.mode[i] && track.pit.side === sgn) wall = track.pit.outer[i] + 34;
      const depth = 12 + r() * 10, d = (wall + 6 + depth / 2 + r() * 6) * sgn;
      const x = track.px[i] + track.nx[i] * d, z = track.pz[i] + track.nz[i] * d;
      if (!clearOf(track, x, z, depth / 2 + 4, i)) continue;
      if (standBlocked(track, x, z, 16)) continue;
      const h = 9 + r() * (env.night ? 26 : 18);
      items.push({ x, y: terrain.heightAt(x, z) - 0.3, z, yaw: Math.atan2(track.tx[i], track.tz[i]), s: [depth, h, 18 + r() * 12] });
    }
    const pal = env.night ? ['#2b3140', '#1f2533', '#343b4c'] : ['#e9dfcf', '#d8c8b0', '#c9d3dc', '#efe9df', '#bfa588'];
    const mats = pal.map((c) => new THREE.MeshStandardMaterial({ map: windowsTex(c, env.night ? '#141824' : '#56677a', !!env.night), emissive: env.night ? '#ffffff' : '#000000', emissiveMap: env.night ? windowsTex(c, '#000000', true) : null, emissiveIntensity: env.night ? 0.9 : 0, roughness: 0.8 }));
    const g = new THREE.Group();
    const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    pal.forEach((_, k) => g.add(buildChunks(box, mats[k], items.filter((_, q) => q % pal.length === k), 40, quality === 'high')));
    return g;
  }, [track, env, quality, terrain]);
  useLodCull(obj, quality);
  return <primitive object={obj} />;
}

function Skyscrapers({ track, quality }: { track: BuiltTrack; quality: Quality }) {
  const obj = useMemo(() => {
    const r = rng(77);
    const { minX, maxX, minZ, maxZ } = track.bounds;
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
    const R = Math.max(maxX - minX, maxZ - minZ) / 2 + 160;
    const items: Item[] = [];
    const count = { low: 40, medium: 70, high: 110 }[quality];
    for (let k = 0; k < count; k++) {
      const a = r() * Math.PI * 2, d = R + r() * 500;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (!clearOf(track, x, z, 40, -1) || standBlocked(track, x, z, 40)) continue;
      items.push({ x, y: -1, z, yaw: r() * 3, s: [24 + r() * 26, 60 + r() * 160, 24 + r() * 26] });
    }
    const mat = new THREE.MeshStandardMaterial({ map: windowsTex('#1a2030', '#0b0f18', true), emissive: '#ffffff', emissiveMap: windowsTex('#000000', '#000000', true), emissiveIntensity: 1.1, roughness: 0.4, metalness: 0.5 });
    mat.map!.repeat.set(1, 3); mat.emissiveMap!.repeat.set(1, 3);
    const tops = new THREE.MeshBasicMaterial({ color: '#ff3b6b' });
    const g = new THREE.Group();
    g.add(buildChunks(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), mat, items, 40));
    g.add(buildChunks(new THREE.BoxGeometry(0.15, 0.012, 0.15).translate(0, 1.006, 0), tops, items, 40));
    return g;
  }, [track, quality]);
  return <primitive object={obj} />;
}

function clearOf(t: BuiltTrack, x: number, z: number, margin: number, self: number) {
  for (let j = 0; j < t.n; j += 3) {
    if (self >= 0) { let dj = Math.abs(j - self); dj = Math.min(dj, t.n - dj); if (dj < 20) continue; }
    const lim = Math.max(t.wallL[j], t.wallR[j]) + margin;
    const dx = x - t.px[j], dz = z - t.pz[j];
    if (dx * dx + dz * dz < lim * lim) return false;
  }
  for (const l of t.data.landmarks ?? []) if ((l.kind === 'water' || l.kind === 'yachts') && inRect(l, x, z)) return false;
  return true;
}

function Dunes({ track, quality }: { track: BuiltTrack; quality: Quality }) {
  const obj = useMemo(() => {
    const r = rng(31);
    const { minX, maxX, minZ, maxZ } = track.bounds;
    const items: Item[] = [];
    const count = { low: 60, medium: 120, high: 200 }[quality];
    let guard = 0;
    while (items.length < count && guard++ < count * 20) {
      const x = minX - 1200 + r() * (maxX - minX + 2400), z = minZ - 1200 + r() * (maxZ - minZ + 2400);
      if (!clearOf(track, x, z, 50, -1)) continue;
      items.push({ x, y: -2, z, yaw: r() * 6, s: [40 + r() * 90, 6 + r() * 18, 25 + r() * 50] });
    }
    const geo = new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    return buildChunks(geo, new THREE.MeshStandardMaterial({ color: '#dcb47a', roughness: 1, flatShading: true }), items, 40);
  }, [track, quality]);
  useLodCull(obj, quality);
  return <primitive object={obj} />;
}

function Water({ l, night }: { l: Landmark; night: boolean }) {
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: night ? '#0b1a33' : '#1f5d86', roughness: 0.12, metalness: 0.35, transparent: true, opacity: 0.95 }), [night]);
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => { if (ref.current) (ref.current.material as THREE.MeshStandardMaterial).roughness = 0.1 + Math.sin(clock.elapsedTime * 0.7) * 0.03; });
  return (
    <mesh ref={ref} position={[l.x, -0.2, l.z]} rotation-y={l.rot ?? 0} material={mat}>
      <boxGeometry args={[(l.h as number) ?? 200, 0.4, (l.w as number) ?? 600]} />
    </mesh>
  );
}

function yachtGeometry(big: boolean) {
  const L = big ? 22 : 12;
  return merge([
    part(new THREE.BoxGeometry(L * 0.28, 1.6, L), '#f4f4f2', M(0, 0.6, 0)),
    part(new THREE.ConeGeometry(L * 0.14, L * 0.3, 4), '#f4f4f2', M(0, 0.6, L * 0.62, Math.PI / 2, Math.PI / 4)),
    part(new THREE.BoxGeometry(L * 0.2, 1.4, L * 0.45), '#2a3442', M(0, 2, -L * 0.05)),
    part(new THREE.CylinderGeometry(0.12, 0.12, L * 0.9, 4), '#c9ccd2', M(0, L * 0.45 + 1, L * 0.05)),
    part(new THREE.BoxGeometry(0.1, L * 0.7, L * 0.35), TINT, M(0, L * 0.42 + 1, L * 0.2)),
  ]);
}

function Yachts({ l, quality }: { l: Landmark; quality: Quality }) {
  const obj = useMemo(() => {
    const r = rng(3);
    const count = Math.round(((l.count as number) ?? 24) * (quality === 'low' ? 0.5 : 1));
    const rot = l.rot ?? 0, w = (l.w as number) ?? 600, h = (l.h as number) ?? 200;
    const items: Item[] = [];
    for (let k = 0; k < count; k++) {
      const lz = (r() - 0.5) * w * 0.9, lx = (r() - 0.5) * h * 0.8;
      items.push({ x: l.x + lx * Math.cos(rot) + lz * Math.sin(rot), y: 0, z: l.z - lx * Math.sin(rot) + lz * Math.cos(rot), yaw: rot + (r() < 0.5 ? 0 : Math.PI) + (r() - 0.5) * 0.4, s: 0.7 + r() * 0.6, color: ['#ffffff', '#e0245e', '#1b3f9e', '#f5a623'][k % 4] });
    }
    const g = new THREE.Group();
    g.add(buildChunks(yachtGeometry(false), tintMaterial({ rough: 0.4 }), items.filter((_, k) => k % 3), 40));
    g.add(buildChunks(yachtGeometry(true), tintMaterial({ rough: 0.4 }), items.filter((_, k) => !(k % 3)), 40));
    return g;
  }, [l, quality]);
  return <primitive object={obj} />;
}

function Bridge({ track, l }: { track: BuiltTrack; l: Landmark }) {
  // span across the track at the landmark position
  let best = 0, bd = Infinity;
  for (let i = 0; i < track.n; i++) { const d = (track.px[i] - l.x) ** 2 + (track.pz[i] - l.z) ** 2; if (d < bd) { bd = d; best = i; } }
  const span = track.wallL[best] + track.wallR[best] + 24;
  const y = track.py[best];
  const yaw = Math.atan2(track.tx[best], track.tz[best]);
  const off = (track.wallL[best] - track.wallR[best]) / 2;
  return (
    <group position={[track.px[best] + track.nx[best] * off, y, track.pz[best] + track.nz[best] * off]} rotation-y={yaw}>
      <mesh position={[0, 8, 0]} castShadow receiveShadow><boxGeometry args={[span, 1.4, 12]} /><meshStandardMaterial color="#9aa3ad" roughness={0.7} /></mesh>
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh position={[s * (span / 2 - 4), 3.7, 0]} castShadow><boxGeometry args={[3, 7.4, 8]} /><meshStandardMaterial color="#c3c8ce" /></mesh>
          <mesh position={[0, 9.2, s * 5.8]}><boxGeometry args={[span, 1, 0.3]} /><meshStandardMaterial color="#3a4048" /></mesh>
        </group>
      ))}
      <mesh position={[0, 7.25, 0]} rotation-x={Math.PI / 2}><planeGeometry args={[span, 12]} /><meshStandardMaterial color="#2a2e34" side={THREE.DoubleSide} /></mesh>
    </group>
  );
}

function useLodCull(obj: THREE.Object3D, quality: Quality) {
  // Low / Medium: beyond the cut-off the scenery is not drawn — it fades out (dither), it never pops
  const fade = useMemo(() => { if (quality === 'high') return null; const f = fadeUniform(0, LOD_DIST[quality]); applyFade(obj, 'far', f); return f; }, [obj, quality]);
  useEffect(() => () => { if (fade) dropFade(fade); }, [fade]);
  const frame = useRef(0);
  useFrame(({ camera }) => {
    if (quality === 'high' || frame.current++ % 15) return;
    obj.traverse((c) => { if ((c as THREE.InstancedMesh).isInstancedMesh) distanceCull(c.parent!, camera.position, LOD_DIST[quality]); });
  });
}
