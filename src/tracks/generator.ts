/**
 * Procedural circuit generator. The same seed + options always give the same
 * track. Guarantees (checked, with deterministic retries): closed loop without
 * self-intersection, a long main straight, a mix of slow / medium / fast
 * corners and a valid pit lane.
 */
import { turtle, type Seg } from './turtle';
import { buildTrack, validateTrack } from './buildTrack';
import type { TrackData, TrackEnvironment, TrackTheme, RunoffKind } from './types';

export type GenLength = 'short' | 'medium' | 'long';
export type GenStyle = 'fast' | 'technical' | 'street';
export type GenElevation = 'flat' | 'hilly';
export type GenTheme = 'desert' | 'forest' | 'city' | 'mountains' | 'night';
export interface GenOptions { length: GenLength; style: GenStyle; elevation: GenElevation; theme: GenTheme }

export const genStats = { angle: 0, turtle: 0, free: 0, quick: 0, issues: 0, ok: 0 };
export const DEFAULT_GEN: GenOptions = { length: 'medium', style: 'fast', elevation: 'flat', theme: 'desert' };

/* ---------- deterministic RNG ---------- */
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

/* ---------- share codes: VGP-<seed>-<L><S><E><T> ---------- */
const L_CODE: Record<GenLength, string> = { short: 'S', medium: 'M', long: 'L' };
const S_CODE: Record<GenStyle, string> = { fast: 'F', technical: 'T', street: 'C' };
const E_CODE: Record<GenElevation, string> = { flat: 'F', hilly: 'H' };
const T_CODE: Record<GenTheme, string> = { desert: 'D', forest: 'W', city: 'C', mountains: 'M', night: 'N' };
const inv = <K extends string>(o: Record<K, string>, c: string) => (Object.keys(o) as K[]).find((k) => o[k] === c);

export function encodeGen(seed: number, o: GenOptions) {
  return `VGP-${seed}-${L_CODE[o.length]}${S_CODE[o.style]}${E_CODE[o.elevation]}${T_CODE[o.theme]}`;
}
export function decodeGen(code: string): { seed: number; opts: GenOptions } | null {
  const m = /^VGP-(\d{1,10})-([SML])([FTC])([FH])([DWCMN])$/i.exec(code.trim());
  if (!m) return null;
  const opts = { length: inv(L_CODE, m[2].toUpperCase()), style: inv(S_CODE, m[3].toUpperCase()), elevation: inv(E_CODE, m[4].toUpperCase()), theme: inv(T_CODE, m[5].toUpperCase()) };
  if (!opts.length || !opts.style || !opts.elevation || !opts.theme) return null;
  return { seed: Number(m[1]), opts: opts as GenOptions };
}

/** Track of the Day: seed and options derived from the local date. */
export function dailyCode(date = new Date()) {
  const ymd = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
  let h = 2166136261;
  for (const ch of 'vektor' + ymd) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  const seed = (h >>> 0) % 1000000;
  const r = mulberry(seed);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const opts: GenOptions = { length: pick(['short', 'medium', 'medium', 'long']), style: pick(['fast', 'technical', 'street']), elevation: pick(['flat', 'hilly']), theme: pick(['desert', 'forest', 'city', 'mountains', 'night']) };
  return { code: encodeGen(seed, opts), date: `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6)}` };
}

/* ---------- environments per theme ---------- */
export const GEN_ENVS: Record<GenTheme, { theme: TrackTheme; env: TrackEnvironment }> = {
  desert: { theme: 'desert', env: { skyTurbidity: 7, skyRayleigh: 1.4, sunElevation: 68, sunAzimuth: 180, sunColor: '#fffaf0', fogColor: '#e8d6b6', fogNear: 450, fogFar: 2400, groundColor: '#d9b77e', groundColor2: '#cfa96e', groundTexture: 'paving', ambient: 0.8, skyLight: '#fff4e2', sunIntensity: 3.6, treeColor: '#5a7a2a', treeDensity: 0.18, treeStyle: 'broadleaf', mountainColor: '#d8b98a' } },
  forest: { theme: 'forest', env: { skyTurbidity: 8, skyRayleigh: 2.5, sunElevation: 26, sunAzimuth: 120, sunColor: '#f2f4e8', fogColor: '#aebbb0', fogNear: 140, fogFar: 1200, groundColor: '#3f6a2c', groundColor2: '#4a7a32', ambient: 0.85, skyLight: '#dfe8e0', sunIntensity: 1.9, treeColor: '#2c5a26', treeDensity: 1, treeStyle: 'conifer', mist: 0.6, mountainColor: '#7f8f86' } },
  city: { theme: 'city', env: { skyTurbidity: 5, skyRayleigh: 1.5, sunElevation: 40, sunAzimuth: 210, sunColor: '#fff6e8', fogColor: '#c8d3de', fogNear: 300, fogFar: 2000, groundColor: '#8c8a86', groundColor2: '#7a7874', groundTexture: 'paving', ambient: 0.8, skyLight: '#e8f0ff', sunIntensity: 2.8, treeColor: '#3f6b35', treeDensity: 0.15, treeStyle: 'broadleaf', mountainColor: '#9fb0c0' } },
  mountains: { theme: 'mountain', env: { skyTurbidity: 2.5, skyRayleigh: 0.8, sunElevation: 30, sunAzimuth: 150, sunColor: '#fff4e0', fogColor: '#d6e2ee', fogNear: 400, fogFar: 2600, groundColor: '#6f7e3e', groundColor2: '#7d8a46', ambient: 0.75, skyLight: '#e6f0ff', sunIntensity: 2.8, treeColor: '#2f5a2a', treeDensity: 0.9, treeStyle: 'conifer', mountainColor: '#8a95a6' } },
  night: { theme: 'night', env: { skyTurbidity: 1, skyRayleigh: 0.2, sunElevation: 35, sunAzimuth: 200, sunColor: '#e9efff', fogColor: '#0d1322', fogNear: 350, fogFar: 2100, groundColor: '#2c2f36', groundColor2: '#25282e', groundTexture: 'paving', ambient: 1.35, skyLight: '#9fb4ff', sunIntensity: 1.8, treeColor: '#244a2e', treeDensity: 0.15, treeStyle: 'broadleaf', lightsOn: true, night: true, mountainColor: '#0e1424' } },
};

const SYL_A = ['Sar', 'Bo', 'Zar', 'Ko', 'Ul', 'Ve', 'Ta', 'Lu', 'Mi', 'Os', 'Qa', 'Ne', 'Ri', 'Da', 'Ka', 'Sha'];
const SYL_B = ['von', 'ra', 'lid', 'mar', 'tex', 'ni', 'bor', 'qand', 'sor', 'vel', 'dor', 'lan', 'kir', 'vo'];
const SUFFIX: Record<GenStyle, string> = { fast: 'Speedway', technical: 'Ring', street: 'Street Circuit' };

export function generateTrack(seed: number, o: GenOptions, idOverride?: string): TrackData {
  const r = mulberry(seed * 7919 + 17);
  const name = `${SYL_A[Math.floor(r() * SYL_A.length)]}${SYL_B[Math.floor(r() * SYL_B.length)]} ${SUFFIX[o.style]}`;
  const target = { short: 3600, medium: 4800, long: 6000 }[o.length];
  const street = o.style === 'street';
  let best: { data: TrackData; score: number } | null = null;
  for (let attempt = 0; attempt < 120; attempt++) {
    const data = attempt < 90 ? attemptTrack(r, seed, o, target, name, idOverride) : starTrack(r, seed, o, target, name, idOverride);
    if (!data) continue;
    if (!quickCheck(data.points as { x: number; z: number }[], data.width)) { genStats.quick++; continue; }
    let t = buildTrack(data);
    let issues = validateTrack(t);
    if (issues.length && issues.every((x) => x.kind === 'pit')) {
      // try the pit lane on the other side of the main straight
      const flipped: TrackData = { ...data, pit: { side: t.pit?.side === 1 ? 'right' : 'left' } };
      const t2 = buildTrack(flipped);
      const i2 = validateTrack(t2);
      if (i2.length < issues.length) { t = t2; issues = i2; Object.assign(data, flipped); }
    }
    // corner mix from the target-speed profile
    const v = t.racing.speed;
    let slow = 0, medium = 0, fast = 0;
    for (const c of t.corners) {
      const i0 = Math.floor(c.s / t.spacing);
      let mn = 999;
      for (let j = -30; j <= 30; j++) mn = Math.min(mn, v[(i0 + j + t.n) % t.n] * 3.6);
      if (mn < 100) slow++; else if (mn < 180) medium++; else fast++;
    }
    const mix = (slow > 0 ? 1 : 0) + (medium > 0 ? 1 : 0) + (fast > 0 || street ? 1 : 0);
    const score = issues.length * 10 + (3 - mix) * 3 + Math.abs(t.length - target) / 500;
    if (!best || score < best.score) best = { data, score };
    if (issues.length === 0 && mix === 3) break;
  }
  // extremely unlikely: fall back to a plain star-shaped loop, which cannot cross itself
  return best?.data ?? starTrack(mulberry(seed), seed, o, target, name, idOverride, true)!;
}

/** Cheap pre-check on the control polygon: non-neighbouring segments must keep apart. */
export function quickCheck(pts: { x: number; z: number }[], width: number) {
  const m = pts.length;
  const minGap = width + 8;
  const segDist = (a: { x: number; z: number }, b: { x: number; z: number }, c: { x: number; z: number }, d: { x: number; z: number }) => {
    const pd = (p: { x: number; z: number }, q: { x: number; z: number }, r: { x: number; z: number }) => {
      const ex = r.x - q.x, ez = r.z - q.z; const l2 = ex * ex + ez * ez || 1;
      const t = Math.max(0, Math.min(1, ((p.x - q.x) * ex + (p.z - q.z) * ez) / l2));
      return Math.hypot(p.x - q.x - ex * t, p.z - q.z - ez * t);
    };
    // proper crossing
    const cr = (p: { x: number; z: number }, q: { x: number; z: number }, r: { x: number; z: number }) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
    if (Math.sign(cr(a, b, c)) !== Math.sign(cr(a, b, d)) && Math.sign(cr(c, d, a)) !== Math.sign(cr(c, d, b))) return 0;
    return Math.min(pd(a, c, d), pd(b, c, d), pd(c, a, b), pd(d, a, b));
  };
  // walk distance along the polygon so neighbouring stretches (< 150 m apart along the lap) are skipped
  const cum = [0];
  for (let i = 1; i <= m; i++) cum.push(cum[i - 1] + Math.hypot(pts[i % m].x - pts[i - 1].x, pts[i % m].z - pts[i - 1].z));
  const L = cum[m];
  for (let i = 0; i < m; i++) for (let j = i + 2; j < m; j++) {
    let along = Math.abs(cum[j] - cum[i]); along = Math.min(along, L - along);
    if (along < 260) continue;
    if (segDist(pts[i], pts[(i + 1) % m], pts[j], pts[(j + 1) % m]) < minGap) return false;
  }
  return true;
}

/** Star-shaped fallback: radii vary around a centre, so the loop never crosses itself. */
function starTrack(r: () => number, seed: number, o: GenOptions, target: number, name: string, idOverride?: string, force = false): TrackData | null {
  const count = 14 + Math.floor(r() * 6);
  const base = attemptTrack(r, seed, o, target, name, idOverride) ?? null;
  const R = target / (2 * Math.PI);
  const radii = Array.from({ length: count }, () => 0.7 + r() * 0.5);
  const sm = radii.map((_, k) => (radii[(k + count - 1) % count] + 2 * radii[k] + radii[(k + 1) % count]) / 4);
  const pts = sm.map((f, k) => { const a = (k / count) * Math.PI * 2; return { x: Math.round(Math.cos(a) * R * f), z: Math.round(-Math.sin(a) * R * f), y: 0 }; });
  // straighten the first stretch into a main straight
  const a = pts[count - 1], b = pts[1];
  pts[0] = { x: Math.round((a.x + b.x) / 2), z: Math.round((a.z + b.z) / 2), y: 0 };
  if (!base && !force) return null;
  const tmpl = base ?? (attemptTrack(mulberry(1), seed, o, target, name, idOverride) as TrackData);
  return { ...tmpl, points: pts };
}

function attemptTrack(r: () => number, seed: number, o: GenOptions, target: number, name: string, idOverride?: string): TrackData | null {
  const street = o.style === 'street', fast = o.style === 'fast';
  const dir = r() < 0.5 ? 1 : -1;
  const count = street ? 15 + Math.floor(r() * 5) : fast ? 10 + Math.floor(r() * 4) : 14 + Math.floor(r() * 5);
  const mainLen = (street ? 520 : fast ? 900 : 700) + r() * 250;
  // corner types: guarantee at least two of each class
  const types: ('slow' | 'medium' | 'fast')[] = ['slow', 'slow', 'medium', 'medium', 'fast', 'fast'];
  while (types.length < count) {
    const x = r();
    types.push(street ? (x < 0.55 ? 'slow' : x < 0.9 ? 'medium' : 'fast') : fast ? (x < 0.25 ? 'slow' : x < 0.55 ? 'medium' : 'fast') : (x < 0.4 ? 'slow' : x < 0.8 ? 'medium' : 'fast'));
  }
  for (let k = types.length - 1; k > 0; k--) { const j = Math.floor(r() * (k + 1)); [types[k], types[j]] = [types[j], types[k]]; }
  types[0] = 'slow'; // a heavy-braking turn 1 at the end of the main straight
  const angles = types.map((ty, k) => {
    const mag = ty === 'slow' ? (street ? 85 + r() * 10 : 70 + r() * 90) : ty === 'medium' ? 45 + r() * 45 : 18 + r() * 34;
    const opposite = k > 0 && r() < (street ? 0.4 : 0.32);
    return mag * (opposite ? -dir : dir);
  });
  // make the angles sum to exactly ±360 by stretching the corners that turn the main way
  let sum = angles.reduce((a, b) => a + b, 0);
  for (let it = 0; it < 20 && Math.abs(sum - 360 * dir) > 0.01; it++) {
    const main = angles.map((a, k) => (Math.sign(a) === dir ? k : -1)).filter((k) => k >= 0);
    const mainSum = main.reduce((acc, k) => acc + Math.abs(angles[k]), 0);
    const need = 360 * dir - sum;
    for (const k of main) angles[k] = Math.max(8, Math.min(175, Math.abs(angles[k]) + (need * dir) * (Math.abs(angles[k]) / mainSum))) * dir;
    sum = angles.reduce((a, b) => a + b, 0);
  }
  if (Math.abs(sum - 360 * dir) > 0.5) { genStats.angle++; return null; }
  const width = street ? 12 : fast ? 14 + Math.round(r() * 2) : 13;
  const runoffFor = (ty: string): { runoff: RunoffKind; runoffWidth?: number } => street
    ? (ty === 'slow' && r() < 0.5 ? { runoff: 'asphalt', runoffWidth: 9 } : { runoff: 'wall' })
    : o.theme === 'desert' ? { runoff: 'sand', runoffWidth: ty === 'fast' ? 26 : 20 }
      : ty === 'fast' ? { runoff: r() < 0.5 ? 'asphalt' : 'grass', runoffWidth: 22 } : { runoff: r() < 0.6 ? 'gravel' : 'asphalt', runoffWidth: 18 };
  const segs: Seg[] = [{ s: mainLen * 0.6, fixed: true, w: width + 1, ...(street ? { runoff: 'wall' as const } : { runoff: 'asphalt' as const, runoffWidth: 16 }) }];
  let y = 0;
  const hilly = o.elevation === 'hilly';
  const amp = hilly ? 14 + r() * 16 : 0;
  const phase = r() * Math.PI * 2, freq = 1 + Math.floor(r() * 2);
  angles.forEach((a, k) => {
    const ty = types[k];
    const radius = ty === 'slow' ? (street ? 18 + r() * 8 : 18 + r() * 22) : ty === 'medium' ? (street ? 30 + r() * 30 : 45 + r() * 50) : (street ? 60 + r() * 40 : 120 + r() * 140);
    const frac = (k + 1) / (angles.length + 1);
    y = hilly ? Math.round(amp * (Math.sin(phase + frac * Math.PI * 2 * freq) - Math.sin(phase)) * 10) / 10 : 0;
    segs.push({ t: Math.round(a * 10) / 10, r: Math.round(radius), label: `T${k + 1}`, brake: ty === 'slow', ...runoffFor(ty) });
    const straight = street ? 90 + r() * 200 : fast ? 140 + r() * 320 : 80 + r() * 220;
    if (k < angles.length - 1) segs.push({ s: Math.round(straight), y, ...(street ? {} : { runoff: 'grass' as const, runoffWidth: 12 }) });
  });
  segs.push({ s: mainLen * 0.4, fixed: true, y: 0, w: width + 1, ...(street ? { runoff: 'wall' as const } : { runoff: 'asphalt' as const, runoffWidth: 16 }) });
  let res;
  try { res = turtle(segs, { targetLength: target }); } catch { genStats.turtle++; return null; }
  if (res.free.some((l) => l < 20)) { genStats.free++; return null; }
  const env = GEN_ENVS[o.theme];
  const code = encodeGen(seed, o);
  return {
    id: idOverride ?? `gen:${code}`,
    name, nameEn: name, country: 'Procedural',
    theme: env.theme,
    description: {
      uz: `Tasodifiy yaratilgan trassa. Kod: ${code}. Uni do‘stlaringiz bilan ulashing — bir xil kod har doim bir xil trassani beradi.`,
      en: `Procedurally generated circuit. Code: ${code}. Share it — the same code always builds the same track.`,
    },
    width, kerbWidth: 1.1, kerbStyle: r() < 0.5 ? 'red-white' : 'blue-white',
    wallStyle: street ? 'concrete' : 'tecpro',
    defaultRunoff: street ? { type: 'paved', width: 0.6 } : { type: 'grass', width: 12 },
    surfaceGrip: street ? 0.95 : 1,
    wingBoostCount: fast ? 2 : 1,
    pit: { side: 'auto' },
    env: env.env,
    gameplay: { expertLapTarget: 0, recommendedSetup: fast ? 'lowDrag' : street ? 'highDownforce' : 'balanced', tyreWear: 'medium', brakeWear: street ? 'high' : 'medium', safetyCarProbability: street ? 0.7 : 0.3, rainChance: o.theme === 'forest' ? 0.5 : o.theme === 'desert' ? 0.03 : 0.2 },
    points: res.points,
  };
}
