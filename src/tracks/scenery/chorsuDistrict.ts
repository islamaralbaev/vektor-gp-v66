import { CHORSU_BUILDINGS } from '../../data/maps/chorsu-osm';
import type { BuiltTrack } from '../buildTrack';
import type { Landmark } from '../types';
import { rng } from './helpers';

export interface Plot {
  x: number;
  z: number;
  /** Local X and Z dimensions, then a Three.js Y rotation. */
  width: number;
  depth: number;
  yaw: number;
}

export interface Pavilion { x: number; z: number; radius: number; height: number }

const legacyPavilions: Pavilion[] = [
  { x: -445, z: -85, radius: 43, height: 37 },
  { x: -356, z: -103, radius: 29, height: 24 },
  { x: -279, z: -100, radius: 25, height: 21 },
];
const mappedPavilions: Pavilion[] = [
  { x: 97, z: 135, radius: 43, height: 37 },
  { x: 209, z: 124, radius: 29, height: 24 },
  { x: 298, z: 160, radius: 25, height: 21 },
];

const mappedLandmarks: Landmark[] = [
  { kind: 'metro', x: 140, z: 296, rot: -1.34, station: 'CHORSU', radius: 14 },
  { kind: 'metro', x: 1082, z: 46, rot: -0.58, station: 'G‘AFUR G‘ULOM', radius: 14 },
  { kind: 'madrasah', x: 666, z: 566, rot: Math.PI, radius: 55 },
  { kind: 'circus', x: 710, z: 487, radius: 33 },
];

export function districtLandmarks(t: BuiltTrack) {
  if (t.data.id === 'chorsu_v2') return mappedLandmarks;
  if (t.data.id === 'chorsu') return (t.data.landmarks ?? []).filter((l) => l.kind !== 'mainDome' && l.kind !== 'smallDome');
  return t.data.landmarks ?? [];
}

export function districtPavilions(t: BuiltTrack) {
  return t.data.id === 'chorsu_v2' ? mappedPavilions : t.data.id === 'chorsu' ? legacyPavilions : [];
}

function corners(plot: Plot) {
  const c = Math.cos(plot.yaw), s = Math.sin(plot.yaw);
  return [-0.5, 0, 0.5].flatMap((u) => [-0.5, 0, 0.5].map((v) =>
    [plot.x + c * u * plot.width + s * v * plot.depth, plot.z - s * u * plot.width + c * v * plot.depth] as const));
}

/** Landscape clearance only. Test both carriageway corridors and the full pit row, including garages. */
export function clearDistrictPlot(t: BuiltTrack, plot: Plot, margin = 1.1) {
  const points = corners(plot);
  const reach = Math.hypot(plot.width, plot.depth) * 0.5;
  const sin = Math.sin(plot.yaw), cos = Math.cos(plot.yaw);
  for (let i = 0; i < t.n; i += 2) {
    const pit = t.pit;
    const bay = pit?.mode[i] ? pit.outer[i] + (pit.mode[i] === 2 ? 17 : 1.7) : 0;
    const l = Math.max(t.wallL[i], pit?.side === 1 ? bay : 0);
    const r = Math.max(t.wallR[i], pit?.side === -1 ? bay : 0);
    const dx = plot.x - t.px[i], dz = plot.z - t.pz[i];
    const range = Math.max(l, r) + reach + margin + 4;
    if (dx * dx + dz * dz > range * range) continue;
    for (const [x, z] of points) {
      const u = x - t.px[i], v = z - t.pz[i];
      const along = u * t.tx[i] + v * t.tz[i];
      const side = u * t.nx[i] + v * t.nz[i];
      if (Math.abs(along) < t.spacing * 1.45 + margin && side < l + margin && side > -r - margin) return false;
    }
    // Also detect road slabs entirely inside a large lot.
    for (const d of [-r, 0, l]) {
      const u = t.px[i] + d * t.nx[i] - plot.x, v = t.pz[i] + d * t.nz[i] - plot.z;
      if (Math.abs(u * cos - v * sin) < plot.width / 2 + margin &&
          Math.abs(u * sin + v * cos) < plot.depth / 2 + margin) return false;
    }
  }
  return true;
}

export function clearOfPlot(plot: Plot, x: number, z: number, radius: number) {
  const dx = x - plot.x, dz = z - plot.z, s = Math.sin(plot.yaw), c = Math.cos(plot.yaw);
  const u = Math.max(0, Math.abs(dx * c - dz * s) - plot.width / 2);
  const v = Math.max(0, Math.abs(dx * s + dz * c) - plot.depth / 2);
  return Math.hypot(u, v) >= radius;
}

export function clearOfDistrictLandmark(items: Landmark[], x: number, z: number, margin: number) {
  return items.every((l) => {
    const radius = Number(l.radius ?? (l.kind === 'madrasah' || l.kind === 'imamComplex' ? 55 : 22));
    return Math.hypot(l.x - x, l.z - z) >= radius + margin;
  });
}

export function districtBuildings(t: BuiltTrack) {
  if (t.data.id !== 'chorsu_v2') return [];
  const sites = districtLandmarks(t);
  return CHORSU_BUILDINGS.flatMap(([x, z, width, depth, yaw, levels]) => {
    const plan = { x, z, width, depth, yaw, levels };
    return clearDistrictPlot(t, plan) && clearOfDistrictLandmark(sites, x, z, Math.hypot(width, depth) * 0.48)
      ? [plan] : [];
  });
}

interface MarketLot extends Plot { kind: 'awning' | 'stall' | 'service' | 'walkway' | 'tree' | 'bench' }

export function districtMarket(t: BuiltTrack) {
  const pavilions = districtPavilions(t);
  if (!pavilions.length) return [];
  const sites = districtLandmarks(t);
  const result: MarketLot[] = [];
  const add = (kind: MarketLot['kind'], x: number, z: number, width: number, depth: number, yaw = 0) => {
    const plot = { kind, x, z, width, depth, yaw };
    if (!clearDistrictPlot(t, plot, 2.1)) return;
    if (!clearOfDistrictLandmark(sites, x, z, Math.max(width, depth) / 2)) return;
    if (kind !== 'walkway' && pavilions.some((p) => !clearOfPlot(plot, p.x, p.z, p.radius + 5))) return;
    result.push(plot);
  };

  const v2 = t.data.id === 'chorsu_v2';
  const x0 = v2 ? 119 : -352;
  const rows = v2 ? [40, 64, 221, 252, 282] : [-143, -44, -24];
  for (const z of rows) {
    for (let x = x0 - 64, i = 0; x <= x0 + (v2 ? 269 : 117); x += 21, i++) {
      // Open cross aisles interrupt the market rows and reach the larger pavilions.
      if (i % 5 === 2) continue;
      add(i % 5 === 4 ? 'service' : 'awning', x, z, 18, 8);
      add('stall', x - 4.5, z + 7.3, 3, 2);
      add('stall', x + 4.5, z + 7.3, 3, 2);
    }
    for (let x = x0 - 53; x <= x0 + (v2 ? 263 : 116); x += 32) add('walkway', x, z + 11, 31.8, 5.5);
  }

  if (v2) {
    // Sparse groves and a walking axis on the Qodiriy park side of Zarqaynar.
    const random = rng(324);
    for (let z = -245; z <= 236; z += 24) {
      add('walkway', 745, z, 5.2, 23.8);
      for (const x of [656, 688, 796, 833, 867, 908]) {
        const px = x + random() * 12, pz = z + random() * 9;
        if (x > 796 + z * 0.5 && z > -205) continue;
        add('tree', px, pz, 9, 9);
      }
      if (z % 4 === -1) add('bench', 753, z, 2.4, 0.8, Math.PI / 2);
    }
  }
  return result;
}
