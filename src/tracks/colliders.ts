/**
 * Wall colliders for circuits drawn from a 3D model.
 *
 * The barriers there are real meshes (category wall + fence), so the collision has to sit exactly on their
 * track-facing faces — not on an offset of the spline. scripts/track-measure/colliders.mjs casts rays from the
 * centre line (every metre, both sides) against the barrier footprints *after* the 0.5 m widening shift, joins
 * the hits into polylines and simplifies them (≤ 2 cm). The result lives in TrackData.colliders.
 *
 * At runtime the segments become a Rapier trimesh of vertical strips (physics/world.ts) that resolves wall contacts
 * for every car; buildTrack also derives wallL/wallR from the same segments (racing line, AI, kerbs, cameras).
 * carWallContact below is the swept reference check used by the collision tests (npm run test:collision).
 */
import { GARAGE, garageRooms, garageRow, inGarageRow, pointAt, frameAt } from './garages';
import type { BuiltTrack } from './buildTrack';

export interface ColliderSet {
  height: number;
  /** segment arrays: start (ax, az), end (bx, bz), unit normal towards the track (nx, nz) */
  ax: Float32Array; az: Float32Array; bx: Float32Array; bz: Float32Array; nx: Float32Array; nz: Float32Array;
  count: number;
  cell: number;
  grid: Map<number, number[]>;
}

const CELL = 8;
const key = (gx: number, gz: number) => (gx + 4096) * 8192 + (gz + 4096);

/** Index the polylines of TrackData.colliders (normals oriented towards the nearest centre-line sample). */
export function buildColliders(lines: number[][], height: number, cx: Float32Array, cz: Float32Array, facing?: number[], hints?: ([number, number] | undefined)[]): ColliderSet {
  let count = 0;
  for (const l of lines) count += Math.max(0, l.length / 2 - 1);
  const ax = new Float32Array(count), az = new Float32Array(count), bx = new Float32Array(count), bz = new Float32Array(count);
  const nx = new Float32Array(count), nz = new Float32Array(count);
  // centre samples on a coarse grid for "which side is the track"
  const cg = new Map<number, number[]>();
  for (let i = 0; i < cx.length; i++) { const k = key(Math.floor(cx[i] / 25), Math.floor(cz[i] / 25)); (cg.get(k) ?? cg.set(k, []).get(k)!).push(i); }
  const nearestCentre = (x: number, z: number) => {
    let best = -1, bd = Infinity;
    const gx = Math.floor(x / 25), gz = Math.floor(z / 25);
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const i of cg.get(key(gx + a, gz + b)) ?? []) {
      const d = (cx[i] - x) ** 2 + (cz[i] - z) ** 2; if (d < bd) { bd = d; best = i; }
    }
    return best;
  };
  const grid = new Map<number, number[]>();
  let s = 0;
  for (let li = 0; li < lines.length; li++) {
    const l = lines[li];
    const away = facing?.[li] === -1;   // a face that looks away from the centre line (pit wall, lane side)
    for (let k = 0; k + 3 < l.length; k += 2) {
      const x1 = l[k], z1 = l[k + 1], x2 = l[k + 2], z2 = l[k + 3];
      const len = Math.hypot(x2 - x1, z2 - z1) || 1;
      let px = -(z2 - z1) / len, pz = (x2 - x1) / len;
      const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
      const c = nearestCentre(mx, mz);
      const hint = hints?.[li];
      if (hint) { if (hint[0] * px + hint[1] * pz < 0) { px = -px; pz = -pz; } }
      else if (c >= 0 && ((cx[c] - mx) * px + (cz[c] - mz) * pz < 0) !== away) { px = -px; pz = -pz; }
      ax[s] = x1; az[s] = z1; bx[s] = x2; bz[s] = z2; nx[s] = px; nz[s] = pz;
      // register in every cell the segment passes (segments are short: ≤ a few metres)
      const steps = Math.max(1, Math.ceil(len / (CELL * 0.5)));
      const seen = new Set<number>();
      for (let t = 0; t <= steps; t++) {
        const kk = key(Math.floor((x1 + ((x2 - x1) * t) / steps) / CELL), Math.floor((z1 + ((z2 - z1) * t) / steps) / CELL));
        if (seen.has(kk)) continue;
        seen.add(kk);
        (grid.get(kk) ?? grid.set(kk, []).get(kk)!).push(s);
      }
      s++;
    }
  }
  return { height, ax, az, bx, bz, nx, nz, count: s, cell: CELL, grid };
}

/** Segments near (x, z) within r metres (cell lookup; may contain a few extra). */
export function nearbySegments(c: ColliderSet, x: number, z: number, r: number, out: number[]) {
  out.length = 0;
  const g0x = Math.floor((x - r) / c.cell), g1x = Math.floor((x + r) / c.cell);
  const g0z = Math.floor((z - r) / c.cell), g1z = Math.floor((z + r) / c.cell);
  for (let gx = g0x; gx <= g1x; gx++) for (let gz = g0z; gz <= g1z; gz++) {
    const list = c.grid.get(key(gx, gz));
    if (list) for (const s of list) if (!out.includes(s)) out.push(s);
  }
  return out;
}

/** Distance along the ray (ox, oz) + t·(dx, dz) to the first collider segment, or Infinity. */
export function rayToWall(c: ColliderSet, ox: number, oz: number, dx: number, dz: number, maxT: number) {
  let best = Infinity;
  const tmp: number[] = [];
  for (let t0 = 0; t0 < maxT; t0 += c.cell) {
    nearbySegments(c, ox + dx * (t0 + c.cell / 2), oz + dz * (t0 + c.cell / 2), c.cell, tmp);
    for (const s of tmp) {
      const ex = c.bx[s] - c.ax[s], ez = c.bz[s] - c.az[s];
      const den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const qx = c.ax[s] - ox, qz = c.az[s] - oz;
      const t = (qx * ez - qz * ex) / den;
      const u = (qx * dz - qz * dx) / den;
      if (t > 0 && t < best && u >= -1e-4 && u <= 1 + 1e-4) best = t;
    }
    if (best < t0 + c.cell) break;
  }
  return best <= maxT ? best : Infinity;
}

/** wallL / wallR for every centre sample from the colliders (no wall within 60 m → 60). */
export function wallsFromColliders(t: BuiltTrack, c: ColliderSet) {
  for (let i = 0; i < t.n; i++) {
    const hl = rayToWall(c, t.px[i], t.pz[i], t.nx[i], t.nz[i], 60);
    const hr = rayToWall(c, t.px[i], t.pz[i], -t.nx[i], -t.nz[i], 60);
    t.wallL[i] = Number.isFinite(hl) ? hl : 60;
    t.wallR[i] = Number.isFinite(hr) ? hr : 60;
    t.wallGapL[i] = Number.isFinite(hl) ? 0 : 1;
    t.wallGapR[i] = Number.isFinite(hr) ? 0 : 1;
  }
}

/** Tolerance (m) for "the corner was not behind the face before this step". */
const PREV_TOL = 0.03;

export interface WallContact { depth: number; nx: number; nz: number; px: number; pz: number }
export interface Pose { x: number; z: number; yaw: number }

function corners(p: Pose, hw: number, hl: number, outX: number[], outZ: number[]) {
  const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw), x = p.x, z = p.z;
  // car axes: forward f = (sy, cy), left l = (cy, -sy); corners FL, FR, RL, RR, mid-left, mid-right
  outX[0] = x + sy * hl + cy * hw; outZ[0] = z + cy * hl - sy * hw;
  outX[1] = x + sy * hl - cy * hw; outZ[1] = z + cy * hl + sy * hw;
  outX[2] = x - sy * hl + cy * hw; outZ[2] = z - cy * hl - sy * hw;
  outX[3] = x - sy * hl - cy * hw; outZ[3] = z - cy * hl + sy * hw;
  outX[4] = x + cy * hw; outZ[4] = z - sy * hw;
  outX[5] = x - cy * hw; outZ[5] = z + sy * hw;
}
const cX = [0, 0, 0, 0, 0, 0], cZ = [0, 0, 0, 0, 0, 0], pX = [0, 0, 0, 0, 0, 0], pZ = [0, 0, 0, 0, 0, 0];
const inside = (p: Pose, hw: number, hl: number, x: number, z: number, tol: number) => {
  const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw), lx = x - p.x, lz = z - p.z;
  return Math.abs(lx * sy + lz * cy) < hl - tol && Math.abs(lx * cy - lz * sy) < hw - tol;
};

/**
 * Oriented-rectangle car (half width hw, half length hl) moving from pose `prev` to `now` against the wall
 * segments. Swept and one-sided: a corner only collides with a face it was in front of before this step, and a
 * barrier end only if it was outside the car before — so thin barrier ends or the far side of a wall never grab
 * the car. Returns the deepest contact (push the car along n by depth) or null.
 */
export function carWallContact(c: ColliderSet, now: Pose, prev: Pose, hw: number, hl: number, tmp: number[]): WallContact | null {
  corners(now, hw, hl, cX, cZ);
  corners(prev, hw, hl, pX, pZ);
  const sy = Math.sin(now.yaw), cy = Math.cos(now.yaw);
  nearbySegments(c, now.x, now.z, hl + 2, tmp);
  let best: WallContact | null = null;
  for (const s of tmp) {
    const ax = c.ax[s], az = c.az[s], ex = c.bx[s] - ax, ez = c.bz[s] - az;
    const len2 = ex * ex + ez * ez || 1;
    const nx = c.nx[s], nz = c.nz[s];
    for (let k = 0; k < 6; k++) {
      const qx = cX[k] - ax, qz = cZ[k] - az;
      const depth = -(qx * nx + qz * nz);
      if (depth <= 0) continue;
      const before = -((pX[k] - ax) * nx + (pZ[k] - az) * nz);
      if (before > PREV_TOL) continue;                         // was already behind it: not this face
      // where along the face the corner crossed (between its old and new position)
      const tCross = before >= 0 ? 0 : -before / (depth - before);
      const ix = pX[k] + (cX[k] - pX[k]) * tCross - ax, iz = pZ[k] + (cZ[k] - pZ[k]) * tCross - az;
      const u = (ix * ex + iz * ez) / len2;
      if (u < 0 || u > 1) continue;
      if (!best || depth > best.depth) best = { depth, nx, nz, px: cX[k], pz: cZ[k] };
    }
    // a barrier end poking into the car's side (convex ends)
    for (let e = 0; e < 2; e++) {
      const px = e ? c.bx[s] : ax, pz = e ? c.bz[s] : az;
      if (!inside(now, hw, hl, px, pz, 0) || inside(prev, hw, hl, px, pz, PREV_TOL)) continue;
      const lx = px - now.x, lz = pz - now.z;
      const f = lx * sy + lz * cy, l = lx * cy - lz * sy;
      const dl = hw - Math.abs(l), df = hl - Math.abs(f);
      const d = Math.min(dl, df);
      const dirX = dl < df ? -Math.sign(l) * cy : -Math.sign(f) * sy;
      const dirZ = dl < df ? Math.sign(l) * sy : -Math.sign(f) * cy;
      if (d > 0 && (!best || d > best.depth)) best = { depth: d, nx: dirX, nz: dirZ, px, pz };
    }
  }
  return best;
}

/**
 * Circuits whose walls are drawn from the spline (wallL / wallR + the pit lane walls): the colliders are exactly
 * those drawn faces, so collision and visuals use the same positions there too.
 */
export function proceduralColliders(t: BuiltTrack): ColliderSet {
  const lines: number[][] = [], facing: number[] = [];
  const P = (i: number, d: number) => [t.px[i] + t.nx[i] * d, t.pz[i] + t.nz[i] * d];
  for (const side of [1, -1]) {
    const gap = side > 0 ? t.wallGapL : t.wallGapR, w = side > 0 ? t.wallL : t.wallR;
    let start = 0;
    for (let i = 0; i < t.n; i++) if (gap[i]) { start = i + 1; break; }
    let cur: number[] = [];
    for (let k = 0; k <= t.n; k++) {
      const i = (start + k) % t.n;
      cur.push(...P(i, w[i] * side));
      if (gap[i] || k === t.n) { if (cur.length >= 4) { lines.push(cur); facing.push(1); } cur = gap[i] ? [] : cur; }
    }
  }
  const hints: ([number, number] | undefined)[] = [];
  const p = t.pit;
  const closed = !!t.data.closedBarriers;
  const rooms = garageRooms(t);
  if (p) {
    const sd = p.side;
    let lane: number[] = [], outer: number[] = [];
    const flush = () => { if (lane.length >= 4) { lines.push(lane); facing.push(-1); } if (outer.length >= 4) { lines.push(outer); facing.push(1); } lane = []; outer = []; };
    for (let k = 0; k <= t.n; k++) {
      const i = k % t.n;
      if (p.mode[i] === 2) lane.push(...P(i, sd * (p.inner[i] + 0.5)));
      else if (lane.length) { if (lane.length >= 4) { lines.push(lane); facing.push(-1); } lane = []; }
      // closed: the lane's outer wall continues into the ramp walls (no hole where the pit wall begins / ends);
      // along the garage row the garages' own walls take over (open doors onto the lane)
      const rowHere = rooms.length > 0 && inGarageRow(t, i * t.spacing);
      if ((closed ? pitOuterIn(t, i) : p.mode[i] === 2) && !rowHere) outer.push(...P(i, sd * pitOuterD(t, i)));
      else if (outer.length) { if (outer.length >= 4) { lines.push(outer); facing.push(1); } outer = []; }
    }
    flush();
    // garages: open-fronted rooms (front pillars, side walls, back wall) and the short wall pieces between them;
    // the lane's outer wall joins the row at both ends
    if (rooms.length) {
      const Wd = GARAGE.width / 2, Dr = GARAGE.door / 2;
      const Q = (sAlong: number, d: number) => { const q = pointAt(t, sAlong, d); return [q.x, q.z]; };
      const seg = (a: number[], b: number[], f: number, hint?: [number, number]) => { lines.push([...a, ...b]); facing.push(f); if (hint) hints[lines.length - 1] = hint; };
      const tan = (sAlong: number) => { const f = frameAt(t, sAlong); return [f.tx, f.tz] as [number, number]; };
      const row = garageRow(t)!;
      const oAt = (sAlong: number) => sd * p.outer[Math.round(((sAlong % t.length) + t.length) % t.length / t.spacing) % t.n];
      // joins: last outer-wall sample before the row → row start; row end → first sample after it
      const iA = Math.floor(row[0] / t.spacing), iB = Math.ceil(row[1] / t.spacing);
      seg(P(((iA % t.n) + t.n) % t.n, sd * pitOuterD(t, ((iA % t.n) + t.n) % t.n)), Q(row[0], oAt(row[0])), 1);
      seg(Q(row[1], oAt(row[1])), P(iB % t.n, sd * pitOuterD(t, iB % t.n)), 1);
      rooms.forEach((r, k) => {
        const o = sd * r.outer, back = sd * (r.outer + GARAGE.depth);
        seg(Q(r.s - Wd, o), Q(r.s - Dr, o), 1);
        seg(Q(r.s + Dr, o), Q(r.s + Wd, o), 1);
        const ta = tan(r.s);
        // side walls: their inner faces (the walls are GARAGE.wall thick, inside the room's width)
        const Wi = Wd - GARAGE.wall;
        seg(Q(r.s - Wi, o), Q(r.s - Wi, back), 1, [ta[0], ta[1]]);
        seg(Q(r.s + Wi, o), Q(r.s + Wi, back), 1, [-ta[0], -ta[1]]);
        seg(Q(r.s - Wd + GARAGE.wall, back), Q(r.s + Wd - GARAGE.wall, back), 1);
        const next = rooms[k + 1];
        if (next) seg(Q(r.s + Wd, o), Q(next.s - Wd, sd * next.outer), 1);
      });
    }
    // closed: crash cushions on both ends of the pit wall (flush with its faces, a front cap facing the traffic)
    if (closed) for (const c of pitCushions(t)) {
      const i = c.i, a = c.dir * CUSHION_LEN;
      const Q = (d: number, along: number) => [t.px[i] + t.nx[i] * d + t.tx[i] * along, t.pz[i] + t.nz[i] * d + t.tz[i] * along];
      const dIn = sd * p.inner[i], dOut = sd * (p.inner[i] + 0.5);
      lines.push([...Q(dIn, 0), ...Q(dIn, a)]); facing.push(1);
      lines.push([...Q(dOut, 0), ...Q(dOut, a)]); facing.push(-1);
      lines.push([...Q(dIn, a), ...Q(dOut, a)]); facing.push(1); hints[lines.length - 1] = [t.tx[i] * c.dir, t.tz[i] * c.dir];
    }
  }
  hints.length = lines.length;
  return buildColliders(lines, 1.1, t.px, t.pz, facing, hints);
}

/** Length of the crash cushion at each end of the pit wall (m). */
export const CUSHION_LEN = 1.6;

/** Closed barriers: the pit lane's outer wall runs over the lane and its first / last ramp sample. */
export function pitOuterIn(t: BuiltTrack, i: number) {
  const p = t.pit!, m = p.mode;
  const a = m[(i - 1 + t.n) % t.n], b = m[(i + 1) % t.n];
  return m[i] === 2 || (m[i] === 1 && (a === 2 || b === 2));
}
/** Unsigned offset of the pit lane's outer wall (on a ramp sample it meets the ramp's own wall). */
export function pitOuterD(t: BuiltTrack, i: number) {
  const p = t.pit!;
  return p.mode[i] === 2 ? p.outer[i] : (p.side > 0 ? t.wallL[i] : t.wallR[i]);
}
/** Both ends of the pit wall: the sample where the wall starts / ends and the direction the cushion points. */
export function pitCushions(t: BuiltTrack) {
  const p = t.pit, out: { i: number; dir: 1 | -1 }[] = [];
  if (!p) return out;
  for (let i = 0; i < t.n; i++) {
    const j = (i + 1) % t.n;
    if (p.mode[i] === 1 && p.mode[j] === 2) out.push({ i: j, dir: -1 });
    if (p.mode[i] === 2 && p.mode[j] === 1) out.push({ i, dir: 1 });
  }
  return out;
}
