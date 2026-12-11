/**
 * Racing line generator (all circuits: built-in, 3D-model circuits, generated and custom tracks).
 *
 * The line is a lateral offset from the centre line at every track sample (2 m), kept inside the usable width:
 * the asphalt edge minus half the car width + 0.3 m; it may run up to 0.5 m onto kerbs; grass, run-off and walls
 * are never used.
 *
 *   1. Minimum curvature: minimise Σ w·|p(k−1) − 2·p(k) + p(k+1)|² (the squared curvature of the line) under those
 *      limits — projected Gauss-Seidel / SOR, coarse to fine. This gives the outside – inside – outside shape by
 *      itself, a single compromise line through chicanes and S-bends, and lines that flow through close corners.
 *   2. Minimum time: corners that lead onto a straight (and slow ones) get a later apex — their exit is made more
 *      expensive to bend (weights after the apex), so the line turns in later, rotates earlier and straightens the
 *      exit. The strength is chosen by the lap time of the speed profile (grip + downforce, as for the AI); fast
 *      sweepers keep (almost) the geometric apex because there it doesn't pay.
 *   3. Light smoothing, continuous over the start / finish line; speeds, braking and zones are computed on it.
 *
 * Results are cached per TrackData object (edited / regenerated tracks are new objects → computed again).
 */
import { getData, putData, hashStr } from '../game/geoCache';
import type { BuiltTrack, RacingLine } from './buildTrack';
import { computeSpeedProfile } from './buildTrack';
import { BASE_CAR } from '../data/carSpec';

const wrap = (i: number, n: number) => ((i % n) + n) % n;

/** Margins (m): half the car + this from the asphalt edge; how far onto a kerb; distance kept from walls. */
export const LINE_MARGIN = { edge: 0.3, kerb: 0.5, wall: 0.6 };

export interface LineLimits { left: Float64Array; right: Float64Array }

/** Usable lateral limits per sample (left > 0, right > 0 as distances from the centre). */
export function usableLimits(t: BuiltTrack): LineLimits {
  const n = t.n, half = BASE_CAR.width / 2;
  const axleReach = Math.max(BASE_CAR.trackFront, BASE_CAR.trackRear, BASE_CAR.width) / 2;
  const axleStep = Math.max(1, Math.round(BASE_CAR.wheelbase / (2 * t.spacing)));
  const left = new Float64Array(n), right = new Float64Array(n);
  const kerb = Math.min(LINE_MARGIN.kerb, t.kerbWidth);
  for (let i = 0; i < n; i++) {
    let l = Infinity, r = Infinity;
    const cornerReach = Math.abs(t.curv[i]) * (BASE_CAR.length / 2) ** 2 / 2;
    for (let j = -axleStep; j <= axleStep; j++) {
      const q = wrap(i + j, n);
      // A low kerb must continue under both axles. The raised strip is outside this allowance.
      l = Math.min(l, t.hw[q] + (t.kerbL[q] ? kerb : 0) - axleReach);
      r = Math.min(r, t.hw[q] + (t.kerbR[q] ? kerb : 0) - axleReach);
    }
    const margin = LINE_MARGIN.edge + cornerReach;
    l -= margin;
    r -= margin;
    l = Math.min(l, t.wallL[i] - half - margin - LINE_MARGIN.wall);
    r = Math.min(r, t.wallR[i] - half - margin - LINE_MARGIN.wall);
    // If the safety margins overlap, use the midpoint of the remaining physical opening.
    if (l + r < 0) { const mid = (l - r) / 2; l = mid; r = -mid; }
    left[i] = l; right[i] = r;
  }
  return { left, right };
}

/**
 * Minimum (weighted) curvature on a sub-sampled ring (every `stride` samples), projected SOR.
 * `off` holds the offsets for all n samples; only every `stride`-th is solved, the rest interpolated afterwards.
 */
function solveLevel(t: BuiltTrack, lim: LineLimits, w: Float64Array, off: Float64Array, stride: number, sweeps: number) {
  const n = t.n, m = Math.floor(n / stride);
  const idx = new Int32Array(m);
  for (let k = 0; k < m; k++) idx[k] = k * stride;
  const cx = new Float64Array(m), cz = new Float64Array(m), nx = new Float64Array(m), nz = new Float64Array(m);
  const lo = new Float64Array(m), hi = new Float64Array(m), ww = new Float64Array(m), a = new Float64Array(m);
  const px = new Float64Array(m), pz = new Float64Array(m);
  for (let k = 0; k < m; k++) {
    const i = idx[k];
    cx[k] = t.px[i]; cz[k] = t.pz[i]; nx[k] = t.nx[i]; nz[k] = t.nz[i];
    // the band of this coarse sample: the tightest limit over the samples it stands for
    let L = Infinity, R = Infinity, W = 0;
    for (let j = -Math.floor(stride / 2); j <= Math.floor(stride / 2); j++) { const q = wrap(i + j, n); L = Math.min(L, lim.left[q]); R = Math.min(R, lim.right[q]); W = Math.max(W, w[q]); }
    hi[k] = L; lo[k] = -R; ww[k] = W;
    a[k] = Math.max(lo[k], Math.min(hi[k], off[i]));
    px[k] = cx[k] + nx[k] * a[k]; pz[k] = cz[k] + nz[k] * a[k];
  }
  const omega = 1.6;
  for (let it = 0; it < sweeps; it++) {
    let maxD = 0;
    for (let k = 0; k < m; k++) {
      const k1 = k === 0 ? m - 1 : k - 1, k2 = k1 === 0 ? m - 1 : k1 - 1;
      const k3 = k === m - 1 ? 0 : k + 1, k4 = k3 === m - 1 ? 0 : k3 + 1;
      const ex = nx[k], ez = nz[k], ak = a[k];
      // second differences around k, without k's own offset
      const pkx = px[k] - ex * ak, pkz = pz[k] - ez * ak;
      const dax = px[k2] - 2 * px[k1] + pkx, daz = pz[k2] - 2 * pz[k1] + pkz;      // d(k−1), coef +1
      const dbx = px[k1] - 2 * pkx + px[k3], dbz = pz[k1] - 2 * pkz + pz[k3];      // d(k),   coef −2
      const dcx = pkx - 2 * px[k3] + px[k4], dcz = pkz - 2 * pz[k3] + pz[k4];      // d(k+1), coef +1
      // only the lateral part of each second difference (≈ curvature × ds²): uneven sample spacing along the line
      // (longer on the outside of a corner) must not count
      const w1 = ww[k1], w0 = ww[k], w3 = ww[k3];
      const c1 = ex * nx[k1] + ez * nz[k1], c3 = ex * nx[k3] + ez * nz[k3];
      const r1 = dax * nx[k1] + daz * nz[k1], r0 = dbx * ex + dbz * ez, r3 = dcx * nx[k3] + dcz * nz[k3];
      const opt = -(w1 * c1 * r1 - 2 * w0 * r0 + w3 * c3 * r3) / (w1 * c1 * c1 + 4 * w0 + w3 * c3 * c3);
      let v = ak + omega * (opt - ak);
      if (v > hi[k]) v = hi[k]; else if (v < lo[k]) v = lo[k];
      const d = Math.abs(v - ak);
      if (d > maxD) maxD = d;
      a[k] = v; px[k] = cx[k] + ex * v; pz[k] = cz[k] + ez * v;
    }
    if (maxD < 2e-4) break;
  }
  // back to every sample (linear between the solved ones)
  for (let k = 0; k < m; k++) {
    const i0 = idx[k], i1 = k + 1 < m ? idx[k + 1] : n, a0 = a[k], a1 = a[(k + 1) % m];
    for (let i = i0; i < i1; i++) off[i] = a0 + ((a1 - a0) * (i - i0)) / (i1 - i0);
  }
}

function clampOff(off: Float64Array, lim: LineLimits) {
  for (let i = 0; i < off.length; i++) off[i] = Math.max(-lim.right[i], Math.min(lim.left[i], off[i]));
}

/** Minimum curvature (weighted), coarse to fine, warm-started from `off`. */
function minCurvature(t: BuiltTrack, lim: LineLimits, w: Float64Array, off: Float64Array, warm: boolean) {
  const levels = warm ? [[8, 300], [4, 300], [2, 250], [1, 200]] : [[32, 3000], [16, 2000], [8, 1200], [4, 800], [2, 500], [1, 400]];
  for (const [stride, sweeps] of levels) if (t.n / stride > 24) solveLevel(t, lim, w, off, stride, sweeps);
  clampOff(off, lim);
}

function curvatureOf(t: BuiltTrack, x: Float32Array, z: Float32Array) {
  const n = t.n, k = new Float32Array(n);
  // a short chord (6 m): quick direction changes (chicanes) must not be smoothed away, or the target speed is too high
  const h = Math.max(2, Math.round(6 / t.spacing));
  for (let i = 0; i < n; i++) {
    const a = wrap(i - h, n), b = wrap(i + h, n);
    const abx = x[i] - x[a], abz = z[i] - z[a], bcx = x[b] - x[i], bcz = z[b] - z[i];
    const cross = abx * bcz - abz * bcx;
    const la = Math.hypot(abx, abz), lb = Math.hypot(bcx, bcz), lc = Math.hypot(x[b] - x[a], z[b] - z[a]);
    // + = left-hand (the same sign as the centre line's curvature)
    k[i] = la * lb * lc < 1e-6 ? 0 : (-2 * cross) / (la * lb * lc);
  }
  // light smoothing
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = -2; j <= 2; j++) s += k[wrap(i + j, n)]; out[i] = s / 5; }
  return out;
}

/** The full racing line (positions, curvature, speed profile, zones) for these offsets. */
export function lineFromOffsets(t: BuiltTrack, off: ArrayLike<number>): RacingLine {
  const n = t.n;
  const offset = new Float32Array(n), x = new Float32Array(n), z = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    offset[i] = off[i];
    x[i] = t.px[i] + t.nx[i] * offset[i];
    z[i] = t.pz[i] + t.nz[i] * offset[i];
  }
  const curv = curvatureOf(t, x, z);
  const prof = computeSpeedProfile(t, curv, BASE_CAR, undefined, { x, z, offset });
  return { offset, x, z, curv, ...prof };
}

/** The previous generator (a taut elastic band — it hugs the inside of corners). Kept for the debug view / checks. */
export function legacyOffsets(t: BuiltTrack): Float64Array {
  const step = 4, m = Math.floor(t.n / step);
  const measured = !!t.data.profile;
  const limL = new Float64Array(m), limR = new Float64Array(m);
  for (let k = 0; k < m; k++) {
    const i = k * step;
    limL[k] = measured ? Math.min(t.hw[i] - 1.4, t.wallL[i] - 2.2) : t.hw[i] - 1.4;
    limR[k] = measured ? Math.min(t.hw[i] - 1.4, t.wallR[i] - 2.2) : t.hw[i] - 1.4;
  }
  const o = new Float64Array(m);
  for (let it = 0; it < 2500; it++) {
    for (let k = 0; k < m; k++) {
      const a = (k - 1 + m) % m, b = (k + 1) % m, ia = a * step, ib = b * step, i = k * step;
      const ax = t.px[ia] + t.nx[ia] * o[a], az = t.pz[ia] + t.nz[ia] * o[a];
      const bx = t.px[ib] + t.nx[ib] * o[b], bz = t.pz[ib] + t.nz[ib] * o[b];
      const target = ((ax + bx) / 2 - t.px[i]) * t.nx[i] + ((az + bz) / 2 - t.pz[i]) * t.nz[i];
      let v = o[k] + (target - o[k]) * 0.6;
      if (v > limL[k]) v = limL[k]; else if (v < -limR[k]) v = -limR[k];
      o[k] = v;
    }
  }
  const out = new Float64Array(t.n);
  for (let i = 0; i < t.n; i++) {
    const k0 = Math.floor(i / step) % m, k1 = (k0 + 1) % m, f = (i % step) / step;
    out[i] = o[k0] + (o[k1] - o[k0]) * f;
  }
  return out;
}

/* ---------------------------------------------------------------- corners on the line */

export interface LineCorner {
  sign: 1 | -1;          // +1 left-hander
  turnIn: number; apex: number; exit: number;   // sample indices
  vMin: number;          // m/s at the apex
  used: number;          // share of the usable width used (min of entry and exit), 0..1
  usedIn: number; usedOut: number;
  straightAfter: number; // m of (near) straight after the exit
}

/** Corners of a line: turn-in (most outside before), apex (most inside), exit (most outside after), width used. */
export function lineCorners(t: BuiltTrack, off: ArrayLike<number>, speed: ArrayLike<number>, lim: LineLimits): LineCorner[] {
  const n = t.n, sp = t.spacing;
  // corners of the circuit itself (centre-line curvature)
  const thr = 1 / 300;
  const regs: { start: number; end: number; sign: 1 | -1 }[] = [];
  let s0 = 0;
  for (let i = 0; i < n; i++) if (Math.abs(t.curv[i]) < thr * 0.5) { s0 = i; break; }
  let cur: { start: number; end: number; sign: 1 | -1 } | null = null;
  for (let k = 0; k < n; k++) {
    const i = s0 + k, c = t.curv[wrap(i, n)], sign = (c > 0 ? 1 : -1) as 1 | -1;
    if (Math.abs(c) > thr) {
      if (cur && cur.sign === sign) cur.end = i;
      else { if (cur) regs.push(cur); cur = { start: i, end: i, sign }; }
    } else if (cur && (i - cur.end) * sp > 25) { regs.push(cur); cur = null; }
  }
  if (cur) regs.push(cur);
  // apexes first (the most inside point of each corner), then turn-in / exit within half the way to the neighbours
  const apexes = regs.map((g) => {
    let apex = g.start, best = -Infinity;
    for (let i = g.start; i <= g.end; i++) { const v = g.sign * off[wrap(i, n)]; if (v > best) { best = v; apex = i; } }
    return wrap(apex, n);
  });
  const out: LineCorner[] = [];
  for (let r = 0; r < regs.length; r++) {
    const g = regs[r];
    const ins = (i: number) => g.sign * off[wrap(i, n)];
    const apex = apexes[r], best = ins(apex);
    const one = regs.length < 2;
    const gp = one ? n : wrapDist(apexes[(r - 1 + regs.length) % regs.length], apex, n);
    const gn = one ? n : wrapDist(apex, apexes[(r + 1) % regs.length], n);
    const back = Math.min(Math.round(220 / sp), Math.floor(gp / 2));
    let turnIn = apex, tb = Infinity;
    for (let k = 0; k <= back; k++) { const v = ins(apex - k); if (v < tb - 1e-3) { tb = v; turnIn = apex - k; } }
    const fwd = Math.min(Math.round(260 / sp), Math.floor(gn / 2));
    let exit = apex, te = Infinity;
    for (let k = 0; k <= fwd; k++) { const v = ins(apex + k); if (v < te - 1e-3) { te = v; exit = apex + k; } }
    const next = regs[(r + 1) % regs.length];
    const ai = wrap(apex, n), W = lim.left[ai] + lim.right[ai];
    const widthAt = (i: number) => { const q = wrap(i, n); return lim.left[q] + lim.right[q]; };
    const usedIn = (best - tb) / Math.max(0.5, (W + widthAt(turnIn)) / 2);
    const usedOut = (best - te) / Math.max(0.5, (W + widthAt(exit)) / 2);
    // straight after: until the next corner starts
    const straightAfter = regs.length > 1 ? wrapDist(g.end, next.start, n) * sp : 0;
    out.push({ sign: g.sign, turnIn: wrap(turnIn, n), apex: ai, exit: wrap(exit, n), vMin: speed[ai], used: Math.min(usedIn, usedOut), usedIn, usedOut, straightAfter });
  }
  return out;
}

const wrapDist = (a: number, b: number, n: number) => wrap(b - a, n);

/* ---------------------------------------------------------------- the generator */

const cache = new WeakMap<object, { signature: string; offsets: Float64Array }>();

/** Exit weights for a later apex: after each corner's apex, more where a straight follows and in slow corners. */
function exitWeights(t: BuiltTrack, corners: LineCorner[], strength: number) {
  const n = t.n, sp = t.spacing, w = new Float64Array(n).fill(1);
  if (strength <= 0) return w;
  for (const c of corners) {
    const slow = Math.max(0, Math.min(1, (62 - c.vMin) / 40));            // 62 m/s ≈ 220 km/h and faster: a sweeper
    const straight = Math.max(0, Math.min(1, (c.straightAfter - 60) / 450));
    const k = strength * (0.35 * slow + 0.65 * straight) * (c.vMin > 66 ? 0.15 : 1);
    if (k <= 0.01) continue;
    const len = Math.max(4, wrapDist(c.apex, c.exit, n));
    const ramp = Math.round(12 / sp);
    for (let j = -ramp; j <= len + ramp; j++) {
      const f = j < 0 ? (j + ramp) / ramp : j > len ? (len + ramp - j) / ramp : 1;
      const i = wrap(c.apex + j, n);
      w[i] = Math.max(w[i], 1 + k * f);
    }
  }
  return w;
}

/**
 * "Normal" corners: you brake for them (≥ 12 % slower than the fastest point in the 300 m before) and the previous and
 * next apexes are ≥ 170 m away — room to use the whole width. Sequences and flat kinks are not.
 */
export function normalCorners(t: BuiltTrack, corners: LineCorner[], speed: ArrayLike<number>): boolean[] {
  const n = t.n, sp = t.spacing;
  return corners.map((c, k) => {
    if (corners.length < 2) return false;
    const prev = corners[(k - 1 + corners.length) % corners.length], next = corners[(k + 1) % corners.length];
    const gapPrev = wrap(c.apex - prev.apex, n) * sp, gapNext = wrap(next.apex - c.apex, n) * sp;
    let vBefore = 0;
    for (let j = 0; j < Math.round(300 / sp); j++) vBefore = Math.max(vBefore, speed[wrap(c.apex - j, n)]);
    // the line has to cross the whole track between two corners that turn opposite ways: that needs room
    const needPrev = prev.sign === c.sign ? 170 : 320, needNext = next.sign === c.sign ? 170 : 320;
    return c.vMin < vBefore * 0.88 && gapPrev >= needPrev && gapNext >= needNext;
  });
}

/**
 * Narrow the limits at the turn-in and exit of each isolated braking corner to the outside 10 % of the width, so the
 * line goes outside – inside – outside there.
 */
function pinCorners(t: BuiltTrack, lim: LineLimits, corners: LineCorner[], speed: ArrayLike<number>, from: LineLimits = lim): LineLimits {
  const n = t.n;
  const out = { left: Float64Array.from(from.left), right: Float64Array.from(from.right) };
  if (corners.length < 2) return out;
  const pin = (i: number, outsideLeft: boolean) => {
    for (let j = -2; j <= 2; j++) {
      const q = wrap(i + j, n), W = lim.left[q] + lim.right[q], band = 0.1 * W;
      if (outsideLeft) out.right[q] = Math.max(-out.left[q], Math.min(out.right[q], -(lim.left[q] - band))); // offset ≥ left − band
      else out.left[q] = Math.max(-out.right[q], Math.min(out.left[q], -(lim.right[q] - band)));               // offset ≤ −right + band
    }
  };
  const normal = normalCorners(t, corners, speed);
  for (let k = 0; k < corners.length; k++) {
    const c = corners[k];
    if (!normal[k]) continue;
    const outsideLeft = c.sign < 0;   // right-hander: the outside is the left edge
    // turn-in / exit: where the free line was most outside — only where the free line already heads for the outside (≥ 60 % of the width): the pin finishes the job;
    // where it doesn't, the next corner pulls the line and it flows (no zig-zag across the track)
    // — or, with plenty of room to the neighbour, within the first / last 30 % of the gap (no zig-zag)
    const prev = corners[(k - 1 + corners.length) % corners.length], next = corners[(k + 1) % corners.length];
    const gapPrev = wrap(c.apex - prev.apex, n), gapNext = wrap(next.apex - c.apex, n);
    const m60 = Math.round(60 / t.spacing);
    if (c.usedIn >= 0.6) pin(c.turnIn, outsideLeft);
    else pin(c.apex - Math.min(Math.max(wrap(c.apex - c.turnIn, n), m60), Math.round(0.3 * gapPrev)), outsideLeft);
    if (c.usedOut >= 0.6) pin(c.exit, outsideLeft);
    else pin(c.apex + Math.min(Math.max(wrap(c.exit - c.apex, n), m60), Math.round(0.3 * gapNext)), outsideLeft);
  }
  return out;
}

/** Tests / comparisons only: build tracks with the previous (legacy) line. */
export const LINE_OPTS = { legacy: false };

export function computeRacingLine(t: BuiltTrack): RacingLine {
  if (LINE_OPTS.legacy) return lineFromOffsets(t, legacyOffsets(t));
  const key = JSON.stringify(t.data);
  const hit = cache.get(t.data);
  if (hit?.signature === key) return lineFromOffsets(t, hit.offsets);
  // v56: kept between app starts (IndexedDB, see geoCache.ts) — the optimisation is ~0.3–0.5 s per circuit
  const pkey = 'line2|' + t.n + '|' + hashStr(key);
  const stored = getData<Float64Array>(pkey);
  if (stored && stored.length === t.n) { cache.set(t.data, { signature: key, offsets: stored }); return lineFromOffsets(t, stored); }
  const lim = usableLimits(t);
  const ones = new Float64Array(t.n).fill(1);
  // 1. minimum curvature
  const base = new Float64Array(t.n);
  minCurvature(t, lim, ones, base, false);
  const baseLine = lineFromOffsets(t, base);
  const corners = lineCorners(t, base, baseLine.speed, lim);
  // braking corners with room before and after: the line must start at the outside, touch the inside and run out to
  // the outside again (pins at the turn-in and exit points) — a flowing sequence or a flat kink stays free.
  // 2. minimum time: later apexes onto straights / in slow corners, as strong as it pays.
  // Two rounds: the corners are found again on the improved line (its apexes and speeds move a little).
  let pinned: LineLimits = lim, bestOff = base, bestLine = baseLine, cs = corners;
  for (let round = 0; round < 2; round++) {
    const prevPinned = pinned;
    pinned = pinCorners(t, lim, cs, bestLine.speed, pinned);
    const start = Float64Array.from(bestOff);
    minCurvature(t, pinned, ones, start, true);
    let rOff = start, rLine = lineFromOffsets(t, start);
    for (const strength of [4, 14]) {
      const off = Float64Array.from(start);
      minCurvature(t, pinned, exitWeights(t, cs, strength), off, true);
      const line = lineFromOffsets(t, off);
      if (line.idealLapTime < rLine.idealLapTime - 0.005) { rOff = off; rLine = line; }
    }
    // pins that cost real lap time are wrong for this circuit (a corner that only looked isolated): drop that round
    if (rLine.idealLapTime > bestLine.idealLapTime + 0.3) { pinned = prevPinned; break; }
    bestOff = rOff; bestLine = rLine;
    cs = lineCorners(t, bestOff, bestLine.speed, lim);
  }
  // 3. smooth (no kinks), continuous over the line
  const n = t.n, sm = Float64Array.from(bestOff);
  for (let pass = 0; pass < 2; pass++) {
    const src = Float64Array.from(sm);
    for (let i = 0; i < n; i++) sm[i] = (src[wrap(i - 2, n)] + 2 * src[wrap(i - 1, n)] + 3 * src[i] + 2 * src[wrap(i + 1, n)] + src[wrap(i + 2, n)]) / 9;
  }
  clampOff(sm, lim);
  cache.set(t.data, { signature: key, offsets: sm });
  putData(pkey, sm);
  return lineFromOffsets(t, sm);
}
