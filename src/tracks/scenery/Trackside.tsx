/**
 * Generic trackside furniture for every circuit: grandstands with instanced
 * crowds, billboards with invented sponsors, distance boards before braking
 * zones, marshal posts with flag-waving marshals, lamps, floodlight towers,
 * the start gantry, Wing Boost signs and the pit building with team garages.
 */
import { AfterStart } from './AfterStart';
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { BuiltTrack } from '../buildTrack';
import { bankOffset } from '../buildTrack';
import type { TrackEnvironment } from '../types';
import { useGame, type Quality } from '../../game/store';
import { garageTex, textTex } from '../textures';
import { getTerrain } from '../terrain';
import { buildChunks, tintMaterial, distanceCull, type Item } from './helpers';
import { personGeometry, lampGeometry, lampHeadGeometry } from './props';
import { TEAMS } from '../../data/teams';
import { Grandstands, RoadLightPools } from './stands/Grandstands';
import { standBlocked } from './stands/plan';
import { NightLights } from './NightLights';

export const SPONSORS = ['VEKTOR', 'TEZKOR OIL', 'ZIYO TELECOM', 'BARAKA MOTORS', 'OQ OLTIN', 'NOVA TECH', 'QUYOSH ENERGIYA', 'KARVON', 'LUMEN', 'SAMO CHOY'];

export interface Placed { i: number; x: number; y: number; z: number; yaw: number; sgn: 1 | -1 }

/** World position `extra` metres beyond the barrier at lap distance s (moves clear of the pit building). */
export function placeAtS(t: BuiltTrack, s: number, sgn: 1 | -1, extra: number): Placed {
  const i = Math.floor((((s % t.length) + t.length) % t.length) / t.spacing) % t.n;
  let wall = sgn > 0 ? t.wallL[i] : t.wallR[i];
  if (t.pit && t.pit.mode[i] && t.pit.side === sgn) wall = Math.max(wall, t.pit.outer[i] + 32);
  const d = (wall + extra) * sgn;
  const yaw = Math.atan2(t.tx[i], t.tz[i]);
  const x = t.px[i] + t.nx[i] * d, z = t.pz[i] + t.nz[i] * d;
  return { i, x, y: Math.min(t.py[i] + bankOffset(t, i, d), getTerrain(t).heightAt(x, z) + 0.15), z, yaw, sgn };
}
export const placeAt = (t: BuiltTrack, frac: number, side: 'left' | 'right', extra: number) => placeAtS(t, frac * t.length, side === 'left' ? 1 : -1, extra);

export function Trackside({ track, env, quality }: { track: BuiltTrack; env: TrackEnvironment; quality: Quality }) {
  const objects = track.data.objects;
  const boards = useMemo(() => (objects
    ? objects.filter((o) => o.kind === 'billboard').map((o) => ({ p: placeAt(track, o.at, o.side ?? 'left', 3), label: o.label ?? 'VEKTOR' }))
    : Array.from({ length: Math.floor(track.length / 520) }, (_, k) => ({ p: placeAtS(track, 260 + k * 520, k % 2 ? 1 : -1, 3), label: SPONSORS[k % SPONSORS.length] })))
    // a hoarding never stands in front of a grandstand's first rows
    .filter((b) => !standBlocked(track, b.p.x, b.p.z, 8)), [track, objects]);
  const towers = useMemo(() => (objects ?? []).filter((o) => o.kind === 'tower').map((o) => placeAt(track, o.at, o.side, 7)).filter((p) => !standBlocked(track, p.x, p.z, 3)), [track, objects]);
  const theme = track.data.theme;
  const night = !!env.night;
  // street lamps: city circuits always (switched off by day); every circuit at night, lit, with light on the road
  const lamps = night || theme === 'harbour' || theme === 'night' || theme === 'city';
  const lampPools = useMemo(() => (night ? lampSpots(track, true).map((l) => l.pool) : []), [track, night]);
  return (
    <group>
      <Grandstands track={track} env={env} quality={quality} part="near" />
      <AfterStart><Grandstands track={track} env={env} quality={quality} part="far" /></AfterStart>
      {boards.map((b, k) => <Billboard key={'b' + k} p={b.p} label={b.label} night={night} />)}
      {towers.map((p, k) => <Tower key={'t' + k} p={p} />)}
      <DistanceBoards track={track} />
      <Marshals track={track} quality={quality} />
      {lamps && (night ? <Lamps track={track} lightsOn night /> : <AfterStart delay={1.2}><Lamps track={track} lightsOn={!!env.lightsOn} night={false} /></AfterStart>)}
      {night && <RoadLightPools track={track} pools={lampPools} />}
      {night && <NightLights track={track} quality={quality} />}
      {theme === 'night' && <Floodlights track={track} />}
      <Gantry track={track} />
      <WingSigns track={track} />
      <PitBuilding track={track} desert={theme === 'desert'} />
    </group>
  );
}

function Billboard({ p, label, night }: { p: Placed; label: string; night: boolean }) {
  return (
    <group position={[p.x, p.y, p.z]} rotation-y={p.yaw}>
      <mesh position={[0, 3.2, 0]} rotation-y={p.sgn > 0 ? -Math.PI / 2 : Math.PI / 2}>
        <planeGeometry args={[12, 3]} />
        <meshBasicMaterial map={textTex(label)} side={THREE.DoubleSide} toneMapped={!night} />
      </mesh>
      {[-5, 5].map((z) => (
        <mesh key={z} position={[0, 0.9, z]}>
          <boxGeometry args={[0.2, 1.8, 0.2]} />
          <meshStandardMaterial color="#444" />
        </mesh>
      ))}
    </group>
  );
}

function Tower({ p }: { p: Placed }) {
  return (
    <group position={[p.x, p.y, p.z]} rotation-y={p.yaw}>
      <group scale-x={p.sgn}>
        <mesh position={[6, 9, 0]} castShadow><boxGeometry args={[6, 18, 6]} /><meshStandardMaterial color="#d7dbe2" /></mesh>
        <mesh position={[6, 19, 0]}><boxGeometry args={[9, 3.5, 9]} /><meshStandardMaterial color="#1b2230" metalness={0.4} roughness={0.2} /></mesh>
      </group>
    </group>
  );
}

/* ---------------- distance boards (100 / 50 m) ---------------- */

function DistanceBoards({ track }: { track: BuiltTrack }) {
  const groups = useMemo(() => {
    const byLabel = new Map<string, Item[]>();
    for (const b of track.boards) {
      const i = Math.floor(b.s / track.spacing) % track.n;
      const wall = b.side > 0 ? track.wallL[i] : track.wallR[i];
      const d = Math.min(track.hw[i] + track.kerbWidth + 2.5, wall - 0.45) * b.side;
      const x = track.px[i] + track.nx[i] * d, z = track.pz[i] + track.nz[i] * d;
      // board faces oncoming cars
      const yaw = Math.atan2(track.tx[i], track.tz[i]) + Math.PI;
      const list = byLabel.get(b.label) ?? [];
      list.push({ x, y: track.py[i] + bankOffset(track, i, d), z, yaw });
      byLabel.set(b.label, list);
    }
    const out = new THREE.Group();
    const post = new THREE.BoxGeometry(0.12, 1.2, 0.12).translate(0, 0.6, 0);
    const postMat = new THREE.MeshStandardMaterial({ color: '#30343a' });
    byLabel.forEach((items, label) => {
      const panel = new THREE.PlaneGeometry(1.5, 1.1).translate(0, 1.75, 0);
      out.add(buildChunks(panel, new THREE.MeshBasicMaterial({ map: textTex(label, '#f4f4f4', '#111111', '#1b3f9e'), side: THREE.DoubleSide }), items, 64));
      out.add(buildChunks(post, postMat, items, 64));
    });
    return out;
  }, [track]);
  return <primitive object={groups} />;
}

/* ---------------- marshal posts with waving flags ---------------- */

function Marshals({ track, quality }: { track: BuiltTrack; quality: Quality }) {
  const data = useMemo(() => {
    const posts: Item[] = [], marshals: Item[] = [];
    const flagPoles: { x: number; y: number; z: number; yaw: number }[] = [];
    for (const m of track.marshals) {
      const p = placeAtS(track, m.s, m.side, 1.6);
      if (standBlocked(track, p.x, p.z, 2.5)) continue;
      const yaw = p.yaw + (m.side > 0 ? -Math.PI / 2 : Math.PI / 2);
      posts.push({ x: p.x, y: p.y, z: p.z, yaw: p.yaw });
      const ox = Math.sin(p.yaw) * 2.2, oz = Math.cos(p.yaw) * 2.2;
      marshals.push({ x: p.x + ox, y: p.y, z: p.z + oz, yaw, color: '#ff7a00' });
      flagPoles.push({ x: p.x + ox, y: p.y + 1.55, z: p.z + oz, yaw });
    }
    const hut = new THREE.Group();
    const box = new THREE.BoxGeometry(2, 2.3, 2).translate(0, 1.15, 0);
    const roof = new THREE.BoxGeometry(2.4, 0.2, 2.4).translate(0, 2.4, 0);
    hut.add(buildChunks(box, new THREE.MeshStandardMaterial({ color: '#e9e9e4' }), posts, 64));
    hut.add(buildChunks(roof, new THREE.MeshStandardMaterial({ color: '#ff7a00' }), posts, 64));
    hut.add(buildChunks(personGeometry(false, 1), tintMaterial(), marshals, 64));
    const flag = new THREE.PlaneGeometry(0.9, 0.6).translate(0.45, 0.3, 0);
    const flags = new THREE.InstancedMesh(flag, new THREE.MeshBasicMaterial({ color: '#ffd23f', side: THREE.DoubleSide }), flagPoles.length);
    flags.frustumCulled = false;
    return { hut, flags, flagPoles };
  }, [track]);
  const m = useMemo(() => new THREE.Matrix4(), []);
  const q = useMemo(() => new THREE.Quaternion(), []);
  const e = useMemo(() => new THREE.Euler(0, 0, 0, 'YXZ'), []);
  const frame = useRef(0);
  useFrame(({ clock }) => {
    if (quality === 'low' && frame.current++ % 3) return;
    const t = clock.elapsedTime;
    data.flagPoles.forEach((f, k) => {
      e.set(0, f.yaw + Math.sin(t * 5 + k) * 0.7, Math.sin(t * 7 + k * 1.3) * 0.5);
      q.setFromEuler(e);
      m.compose(new THREE.Vector3(f.x, f.y + 0.4, f.z), q, new THREE.Vector3(1, 1, 1));
      data.flags.setMatrixAt(k, m);
    });
    data.flags.instanceMatrix.needsUpdate = true;
  });
  return (
    <group>
      <primitive object={data.hut} />
      <primitive object={data.flags} />
    </group>
  );
}

/* ---------------- lamps and floodlights ---------------- */

/** Lamp posts just beyond the barriers (alternating sides); at night denser, and each with its pool of light. */
export function lampSpots(track: BuiltTrack, night: boolean) {
  const out: { item: Item; pool: { x: number; z: number } }[] = [];
  const every = night ? 34 : 45;
  for (let s = 0, k = 0; s < track.length; s += every, k++) {
    const sgn = (k % 2 ? 1 : -1) as 1 | -1;
    const p = placeAtS(track, s, sgn, 0.9);
    if (standBlocked(track, p.x, p.z, 1)) continue;
    const i = p.i, d = track.hw[i] * 0.45 * sgn;
    out.push({ item: { x: p.x, y: p.y, z: p.z, yaw: p.yaw + (sgn > 0 ? -Math.PI / 2 : Math.PI / 2) }, pool: { x: track.px[i] + track.nx[i] * d, z: track.pz[i] + track.nz[i] * d } });
  }
  return out;
}

/** Night races on circuits drawn from a 3D model: lit lamp posts beyond the measured barriers and their light pools. */
export function NightLamps({ track }: { track: BuiltTrack }) {
  const pools = useMemo(() => lampSpots(track, true).map((l) => l.pool), [track]);
  return (
    <group>
      <Lamps track={track} lightsOn night />
      <RoadLightPools track={track} pools={pools} />
      <NightLights track={track} quality={useGame.getState().settings.quality} />
    </group>
  );
}

function Lamps({ track, lightsOn, night }: { track: BuiltTrack; lightsOn: boolean; night: boolean }) {
  const obj = useMemo(() => {
    const items = lampSpots(track, night).map((l) => l.item);
    const g = new THREE.Group();
    g.add(buildChunks(lampGeometry(), tintMaterial(), items, 64));
    g.add(buildChunks(lampHeadGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, color: lightsOn ? '#fff4dc' : '#8d8d84', toneMapped: !lightsOn }), items, 64));
    return g;
  }, [track, lightsOn, night]);
  return <primitive object={obj} />;
}

function Floodlights({ track }: { track: BuiltTrack }) {
  const obj = useMemo(() => {
    const items: Item[] = [];
    for (let s = 30, k = 0; s < track.length; s += 130, k++) {
      const sgn = (k % 2 ? 1 : -1) as 1 | -1;
      const p = placeAtS(track, s, sgn, 3);
      items.push({ x: p.x, y: p.y, z: p.z, yaw: p.yaw + (sgn > 0 ? -Math.PI / 2 : Math.PI / 2) });
    }
    const g = new THREE.Group();
    const pole = new THREE.CylinderGeometry(0.25, 0.45, 22, 6).translate(0, 11, 0);
    const bank = new THREE.BoxGeometry(4, 1.6, 0.6).translate(0, 22, 1.2);
    g.add(buildChunks(pole, new THREE.MeshStandardMaterial({ color: '#4a4f58' }), items, 64));
    g.add(buildChunks(bank, new THREE.MeshBasicMaterial({ color: '#f4f8ff' }), items, 64));
    return g;
  }, [track]);
  return <primitive object={obj} />;
}

/* ---------------- start gantry & Wing Boost signs ---------------- */

function Gantry({ track }: { track: BuiltTrack }) {
  const i = 4;
  const yaw = Math.atan2(track.tx[i], track.tz[i]);
  const w = track.hw[i] + track.kerbWidth + 2;
  return (
    <group position={[track.px[i], track.py[i], track.pz[i]]} rotation-y={yaw}>
      {[-w, w].map((x) => (
        <mesh key={x} position={[x, 3.6, 0]} castShadow><boxGeometry args={[0.5, 7.2, 0.5]} /><meshStandardMaterial color="#2b303a" /></mesh>
      ))}
      <mesh position={[0, 7, 0]}><boxGeometry args={[w * 2 + 0.5, 1.2, 0.8]} /><meshStandardMaterial color="#1a1d24" /></mesh>
      {Array.from({ length: 5 }, (_, k) => (
        <mesh key={k} position={[(k - 2) * 1.1, 6.2, -0.45]}><boxGeometry args={[0.8, 0.8, 0.2]} /><meshStandardMaterial color="#300" emissive="#200000" /></mesh>
      ))}
      <mesh position={[0, 7.9, 0]} rotation-y={Math.PI}>
        <planeGeometry args={[12, 1.2]} />
        <meshBasicMaterial map={textTex('VEKTOR GP')} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

/** "AERO" boards at each active aero zone's start line and "AERO END" at its end line (right-hand side). */
export function WingSigns({ track, flatY }: { track: BuiltTrack; flatY?: boolean }) {
  const signs = useMemo(() => track.wingZones.flatMap(([a, b]) => [[a, 'AERO', '#0b3b1d', '#22e06b'], [b, 'AERO END', '#3b0b0b', '#ff5a4a']] as const).map(([s, text, bg, edge]) => {
    let p: Placed;
    if (flatY) {
      // circuits from a 3D model: next to the measured wall, on the road's height
      const i = Math.floor((((s % track.length) + track.length) % track.length) / track.spacing) % track.n;
      const d = -(track.wallR[i] + 1.2);
      p = { i, x: track.px[i] + track.nx[i] * d, y: track.py[i], z: track.pz[i] + track.nz[i] * d, yaw: Math.atan2(track.tx[i], track.tz[i]), sgn: -1 };
    } else p = placeAtS(track, s, -1, 2);
    return { p, text, map: textTex(text, bg, '#ffffff', edge) };
  }), [track, flatY]);
  return (
    <group>
      {signs.map(({ p, map }, k) => (
        <group key={k} position={[p.x, p.y, p.z]} rotation-y={p.yaw}>
          <mesh position={[0, 2.4, 0]} rotation-y={Math.PI}>
            <planeGeometry args={[6, 1.5]} />
            <meshBasicMaterial map={map} side={THREE.DoubleSide} />
          </mesh>
          <mesh position={[0, 0.8, 0]}><boxGeometry args={[0.15, 1.6, 0.15]} /><meshStandardMaterial color="#444" /></mesh>
        </group>
      ))}
    </group>
  );
}

/* ---------------- pit building: garages in team liveries ---------------- */

export function PitBuilding({ track, desert }: { track: BuiltTrack; desert?: boolean }) {
  const pit = track.pit;
  const parts = useMemo(() => {
    if (!pit) return null;
    return pit.garages.map((g) => {
      const i = Math.floor(g.s / track.spacing) % track.n;
      const d = (pit.outer[i] + 7.5) * pit.side;
      return { x: track.px[i] + track.nx[i] * d, y: track.py[i], z: track.pz[i] + track.nz[i] * d, yaw: Math.atan2(track.tx[i], track.tz[i]), team: TEAMS[g.team % TEAMS.length] };
    });
  }, [track, pit]);
  const doors = useMemo(() => garageTex(), []);
  if (!pit || !parts) return null;
  const mid = parts[Math.floor(parts.length / 2)];
  const back = { x: mid.x + Math.cos(mid.yaw) * pit.side * 22, z: mid.z - Math.sin(mid.yaw) * pit.side * 22 };
  void doors;
  return (
    <group>
      {/* procedural pits: the garages are open rooms (trackGeometry garageShells + scenery/Garage interiors) */}
      {!!track.data.pitLane && parts.map((p, k) => (
        <group key={k} position={[p.x, p.y, p.z]} rotation-y={p.yaw}>
          <group scale-x={pit.side}>
            <mesh position={[0, 4, 0]} castShadow receiveShadow><boxGeometry args={[14, 8, 15.6]} /><meshStandardMaterial color="#dfe3e8" /></mesh>
            <mesh position={[-0.5, 8.3, 0]}><boxGeometry args={[16, 0.6, 16.2]} /><meshStandardMaterial color="#262b35" /></mesh>
            <mesh position={[-7.02, 2.6, 0]} rotation-y={-Math.PI / 2}><planeGeometry args={[13.5, 5.2]} /><meshStandardMaterial color="#1c1f26" /></mesh>
            <mesh position={[-7.05, 6.0, 0]} rotation-y={-Math.PI / 2}><planeGeometry args={[15.6, 1.2]} /><meshStandardMaterial color={p.team.primary} emissive={p.team.primary} emissiveIntensity={0.25} /></mesh>
            <mesh position={[-7.08, 0.9, 0]} rotation-y={-Math.PI / 2}><planeGeometry args={[15.6, 0.35]} /><meshStandardMaterial color={p.team.accent} /></mesh>
          </group>
        </group>
      ))}
      {desert && <PalmTower x={back.x} y={mid.y} z={back.z} />}
    </group>
  );
}

/** Desert pit landmark: a palm-shaped tower with frond roofs. */
function PalmTower({ x, y, z }: { x: number; y: number; z: number }) {
  const fronds = useMemo(() => Array.from({ length: 9 }, (_, k) => (k / 9) * Math.PI * 2), []);
  return (
    <group position={[x, y, z]}>
      <mesh position-y={17} castShadow><cylinderGeometry args={[1.6, 3.2, 34, 10]} /><meshStandardMaterial color="#b98d5a" roughness={0.8} /></mesh>
      {[6, 12, 18, 24, 30].map((h) => <mesh key={h} position-y={h}><torusGeometry args={[2.6 - h * 0.03, 0.3, 6, 14]} /><meshStandardMaterial color="#8b6a42" /></mesh>)}
      {fronds.map((a, k) => (
        <group key={k} position-y={34} rotation-y={a}>
          <mesh position={[9, -2.2, 0]} rotation-z={-0.35} castShadow>
            <boxGeometry args={[19, 0.5, 5.5 - (k % 2)]} />
            <meshStandardMaterial color={k % 2 ? '#3f8f4a' : '#2f7a3c'} roughness={0.6} metalness={0.1} />
          </mesh>
        </group>
      ))}
      <mesh position-y={35}><sphereGeometry args={[3.2, 12, 8]} /><meshStandardMaterial color="#d8b24a" emissive="#5a4410" /></mesh>
    </group>
  );
}

export function useDistanceCull(group: THREE.Object3D | null, maxDist: number) {
  const frame = useRef(0);
  useFrame(({ camera }) => {
    if (!group || frame.current++ % 12) return;
    distanceCull(group, camera.position, maxDist);
  });
}
