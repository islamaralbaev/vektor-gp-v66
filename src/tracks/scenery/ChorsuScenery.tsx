/**
 * Old-town dressing for the Chorsu street circuit: bazaar stalls, crowds, parked
 * cars, city blocks, mahalla houses, chinor trees, lamps, trellises, string lights,
 * smoke & steam, landmarks and pigeons. Everything repeated is instanced in
 * spatial chunks with distance culling; density scales with graphics quality.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { BuiltTrack } from '../buildTrack';
import { WALL_STYLES, ZONE_BITS, bankOffset } from '../buildTrack';
import type { TrackEnvironment } from '../types';
import type { Quality } from '../../game/store';
import { getTerrain } from '../terrain';
import { ribbon, ROOF_Y } from '../trackGeometry';
import { suzaniTex, carpetTex, smokeTex, vineTex, carvedGateTex, sponsorTex, brickHiTex, majolicaTex, normalFrom } from '../textures';
import { applyFade, fadeUniform, addFade, dropFade, alongTrack, buildChunks, distanceCull, lodCull, rng, sceneryTime, tintMaterial, type Item, type Spot } from './helpers';
import {
  personGeometry, stallGeometry, tandirGeometry, kazanGeometry, minivanGeometry, sedanGeometry,
  buildingGeometry, buildingFarGeometry, houseGeometry, chinorGeometry, lampGeometry, lampHeadGeometry, trafficSignalGeometry, cartGeometry,
  chinorVolumeGeometry, chinorFarGeometry, personFarGeometry, gateCanopyGeometry,
} from './props';
import { Landmarks } from './landmarks';
import { Pigeons } from './Pigeons';
import { standBlocked } from './stands/plan';
import { ChorsuMarket } from './ChorsuMarket';
import { clearDistrictPlot, clearOfDistrictLandmark, clearOfPlot, districtBuildings, districtLandmarks, districtMarket, districtPavilions } from './chorsuDistrict';

const ATLAS = ['#e0245e', '#f5a623', '#1aa6b7', '#7b2ff7', '#2bb673', '#ff6b35', '#ffd23f', '#ffffff', '#1b3f9e', '#c0392b', '#ff4fa3'];
const CANOPY = ['#c0392b', '#1aa6b7', '#f5a623', '#2e7d4f', '#1b3f9e', '#e0245e', '#f1e6cf'];
const PLASTER = ['#efe9dc', '#e2d3b5', '#d8c29a', '#c9a77a', '#f3efe6', '#d9cbb2'];
const MUD = ['#b99872', '#c4a57c', '#a98861', '#d2b48c'];
const SEDAN = ['#f1f1ee', '#d9d2c2', '#9fb8c9', '#7a1f22', '#3c4a5c', '#c9c9c4'];

const DENSITY: Record<Quality, number> = { low: 0.3, medium: 0.65, high: 1 };
const CROWD_DIST: Record<Quality, number> = { low: 150, medium: 230, high: 330 };
const PROP_DIST: Record<Quality, number> = { low: 200, medium: 300, high: 450 };
/** full-detail spectators / plane trees inside this distance, simple stand-ins beyond it */
const CROWD_NEAR: Record<Quality, number> = { low: 50, medium: 80, high: 120 };
const BUILDING_NEAR: Record<Quality, number> = { low: 95, medium: 170, high: 250 };
const BUILDING_DIST: Record<Quality, number> = { low: 480, medium: 770, high: 1100 };
const TREE_NEAR: Record<Quality, number> = { low: 90, medium: 150, high: 230 };
const TREE_DIST: Record<Quality, number> = { low: 450, medium: 700, high: 1000 };

/** Invented sponsors (Uzbek-style names), banner colours: background, text, ornament. */
const SPONSORS: [string, string, string, string][] = [
  ['OQ OLTIN', '#163f9a', '#ffffff', '#f2b63c'], ['SAMO CHOY', '#1f7a4a', '#ffffff', '#f3efe2'],
  ['BARAKA MOTORS', '#b5172b', '#ffffff', '#f2b63c'], ['TOSHKENT NON', '#f2b63c', '#3b2412', '#b5172b'],
  ['ZIYO TELECOM', '#1fa3b4', '#ffffff', '#163f9a'], ['PAXTA OIL', '#f3efe2', '#163f9a', '#1fa3b4'],
  ['ATLAS MATO', '#7b2ff7', '#ffffff', '#ffd23f'], ["NAVRO'Z SUV", '#0f5e8c', '#ffffff', '#7fe3ff'],
];

/** Leaves lit from the crown's own outward normals on both faces (no dark back faces). */
function foliageMaterial(map: THREE.Texture, color = '#ffffff') {
  const m = new THREE.MeshStandardMaterial({ map, color, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85, emissive: new THREE.Color('#203414'), emissiveIntensity: 0.35 });
  m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', '')); };
  m.customProgramCacheKey = () => 'foliage2s';
  return m;
}

/** Reject spots that would land on another part of the circuit. */
function clearOfOthers(t: BuiltTrack, x: number, z: number, i: number, margin: number) {
  for (let j = 0; j < t.n; j += 3) {
    let dj = Math.abs(j - i); dj = Math.min(dj, t.n - dj);
    if (dj < 25) continue;
    const dx = x - t.px[j], dz = z - t.pz[j];
    const lim = Math.max(t.wallL[j], t.wallR[j]) + margin;
    if (dx * dx + dz * dz < lim * lim) return false;
  }
  return true;
}

export function ChorsuScenery({ track, quality, env }: { track: BuiltTrack; quality: Quality; env: TrackEnvironment }) {
  const terrain = getTerrain(track);
  const lightsOn = !!env.lightsOn;
  const density = DENSITY[quality];
  const shadow = quality === 'high';

  const built = useMemo(() => {
    const t = track;
    const dressing = t.data.dressing ?? [];
    const sites = districtLandmarks(t);
    const pavilions = districtPavilions(t);
    const market = districtMarket(t);
    const mapped = districtBuildings(t);
    const inMarket = (x: number, z: number, radius: number) =>
      pavilions.some((p) => Math.hypot(x - p.x, z - p.z) < p.radius * 1.035 + radius) ||
      market.some((p) => p.kind !== 'walkway' && !clearOfPlot(p, x, z, radius));
    const ok = (sp: Spot, margin = 1, lm = 0) => clearOfOthers(t, sp.x, sp.z, sp.i, margin) &&
      clearOfDistrictLandmark(sites, sp.x, sp.z, lm) && !inMarket(sp.x, sp.z, margin);
    const crowdA: Item[] = [], crowdB: Item[] = [];
    const stalls: Record<'spice' | 'fruit' | 'melon' | 'bread', Item[]> = { spice: [], fruit: [], melon: [], bread: [] };
    const tandirs: Item[] = [], kazans: Item[] = [], carts: Item[] = [];
    const vans: Item[] = [], sedans: Item[] = [], blocks: Item[] = [], houses: Item[] = [], chinors: Item[] = [];
    const carpets: Item[] = [], suzanis: Item[] = [];
    const emitters: { x: number; y: number; z: number; steam: boolean }[] = [];
    const footprints = [...mapped];
    for (const b of mapped) {
      blocks.push({ x: b.x, z: b.z, y: terrain.heightAt(b.x, b.z) - 0.35, yaw: b.yaw,
        s: [b.width, 0.8 + b.levels * 3.05, b.depth], color: PLASTER[blocks.length % PLASTER.length] });
    }
    const placeBuilding = (sp: Spot, w: number, h: number, d: number, color: string, dest: Item[]) => {
      const lot = { x: sp.x, z: sp.z, width: w * 1.12, depth: d * 1.12, yaw: sp.yaw, levels: 1 };
      if (!clearDistrictPlot(t, lot) || inMarket(sp.x, sp.z, Math.hypot(w, d) * 0.5)) return;
      if (!clearOfDistrictLandmark(sites, sp.x, sp.z, Math.hypot(w, d) * 0.5)) return;
      if (footprints.some((p) => !clearOfPlot(p, sp.x, sp.z, Math.min(w, d) * 0.45))) return;
      footprints.push(lot);
      dest.push({ x: sp.x, y: sp.y - 0.35, z: sp.z, yaw: sp.yaw, s: [w, h, d], color });
    };
    let seed = 1;
    for (const d of dressing) {
      seed++;
      const r = rng(seed * 101);
      const side = d.side ?? 'both';
      if (d.kind === 'crowdRow') {
        const rows = quality === 'low' ? 2 : 3;
        for (let row = 0; row < rows; row++) {
          const spots = alongTrack(t, terrain, d.from, d.to, (d.spacing ?? 2.4) / density, side, (rr) => 1.1 + row * 0.95 + rr() * 0.35, seed * 7 + row);
          for (const sp of spots) {
            if (!ok(sp, 1)) continue;
            const along = (r() - 0.5) * 1.2;
            const it: Item = { x: sp.x + Math.sin(sp.yaw) * along, y: sp.y + row * 0.25, z: sp.z + Math.cos(sp.yaw) * along, yaw: sp.yaw - Math.PI / 2 + (r() - 0.5) * 0.6, s: 0.92 + r() * 0.16, color: ATLAS[Math.floor(r() * ATLAS.length)] };
            (r() < 0.4 ? crowdA : crowdB).push(it);
          }
        }
      } else if (d.kind === 'bazaarRow') {
        // wall-face textiles where the barrier is a building wall (mahalla / trading rows)
        const faces = alongTrack(t, terrain, d.from, d.to, (d.spacing ?? 8) * 0.9, side, -0.06, seed);
        for (const sp of faces) {
          const st = WALL_STYLES[sp.sgn > 0 ? t.wallStyleL[sp.i] : t.wallStyleR[sp.i]];
          if (st !== 'paxsa' && st !== 'arcade') continue;
          const ty = t.py[sp.i];
          const yaw = Math.atan2(t.tx[sp.i], t.tz[sp.i]) + (sp.sgn > 0 ? -Math.PI / 2 : Math.PI / 2);
          (r() < 0.5 ? carpets : suzanis).push({ x: sp.x, y: ty + 1.9, z: sp.z, yaw, s: [1, 1, 1] });
        }
        // stalls outside low street barriers
        const spots = alongTrack(t, terrain, d.from, d.to, (d.spacing ?? 8) / density, side, (rr) => 3.2 + rr() * 3, seed * 3);
        for (const sp of spots) {
          const st = WALL_STYLES[sp.sgn > 0 ? t.wallStyleL[sp.i] : t.wallStyleR[sp.i]];
          if (st === 'paxsa' || st === 'arcade' || !ok(sp, 2.5, 4)) continue;
          const roll = r();
          const it: Item = { x: sp.x, y: sp.y, z: sp.z, yaw: sp.yaw - Math.PI / 2, color: CANOPY[Math.floor(r() * CANOPY.length)] };
          if (roll < 0.12) { tandirs.push({ ...it, color: undefined }); emitters.push({ x: sp.x, y: sp.y + 1.3, z: sp.z, steam: false }); }
          else if (roll < 0.22) { kazans.push({ ...it, color: undefined }); emitters.push({ x: sp.x, y: sp.y + 1.1, z: sp.z, steam: true }); }
          else if (roll < 0.32) carts.push(it);
          else {
            stalls[(['spice', 'fruit', 'melon', 'bread'] as const)[Math.floor(r() * 4)]].push(it);
            // a carpet or a suzani hung on the stall's back rail
            if (r() < 0.4) {
              const sy = Math.sin(it.yaw), cy = Math.cos(it.yaw);
              (r() < 0.5 ? carpets : suzanis).push({ x: it.x - 0.62 * sy, y: it.y + 0.62, z: it.z - 0.62 * cy, yaw: it.yaw, s: [1.25, 0.72, 1] });
            }
          }
        }
      } else if (d.kind === 'parkedCars') {
        const spots = alongTrack(t, terrain, d.from, d.to, d.spacing ?? 9, side, 2.4, seed);
        for (const sp of spots) {
          if (!ok(sp, 2) || r() < 0.25) continue;
          const it: Item = { x: sp.x, y: sp.y, z: sp.z, yaw: sp.yaw + (r() < 0.5 ? 0 : Math.PI), color: SEDAN[Math.floor(r() * SEDAN.length)] };
          (r() < 0.45 ? vans : sedans).push(it);
        }
      } else if (d.kind === 'cityBlocks') {
        const spots = alongTrack(t, terrain, d.from, d.to, 22, side, (rr) => 12 + rr() * 6, seed);
        for (const sp of spots) {
          const w = 14 + r() * 10, dd = 10 + r() * 7, h = 7 + r() * 9;
          if (!ok(sp, 10, 8)) continue;
          placeBuilding(sp, dd, h, w, PLASTER[Math.floor(r() * PLASTER.length)], blocks);
        }
      } else if (d.kind === 'mahallaHouses') {
        const spots = alongTrack(t, terrain, d.from, d.to, 13, side, (rr) => 7.7 + rr() * 2, seed);
        for (const sp of spots) {
          if (!ok(sp, 4)) continue;
          placeBuilding(sp, 8 + r() * 2.2, 3.6 + r() * 1.8, 8 + r() * 2.1, MUD[Math.floor(r() * MUD.length)], houses);
        }
      } else if (d.kind === 'chinorRow') {
        const spots = alongTrack(t, terrain, d.from, d.to, d.spacing ?? 24, side, d.offset ?? 9, seed);
        for (const sp of spots) if (ok(sp, 4)) chinors.push({ x: sp.x, y: sp.y, z: sp.z, yaw: r() * 6.28, s: 0.85 + r() * 0.35 });
      }
    }

    // Use the canopy radius for tree separation, including buildings added after a tree row.
    const separatedTrees = chinors.filter((tree) => {
      const reach = 6.1 * Number(tree.s);
      return footprints.every((plot) => clearOfPlot(plot, tree.x, tree.z, reach)) &&
        !inMarket(tree.x, tree.z, reach) &&
        clearDistrictPlot(t, { x: tree.x, z: tree.z, width: reach * 1.7, depth: reach * 1.7, yaw: 0 });
    });

    // street lamps along the concrete-walled streets
    const lamps: Item[] = [];
    const cid = WALL_STYLES.indexOf('concrete');
    for (let i = 0, k = 0; i < t.n; i += Math.round(46 / t.spacing), k++) {
      const sgn = k % 2 ? 1 : -1;
      if ((sgn > 0 ? t.wallStyleL[i] : t.wallStyleR[i]) !== cid) continue;
      const w = (sgn > 0 ? t.wallL[i] : t.wallR[i]) + 0.9;
      const x = t.px[i] + t.nx[i] * w * sgn, z = t.pz[i] + t.nz[i] * w * sgn;
      const yaw = Math.atan2(t.tx[i], t.tz[i]) + (sgn > 0 ? -Math.PI / 2 : Math.PI / 2);
      if (pavilions.some((p) => Math.hypot(x - p.x, z - p.z) < p.radius + 2.5)) continue;
      if (t.pit?.mode[i] && t.pit.side === sgn) continue;
      lamps.push({ x, y: terrain.heightAt(x, z), z, yaw });
    }

    // string lights across the market streets (bulbs on a sagging wire)
    const bulbs: Item[] = [];
    for (let i = 0; i < t.n; i += 5) {
      if (!(t.zoneBits[i] & ZONE_BITS.stringLights)) continue;
      const roofed = (t.zoneBits[i] & ZONE_BITS.tunnel) !== 0;
      const top = t.py[i] + (roofed ? 5.0 : 5.6);
      const a = t.wallL[i], b = -t.wallR[i];
      for (let q = 0; q <= 10; q++) {
        const f = q / 10, d = a + (b - a) * f;
        bulbs.push({ x: t.px[i] + t.nx[i] * d, y: top - Math.sin(Math.PI * f) * 0.9, z: t.pz[i] + t.nz[i] * d, yaw: 0, color: q % 3 === 0 ? '#ffb347' : q % 3 === 1 ? '#ffe7a3' : '#7fe3ff' });
      }
    }

    // trellis posts in the vine-covered lanes
    const posts: Item[] = [];
    for (let i = 0; i < t.n; i += 3) {
      if (!(t.zoneBits[i] & ZONE_BITS.trellis)) continue;
      for (const sgn of [1, -1]) {
        const w = (sgn > 0 ? t.wallL[i] : t.wallR[i]) - 0.25;
        posts.push({ x: t.px[i] + t.nx[i] * w * sgn, y: t.py[i], z: t.pz[i] + t.nz[i] * w * sgn, yaw: 0 });
      }
    }

    // carved wooden gates on the mahalla's paxsa walls (a decal 3 cm in front of the wall face) with timber eaves
    const gates: Item[] = [];
    const paxsa = WALL_STYLES.indexOf('paxsa');
    const step = Math.round(18 / t.spacing);
    for (let i = 0, k = 0; i < t.n; i += step, k++) {
      for (const sgn of [1, -1] as const) {
        const st = sgn > 0 ? t.wallStyleL : t.wallStyleR;
        const a = (i - 2 + t.n) % t.n, b = (i + 2) % t.n;
        if (st[i] !== paxsa || st[a] !== paxsa || st[b] !== paxsa || Math.abs(t.curv[i]) > 1 / 45 || (k + (sgn > 0 ? 0 : 1)) % 2) continue;
        const w = (sgn > 0 ? t.wallL[i] : t.wallR[i]) - 0.03;
        const x = t.px[i] + t.nx[i] * w * sgn, z = t.pz[i] + t.nz[i] * w * sgn;
        gates.push({ x, y: t.py[i] + bankOffset(t, i, w * sgn), z, yaw: Math.atan2(-t.nx[i] * sgn, -t.nz[i] * sgn) });
      }
    }

    // vine trellis cross beams (every ~3 m) under the grape canopy
    const beams: Item[] = [];
    for (let i = 0; i < t.n; i += 2) {
      if (!(t.zoneBits[i] & ZONE_BITS.trellis)) continue;
      const a = t.wallL[i] - 0.2, b = -t.wallR[i] + 0.2, mid = (a + b) / 2;
      beams.push({ x: t.px[i] + t.nx[i] * mid, y: t.py[i] + 4.42, z: t.pz[i] + t.nz[i] * mid, yaw: Math.atan2(t.tx[i], t.tz[i]), s: [a - b, 1, 1] });
    }

    // sponsor banners on the track face of the concrete street barriers (straight-ish stretches only)
    const banners: Item[][] = SPONSORS.map(() => []);
    const concrete = WALL_STYLES.indexOf('concrete');
    for (let i = 0, k = 0; i < t.n; i += Math.round(38 / t.spacing), k++) {
      const sgn = k % 2 ? 1 : -1;
      const st = sgn > 0 ? t.wallStyleL : t.wallStyleR, gap = sgn > 0 ? t.wallGapL : t.wallGapR;
      let ok2 = true;
      for (let j = -2; j <= 2; j++) { const q = (i + j + t.n) % t.n; if (st[q] !== concrete || gap[q] || Math.abs(t.curv[q]) > 1 / 140) ok2 = false; }
      if (t.pit && t.pit.mode[i] && (t.pit.side > 0) === (sgn > 0)) ok2 = false;
      if (!ok2) continue;
      const w = (sgn > 0 ? t.wallL[i] : t.wallR[i]) - 0.025;
      const x = t.px[i] + t.nx[i] * w * sgn, z = t.pz[i] + t.nz[i] * w * sgn;
      banners[k % SPONSORS.length].push({ x, y: t.py[i] + bankOffset(t, i, w * sgn) + 0.55, z, yaw: Math.atan2(-t.nx[i] * sgn, -t.nz[i] * sgn) });
    }

    // tunnel: warm lamp strips under the roof every 10 m, and a portal at each end
    const tunnelLamps: Item[] = [];
    const portals: { i: number; d: number; width: number }[] = [];
    const inT = (i: number) => (t.zoneBits[i] & ZONE_BITS.tunnel) !== 0;
    for (let i = 0; i < t.n; i++) {
      if (!inT(i)) continue;
      const mid = (t.wallL[i] - t.wallR[i]) / 2;
      if (i % 5 === 0) tunnelLamps.push({ x: t.px[i] + t.nx[i] * mid, y: t.py[i] + ROOF_Y - 0.06, z: t.pz[i] + t.nz[i] * mid, yaw: Math.atan2(t.tx[i], t.tz[i]) });
      const prev = inT((i - 1 + t.n) % t.n), next = inT((i + 1) % t.n);
      if (!prev || !next) portals.push({ i, d: mid, width: t.wallL[i] + t.wallR[i] });
    }

    // v51: grandstands have the right of way — houses, stalls, cars and trees keep clear of them
    const reach = (it: Item, r: number) => (Array.isArray(it.s) ? Math.hypot(it.s[0], it.s[2]) / 2 : r);
    const keep = (arr: Item[], r: number) => { const k = arr.filter((it) => !standBlocked(t, it.x, it.z, reach(it, r))); arr.length = 0; arr.push(...k); };
    keep(crowdA, 0.5); keep(crowdB, 0.5);
    for (const k of Object.keys(stalls) as (keyof typeof stalls)[]) keep(stalls[k], 2.5);
    keep(tandirs, 1); keep(kazans, 1); keep(carts, 1.5); keep(vans, 3); keep(sedans, 3);
    keep(blocks, 8); keep(houses, 7); keep(separatedTrees, 4);
    const tint = tintMaterial({ rough: 0.85 });
    // (own materials for everything that is cut off by distance: those fade out in the shader)
    const facadeTint = tintMaterial({ rough: 0.85 }), skylineTint = tintMaterial({ rough: 0.9 });
    const propTint = tintMaterial({ rough: 0.85 }), trunkMat = tintMaterial({ rough: 0.85 }), treeFarMat = tintMaterial({ rough: 0.85 });
    const crowdMatA = tintMaterial({ bob: 0.16 });
    const crowdMatB = tintMaterial({ bob: 0.05 });
    const carMat = tintMaterial({ rough: 0.4, metal: 0.3 });
    const groups = {
      crowd: new THREE.Group(),
      props: new THREE.Group(),
      static: new THREE.Group(),
    };
    // spectators: full figures near the camera, two-box stand-ins further away (same chunks → LOD by chunk)
    const farMat = tintMaterial();
    const crowdLod = [
      { near: buildChunks(personGeometry(true, 0), crowdMatA, crowdA, 64), far: buildChunks(personFarGeometry(), farMat, crowdA, 64) },
      { near: buildChunks(personGeometry(false, 1), crowdMatB, crowdB, 64), far: buildChunks(personFarGeometry(), farMat, crowdB, 64) },
    ];
    for (const c of crowdLod) { groups.crowd.add(c.near); groups.crowd.add(c.far); }
    (Object.keys(stalls) as (keyof typeof stalls)[]).forEach((k) => groups.props.add(buildChunks(stallGeometry(k), propTint, stalls[k], 32, shadow)));
    groups.props.add(buildChunks(tandirGeometry(), propTint, tandirs, 32));
    groups.props.add(buildChunks(kazanGeometry(), propTint, kazans, 32));
    groups.props.add(buildChunks(cartGeometry(), propTint, carts, 32));
    groups.props.add(buildChunks(minivanGeometry(), carMat, vans, 32, shadow));
    groups.props.add(buildChunks(sedanGeometry(), carMat, sedans, 32, shadow));
    // Sort into map tiles so a chunk does not span distant city blocks.
    const order = (a: Item, b: Item) => Math.floor(a.x / 95) - Math.floor(b.x / 95) ||
      Math.floor(a.z / 95) - Math.floor(b.z / 95);
    blocks.sort(order);
    houses.sort(order);
    const buildingLod = [
      { near: buildChunks(buildingGeometry(), facadeTint, blocks, 9, shadow),
        far: buildChunks(buildingFarGeometry(), skylineTint, blocks, 9) },
      { near: buildChunks(houseGeometry(), facadeTint, houses, 9, shadow),
        far: buildChunks(buildingFarGeometry(), skylineTint, houses, 9) },
    ];
    for (const block of buildingLod) groups.static.add(block.near, block.far);
    if (t.data.id === 'chorsu_v2') {
      const signals: Item[] = [];
      for (const corner of t.corners) {
        const i = Math.floor((corner.s - 9 + t.length) / t.spacing) % t.n;
        const yaw = Math.atan2(t.tx[i], t.tz[i]) + Math.PI;
        const d = t.wallL[i] + 2;
        const x = t.px[i] + t.nx[i] * d, z = t.pz[i] + t.nz[i] * d;
        if (t.pit?.mode[i] || !clearDistrictPlot(t, { x, z, yaw, width: 0.53, depth: 0.53 }, 0.35)) continue;
        signals.push({ x, y: terrain.heightAt(x, z), z, yaw });
      }
      groups.static.add(buildChunks(trafficSignalGeometry(), tint, signals, 8));
      const walkMaterial = new THREE.MeshStandardMaterial({ color: '#b4a69b', roughness: 0.95 });
      const visibleWalk = (i: number, side: number) => {
        const pit = t.pit;
        if (pit?.mode[i] && pit.side === side) return false;
        const w = (side > 0 ? t.wallL[i] : t.wallR[i]) + 2.05;
        return clearOfOthers(t, t.px[i] + t.nx[i] * w * side, t.pz[i] + t.nz[i] * w * side, i, 1.4);
      };
      for (const side of [1, -1]) {
        const wall = side > 0 ? t.wallL : t.wallR;
        const a = (i: number) => (wall[i] + (side > 0 ? 0.9 : 2.95)) * side;
        const b = (i: number) => (wall[i] + (side > 0 ? 2.95 : 0.9)) * side;
        const y = (i: number) => terrain.heightAt(t.px[i], t.pz[i]) - t.py[i] + 0.14;
        groups.static.add(new THREE.Mesh(ribbon(t, a, b, y, y, (i) => visibleWalk(i, side), 5), walkMaterial));
      }
    }
    // Full 3D trunks and crowns nearby. A shared low-poly tree takes over at distance.
    const trees = {
      near: new THREE.Group(), far: buildChunks(chinorFarGeometry(), treeFarMat, separatedTrees, 12),
    };
    const trunks = buildChunks(chinorGeometry(), trunkMat, separatedTrees, 12, quality !== 'low');
    const crowns = buildChunks(chinorVolumeGeometry(), trunkMat, separatedTrees, 12);
    const crownChunks = [...crowns.children] as THREE.InstancedMesh[];
    [...trunks.children].forEach((child, k) => {
      const trunk = child as THREE.InstancedMesh;
      const crown = crownChunks[k];
      const group = new THREE.Group();
      group.add(trunk, crown);
      const bounds = trunk.boundingSphere!.clone().union(crown.boundingSphere!);
      Object.assign(group, { boundingSphere: bounds });
      trees.near.add(group);
    });
    groups.static.add(trees.near); groups.static.add(trees.far);
    // mahalla gates, trellis beams, sponsor banners, tunnel lamps and portals
    const gateMap = carvedGateTex();
    const gateMat = new THREE.MeshStandardMaterial({ map: gateMap, normalMap: normalFrom(gateMap, 2.5), alphaTest: 0.5, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    groups.static.add(buildChunks(new THREE.PlaneGeometry(2.4, 3.6).translate(0, 1.8, 0), gateMat, gates, 32));
    groups.static.add(buildChunks(gateCanopyGeometry(), tint, gates, 32));
    groups.static.add(buildChunks(new THREE.BoxGeometry(1, 0.12, 0.14), new THREE.MeshStandardMaterial({ color: '#5b4128', roughness: 0.9 }), beams, 64));
    SPONSORS.forEach(([name, bg, fg, orn], k) => {
      if (!banners[k].length) return;
      const m = new THREE.MeshStandardMaterial({ map: sponsorTex(name, bg, fg, orn), roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      groups.static.add(buildChunks(new THREE.PlaneGeometry(6, 0.75), m, banners[k], 32));
    });
    groups.static.add(buildChunks(new THREE.BoxGeometry(0.5, 0.06, 2.2), new THREE.MeshBasicMaterial({ color: lightsOn ? '#ffe3a8' : '#f3e2bd' }), tunnelLamps, 64));
    const portalGroup = new THREE.Group();
    const ownedTextures: THREE.Texture[] = [];
    if (portals.length) {
      const bmap = brickHiTex('#b98d5e'); const bm = bmap.clone(); bm.needsUpdate = true; bm.repeat.set(6, 1);
      const bn = normalFrom(bmap, 2.5, true).clone(); bn.needsUpdate = true; bn.repeat.set(6, 1);
      const brickMat = new THREE.MeshStandardMaterial({ map: bm, normalMap: bn, roughness: 0.9 });
      const tm = majolicaTex().clone(); tm.needsUpdate = true; tm.repeat.set(10, 0.25);
      ownedTextures.push(bm, bn, tm);
      const tileMat = new THREE.MeshStandardMaterial({ map: tm, roughness: 0.3, metalness: 0.1 });
      for (const p of portals) {
        const i = p.i, yaw = Math.atan2(t.tx[i], t.tz[i]);
        const at = (d: number, y: number) => new THREE.Vector3(t.px[i] + t.nx[i] * d, t.py[i] + y, t.pz[i] + t.nz[i] * d);
        const W = p.width + 1.4 + 2 * 2.6;
        const add = (geo: THREE.BufferGeometry, mat: THREE.Material, pos: THREE.Vector3) => { const m = new THREE.Mesh(geo, mat); m.position.copy(pos); m.rotation.y = yaw; m.castShadow = shadow; portalGroup.add(m); };
        add(new THREE.BoxGeometry(W, 3.6, 1.6), brickMat, at(p.d, ROOF_Y + 0.3 + 1.8));
        add(new THREE.BoxGeometry(W + 0.1, 0.9, 1.7), tileMat, at(p.d, ROOF_Y + 1.1));
        // pylons outside the walls (wall face + thickness + clearance), each with a small tiled cupola
        for (const sgn of [1, -1]) {
          const d = sgn > 0 ? t.wallL[i] + 0.7 + 1.3 : -(t.wallR[i] + 0.7 + 1.3);
          add(new THREE.BoxGeometry(2.6, ROOF_Y + 4.2, 2.2), brickMat, at(d, (ROOF_Y + 4.2) / 2 - 0.3));
          add(new THREE.SphereGeometry(1.3, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), tileMat, at(d, ROOF_Y + 3.9));
        }
      }
    }
    groups.static.add(portalGroup);
    groups.static.add(buildChunks(lampGeometry(), tint, lamps, 40));
    const headMat = new THREE.MeshBasicMaterial({ vertexColors: true, color: lightsOn ? '#ffffff' : '#9a9a8c' });
    groups.static.add(buildChunks(lampHeadGeometry(), headMat, lamps, 40));
    groups.static.add(buildChunks(new THREE.CylinderGeometry(0.07, 0.07, 4.4, 5).translate(0, 2.2, 0), new THREE.MeshStandardMaterial({ color: '#5b4128' }), posts, 64));
    const textile = (map: THREE.Texture) => new THREE.MeshStandardMaterial({ map, roughness: 0.95, side: THREE.DoubleSide });
    groups.static.add(buildChunks(new THREE.PlaneGeometry(1.5, 2.3), textile(carpetTex()), carpets, 48));
    groups.static.add(buildChunks(new THREE.PlaneGeometry(1.5, 2.3), textile(suzaniTex()), suzanis, 48));
    if (lightsOn) {
      const bulbMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
      groups.static.add(buildChunks(new THREE.IcosahedronGeometry(0.09, 0), bulbMat, bulbs, 220));
    }
    const fadesU = [
      fadeUniform(CROWD_NEAR[quality], CROWD_DIST[quality], 0.14, false),
      fadeUniform(TREE_NEAR[quality], TREE_DIST[quality], 0.14, false),
      fadeUniform(0, PROP_DIST[quality], 0.14, false),
      fadeUniform(BUILDING_NEAR[quality], BUILDING_DIST[quality], 0.14, false),
    ];
    for (const c of crowdLod) { applyFade(c.near, 'hi', fadesU[0]); applyFade(c.far, 'lo', fadesU[0]); }
    applyFade(trees.near, 'hi', fadesU[1]); applyFade(trees.far, 'lo', fadesU[1]);
    applyFade(groups.props, 'far', fadesU[2]);
    for (const block of buildingLod) {
      applyFade(block.near, 'hi', fadesU[3]);
      applyFade(block.far, 'lo', fadesU[3]);
    }
    return { groups, emitters, crowdLod, trees, buildingLod, fadesU, ownedTextures };
  }, [track, terrain, quality, density, shadow, lightsOn]);

  // vine canopy over the trellis lanes
  const trellis = useMemo(() => {
    const t = track;
    const g = ribbon(t, (i) => t.wallL[i] - 0.2, (i) => -t.wallR[i] + 0.2, () => 4.5, () => 4.5, (i) => (t.zoneBits[i] & ZONE_BITS.trellis) !== 0, 3);
    // the canopy faces down to the road: point its normals up-ish on both faces so it is lit, not black
    const nrm = g.attributes.normal as THREE.BufferAttribute;
    for (let k = 0; k < nrm.count; k++) nrm.setXYZ(k, 0, 1, 0);
    const src = vineTex(); const map = src.clone(); map.needsUpdate = true; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(3, 1);
    const mat = foliageMaterial(map);
    return { g, mat, map };
  }, [track]);

  const landmarks = useMemo(() => districtLandmarks(track), [track]);
  const plaza = landmarks.find((l) => l.kind === 'pigeonPlaza');

  useEffect(() => () => {
    const geometries = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.Material>();
    for (const group of Object.values(built.groups)) group.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      if (object instanceof THREE.InstancedMesh) object.dispose();
      geometries.add(object.geometry);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
    });
    geometries.forEach((geometry) => geometry.dispose());
    materials.forEach((material) => material.dispose());
    built.ownedTextures.forEach((texture) => texture.dispose());
  }, [built]);
  useEffect(() => {
    built.fadesU.forEach(addFade);
    return () => built.fadesU.forEach(dropFade);
  }, [built]);
  useEffect(() => () => { trellis.g.dispose(); trellis.mat.dispose(); trellis.map.dispose(); }, [trellis]);
  const { camera } = useThree();
  const frame = useRef(0);
  useFrame((_, dt) => {
    sceneryTime.value += dt;
    if (frame.current++ % 10 !== 0) return;
    for (const c of built.crowdLod) lodCull(c.near, c.far, camera.position, CROWD_NEAR[quality], CROWD_DIST[quality]);
    lodCull(built.trees.near, built.trees.far, camera.position, TREE_NEAR[quality], TREE_DIST[quality]);
    for (const b of built.buildingLod) lodCull(b.near, b.far, camera.position, BUILDING_NEAR[quality], BUILDING_DIST[quality]);
    for (const g of built.groups.props.children) distanceCull(g, camera.position, PROP_DIST[quality]);
  });

  return (
    <group>
      <primitive object={built.groups.static} />
      <primitive object={built.groups.props} />
      <primitive object={built.groups.crowd} />
      <mesh geometry={trellis.g} material={trellis.mat} castShadow={shadow} />
      <Landmarks items={landmarks} terrain={terrain} lightsOn={lightsOn} />
      <ChorsuMarket track={track} terrain={terrain} quality={quality} />
      {plaza && <PlazaAndPigeons x={plaza.x} z={plaza.z} count={Math.round(((plaza.count as number) ?? 120) * (quality === 'low' ? 0.5 : 1))} y={terrain.heightAt(plaza.x, plaza.z)} />}
      {quality !== 'low' && <SmokeAndSteam emitters={built.emitters} />}
    </group>
  );
}

function PlazaAndPigeons({ x, y, z, count }: { x: number; y: number; z: number; count: number }) {
  return (
    <group>
      <mesh position={[x, y + 0.05, z]} rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[20, 32]} />
        <meshStandardMaterial color="#d9cdb6" roughness={0.9} />
      </mesh>
      <Pigeons x={x} y={y + 0.05} z={z} count={count} />
    </group>
  );
}

/** Rising tandir smoke and plov steam: a few sprites per emitter, recycled. */
function SmokeAndSteam({ emitters }: { emitters: { x: number; y: number; z: number; steam: boolean }[] }) {
  const PER = 7;
  const { points, base } = useMemo(() => {
    const n = emitters.length * PER;
    const pos = new Float32Array(n * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ map: smokeTex(), size: 1.8, transparent: true, depthWrite: false, opacity: 0.45, color: '#e8e2da', sizeAttenuation: true });
    const p = new THREE.Points(g, mat);
    p.frustumCulled = false;
    return { points: p, base: emitters.flatMap((e) => Array.from({ length: PER }, (_, k) => ({ ...e, phase: k / PER }))) };
  }, [emitters]);
  useEffect(() => () => { points.geometry.dispose(); }, [points]);
  useFrame(() => {
    const t = sceneryTime.value;
    const arr = (points.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
    base.forEach((b, k) => {
      const life = (t * (b.steam ? 0.35 : 0.25) + b.phase) % 1;
      arr[k * 3] = b.x + Math.sin(t * 0.7 + k) * 0.4 + life * 1.2;
      arr[k * 3 + 1] = b.y + life * (b.steam ? 4 : 7);
      arr[k * 3 + 2] = b.z + Math.cos(t * 0.5 + k) * 0.4;
    });
    points.geometry.attributes.position.needsUpdate = true;
  });
  return <primitive object={points} />;
}
