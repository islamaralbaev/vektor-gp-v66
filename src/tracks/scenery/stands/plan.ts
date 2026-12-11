/**
 * Grandstand planner (v51). Pure data, no rendering: decides where every stand goes, what type it is and its exact
 * footprint, so that no stand cuts into the road, the pit building, houses, landmarks, the scenery model or another
 * stand — and so that trees and buildings can in turn keep clear of the stands (`standBlocked`).
 *
 * Types (after real circuits):
 *  - main        big roofed main stand on the start straight (Zandvoort-style), many rows
 *  - cantilever  roof rising toward the track on rear columns (Sochi-style)
 *  - umbrella    a row of umbrella-shaped roof lobes (Shanghai-style)
 *  - open        temporary scaffolding stand without a roof (Montreal-style)
 *  - arc         follows the outside of a corner: a quarter or half ring (Barcelona-style)
 *  - angled      a straight stand turned to face a corner
 *
 * A stand is described by its front line (points along the barrier side) and an outward direction at each point;
 * rows step back along the outward direction. Straight and arc stands follow the barrier contour, angled stands are
 * a straight line (tangent at the apex outside a corner, chord on the inside).
 */
import type { BuiltTrack } from '../../buildTrack';
import { getTerrain } from '../../terrain';
import { districtBuildings, districtLandmarks, districtPavilions } from '../chorsuDistrict';
import { MOONLIT_FOOTPRINT } from '../../../data/tracks/moonlit_2026.footprint';
import { WALL_STYLES } from '../../buildTrack';
import { WALL_HEIGHT } from '../../trackGeometry';

export type StandKind = 'main' | 'cantilever' | 'umbrella' | 'open' | 'arc' | 'angled';
export type RoofKind = 'flat' | 'cantilever' | 'umbrella' | 'none';

export interface StandPlan {
  id: number;
  kind: StandKind;
  roof: RoofKind;
  /** open steel structure under the rows instead of a closed concrete body */
  scaffold: boolean;
  wooden: boolean;
  rows: number;
  run: number;      // tread depth per row (m)
  rise: number;     // height per row (m)
  podium: number;   // front wall height below the first row (m)
  /** front line, outward unit vectors, ground height, arc length */
  px: number[]; pz: number[]; ox: number[]; oz: number[]; gy: number[]; s: number[];
  seats: string[];
  label?: string;
  sgn: 1 | -1;
  /** centre sample on the track (for distance culling and tests) */
  i: number;
  depth: number;    // rows * run
  top: number;      // height of the last row above the ground
  cx: number; cz: number; radius: number;
  /** v55: the highest road surface along the stand's front — the stand never sits below the road beside it */
  roadY: number;
  /** v55: lowest allowed ground level of the stand — its first row must look over the barrier / wall in front */
  minBase: number;
}

interface Req { s: number; sgn: 1 | -1; len: number; label?: string; wooden: boolean; main: boolean; corner?: boolean;
  /** v54: a piece of a long straight's stand row — fixed type, tries the other side if this one has no room */
  straight?: StandKind; flip?: boolean }

const GAP = 4.5;           // barrier → stand front
const CLEAR = 2.2;         // minimum distance kept from road slabs / pit / other stands
const SEAT_SCHEMES = [
  ['#1d4fb8', '#f28c1c'],                    // blue / orange
  ['#c8202b', '#f1f1f1'],                    // red / white
  ['#e53935', '#fdd835', '#1e88e5', '#43a047', '#8e24aa'], // multicolour
  ['#0f7c80', '#e7e9ec'],
  ['#5d6b7a', '#9aa6b2'],                    // aluminium benches
  ['#2b2f8f', '#e0e3ea', '#c62828'],
];

const cache = new WeakMap<BuiltTrack, StandPlan[]>();

export function planStands(t: BuiltTrack): StandPlan[] {
  const hit = cache.get(t);
  if (hit) return hit;
  const res = t.data.model ? [] : build(t);
  cache.set(t, res);
  return res;
}

/* ------------------------------------------------------------------ obstacles */

interface Obstacles {
  track: (x: number, z: number, margin: number) => boolean;
  hard: (x: number, z: number, margin: number) => boolean;
}

const wrap = (i: number, n: number) => ((i % n) + n) % n;

function trackTester(t: BuiltTrack) {
  // spatial hash of samples
  const cell = 24;
  const map = new Map<number, number[]>();
  const key = (cx: number, cz: number) => cx * 73856093 ^ cz * 19349663;
  for (let i = 0; i < t.n; i++) {
    const k = key(Math.floor(t.px[i] / cell), Math.floor(t.pz[i] / cell));
    let a = map.get(k);
    if (!a) map.set(k, (a = []));
    a.push(i);
  }
  let maxReach = 0;
  const reachL = new Float32Array(t.n), reachR = new Float32Array(t.n);
  for (let i = 0; i < t.n; i++) {
    let l = t.wallL[i], r = t.wallR[i];
    const pit = t.pit;
    if (pit && pit.mode[i]) {
      const far = pit.outer[i] + (pit.mode[i] === 2 ? 34 : 6);
      if (pit.side === 1) l = Math.max(l, far); else r = Math.max(r, far);
    }
    reachL[i] = l; reachR[i] = r;
    maxReach = Math.max(maxReach, l, r);
  }
  const span = Math.ceil((maxReach + 12) / cell);
  return (x: number, z: number, margin: number) => {
    const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
    const along0 = t.spacing * 0.75;
    for (let a = -span; a <= span; a++) for (let b = -span; b <= span; b++) {
      const list = map.get(key(cx + a, cz + b));
      if (!list) continue;
      for (const i of list) {
        const dx = x - t.px[i], dz = z - t.pz[i];
        const along = dx * t.tx[i] + dz * t.tz[i];
        if (Math.abs(along) > along0 + margin) continue;
        const side = dx * t.nx[i] + dz * t.nz[i];
        if (side < reachL[i] + margin && side > -reachR[i] - margin) return true;
      }
    }
    return false;
  };
}

function footprintGrid(fp: { cell: number; x0: number; z0: number; w: number; h: number; first: boolean; runs: string }) {
  const grid = new Uint8Array(fp.w * fp.h);
  let v = fp.first ? 1 : 0, p = 0;
  for (const r of fp.runs.split(',')) { const n = +r; if (v) grid.fill(1, p, p + n); p += n; v ^= 1; }
  return (x: number, z: number, margin: number) => {
    const c0 = Math.floor((x - margin - fp.x0) / fp.cell), c1 = Math.floor((x + margin - fp.x0) / fp.cell);
    const r0 = Math.floor((z - margin - fp.z0) / fp.cell), r1 = Math.floor((z + margin - fp.z0) / fp.cell);
    for (let r = Math.max(0, r0); r <= Math.min(fp.h - 1, r1); r++)
      for (let c = Math.max(0, c0); c <= Math.min(fp.w - 1, c1); c++) if (grid[r * fp.w + c]) return true;
    return false;
  };
}

const FOOTPRINTS: Record<string, typeof MOONLIT_FOOTPRINT> = { moonlit_2026: MOONLIT_FOOTPRINT };

function inRect(l: { x: number; z: number; rot?: number; w?: unknown; h?: unknown }, x: number, z: number, margin: number) {
  const rot = l.rot ?? 0, w = (l.w as number) ?? 100, h = (l.h as number) ?? 100;
  const dx = x - l.x, dz = z - l.z;
  const lz = dx * Math.sin(rot) + dz * Math.cos(rot);
  const lx = dx * Math.cos(rot) - dz * Math.sin(rot);
  return Math.abs(lz) < w / 2 + margin && Math.abs(lx) < h / 2 + margin;
}

function obstacles(t: BuiltTrack): Obstacles {
  const track = trackTester(t);
  const fp = FOOTPRINTS[t.data.id] && t.data.landmarksModel ? footprintGrid(FOOTPRINTS[t.data.id]) : null;
  const lms = t.data.theme === 'chorsu' ? districtLandmarks(t) : (t.data.landmarks ?? []);
  const pav = districtPavilions(t);
  const isChorsu = t.data.theme === 'chorsu';
  const hard = (x: number, z: number, margin: number) => {
    if (fp && fp(x, z, margin)) return true;
    for (const l of lms) {
      if (l.kind === 'water' || l.kind === 'yachts') { if (inRect(l, x, z, margin)) return true; continue; }
      const r = Number(l.radius ?? (l.kind === 'madrasah' || l.kind === 'imamComplex' ? 55 : l.kind === 'bridge' ? 0 : 24));
      if (r > 0 && Math.hypot(x - l.x, z - l.z) < r + margin) return true;
    }
    for (const p of pav) if (Math.hypot(x - p.x, z - p.z) < p.radius + 4 + margin) return true;
    if (isChorsu) {
      // the big domes of the old bazaar (legacy map) stay untouched
      for (const l of t.data.landmarks ?? []) if ((l.kind === 'mainDome' || l.kind === 'smallDome') && Math.hypot(x - l.x, z - l.z) < Number(l.radius ?? 40) + margin) return true;
    }
    return false;
  };
  return { track, hard };
}

/* ------------------------------------------------------------------ geometry of a request */

function idxAt(t: BuiltTrack, s: number) { return wrap(Math.round(s / t.spacing), t.n); }

/** heading change (rad) over [s0, s1], left turns positive */
function turnOver(t: BuiltTrack, s0: number, s1: number) {
  let sum = 0;
  for (let s = s0; s < s1; s += t.spacing) sum += t.curv[idxAt(t, s)] * t.spacing;
  return sum;
}

function wallAt(t: BuiltTrack, i: number, sgn: number) {
  let w = sgn > 0 ? t.wallL[i] : t.wallR[i];
  const pit = t.pit;
  if (pit && pit.mode[i] && pit.side === sgn) w = Math.max(w, pit.outer[i] + (pit.mode[i] === 2 ? 34 : 6));
  return w;
}

interface Shape { px: number[]; pz: number[]; ox: number[]; oz: number[] }

/** front line following the barrier contour at a constant offset */
function contour(t: BuiltTrack, s0: number, s1: number, sgn: number, extra: number): Shape {
  let d = 0;
  for (let s = s0; s <= s1; s += t.spacing) d = Math.max(d, wallAt(t, idxAt(t, s), sgn));
  d += GAP + extra;
  const sh: Shape = { px: [], pz: [], ox: [], oz: [] };
  const steps = Math.max(2, Math.round((s1 - s0) / 3));
  for (let k = 0; k <= steps; k++) {
    const i = idxAt(t, s0 + ((s1 - s0) * k) / steps);
    const ox = t.nx[i] * sgn, oz = t.nz[i] * sgn;
    sh.px.push(t.px[i] + ox * d); sh.pz.push(t.pz[i] + oz * d); sh.ox.push(ox); sh.oz.push(oz);
  }
  return sh;
}

/** straight front line from A to B (outward chosen away from the track side `sgn` at the middle sample) */
function line(ax: number, az: number, bx: number, bz: number, refX: number, refZ: number): Shape {
  const L = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / L, uz = (bz - az) / L;
  let ox = -uz, oz = ux;
  if (ox * refX + oz * refZ < 0) { ox = -ox; oz = -oz; }
  const sh: Shape = { px: [], pz: [], ox: [], oz: [] };
  const steps = Math.max(2, Math.round(L / 3));
  for (let k = 0; k <= steps; k++) { sh.px.push(ax + ((bx - ax) * k) / steps); sh.pz.push(az + ((bz - az) * k) / steps); sh.ox.push(ox); sh.oz.push(oz); }
  return sh;
}

function shift(sh: Shape, d: number): Shape {
  return { px: sh.px.map((x, k) => x + sh.ox[k] * d), pz: sh.pz.map((z, k) => z + sh.oz[k] * d), ox: sh.ox, oz: sh.oz };
}

/** trims a shape to the middle `frac` of its points */
function trim(sh: Shape, frac: number): Shape {
  const n = sh.px.length, keep = Math.max(3, Math.round(n * frac)), a = Math.floor((n - keep) / 2);
  const cut = (v: number[]) => v.slice(a, a + keep);
  return { px: cut(sh.px), pz: cut(sh.pz), ox: cut(sh.ox), oz: cut(sh.oz) };
}

/** do neighbouring rows fold over each other (inside of a tight bend)? */
function folds(sh: Shape, depth: number) {
  for (let k = 1; k < sh.px.length; k++) {
    const fx = sh.px[k] - sh.px[k - 1], fz = sh.pz[k] - sh.pz[k - 1];
    const bx = sh.px[k] + sh.ox[k] * depth - (sh.px[k - 1] + sh.ox[k - 1] * depth);
    const bz = sh.pz[k] + sh.oz[k] * depth - (sh.pz[k - 1] + sh.oz[k - 1] * depth);
    if (fx * bx + fz * bz < 0.3 * (fx * fx + fz * fz)) return true;
  }
  return false;
}

/* ------------------------------------------------------------------ planner */

interface Accepted { pts: Float32Array; plan: StandPlan }

function samples(sh: Shape, depth: number, front: number) {
  const out: number[] = [];
  const us: number[] = [];
  for (let u = front; u < depth + 1; u += 3) us.push(u);
  us.push(depth + 1);
  for (let k = 0; k < sh.px.length; k++) for (const u of us) out.push(sh.px[k] + sh.ox[k] * u, sh.pz[k] + sh.oz[k] * u);
  // between the points of a long segment as well
  for (let k = 1; k < sh.px.length; k++) {
    const mx = (sh.px[k] + sh.px[k - 1]) / 2, mz = (sh.pz[k] + sh.pz[k - 1]) / 2;
    const ox = (sh.ox[k] + sh.ox[k - 1]) / 2, oz = (sh.oz[k] + sh.oz[k - 1]) / 2;
    for (const u of us) out.push(mx + ox * u, mz + oz * u);
  }
  return new Float32Array(out);
}

export interface PlanReport { requested: number; placed: number; dropped: { s: number; why: string }[] }
export const lastReports = new Map<string, PlanReport>();

function build(t: BuiltTrack): StandPlan[] {
  const L = t.length;
  const reqs: Req[] = [];
  const objs = t.data.objects?.filter((o) => o.kind === 'grandstand');
  if (objs && objs.length) {
    objs.forEach((o, k) => reqs.push({ s: o.at * L, sgn: o.side === 'right' ? -1 : 1, len: o.length ?? 80, label: o.label, wooden: !!o.wooden, main: k === 0 }));
  } else if (t.data.objects === undefined || objs) {
    t.stands.forEach((st, k) => reqs.push({ s: st.s, sgn: st.side, len: st.length, wooden: t.data.theme === 'forest', main: k === 0, corner: k >= 2 }));
  }
  // extra curved stands on the outside of the biggest bends (hairpins → half rings, 90° corners → quarter rings)
  if (t.data.autoTrackside !== false) {
    const win = 110;
    const cands: { s: number; turn: number }[] = [];
    for (let s = 0; s < L; s += 6) cands.push({ s, turn: turnOver(t, s - win / 2, s + win / 2) });
    cands.sort((a, b) => Math.abs(b.turn) - Math.abs(a.turn));
    const picked: { s: number; turn: number }[] = [];
    const near = (a: number, b: number, d: number) => Math.min(Math.abs(a - b), L - Math.abs(a - b)) < d;
    for (const c of cands) {
      if (Math.abs(c.turn) < 60 * Math.PI / 180 || picked.length >= (L > 4500 ? 3 : 2)) break;
      if (picked.some((p) => near(p.s, c.s, 260)) || reqs.some((r) => near(r.s, c.s, r.len / 2 + 90))) continue;
      if (c.s < 250 || c.s > L - 250) continue; // keep the start straight to the main stand
      picked.push(c);
    }
    for (const c of picked) reqs.push({ s: c.s, sgn: c.turn > 0 ? -1 : 1, len: 100, wooden: t.data.theme === 'forest', main: false, corner: true });
  }
  // v54: the long straights (the main overtaking zones) get a row of stands along 600–900 m, in pieces of ~130 m
  if (t.data.autoTrackside !== false) {
    const near = (a: number, b: number, d: number) => Math.min(Math.abs(a - b), L - Math.abs(a - b)) < d;
    // straight = less than ~7° of heading change over 80 m (gentle kinks stay part of the straight)
    const straight = (s: number) => Math.abs(turnOver(t, s - 40, s + 40)) < 0.12;
    let s0 = 0;
    while (s0 < L && straight(s0)) s0 += 5;
    const runs: [number, number][] = [];
    let a = -1;
    for (let k = 0; k <= L; k += 5) {
      const s = s0 + k;
      if (straight(s)) { if (a < 0) a = s; } else if (a >= 0) { runs.push([a, s]); a = -1; }
    }
    if (a >= 0) runs.push([a, s0 + L]);
    // the overtaking (moving-wing) zones are the main straights by definition
    for (const [za, zb] of t.wingZones) { const e = zb >= za ? zb : zb + L; if (!runs.some(([x, y]) => near((x + y) / 2, (za + e) / 2, 150))) runs.push([za, e]); }
    let style = 0;
    for (const [ra, rb] of runs.sort((x, y) => (y[1] - y[0]) - (x[1] - x[0])).slice(0, 3)) {
      const usable = rb - ra - 20;
      if (usable < 200) continue;
      const total = Math.min(900, usable), mid = (ra + rb) / 2;
      const kind: StandKind = style++ % 2 ? 'cantilever' : 'open';
      const piece = 130, gap = 16, n = Math.max(1, Math.floor((total + gap) / (piece + gap)));
      const span = n * piece + (n - 1) * gap;
      // the side away from the pit lane if the straight has one, else the side with more room at its middle
      const im = idxAt(t, mid);
      const sgn: 1 | -1 = t.pit && t.pit.mode[im] ? (t.pit.side === 1 ? -1 : 1) : (t.wallL[im] >= t.wallR[im] ? 1 : -1);
      for (let k = 0; k < n; k++) {
        const s = ((mid - span / 2 + piece / 2 + k * (piece + gap)) % L + L) % L;
        if (reqs.some((r) => !r.straight && near(r.s, s, r.len / 2 + piece / 2 + 6))) continue;
        reqs.push({ s, sgn, len: piece, wooden: t.data.theme === 'forest', main: false, straight: kind, flip: true });
      }
    }
  }
  const ob = obstacles(t);
  const terrain = getTerrain(t);
  const accepted: Accepted[] = [];
  const report: PlanReport = { requested: reqs.length, placed: 0, dropped: [] };
  const otherStand = (x: number, z: number, margin: number) => {
    for (const a of accepted) {
      if (Math.hypot(x - a.plan.cx, z - a.plan.cz) > a.plan.radius + margin + 4) continue;
      for (let q = 0; q < a.pts.length; q += 2) if (Math.abs(a.pts[q] - x) < 3 + margin && Math.abs(a.pts[q + 1] - z) < 3 + margin) return true;
    }
    return false;
  };
  const clear = (sh: Shape, depth: number, front: number) => {
    const pts = samples(sh, depth, front);
    for (let q = 0; q < pts.length; q += 2) {
      const x = pts[q], z = pts[q + 1];
      if (ob.track(x, z, CLEAR)) return 'track';
      if (ob.hard(x, z, 2)) return 'building';
      if (otherStand(x, z, 2)) return 'stand';
    }
    return '';
  };

  let variety = 0;
  const place = (rq: Req, idx: number): boolean => {
    const half = rq.len / 2;
    const s0 = rq.s - half, s1 = rq.s + half;
    const turn = turnOver(t, s0, s1);
    const deg = Math.abs(turn) * 180 / Math.PI;
    const outside = turn * rq.sgn < 0;
    let kind: StandKind;
    let scaffold = false;
    let roof: RoofKind;
    if (rq.main) { kind = 'main'; roof = 'flat'; }
    else if (rq.straight && deg < 18) { kind = rq.straight; roof = kind === 'open' ? 'none' : 'cantilever'; scaffold = kind === 'open'; }
    else if (deg >= 50 && outside) { kind = 'arc'; roof = 'none'; scaffold = variety % 2 === 1; }
    else if (deg >= 18) { kind = 'angled'; roof = variety % 2 ? 'cantilever' : 'none'; scaffold = roof === 'none'; }
    else {
      const cycle: StandKind[] = ['cantilever', 'umbrella', 'open'];
      kind = cycle[variety % 3];
      roof = kind === 'open' ? 'none' : kind === 'umbrella' ? 'umbrella' : 'cantilever';
      scaffold = kind === 'open';
    }
    if (!rq.main && !rq.straight) variety++;
    if (rq.wooden) { scaffold = false; if (roof === 'umbrella') roof = 'cantilever'; }
    const rowsBase = rq.straight ? (kind === 'open' ? 11 : 13) : kind === 'main' ? 24 : kind === 'arc' ? 16 : kind === 'open' ? 13 : kind === 'angled' ? 14 : 18;
    const run = scaffold ? 0.8 : 0.85, rise = scaffold ? 0.4 : 0.46;
    const podium = kind === 'main' ? 2.6 : scaffold ? 1.4 : 2.0;
    const front = roof === 'none' ? -0.5 : -2.5;

    // candidate shape
    const mk = (): Shape => {
      if (kind === 'arc') {
        // stretch the arc over the whole bend (same-sign curvature), at most 2× the requested length
        let a = s0, b = s1;
        const sign = Math.sign(turn);
        for (let k = 0; k < rq.len / 2 && Math.sign(t.curv[idxAt(t, a - 3)]) === sign && Math.abs(t.curv[idxAt(t, a - 3)]) > 0.004; k += 3) a -= 3;
        for (let k = 0; k < rq.len / 2 && Math.sign(t.curv[idxAt(t, b + 3)]) === sign && Math.abs(t.curv[idxAt(t, b + 3)]) > 0.004; k += 3) b += 3;
        return contour(t, a, b, rq.sgn, 0);
      }
      if (kind === 'angled') {
        const c = contour(t, s0, s1, rq.sgn, 0);
        const n = c.px.length, m = Math.floor(n / 2);
        if (outside) {
          // tangent at the apex: the ends turn away from the track, the stand faces into the corner
          const tx = c.px[Math.min(n - 1, m + 1)] - c.px[Math.max(0, m - 1)], tz = c.pz[Math.min(n - 1, m + 1)] - c.pz[Math.max(0, m - 1)];
          const tl = Math.hypot(tx, tz) || 1;
          const hl = Math.min(rq.len, 90) / 2;
          return line(c.px[m] - (tx / tl) * hl, c.pz[m] - (tz / tl) * hl, c.px[m] + (tx / tl) * hl, c.pz[m] + (tz / tl) * hl, c.ox[m], c.oz[m]);
        }
        return line(c.px[0], c.pz[0], c.px[n - 1], c.pz[n - 1], c.ox[m], c.oz[m]);
      }
      return contour(t, s0, s1, rq.sgn, 0);
    };

    let sh = mk();
    let rows = rowsBase;
    let why = '';
    let ok = false;
    // straight stands on the inside of a bend whose rows would fold over: make it a chord instead
    if (folds(sh, rows * run + 1) && kind !== 'angled') {
      const n = sh.px.length, m = Math.floor(n / 2);
      sh = line(sh.px[0], sh.pz[0], sh.px[n - 1], sh.pz[n - 1], sh.ox[m], sh.oz[m]);
      if (kind === 'arc') { kind = 'angled'; }
    }
    // resolve: push outward, then shorten, then lower
    outer: for (const rowsTry of [rows, Math.round(rows * 0.75), Math.round(rows * 0.55)]) {
      for (const frac of [1, 0.8, 0.62, 0.45]) {
        const base = frac < 1 ? trim(sh, frac) : sh;
        if (base.px.length < 3) continue;
        for (let push = 0; push <= 36; push += 3) {
          const cand = push ? shift(base, push) : base;
          if (folds(cand, rowsTry * run + 1)) { why = 'fold'; continue; }
          why = clear(cand, rowsTry * run, front);
          if (!why) { sh = cand; rows = rowsTry; ok = true; break outer; }
          if (why === 'stand' && push > 12) break;
        }
      }
    }
    if (!ok) { report.dropped.push({ s: Math.round(rq.s), why }); return false; }
    // ground heights and arc length
    const gy: number[] = [], sArr: number[] = [];
    let acc = 0;
    for (let k = 0; k < sh.px.length; k++) {
      if (k) acc += Math.hypot(sh.px[k] - sh.px[k - 1], sh.pz[k] - sh.pz[k - 1]);
      sArr.push(acc);
      gy.push(terrain.heightAt(sh.px[k], sh.pz[k]));
    }
    let cx = 0, cz = 0;
    for (let k = 0; k < sh.px.length; k++) { cx += sh.px[k] + sh.ox[k] * rows * run * 0.5; cz += sh.pz[k] + sh.oz[k] * rows * run * 0.5; }
    cx /= sh.px.length; cz /= sh.px.length;
    let radius = 0;
    for (let k = 0; k < sh.px.length; k++) radius = Math.max(radius, Math.hypot(sh.px[k] - cx, sh.pz[k] - cz), Math.hypot(sh.px[k] + sh.ox[k] * rows * run - cx, sh.pz[k] + sh.oz[k] * rows * run - cz));
    const scheme = rq.wooden ? ['#8a5a32', '#a8743f'] : kind === 'main' ? SEAT_SCHEMES[0] : SEAT_SCHEMES[(idx * 7 + 1) % SEAT_SCHEMES.length];
    // highest road point next to the front (nearest sample of each front point, searched around the request)
    let roadY = -Infinity, minBase = -Infinity;
    const span = Math.ceil((sArr[sArr.length - 1] + 200) / t.spacing);
    const i0 = idxAt(t, rq.s);
    for (let k = 0; k < sh.px.length; k += 2) {
      let bi = i0, bd = Infinity;
      for (let j = -span; j <= span; j += 2) { const i = wrap(i0 + j, t.n); const d = (t.px[i] - sh.px[k]) ** 2 + (t.pz[i] - sh.pz[k]) ** 2; if (d < bd) { bd = d; bi = i; } }
      roadY = Math.max(roadY, t.py[bi]);
      // a tall wall in front (Chorsu's paxsa / arcade walls) must not hide the lower rows
      const wh = WALL_HEIGHT[WALL_STYLES[(rq.sgn > 0 ? t.wallStyleL : t.wallStyleR)[bi]] ?? 'tecpro'] ?? 1.1;
      minBase = Math.max(minBase, t.py[bi] + wh + 0.35 - podium);
    }
    const plan: StandPlan = {
      id: accepted.length, kind, roof, scaffold, wooden: rq.wooden, rows, run, rise, podium,
      px: sh.px, pz: sh.pz, ox: sh.ox, oz: sh.oz, gy, s: sArr, seats: scheme, label: rq.label, sgn: rq.sgn,
      i: idxAt(t, rq.s), depth: rows * run, top: podium + rows * rise, cx, cz, radius: radius + 4, roadY, minBase,
    };
    accepted.push({ pts: samples(sh, rows * run, front), plan });
    return true;
  };
  reqs.forEach((rq, idx) => { if (!place(rq, idx) && rq.flip) place({ ...rq, sgn: (rq.sgn === 1 ? -1 : 1) as 1 | -1, flip: false }, idx); });
  report.placed = accepted.length;
  lastReports.set(t.data.id, report);
  return accepted.map((a) => a.plan);
}

/* ------------------------------------------------------------------ queries for other scenery */

const blockCache = new WeakMap<BuiltTrack, { cell: number; map: Map<number, number[]> }>();

/** true when (x, z) is within `margin` metres of any grandstand (incl. its roof and rear wall) */
export function standBlocked(t: BuiltTrack, x: number, z: number, margin: number) {
  let b = blockCache.get(t);
  if (!b) {
    const cell = 6;
    const map = new Map<number, number[]>();
    for (const p of planStands(t)) {
      const pts = samples(p, p.depth, p.roof === 'none' ? -0.5 : -2.5);
      for (let q = 0; q < pts.length; q += 2) {
        const k = Math.floor(pts[q] / cell) * 100003 + Math.floor(pts[q + 1] / cell);
        let a = map.get(k);
        if (!a) map.set(k, (a = []));
        a.push(pts[q], pts[q + 1]);
      }
    }
    b = { cell, map };
    blockCache.set(t, b);
  }
  if (!b.map.size) return false;
  const r = margin + 2.2;
  const c0 = Math.floor((x - r) / b.cell), c1 = Math.floor((x + r) / b.cell);
  const d0 = Math.floor((z - r) / b.cell), d1 = Math.floor((z + r) / b.cell);
  for (let c = c0; c <= c1; c++) for (let d = d0; d <= d1; d++) {
    const a = b.map.get(c * 100003 + d);
    if (!a) continue;
    for (let q = 0; q < a.length; q += 2) if ((a[q] - x) ** 2 + (a[q + 1] - z) ** 2 < r * r) return true;
  }
  return false;
}

/** for the checker script: is a point on a house / landmark (hard obstacle)? */
export function hardObstacle(t: BuiltTrack) { return obstacles(t); }
export { districtBuildings };
