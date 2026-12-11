/** Builds three.js geometry for a BuiltTrack: road, kerbs, run-off, barriers, pit lane, markings. */
import * as THREE from 'three';
import type { BuiltTrack } from './buildTrack';
import { LINE_COLOURS, SURFACE_IDS, WALL_STYLES, ZONE_BITS, SAUSAGE, bankOffset } from './buildTrack';
import type { WallStyle } from './types';
import { pitOuterIn, pitOuterD, pitCushions, CUSHION_LEN } from './colliders';
import { inGarageRow, garageRooms, garageRow, pointAt, GARAGE } from './garages';
import { TEAMS } from '../data/teams';
import { garageColor } from './garageColors';

type Fn = (i: number) => number;

/**
 * Strip along the track between two lateral offsets (follows elevation and banking).
 * `include(i)` decides whether the segment i→i+1 is emitted.
 */
export function ribbon(t: BuiltTrack, dA: Fn, dB: Fn, yA: Fn, yB: Fn, include: (i: number) => boolean, vScale: number, colors?: (i: number) => readonly [number, number, number]) {
  const n = t.n;
  const pos = new Float32Array((n + 1) * 2 * 3);
  const uv = new Float32Array((n + 1) * 2 * 2);
  const col = colors ? new Float32Array((n + 1) * 2 * 3) : null;
  for (let j = 0; j <= n; j++) {
    const i = j % n;
    const a = dA(i), b = dB(i);
    const o = j * 6;
    pos[o] = t.px[i] + t.nx[i] * a; pos[o + 1] = t.py[i] + yA(i) + bankOffset(t, i, a); pos[o + 2] = t.pz[i] + t.nz[i] * a;
    pos[o + 3] = t.px[i] + t.nx[i] * b; pos[o + 4] = t.py[i] + yB(i) + bankOffset(t, i, b); pos[o + 5] = t.pz[i] + t.nz[i] * b;
    const v = (j * t.spacing) / vScale;
    uv[j * 4] = 0; uv[j * 4 + 1] = v; uv[j * 4 + 2] = 1; uv[j * 4 + 3] = v;
    if (col) { const c = colors!(i); col.set(c, j * 6); col.set(c, j * 6 + 3); }
  }
  const idx: number[] = [];
  for (let j = 0; j < n; j++) {
    if (!include(j)) continue;
    const a = j * 2, b = a + 1, c = a + 2, d = a + 3;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Road surface with lateral subdivisions so the wet/drying shader can use the
 * distance to the racing line (`aLine`).
 */
export function roadGeometry(t: BuiltTrack, across = 6) {
  const n = t.n;
  const cols = across + 1;
  const pos = new Float32Array((n + 1) * cols * 3);
  const uv = new Float32Array((n + 1) * cols * 2);
  const line = new Float32Array((n + 1) * cols);
  for (let j = 0; j <= n; j++) {
    const i = j % n;
    const w = t.hw[i] + 0.05;
    for (let k = 0; k < cols; k++) {
      const d = -w + (2 * w * k) / across;
      const o = j * cols + k;
      pos[o * 3] = t.px[i] + t.nx[i] * d;
      pos[o * 3 + 1] = t.py[i] + 0.02 + bankOffset(t, i, d);
      pos[o * 3 + 2] = t.pz[i] + t.nz[i] * d;
      // metres across / 14 (like the 14 m along): the asphalt keeps its scale where the road is wider (the start
      // straight's grid) instead of being stretched across the whole width
      uv[o * 2] = d / 14 + 0.5; uv[o * 2 + 1] = (j * t.spacing) / 14;
      line[o] = Math.abs(d - t.racing.offset[i]);
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < n; j++) for (let k = 0; k < across; k++) {
    const a = j * cols + k, b = a + 1, c = a + cols, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('aLine', new THREE.BufferAttribute(line, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const all = () => true;
const k = (v: number) => () => v;

export const WALL_HEIGHT: Record<WallStyle, number> = { tecpro: 1.1, concrete: 1.05, paxsa: 3.3, arcade: 4.6, tyres: 1.0 };
/** Height of the tunnel roof's underside above the road (m). */
export const ROOF_Y = 5.6;

/** Merge non-indexed / indexed geometries with the same attributes (position, normal, optional uv / color). */
function mergeGeos(gs: THREE.BufferGeometry[]) {
  const list = gs.map((g) => (g.index ? g.toNonIndexed() : g));
  const names = Object.keys(list[0]?.attributes ?? {}).filter((n) => list.every((g) => g.attributes[n]));
  const out = new THREE.BufferGeometry();
  for (const n of names) {
    const size = list[0].attributes[n].itemSize;
    const arr = new Float32Array(list.reduce((a, g) => a + g.attributes[n].count * size, 0));
    let o = 0;
    for (const g of list) { arr.set(g.attributes[n].array as Float32Array, o); o += g.attributes[n].count * size; }
    out.setAttribute(n, new THREE.BufferAttribute(arr, size));
  }
  if (!out.attributes.normal) out.computeVertexNormals();
  return out;
}

export function buildTrackGeometry(t: BuiltTrack) {
  const kw = t.kerbWidth;
  const hw = (i: number) => t.hw[i];
  const road = roadGeometry(t);
  const linesL = ribbon(t, (i) => hw(i) - 0.28, (i) => hw(i) - 0.02, k(0.03), k(0.03), all, 10);
  const linesR = ribbon(t, (i) => -hw(i) + 0.02, (i) => -hw(i) + 0.28, k(0.03), k(0.03), all, 10);
  const fixRight = !!(t.data.roadUpgrade || t.data.landmarksModel);
  // Right-side strips that run from the inner to the outer edge need reversed winding.
  const rightRibbon = (a: Fn, b: Fn, yA: Fn, yB: Fn, include: (i: number) => boolean, scale: number) =>
    fixRight ? ribbon(t, b, a, yB, yA, include, scale) : ribbon(t, a, b, yA, yB, include, scale);
  const rise = (active: Uint8Array, i: number) =>
    (active[(i - 2 + t.n) % t.n] + active[(i - 1 + t.n) % t.n] + active[i] + active[(i + 1) % t.n]) / 4;
  const innerKerb = (active: Uint8Array) => (i: number) => t.data.roadUpgrade?.kerbs ? 0.02 + 0.006 * rise(active, i) : 0.035;
  const outerKerb = (active: Uint8Array) => (i: number) => t.data.roadUpgrade?.kerbs ? 0.02 + 0.022 * rise(active, i) : 0.08;
  const kerbL = ribbon(t, hw, (i) => hw(i) + kw, innerKerb(t.kerbL), outerKerb(t.kerbL), (i) => t.kerbL[i] === 1, 3);
  const kerbR = rightRibbon((i) => -hw(i), (i) => -hw(i) - kw, innerKerb(t.kerbR), outerKerb(t.kerbR), (i) => t.kerbR[i] === 1, 3);
  const shoulderL = ribbon(t, hw, (i) => hw(i) + kw, k(0.02), k(0.02), (i) => t.kerbL[i] === 0, 14);
  const shoulderR = rightRibbon((i) => -hw(i), (i) => -hw(i) - kw, k(0.02), k(0.02), (i) => t.kerbR[i] === 0, 14);

  const runoff: Record<string, THREE.BufferGeometry[]> = { gravel: [], sand: [], grass: [], paved: [] };
  for (const type of ['gravel', 'sand', 'grass', 'paved'] as const) {
    const id = SURFACE_IDS.indexOf(type);
    runoff[type].push(ribbon(t, (i) => hw(i) + kw, (i) => t.wallL[i], k(0.012), k(0.012), (i) => t.runL[i] === id && !t.wallGapL[i], 8));
    runoff[type].push(rightRibbon((i) => -hw(i) - kw, (i) => -t.wallR[i], k(0.012), k(0.012), (i) => t.runR[i] === id && !t.wallGapR[i], 8));
  }

  const closed = !!t.data.closedBarriers;
  const inTunnel = (i: number) => (t.zoneBits[i] & ZONE_BITS.tunnel) !== 0;
  // closed tunnels: the side walls reach up to the roof (no slot between the wall top and the roof)
  const tunnelWall = (i: number) => closed && (inTunnel(i) || inTunnel((i + 1) % t.n));
  const walls: Partial<Record<WallStyle, THREE.BufferGeometry[]>> = {};
  WALL_STYLES.forEach((style, sid) => {
    const H0 = WALL_HEIGHT[style];
    const H = (i: number) => (tunnelWall(i) ? Math.max(H0, ROOF_Y + 0.3) : H0);
    const th = style === 'paxsa' ? 0.7 : style === 'tyres' ? 0.9 : 0.5;
    const incL = (i: number) => t.wallStyleL[i] === sid && !t.wallGapL[i];
    const incR = (i: number) => t.wallStyleR[i] === sid && !t.wallGapR[i];
    let any = false;
    for (let i = 0; i < t.n && !any; i++) any = incL(i) || incR(i);
    if (!any) return;
    // closed barriers: the faces start 0.3 m below the road so they never float above a dip of the ground
    const y0 = closed ? -0.3 : 0;
    walls[style] = [
      ribbon(t, (i) => t.wallL[i], (i) => t.wallL[i], k(y0), H, incL, H0 * 4),
      ribbon(t, (i) => -t.wallR[i], (i) => -t.wallR[i], k(y0), H, incR, H0 * 4),
      ribbon(t, (i) => t.wallL[i] + th, (i) => t.wallL[i] + th, k(y0), H, incL, H0 * 4),
      ribbon(t, (i) => -t.wallR[i] - th, (i) => -t.wallR[i] - th, k(y0), H, incR, H0 * 4),
      ribbon(t, (i) => t.wallL[i], (i) => t.wallL[i] + th, H, H, incL, 6),
      rightRibbon((i) => -t.wallR[i], (i) => -t.wallR[i] - th, H, H, incR, 6),
    ];
  });
  const fenced = (st: number) => st === WALL_STYLES.indexOf('concrete') || st === WALL_STYLES.indexOf('tecpro') || st === WALL_STYLES.indexOf('tyres');
  const fenceL = ribbon(t, (i) => t.wallL[i] + 0.15, (i) => t.wallL[i] + 0.15, k(1.05), k(3.8), (i) => fenced(t.wallStyleL[i]) && !t.wallGapL[i], 2.75);
  const fenceR = ribbon(t, (i) => -t.wallR[i] - 0.15, (i) => -t.wallR[i] - 0.15, k(1.05), k(3.8), (i) => fenced(t.wallStyleR[i]) && !t.wallGapR[i], 2.75);
  // closed barriers: one continuous roof (the old Chorsu roof had open light shafts)
  const roofed = (i: number) => inTunnel(i) && (closed || t.data.theme !== 'chorsu' || i % 9 < 6);
  const roof = ribbon(t, (i) => t.wallL[i] + 0.7, (i) => -t.wallR[i] - 0.7, k(ROOF_Y), k(ROOF_Y), roofed, 6);
  const roofTop = ribbon(t, (i) => -t.wallR[i] - 0.7, (i) => t.wallL[i] + 0.7, k(ROOF_Y + 0.3), k(ROOF_Y + 0.3), roofed, 6);
  // ground skirt: from just inside every barrier to 6 m behind it, sloping down into the terrain (no edge of
  // the world next to a barrier, no gap under it); on the pit side it starts at the lane's outer wall
  let skirtL: THREE.BufferGeometry | null = null, skirtR: THREE.BufferGeometry | null = null;
  if (closed) {
    const p = t.pit;
    const base = (i: number, side: 1 | -1) => (p && p.side === side && p.mode[i] ? Math.max(side > 0 ? t.wallL[i] : t.wallR[i], p.outer[i] + 0.4) : side > 0 ? t.wallL[i] : t.wallR[i]);
    skirtL = ribbon(t, (i) => base(i, 1) - 0.3, (i) => base(i, 1) + 6.5, k(0.0), k(-0.26), all, 8);
    skirtR = ribbon(t, (i) => -base(i, -1) - 6.5, (i) => -base(i, -1) + 0.3, k(-0.26), k(0.0), all, 8);
  }
  const inAriq = (i: number) => (t.zoneBits[i] & ZONE_BITS.ariq) !== 0;
  const ariqL = ribbon(t, (i) => t.wallL[i] - 0.55, (i) => t.wallL[i] - 0.1, k(0.016), k(0.016), inAriq, 4);
  const ariqR = ribbon(t, (i) => -t.wallR[i] + 0.1, (i) => -t.wallR[i] + 0.55, k(0.016), k(0.016), inAriq, 4);

  const raised = t.sausage;
  const sausage = raised ? (() => {
    const edge = (i: number, d: number) => raised.side * (hw(i) + kw + SAUSAGE.gap + d * SAUSAGE.width);
    const y = (i: number) => 0.013 + SAUSAGE.height *
      Math.sin(Math.PI * Math.max(0, Math.min(1, (i - raised.start) / (raised.end - raised.start)))) ** 2;
    const include = (i: number) => i >= raised.start && i < raised.end;
    const strip = (a: number, b: number, yA: Fn, yB: Fn) => {
      const dA = (i: number) => edge(i, a), dB = (i: number) => edge(i, b);
      return raised.side > 0 ? ribbon(t, dA, dB, yA, yB, include, 2)
        : ribbon(t, dB, dA, yB, yA, include, 2);
    };
    return mergeGeos([strip(0, 0.2, k(0.013), y), strip(0.2, 0.8, y, y), strip(0.8, 1, y, k(0.013))]);
  })() : null;
  const racing = racingOverlayGeometry(t);
  return { road, sausage, linesL, linesR, kerbL, kerbR, shoulderL, shoulderR, runoff, walls, fenceL, fenceR, roof, roofTop, ariqL, ariqR, racing, pit: pitGeometry(t), skirtL, skirtR };
}

export function racingOverlayGeometry(t: BuiltTrack) {
  const rl = t.racing;
  return ribbon(t, (i) => rl.offset[i] - 0.35, (i) => rl.offset[i] + 0.35, k(0.045), k(0.045), all, 4, (i) => LINE_COLOURS[rl.colour[i]]);

}

/** Pit lane surface, its edge lines, speed-limit lines, pit boxes and the outer lane wall. */
function pitGeometry(t: BuiltTrack) {
  const p = t.pit;
  if (!p) return null;
  const sd = p.side;
  const inPit = (i: number) => p.mode[i] > 0 && p.mode[(i + 1) % t.n] > 0;
  const laneD = (i: number, off: number) => sd * p.center[i] + off;
  const extended = (p.exitExt ?? 0) > 0;
  const left = (i: number) => !extended ? laneD(i, -5.5) : sd > 0 ? p.laneIn[i] : -p.outer[i];
  const right = (i: number) => !extended ? laneD(i, 5.5) : sd > 0 ? p.outer[i] : -p.laneIn[i];
  const hasLines = (i: number) => {
    const j = (i + 1) % t.n;
    return inPit(i) && (!extended || (right(i) - left(i) > 1 && right(j) - left(j) > 1));
  };
  const lane = ribbon(t, left, right, k(0.025), k(0.025), inPit, 14);
  const lineA = ribbon(t, (i) => extended ? left(i) + 0.2 : laneD(i, -5.3), (i) => extended ? left(i) + 0.45 : laneD(i, -5.05), k(0.032), k(0.032), hasLines, 10);
  const lineB = ribbon(t, (i) => extended ? right(i) - 0.45 : laneD(i, 5.05), (i) => extended ? right(i) - 0.2 : laneD(i, 5.3), k(0.032), k(0.032), hasLines, 10);
  const closed = !!t.data.closedBarriers;
  const j1 = (i: number) => (i + 1) % t.n;
  // closed barriers: the outer wall runs on into the ramp walls (both faces + top, like every barrier)
  // along the garage row the garages' own walls are the boundary (open doors onto the lane)
  const row = (i: number) => inGarageRow(t, i * t.spacing) || inGarageRow(t, j1(i) * t.spacing);
  const outerIn = closed ? (i: number) => pitOuterIn(t, i) && pitOuterIn(t, j1(i)) && !row(i) : (i: number) => inPit(i) && p.mode[i] === 2 && !row(i);
  const oD = closed ? (i: number) => sd * pitOuterD(t, i) : (i: number) => sd * p.outer[i];
  const outerWall = closed
    ? mergeGeos([
      ribbon(t, oD, oD, k(-0.3), k(1.05), outerIn, 4),
      ribbon(t, (i) => oD(i) + sd * 0.5, (i) => oD(i) + sd * 0.5, k(-0.3), k(1.05), outerIn, 4),
      ribbon(t, oD, (i) => oD(i) + sd * 0.5, k(1.05), k(1.05), outerIn, 6),
    ])
    : ribbon(t, (i) => sd * p.outer[i], (i) => sd * p.outer[i], k(0), k(1.05), outerIn, 4);
  // crash cushions on the pit wall ends (yellow / black water-filled blocks)
  let cushions: THREE.BufferGeometry | null = null;
  if (closed) {
    const parts: THREE.BufferGeometry[] = [];
    for (const c of pitCushions(t)) {
      const i = c.i, d0 = p.inner[i], d1 = p.inner[i] + 0.5;
      const yaw = Math.atan2(t.tx[i], t.tz[i]);
      for (let q = 0; q < 4; q++) {
        const along = c.dir * (CUSHION_LEN * (q + 0.5)) / 4;
        const d = sd * (d0 + d1) / 2;
        const g = new THREE.BoxGeometry(0.56, 0.95, CUSHION_LEN / 4 - 0.03);
        const col = q % 2 ? [0.08, 0.08, 0.08] : [1, 0.78, 0.05];
        const cArr = new Float32Array(g.attributes.position.count * 3);
        for (let v = 0; v < g.attributes.position.count; v++) cArr.set(col, v * 3);
        g.setAttribute('color', new THREE.BufferAttribute(cArr, 3));
        g.rotateY(yaw);
        g.translate(t.px[i] + t.nx[i] * d + t.tx[i] * along, t.py[i] + 0.475 + bankOffset(t, i, d), t.pz[i] + t.nz[i] * d + t.tz[i] * along);
        g.deleteAttribute('uv');
        parts.push(g);
      }
    }
    cushions = mergeGeos(parts);
  }
  const quads: number[] = [];
  const quad = (s: number, d0: number, d1: number, l0: number, l1: number) => {
    // (wrap: a bay box just before the line has a negative lap distance — a negative index gave NaN vertices)
    const i = ((Math.floor(s / t.spacing) % t.n) + t.n) % t.n;
    const P = (d: number, a: number) => [t.px[i] + t.nx[i] * d + t.tx[i] * a, t.py[i] + 0.036 + bankOffset(t, i, d), t.pz[i] + t.nz[i] * d + t.tz[i] * a];
    const A = P(d0, l0), B = P(d1, l0), C = P(d1, l1), D = P(d0, l1);
    quads.push(...A, ...C, ...B, ...A, ...D, ...C);
  };
  for (const s of p.limitS) { const i = Math.floor(s / t.spacing) % t.n; quad(s, sd * p.center[i] - 5.5, sd * p.center[i] + 5.5, -0.3, 0.3); }
  // a box in front of each bay's door (the car stops with its nose at the box's front line)
  for (const g of p.garages) for (const off of [-GARAGE.bay, GARAGE.bay]) {
    const bs = g.s + off;
    const i = Math.floor((((bs % t.length) + t.length) % t.length) / t.spacing) % t.n;
    const c = sd * (p.center[i] + 2.6);
    quad(bs, c - 1.6, c - 1.45, -3.2, 3.2);
    quad(bs, c + 1.45, c + 1.6, -3.2, 3.2);
    quad(bs, c - 1.6, c + 1.6, 3.05, 3.2);
    quad(bs, c - 1.6, c + 1.6, -3.2, -3.05);
  }
  const marks = new THREE.BufferGeometry();
  marks.setAttribute('position', new THREE.Float32BufferAttribute(quads, 3));
  marks.computeVertexNormals();
  return { lane, lineA, lineB, outerWall, marks, cushions, garages: garageShells(t) };
}

/** Painted grid boxes behind the start line. */
export function buildGridMarks(t: BuiltTrack) {
  const verts: number[] = [];
  const quad = (i: number, d0: number, d1: number, s0: number, s1: number) => {
    const tx = t.tx[i], tz = t.tz[i], nx = t.nx[i], nz = t.nz[i];
    const P = (d: number, s: number) => [t.px[i] + nx * d + tx * s, t.py[i] + 0.033 + bankOffset(t, i, d), t.pz[i] + nz * d + tz * s];
    const a = P(d0, s0), b = P(d1, s0), c = P(d1, s1), d = P(d0, s1);
    verts.push(...a, ...c, ...b, ...a, ...d, ...c);
  };
  for (const slot of t.grid) {
    const i = Math.floor(slot.s / t.spacing) % t.n;
    const c = slot.d;
    quad(i, c - 1.4, c + 1.4, 2.5, 2.8);
    quad(i, c - 1.4, c - 1.15, 0.6, 2.8);
    quad(i, c + 1.15, c + 1.4, 0.6, 2.8);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.computeVertexNormals();
  return g;
}

/** A strip across the track at sample i (start line, Wing Boost detection lines). */
export function crossStrip(t: BuiltTrack, i: number, len: number, y = 0.034) {
  const hw = t.hw[i];
  const tx = t.tx[i], tz = t.tz[i], nx = t.nx[i], nz = t.nz[i];
  const P = (d: number, s: number) => [t.px[i] + nx * d + tx * s, t.py[i] + y + bankOffset(t, i, d), t.pz[i] + nz * d + tz * s];
  const a = P(-hw, -len / 2), b = P(hw, -len / 2), c = P(hw, len / 2), d = P(-hw, len / 2);
  const U = (hw * 2) / 4.8;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...c, ...b, ...a, ...d, ...c], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, U, 1, U, 0, 0, 0, 0, 1, U, 1], 2));
  g.computeVertexNormals();
  return g;
}

/**
 * Garage shells along the pit lane (procedural pits): open-fronted rooms — front pillars, a lintel over the door,
 * side walls, back wall, roof and a team-coloured band — plus the short wall pieces between garages and the joins
 * to the lane's outer wall. Vertex-coloured, one merged geometry. Faces are exactly where the colliders are.
 */
export function garageShells(t: BuiltTrack): THREE.BufferGeometry | null {
  const rooms = garageRooms(t), p = t.pit;
  if (!rooms.length || !p) return null;
  const sd = p.side, Wd = GARAGE.width / 2, Dr = GARAGE.door / 2, th = GARAGE.wall, H = GARAGE.height, D = GARAGE.depth;
  const parts: THREE.BufferGeometry[] = [];
  /** box between along-lap s0..s1 and unsigned offsets d0..d1, heights y0..y1, oriented with the track at the middle */
  const box = (s0: number, s1: number, d0: number, d1: number, y0: number, y1: number, col: string) => {
    if (Math.abs(s1 - s0) > 60) return;   // (no garage part is that long: a wrapped lap distance, never drawn)
    const sm = (s0 + s1) / 2, dm = (d0 + d1) / 2;
    const c = pointAt(t, sm, sd * dm);
    const g = new THREE.BoxGeometry(Math.abs(d1 - d0), y1 - y0, Math.abs(s1 - s0));
    const cc = new THREE.Color(col), arr = new Float32Array(g.attributes.position.count * 3);
    for (let v = 0; v < g.attributes.position.count; v++) arr.set([cc.r, cc.g, cc.b], v * 3);
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    g.deleteAttribute('uv');
    g.rotateY(c.yaw);
    g.translate(c.x, c.y + (y0 + y1) / 2, c.z);
    parts.push(g);
  };
  rooms.forEach((r, k) => {
    const team = TEAMS[r.team % TEAMS.length];
    const o = r.outer;
    const Pc = GARAGE.pillar / 2;
    box(r.s - Wd, r.s - Dr, o, o + th, -0.3, H, '#dfe3e8');            // front pillars
    box(r.s + Dr, r.s + Wd, o, o + th, -0.3, H, '#dfe3e8');
    box(r.s - Pc, r.s + Pc, o, o + th, -0.3, H, '#dfe3e8');              // centre pillar between the two bays
    box(r.s - Dr, r.s + Dr, o, o + th, 5.4, H, '#dfe3e8');               // lintel over the doors
    box(r.s - Dr, r.s + Dr, o - 0.02, o + th, 5.9, 6.9, garageColor(team).primary);   // team band on the lintel
    // two roller doors, rolled up: the drum housing under the lintel and the guide rails down the pillars
    for (const [a, b] of [[r.s - Dr, r.s - Pc], [r.s + Pc, r.s + Dr]]) {
      box(a, b, o + th, o + th + 0.55, 4.85, 5.4, '#7d848e');
      box(a, a + 0.12, o + th, o + th + 0.14, -0.3, 4.85, '#9aa1ab');
      box(b - 0.12, b, o + th, o + th + 0.14, -0.3, 4.85, '#9aa1ab');
      box(a + 0.15, b - 0.15, o + th + 0.5, o + th + 0.56, 4.7, 4.85, '#c4c9cf');   // the door's bottom slat
    }
    // a low partition between the bays at the back half of the garage
    box(r.s - 0.08, r.s + 0.08, o + D - 4.5, o + D, -0.3, 2.2, '#bcc3cb');
    box(r.s - Wd, r.s - Wd + th, o, o + D, -0.3, H, '#d3d8de');          // side walls
    box(r.s + Wd - th, r.s + Wd, o, o + D, -0.3, H, '#d3d8de');
    box(r.s - Wd, r.s + Wd, o + D, o + D + th, -0.3, H, '#cdd2d8');      // back wall
    box(r.s - Wd - 0.3, r.s + Wd + 0.3, o - 0.6, o + D + th, H, H + 0.5, '#262b35');   // roof
    const next = rooms[k + 1];
    // (the row may run over the start / finish line: s wraps from the lap length back to 0 — measured along the
    // lap, not as a raw difference, or this short wall piece became one box the length of the whole lap)
    if (next) {
      const s0 = r.s + Wd;
      let s1 = next.s - Wd;
      if (s1 < s0 - t.length / 2) s1 += t.length;
      if (s1 - s0 > 0.01 && s1 - s0 < 50) box(s0, s1, o, o + th, -0.3, H, '#c6ccd3');
    }
  });
  // joins to the lane's outer wall at both ends of the row
  const row = garageRow(t)!;
  const iA = Math.floor(row[0] / t.spacing), iB = Math.ceil(row[1] / t.spacing);
  const oA = p.outer[((iA % t.n) + t.n) % t.n], oB = p.outer[iB % t.n];
  box(iA * t.spacing, row[0], oA, oA + 0.5, -0.3, 1.05, '#bfc4ca');
  box(row[1], iB * t.spacing, oB, oB + 0.5, -0.3, 1.05, '#bfc4ca');
  return mergeGeos(parts);
}
