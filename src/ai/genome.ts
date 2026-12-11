/**
 * AI "driving genome" for one track: small, bounded changes on top of the racing line and the speed profile that the
 * race AI already follows (no other driving code). Learned by the ghost training (training/), used by every race AI
 * on that track once a trained result is saved.
 *
 * Per corner (every heavy-braking point of the speed profile, its apex = the slowest point after it, its exit = where
 * the car is back on full throttle):
 *   brake   braking point, m (+ later: the same apex speed reached with a steeper braking curve)
 *   turnIn  turn-in point, m (+ earlier: the line's move across the track starts earlier)
 *   apex    apex lateral offset, m (+ further inside)
 *   carry   minimum corner speed, ± 3 %
 *   exitT   exit throttle timing, m (+ earlier: the exit speeds are reached sooner)
 *   exitA   exit aggressiveness, ± 2.5 % exit speed
 * Per straight (from a corner's exit to the next braking point):
 *   line    lateral line offset, m
 *   wing    Straight-mode (active aero) use in this straight's zones: ≥ 0.5 = used (as now), < 0.5 = not used
 * Genes are stored as numbers in the ranges below; 0 everywhere (wing 1) = the untrained AI exactly.
 */
import type { BuiltTrack } from '../tracks/buildTrack';
import { brakePoints, type AIProfile } from './profile';

export const CORNER_GENES = [
  { key: 'brake', min: -30, max: 30, uz: 'Tormoz nuqtasi, m' },
  { key: 'turnIn', min: -15, max: 15, uz: 'Burilishga kirish, m' },
  { key: 'apex', min: -1.5, max: 1.5, uz: 'Apeks yon siljishi, m' },
  { key: 'carry', min: -1, max: 1, uz: 'Burilish tezligi (±3 %)' },
  { key: 'exitT', min: -20, max: 20, uz: 'Chiqishda gaz vaqti, m' },
  { key: 'exitA', min: -1, max: 1, uz: 'Chiqish agressivligi (±2.5 %)' },
] as const;
export const STRAIGHT_GENES = [
  { key: 'line', min: -1.2, max: 1.2, uz: 'To‘g‘ri yo‘lda chiziq siljishi, m' },
  { key: 'wing', min: 0, max: 1, uz: 'Straight rejimi (≥ 0.5 = ishlatadi)' },
] as const;
const NC = CORNER_GENES.length, NS = STRAIGHT_GENES.length;

export interface CornerDef { brakeI: number; apexI: number; exitI: number; sector: number; side: number }
export interface StraightDef { startI: number; endI: number; sector: number }
export interface GenomeLayout {
  n: number;
  corners: CornerDef[];
  straights: StraightDef[];
  /** genes total; gene g belongs to sector sectorOf[g] */
  size: number;
  sectorOf: Uint8Array;
  min: Float32Array;
  max: Float32Array;
  /** neutral genome (the untrained AI) */
  neutral: Float32Array;
  /** a short signature: a saved genome only fits the same layout */
  signature: string;
}

const wrap = (i: number, n: number) => ((i % n) + n) % n;
const sectorAt = (t: BuiltTrack, i: number) => { const s = i * t.spacing; return s < t.sectorS[0] ? 0 : s < t.sectorS[1] ? 1 : 2; };
/** forward distance in samples from a to b */
const fwd = (a: number, b: number, n: number) => wrap(b - a, n);

/** The layout depends on the track only (its racing line's speed profile), so one genome fits every car's profile. */
const layouts = new WeakMap<BuiltTrack, GenomeLayout>();
export function genomeLayout(t: BuiltTrack): GenomeLayout {
  const hit = layouts.get(t);
  if (hit) return hit;
  const L = buildLayout(t);
  layouts.set(t, L);
  return L;
}
function buildLayout(t: BuiltTrack): GenomeLayout {
  const n = t.n, sp = t.racing.speed;
  const corners: CornerDef[] = [];
  const bps = brakePoints(t, t.racing).sort((a, b) => a.i - b.i);
  for (let k = 0; k < bps.length; k++) {
    const b = bps[k], next = bps[(k + 1) % bps.length];
    const span = bps.length > 1 ? fwd(b.i, next.i, n) || n : n;
    // apex: the slowest point within 300 m (or before the next braking point)
    const reach = Math.min(span - 2, Math.round(300 / t.spacing));
    let apexI = b.i, mn = Infinity;
    for (let j = 0; j <= reach; j++) { const q = wrap(b.i + j, n); if (sp[q] < mn) { mn = sp[q]; apexI = q; } }
    // exit: back to (nearly) full throttle — the speed has recovered 80 % of the way to the entry speed — or 250 m
    const room = fwd(apexI, next.i, n) || n;
    let exitI = wrap(apexI + Math.min(room - 2, Math.round(250 / t.spacing)), n);
    const want = mn + 0.8 * (b.entry - mn);
    for (let j = 1; j < Math.min(room - 2, Math.round(250 / t.spacing)); j++) { const q = wrap(apexI + j, n); if (sp[q] >= want) { exitI = q; break; } }
    let curv = 0;
    for (let j = -10; j <= 10; j++) curv += t.racing.curv[wrap(apexI + j, n)];
    corners.push({ brakeI: b.i, apexI, exitI, sector: sectorAt(t, apexI), side: curv >= 0 ? 1 : -1 });
  }
  const straights: StraightDef[] = [];
  for (let k = 0; k < corners.length; k++) {
    const a = corners[k], b = corners[(k + 1) % corners.length];
    const len = fwd(a.exitI, b.brakeI, n);
    if (len * t.spacing < 60) continue;
    straights.push({ startI: a.exitI, endI: b.brakeI, sector: sectorAt(t, wrap(a.exitI + Math.floor(len / 2), n)) });
  }
  const size = corners.length * NC + straights.length * NS;
  const sectorOf = new Uint8Array(size), min = new Float32Array(size), max = new Float32Array(size), neutral = new Float32Array(size);
  corners.forEach((c, k) => CORNER_GENES.forEach((g, j) => { const q = k * NC + j; sectorOf[q] = c.sector; min[q] = g.min; max[q] = g.max; }));
  const o = corners.length * NC;
  straights.forEach((s, k) => STRAIGHT_GENES.forEach((g, j) => { const q = o + k * NS + j; sectorOf[q] = s.sector; min[q] = g.min; max[q] = g.max; neutral[q] = g.key === 'wing' ? 1 : 0; }));
  const signature = `${n}:${corners.map((c) => c.brakeI).join('.')}:${straights.length}`;
  return { n, corners, straights, size, sectorOf, min, max, neutral, signature };
}

/** What a genome changes for the driver: its own speed profile, racing line (offsets) and Straight-mode use. */
export interface AppliedGenome {
  profile: AIProfile;
  line: Float64Array;
  wing: Uint8Array;
}

/** linear interpolation of a per-sample array at a fractional, wrapped index */
function at(a: ArrayLike<number>, x: number, n: number) {
  const f = Math.floor(x), w = x - f;
  return a[wrap(f, n)] * (1 - w) + a[wrap(f + 1, n)] * w;
}
const bell = (u: number) => (u <= -1 || u >= 1 ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * u));

export function applyGenome(t: BuiltTrack, base: AIProfile, L: GenomeLayout, g: ArrayLike<number>): AppliedGenome {
  const n = t.n, sp = t.spacing;
  const speed = Float32Array.from(base.speed);
  const line = Float64Array.from(t.racing.offset);
  const wing = new Uint8Array(n).fill(1);
  const S = base.speed, O = t.racing.offset;
  L.corners.forEach((c, k) => {
    const G = (j: number) => Math.max(L.min[k * NC + j], Math.min(L.max[k * NC + j], g[k * NC + j]));
    const brake = G(0) / sp, turnIn = G(1) / sp, apex = G(2), carry = G(3), exitT = G(4) / sp, exitA = G(5);
    const lenB = fwd(c.brakeI, c.apexI, n), lenE = fwd(c.apexI, c.exitI, n);
    // braking: the curve from (brakeI + brake) to the apex is the original one from brakeI, compressed / stretched
    if (lenB > 2 && Math.abs(brake) > 1e-3) {
      const b = Math.max(-lenB * 0.8, Math.min(lenB * 0.6, brake));
      const from = Math.min(0, b);
      for (let j = Math.floor(from) - 1; j <= lenB; j++) {
        const q = wrap(c.brakeI + j, n);
        if (j < b) { if (b > 0) speed[q] = Math.max(speed[q], S[c.brakeI]); continue; }
        const src = ((j - b) * lenB) / (lenB - b);
        speed[q] = at(S, c.brakeI + src, n);
      }
    }
    // corner speed around the apex
    if (Math.abs(carry) > 1e-4) {
      const wB = Math.max(3, lenB * 0.35), wE = Math.max(3, lenE * 0.35);
      for (let j = -Math.ceil(wB); j <= Math.ceil(wE); j++) {
        const q = wrap(c.apexI + j, n);
        speed[q] *= 1 + 0.03 * carry * bell(j < 0 ? j / wB : j / wE);
      }
    }
    // exit: the acceleration from the apex reaches its speeds sooner / later, and a little more / less of it
    if (lenE > 2) {
      const e = Math.max(-lenE * 0.6, Math.min(lenE * 0.6, exitT));
      for (let j = 1; j < lenE; j++) {
        const q = wrap(c.apexI + j, n);
        let v = speed[q];
        if (Math.abs(e) > 1e-3) v = at(S, c.apexI + Math.min(lenE, (j * lenE) / (lenE - e)), n) * (speed[q] / Math.max(1, S[q]));
        speed[q] = v * (1 + 0.025 * exitA * bell((j - lenE / 2) / (lenE / 2)));
      }
    }
    // line: turn-in earlier / later (entry part of the line shifted along the track), apex further in / out
    if (Math.abs(turnIn) > 1e-3 && lenB > 2) {
      const span = lenB + 10 / sp;
      for (let j = -Math.round(10 / sp); j < lenB; j++) {
        const q = wrap(c.brakeI + j, n), u = (j + 10 / sp) / span;   // 0 … 1 from before the braking point to the apex
        const w = Math.sin(Math.PI * Math.min(1, Math.max(0, u)));
        line[q] += (at(O, c.brakeI + j + turnIn, n) - O[q]) * w;
      }
    }
    if (Math.abs(apex) > 1e-3) {
      const wB = Math.max(4, Math.min(40 / sp, lenB)), wE = Math.max(4, Math.min(40 / sp, lenE));
      for (let j = -Math.ceil(wB); j <= Math.ceil(wE); j++) {
        const q = wrap(c.apexI + j, n);
        line[q] += apex * c.side * bell(j < 0 ? j / wB : j / wE);
      }
    }
  });
  const o = L.corners.length * NC;
  L.straights.forEach((s, k) => {
    const lat = Math.max(-1.2, Math.min(1.2, g[o + k * NS])), useWing = g[o + k * NS + 1] >= 0.5;
    const len = fwd(s.startI, s.endI, n), fade = Math.min(len / 2, 30 / sp);
    for (let j = 0; j <= len; j++) {
      const q = wrap(s.startI + j, n);
      const w = Math.min(1, j / fade, (len - j) / fade);
      line[q] += lat * w;
      if (!useWing) wing[q] = 0;
    }
  });
  // keep the line on the asphalt (the driver's own limits apply on top) and the speeds sane
  for (let q = 0; q < n; q++) {
    const lim = t.hw[q] - 1.2;
    line[q] = Math.max(-lim, Math.min(lim, line[q]));
    speed[q] = Math.max(5, speed[q]);
  }
  const profile: AIProfile = { ...base, speed, brakePoints: base.brakePoints };
  return { profile, line, wing };
}

/** Random genome around the neutral one (sd = share of each gene's range). */
export function randomGenome(L: GenomeLayout, rnd: () => number, sd: number): Float32Array {
  const g = Float32Array.from(L.neutral);
  for (let q = 0; q < L.size; q++) g[q] = clampGene(L, q, g[q] + gauss(rnd) * sd * (L.max[q] - L.min[q]));
  return g;
}
export const clampGene = (L: GenomeLayout, q: number, v: number) => Math.max(L.min[q], Math.min(L.max[q], v));
export function gauss(rnd: () => number) {
  const u = Math.max(1e-9, rnd()), v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
export function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
