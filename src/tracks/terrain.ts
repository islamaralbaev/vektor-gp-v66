/**
 * Ground heightfield that follows track elevation: flat under the road,
 * blending smoothly into hills and valleys away from it. Flat tracks get a
 * plain plane. `heightAt` lets scenery sit on the ground.
 */
import * as THREE from 'three';
import type { BuiltTrack } from './buildTrack';

export interface Terrain {
  heightAt: (x: number, z: number) => number;
  geometry: THREE.BufferGeometry;   // shaped area (world space)
  outer: { cx: number; cz: number; w: number; h: number; y: number };
  flat: boolean;
}

const cache = new Map<string, Terrain>();
const smoothstep = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function getTerrain(t: BuiltTrack): Terrain {
  const hit = cache.get(t.data.id);
  if (hit) return hit;
  const res = build(t);
  cache.set(t.data.id, res);
  return res;
}

function build(t: BuiltTrack): Terrain {
  const { minX, maxX, minZ, maxZ } = t.bounds;
  const base = t.minY - 0.12;
  const outer = { cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2, w: maxX - minX + 4000, h: maxZ - minZ + 4000, y: base - 0.02 };
  if (t.maxY - t.minY < 0.5) {
    const g = new THREE.PlaneGeometry(maxX - minX + 600, maxZ - minZ + 600, 32, 32);
    g.rotateX(-Math.PI / 2);
    g.translate(outer.cx, base, outer.cz);
    return { heightAt: () => base, geometry: g, outer, flat: true };
  }
  const margin = 260, cell = 12;
  const x0 = minX - margin, z0 = minZ - margin;
  const nx = Math.ceil((maxX - minX + margin * 2) / cell) + 1;
  const nz = Math.ceil((maxZ - minZ + margin * 2) / cell) + 1;
  const H = new Float32Array(nx * nz);
  const step = 3;
  const sigma2 = 2 * 75 * 75;
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const x = x0 + ix * cell, z = z0 + iz * cell;
      let best = 0, bd = Infinity, ws = 0.03, hs = base * 0.03;
      for (let i = 0; i < t.n; i += step) {
        const dx = x - t.px[i], dz = z - t.pz[i];
        const d2 = dx * dx + dz * dz;
        if (d2 < bd) { bd = d2; best = i; }
        if (d2 < 220 * 220) { const w = Math.exp(-d2 / sigma2); ws += w; hs += w * t.py[i]; }
      }
      const d = Math.sqrt(bd);
      const road = t.py[best] - 0.22;
      const corridor = Math.max(t.wallL[best], t.wallR[best]) + 6;
      const field = hs / ws - 0.22;
      H[iz * nx + ix] = road + (field - road) * smoothstep(corridor, corridor + 55, d);
    }
  }
  // fade the outer ring to the base height so it meets the flat outer plane
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const edge = Math.min(ix, iz, nx - 1 - ix, nz - 1 - iz) * cell;
    const k = smoothstep(0, 120, edge);
    H[iz * nx + ix] = base + (H[iz * nx + ix] - base) * k;
  }
  // v55: the ground never pokes through the road. The heightfield is a 12 m grid interpolated between its corners;
  // in a dip, on a banked edge or where the road turns across a slope the interpolated ground came out ABOVE the
  // asphalt (grass on the track on hilly circuits). Every point of the road, kerbs and verge up to the barriers
  // now lowers the four corners of its cell to at least 0.3 m under the surface there.
  const clampAt = (x: number, z: number, y: number) => {
    const fx = (x - x0) / cell, fz = (z - z0) / cell;
    if (fx < 0 || fz < 0 || fx >= nx - 1 || fz >= nz - 1) return;
    const ix = Math.floor(fx), iz = Math.floor(fz);
    for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const k = (iz + b) * nx + ix + a; if (H[k] > y) H[k] = y; }
  };
  for (let i = 0; i < t.n; i++) {
    const lim = t.hw[i] + t.kerbWidth, tb = Math.tan(t.bank[i]);
    const reachL = t.wallL[i] + 1.5, reachR = t.wallR[i] + 1.5;
    for (let d = -reachR; d <= reachL + 1e-6; d += 2) {
      const bank = tb * Math.max(-lim, Math.min(lim, d));
      clampAt(t.px[i] + t.nx[i] * d, t.pz[i] + t.nz[i] * d, t.py[i] + bank - 0.3);
    }
  }
  const g = new THREE.PlaneGeometry((nx - 1) * cell, (nz - 1) * cell, nx - 1, nz - 1);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position as THREE.BufferAttribute;
  // after rotation the plane rows run from -z to +z, columns -x to +x
  for (let k = 0; k < pos.count; k++) {
    const ix = k % nx, iz = Math.floor(k / nx);
    pos.setXYZ(k, x0 + ix * cell, H[iz * nx + ix], z0 + iz * cell);
  }
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const heightAt = (x: number, z: number) => {
    const fx = (x - x0) / cell, fz = (z - z0) / cell;
    if (fx < 0 || fz < 0 || fx >= nx - 1 || fz >= nz - 1) return base;
    const ix = Math.floor(fx), iz = Math.floor(fz), ax = fx - ix, az = fz - iz;
    const h00 = H[iz * nx + ix], h10 = H[iz * nx + ix + 1], h01 = H[(iz + 1) * nx + ix], h11 = H[(iz + 1) * nx + ix + 1];
    return (h00 * (1 - ax) + h10 * ax) * (1 - az) + (h01 * (1 - ax) + h11 * ax) * az;
  };
  return { heightAt, geometry: g, outer, flat: false };
}
