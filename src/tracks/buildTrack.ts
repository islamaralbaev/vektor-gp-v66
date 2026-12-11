/**
 * Builds everything the game needs from one track data file: the sampled
 * centre-line (2 m), widths, banking, elevation, run-off and barriers, kerbs on
 * apexes and exits, special zones, sectors, start grid, pit lane, Wing Boost
 * zones, braking zones, distance boards, marshal posts, the racing line with
 * target speeds and TV camera spots. Adding a circuit only needs a data file.
 */
import * as THREE from 'three';
import type { ControlPoint, MeasuredPit, RunoffKind, TrackData, WallStyle } from './types';
import { BASE_CAR, SURFACES, type CarSpec, type SurfaceType } from '../data/carSpec';
import { aeroDownforce, aeroDrag, gripAccel, hybridTaper, maxSteerAt, torqueAt } from '../physics/model';
import { GARAGE, inGarageRow } from './garages';
import { buildColliders, proceduralColliders, wallsFromColliders, type ColliderSet } from './colliders';
import { computeRacingLine } from './racingLine';

export const SURFACE_IDS: SurfaceType[] = ['asphalt', 'kerb', 'grass', 'gravel', 'sand', 'paved', 'line', 'sausage'];
export const WALL_STYLES: WallStyle[] = ['tecpro', 'concrete', 'paxsa', 'arcade', 'tyres'];
export const ZONE_BITS = { tunnel: 1, echo: 2, pigeons: 4, trellis: 8, ariq: 16, stringLights: 32, crowd: 64 } as const;
const sid = (s: SurfaceType) => SURFACE_IDS.indexOf(s);

export interface RacingLine extends SpeedProfile {
  offset: Float32Array; // lateral offset from centre (left positive) per sample
  x: Float32Array;
  z: Float32Array;
  curv: Float32Array;   // smoothed curvature of the racing line (1/m, + = left)
}

export interface PitLane {
  side: 1 | -1;              // +1 = left of the track
  entryS: number; exitS: number;
  mode: Uint8Array;          // 0 none, 1 entry/exit ramp (open), 2 lane behind the pit wall
  center: Float32Array;      // lane centre offset (unsigned metres from the track centre)
  inner: Float32Array;       // pit wall distance (mode 2)
  outer: Float32Array;       // outer lane boundary distance
  limitS: [number, number];  // speed-limit lines
  garages: { s: number; team: number }[];
  length: number;
  laneIn: Float32Array;      // inner edge of the drivable lane (unsigned centre distance)
  /** v61: metres the lane runs on past its original exit (the merge lane) / before its original entry */
  exitExt?: number;
  entryExt?: number;
}

export interface BrakeZone { start: number; end: number; entry: number; min: number; side: 1 | -1 }

export interface BuiltTrack {
  data: TrackData;
  length: number;
  n: number;
  spacing: number;
  px: Float32Array; py: Float32Array; pz: Float32Array;
  tx: Float32Array; tz: Float32Array;
  nx: Float32Array; nz: Float32Array; // left-hand normal
  curv: Float32Array;                  // smoothed signed curvature (left turn > 0)
  ctrlAt: Float32Array;                // control-point parameter at each sample
  halfWidth: number;                   // widest half-width
  hw: Float32Array;                    // asphalt half-width per sample
  bank: Float32Array;                  // banking angle (rad), positive raises the left edge
  grade: Float32Array;                 // dy/ds along the lap (uphill > 0)
  vcurv: Float32Array;                 // vertical curvature (crest > 0)
  kerbWidth: number;
  kerbColors: [string, string];
  wallL: Float32Array; wallR: Float32Array;   // centre → barrier distance
  wallGapL: Uint8Array; wallGapR: Uint8Array; // 1 = do not draw this barrier segment
  runL: Uint8Array; runR: Uint8Array;         // runoff surface id per side
  kerbL: Uint8Array; kerbR: Uint8Array;       // 1 when a painted kerb exists
  wallStyleL: Uint8Array; wallStyleR: Uint8Array;
  zoneBits: Uint8Array;
  corners: { label: string; name?: string; s: number }[];
  minY: number; maxY: number;
  sectorS: [number, number];
  wingZones: [number, number][];              // metres
  grid: { s: number; d: number }[];
  pit: PitLane | null;
  /** Optional raised strip outboard of a slow exit kerb, indexed by track sample. */
  sausage?: { side: 1 | -1; start: number; end: number };
  brakeZones: BrakeZone[];
  boards: { s: number; side: 1 | -1; label: string }[];
  marshals: { s: number; side: 1 | -1 }[];
  stands: { s: number; side: 1 | -1; length: number }[];
  racing: RacingLine;
  /** wall colliders: the real barrier faces (model circuits) or exactly the drawn walls (all others) */
  colliders: ColliderSet | null;
  tvCams: { x: number; y: number; z: number }[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export interface TrackProjection { i: number; f: number; s: number; d: number; y: number }

const wrap = (i: number, n: number) => ((i % n) + n) % n;
const DEG = Math.PI / 180;

/** Inclusive control-point range that may wrap past the end. */
export function inRange(from: number, to: number, c: number) {
  return from <= to ? c >= from && c <= to : c >= from || c <= to;
}

export function normalizePoints(data: TrackData): ControlPoint[] {
  return data.points.map((p) => (Array.isArray(p) ? { x: p[0], z: p[1], y: p[2] ?? 0 } : { ...p, y: p.y ?? 0 }));
}

const RUNOFF_SURFACE: Record<RunoffKind, SurfaceType> = { grass: 'grass', gravel: 'gravel', sand: 'sand', asphalt: 'paved', wall: 'paved' };

export function buildTrack(data: TrackData, spacing = 2): BuiltTrack {
  const cps = normalizePoints(data);
  const m = cps.length;
  const ctrl = cps.map((p) => new THREE.Vector3(p.x, p.y ?? 0, p.z));
  const curve = new THREE.CatmullRomCurve3(ctrl, true, 'centripetal');
  curve.arcLengthDivisions = Math.max(6000, m * 200);
  const length = curve.getLength();
  const n = Math.round(length / spacing);
  const sp = length / n;

  const px = new Float32Array(n), py = new Float32Array(n), pz = new Float32Array(n);
  const tx = new Float32Array(n), tz = new Float32Array(n);
  const nx = new Float32Array(n), nz = new Float32Array(n);
  const ctrlAt = new Float32Array(n);
  const tmp = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const t = curve.getUtoTmapping(i / n, 0);
    curve.getPoint(t, tmp);
    px[i] = tmp.x; py[i] = tmp.y; pz[i] = tmp.z;
    ctrlAt[i] = t * m;
  }
  for (let i = 0; i < n; i++) {
    const a = wrap(i - 1, n), b = wrap(i + 1, n);
    let dx = px[b] - px[a], dz = pz[b] - pz[a];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    tx[i] = dx; tz[i] = dz; nx[i] = dz; nz[i] = -dx;
  }
  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = wrap(i - 2, n), b = wrap(i + 2, n);
    let dh = Math.atan2(tx[b], tz[b]) - Math.atan2(tx[a], tz[a]);
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    raw[i] = dh / (4 * sp);
  }
  const curv = smooth(raw, 6);

  // ---- per-point metadata → per-sample arrays ----
  const interp = (get: (p: ControlPoint) => number | undefined, fallback: (i: number) => number) => {
    const out = new Float32Array(n);
    const has = cps.map((p) => get(p) !== undefined);
    const anyPoint = has.some(Boolean);
    for (let i = 0; i < n; i++) {
      if (!anyPoint) { out[i] = fallback(i); continue; }
      const c = ctrlAt[i];
      let a = Math.floor(c), b = a + 1, guard = 0;
      while (!has[wrap(a, m)] && guard++ < m) a--;
      guard = 0;
      while (!has[wrap(b, m)] && guard++ < m) b++;
      const va = get(cps[wrap(a, m)]) ?? fallback(i), vb = get(cps[wrap(b, m)]) ?? fallback(i);
      const f = b === a ? 0 : (c - a) / (b - a);
      out[i] = va + (vb - va) * Math.min(1, Math.max(0, f));
    }
    return out;
  };
  const sticky = <T,>(get: (p: ControlPoint) => T | undefined) => {
    const out: (T | undefined)[] = new Array(n);
    let cur: T | undefined;
    for (let k = m - 1; k >= 0 && cur === undefined; k--) cur = get(cps[k]); // carried over from the end of the lap
    let prevIdx = -1;
    for (let i = 0; i < n; i++) {
      const idx = Math.floor(ctrlAt[i]);
      if (idx !== prevIdx) {
        for (let k = prevIdx + 1; k <= idx; k++) { const v = get(cps[wrap(k, m)]); if (v !== undefined) cur = v; }
        prevIdx = idx;
      }
      out[i] = cur;
    }
    return out;
  };

  const widthFromZones = (i: number) => {
    let w = data.width;
    for (const z of data.widthZones ?? []) if (inRange(z.from, z.to, ctrlAt[i])) w = z.width;
    return w;
  };
  const hw = smooth(interp((p) => p.w, widthFromZones).map((w) => (w + (data.roadUpgrade?.extraWidth ?? 0)) / 2), 10);
  const halfW = Math.max(...hw);
  const bank = smooth(interp((p) => (p.bank !== undefined ? p.bank * DEG : undefined), () => 0), 8);
  const gradeRaw = new Float32Array(n);
  for (let i = 0; i < n; i++) gradeRaw[i] = (py[wrap(i + 2, n)] - py[wrap(i - 2, n)]) / (4 * sp);
  const grade = smooth(gradeRaw, 4);
  const vRaw = new Float32Array(n);
  for (let i = 0; i < n; i++) vRaw[i] = -(grade[wrap(i + 5, n)] - grade[wrap(i - 5, n)]) / (10 * sp);
  const vcurv = smooth(vRaw, 8);
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) { minY = Math.min(minY, py[i]); maxY = Math.max(maxY, py[i]); }

  // ---- styles & zones ----
  const kerbW = data.kerbWidth ?? 1.0;
  const defRun = data.defaultRunoff ?? { type: 'grass' as const, width: 14 };
  const wallStyleL = new Uint8Array(n), wallStyleR = new Uint8Array(n), zoneBits = new Uint8Array(n);
  const defStyle = WALL_STYLES.indexOf(data.wallStyle ?? 'tecpro');
  for (let i = 0; i < n; i++) {
    let l = defStyle, r = defStyle;
    for (const z of data.wallZones ?? []) {
      if (!inRange(z.from, z.to, ctrlAt[i])) continue;
      const st = WALL_STYLES.indexOf(z.style);
      if (z.side !== 'right') l = st;
      if (z.side !== 'left') r = st;
    }
    wallStyleL[i] = l; wallStyleR[i] = r;
    let bits = 0;
    for (const z of data.zones ?? []) if (inRange(z.from, z.to, ctrlAt[i])) bits |= ZONE_BITS[z.kind];
    for (const d of data.dressing ?? []) if ((d.kind === 'crowdRow' || d.kind === 'bazaarRow') && inRange(d.from, d.to, ctrlAt[i])) bits |= ZONE_BITS.crowd;
    zoneBits[i] = bits;
  }

  // ---- run-off & barriers ----
  const ptRunL = sticky((p) => p.runoffL ?? p.runoff);
  const ptRunR = sticky((p) => p.runoffR ?? p.runoff);
  const ptRunW = sticky((p) => p.runoffWidth);
  const wallL = new Float32Array(n), wallR = new Float32Array(n);
  const runL = new Uint8Array(n), runR = new Uint8Array(n);
  const concrete = WALL_STYLES.indexOf('concrete');
  for (let i = 0; i < n; i++) {
    let wl = defRun.width, wr = defRun.width;
    let tl = sid(defRun.type), tr = tl;
    const c = ctrlAt[i];
    for (const z of data.runoff ?? []) {
      if (!inRange(z.from, z.to, c)) continue;
      let side = z.side;
      if (side === 'outer') side = Math.abs(curv[i]) < 1 / 900 ? 'both' : curv[i] > 0 ? 'right' : 'left';
      if (side === 'left' || side === 'both') { wl = z.width; tl = sid(z.type); }
      if (side === 'right' || side === 'both') { wr = z.width; tr = sid(z.type); }
    }
    const pw = ptRunW[i];
    const kL = ptRunL[i], kR = ptRunR[i];
    if (kL) { tl = sid(RUNOFF_SURFACE[kL]); wl = kL === 'wall' ? 0.5 : pw ?? wl; if (kL === 'wall') wallStyleL[i] = concrete; }
    else if (pw !== undefined) wl = pw;
    if (kR) { tr = sid(RUNOFF_SURFACE[kR]); wr = kR === 'wall' ? 0.5 : pw ?? wr; if (kR === 'wall') wallStyleR[i] = concrete; }
    else if (pw !== undefined) wr = pw;
    let dl = hw[i] + kerbW + wl;
    let dr = hw[i] + kerbW + wr;
    const r = 1 / Math.max(Math.abs(curv[i]), 1e-6);
    const minWall = hw[i] + kerbW + Math.min(wl, wr, 4);
    if (curv[i] > 0) dl = Math.max(minWall, Math.min(dl, r * 0.8));
    else dr = Math.max(minWall, Math.min(dr, r * 0.8));
    wallL[i] = dl; wallR[i] = dr; runL[i] = tl; runR[i] = tr;
  }
  const sl = smooth(wallL, 8), sr = smooth(wallR, 8);
  for (let i = 0; i < n; i++) {
    wallL[i] = Math.max(Math.min(wallL[i], sl[i]), hw[i] + kerbW + 0.45);
    wallR[i] = Math.max(Math.min(wallR[i], sr[i]), hw[i] + kerbW + 0.45);
  }
  // closed barriers: a step in a barrier becomes an angled barrier (the wider run-off tapers into the narrower)
  if (data.closedBarriers) {
    const slope = (typeof data.closedBarriers === 'object' ? data.closedBarriers.taper : undefined) ?? 0.3;
    for (const w of [wallL, wallR]) {
      const left = w === wallL;
      const src = Float32Array.from(w);
      const reach = Math.ceil(30 / (slope * sp));
      for (let i = 0; i < n; i++) {
        let m = src[i];
        for (let k = -reach; k <= reach; k++) { const v = src[wrap(i + k, n)] - slope * Math.abs(k) * sp; if (v > m) m = v; }
        // never past the centre of a corner on its inside
        const inside = left ? curv[i] > 0 : curv[i] < 0;
        if (inside) m = Math.max(src[i], Math.min(m, 0.8 / Math.max(Math.abs(curv[i]), 1e-6)));
        w[i] = m;
      }
    }
  }
  // tyre walls on the outside of corners that have gravel or sand traps
  const tyres = WALL_STYLES.indexOf('tyres'), tecpro = WALL_STYLES.indexOf('tecpro');
  for (let i = 0; i < n; i++) {
    if (Math.abs(curv[i]) < 1 / 260) continue;
    if (curv[i] > 0 && wallStyleR[i] === tecpro && (runR[i] === sid('gravel') || runR[i] === sid('sand'))) wallStyleR[i] = tyres;
    if (curv[i] < 0 && wallStyleL[i] === tecpro && (runL[i] === sid('gravel') || runL[i] === sid('sand'))) wallStyleL[i] = tyres;
  }

  // ---- kerbs on apexes (inside) and exits (outside) ----
  const kerbL = new Uint8Array(n), kerbR = new Uint8Array(n);
  const regions = cornerRegions(curv, n, sp, 1 / 300);
  for (const reg of regions) {
    const inside = reg.sign > 0 ? kerbL : kerbR;
    const outside = reg.sign > 0 ? kerbR : kerbL;
    const end = reg.end < reg.start ? reg.end + n : reg.end;
    const apex = reg.apex < reg.start ? reg.apex + n : reg.apex;
    for (let k = reg.start - 6; k <= end + 4; k++) inside[wrap(k, n)] = 1;
    // (upgraded circuits: longer kerbs at the exit and the entry — v55)
    const up = !!data.roadUpgrade?.kerbs;
    for (let k = apex; k <= end + Math.round((up ? 48 : 35) / sp); k++) outside[wrap(k, n)] = 1;
    if (up) {
      for (let k = reg.start - Math.round(34 / sp); k <= reg.start + Math.round(10 / sp) && k < apex; k++) outside[wrap(k, n)] = 1;
    }
  }
  const ptKerb = sticky((p) => p.kerb);
  for (let i = 0; i < n; i++) {
    // On upgraded circuits a marked blind crest suppresses kerbs locally, not on the whole lap.
    const override = data.roadUpgrade?.kerbs ? cps[wrap(Math.round(ctrlAt[i]), m)].kerb : ptKerb[i];
    if (override === true) kerbL[i] = kerbR[i] = 1;
    else if (override === false) kerbL[i] = kerbR[i] = 0;
    // no kerbs right against walls
    if (wallL[i] < hw[i] + kerbW + 0.8) kerbL[i] = 0;
    if (wallR[i] < hw[i] + kerbW + 0.8) kerbR[i] = 0;
  }

  // ---- measured walls and run-off (circuits built from a 3D model); kerbs stay automatic ----
  if (data.profile) applyProfile(data, length, n, sp, hw, kerbW, { wallL, wallR, runL, runR, kerbL, kerbR, wallStyleL, wallStyleR });

  // ---- corners ----
  const ctrlToS = (c: number) => {
    let best = 0, bd = Infinity;
    for (let i = 0; i < n; i++) { const d = Math.abs(ctrlAt[i] - c); if (d < bd) { bd = d; best = i; } }
    return best * sp;
  };
  let corners: BuiltTrack['corners'];
  const labelled = cps.map((p, k) => ({ p, k })).filter(({ p }) => p.label);
  if (data.corners?.length) corners = data.corners.map((c) => ({ label: c.label, name: c.name, s: ctrlToS(c.at) }));
  else if (labelled.length) corners = labelled.map(({ p, k }) => ({ label: p.label!, name: p.name, s: ctrlToS(k) }));
  else corners = cornerRegions(curv, n, sp, 1 / 220).sort((a, b) => a.apex - b.apex).map((r, k) => ({ label: `T${k + 1}`, s: r.apex * sp }));

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, px[i]); maxX = Math.max(maxX, px[i]);
    minZ = Math.min(minZ, pz[i]); maxZ = Math.max(maxZ, pz[i]);
  }

  // ---- sectors: given, or three roughly equal parts moved onto a straight-ish spot ----
  const quiet = (target: number) => {
    let best = Math.round(target / sp), bv = Infinity;
    for (let k = -75; k <= 75; k++) {
      const i = wrap(Math.round(target / sp) + k, n);
      const v = Math.abs(curv[i]) * 1000 + Math.abs(k) * 0.01;
      if (v < bv) { bv = v; best = i; }
    }
    return best * sp;
  };
  const sectorS = (data.sectorsAt ? data.sectorsAt.map(ctrlToS)
    : data.sectors ? [data.sectors[0] * length, data.sectors[1] * length]
      : [quiet(length / 3), quiet((2 * length) / 3)]) as [number, number];

  const t = {
    data, length, n, spacing: sp, px, py, pz, tx, tz, nx, nz, curv, ctrlAt,
    halfWidth: halfW, hw, bank, grade, vcurv, kerbWidth: kerbW,
    kerbColors: (data.kerbStyle === 'blue-white' ? ['#1f5fd1', '#f2f2f2'] : ['#d42020', '#f2f2f2']) as [string, string],
    wallL, wallR, wallGapL: new Uint8Array(n), wallGapR: new Uint8Array(n), runL, runR, kerbL, kerbR,
    wallStyleL, wallStyleR, zoneBits, corners, minY, maxY, sectorS,
    wingZones: [], grid: [], pit: null, brakeZones: [], boards: [], marshals: [], stands: [],
    bounds: { minX, maxX, minZ, maxZ },
  } as unknown as BuiltTrack;

  // ---- colliders on the real barrier faces: they decide the walls (wallL/wallR become ray distances to them) ----
  t.colliders = null;
  if (data.colliders) {
    t.colliders = buildColliders(data.colliders.lines, data.colliders.height, px, pz);
    wallsFromColliders(t, t.colliders);
    for (let i = 0; i < n; i++) {
      if (t.wallL[i] < hw[i] + kerbW * 0.5) kerbL[i] = 0;
      if (t.wallR[i] < hw[i] + kerbW * 0.5) kerbR[i] = 0;
    }
  }

  // ---- start grid: 20 slots, two per row, staggered ----
  for (let k = 0; k < 20; k++) {
    const s = length - 14 - k * 8;
    const i = Math.floor(s / sp) % n;
    t.grid.push({ s, d: (k % 2 === 0 ? 1 : -1) * Math.min(3.2, hw[i] - 2.2) });
  }

  t.pit = data.pitLane ? measuredPit(t, data.pitLane) : buildPit(t, regions);
  if (data.profile) dropKerbScraps(t.kerbL, t.kerbR, n, sp);
  // every circuit collides with faces: the real barrier faces (model circuits) or exactly the drawn walls
  if (!t.colliders) t.colliders = proceduralColliders(t);
  t.wingZones = wingZones(t, ctrlToS);
  t.racing = computeRacingLine(t);
  if (data.roadUpgrade?.kerbs) t.sausage = findSausage(t);
  t.brakeZones = brakeZones(t);
  placeTrackside(t);
  t.tvCams = computeTvCams(t);
  return t;
}

/* ------------------------------------------------------------------ */

interface Region { start: number; end: number; apex: number; sign: 1 | -1; peak: number }

/** Contiguous stretches where |curvature| exceeds `thresh` (one per corner; chicanes give two). */
function cornerRegions(curv: Float32Array, n: number, sp: number, thresh: number): Region[] {
  const out: Region[] = [];
  let s0 = 0;
  for (let i = 0; i < n; i++) if (Math.abs(curv[i]) < thresh * 0.5) { s0 = i; break; }
  let cur: Region | null = null;
  for (let k = 0; k < n; k++) {
    const i = s0 + k;
    const c = curv[wrap(i, n)];
    const sign = (c > 0 ? 1 : -1) as 1 | -1;
    if (Math.abs(c) > thresh) {
      if (cur && cur.sign === sign) { cur.end = i; if (Math.abs(c) > cur.peak) { cur.peak = Math.abs(c); cur.apex = i; } }
      else { if (cur) out.push(cur); cur = { start: i, end: i, apex: i, sign, peak: Math.abs(c) }; }
    } else if (cur && (i - cur.end) * sp > 20) { out.push(cur); cur = null; }
  }
  if (cur) out.push(cur);
  return out.map((r) => ({ ...r, start: wrap(r.start, n), end: wrap(r.end, n), apex: wrap(r.apex, n) }));
}

function smooth(src: Float32Array, radius: number) {
  const n = src.length;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let j = -radius; j <= radius; j++) acc += src[wrap(i + j, n)];
    out[i] = acc / (radius * 2 + 1);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Pit lane: splits from the main straight, rejoins after turn 1       */
/* ------------------------------------------------------------------ */

function buildPit(t: BuiltTrack, regions: Region[]): PitLane | null {
  const { n, spacing: sp, length: L, curv } = t;
  const cfg = t.data.pit ?? {};
  const firsts = regions.filter((r) => r.peak > 1 / 260).map((r) => ({ ...r, s: r.start * sp })).sort((a, b) => a.s - b.s);
  const t1 = firsts.find((r) => r.s > 40) ?? firsts[0];
  if (!t1) return null;
  let side: 1 | -1;
  const want = cfg.side ?? t.data.pitSide ?? 'auto';
  if (want === 'left') side = 1; else if (want === 'right') side = -1; else side = t1.sign > 0 ? -1 : 1; // outside of T1
  // A short lane on the main straight (≈ 340 m: ramps, speed-limit lines and the 10 garages): it leaves late on the
  // straight before the line and rejoins early, before turn 1 when the straight is long enough (≈ 18–22 s per stop).
  // straight before the line
  let straightBack = 0;
  while (straightBack < 420 && Math.abs(curv[wrap(n - 1 - Math.round(straightBack / sp), n)]) < 1 / 450) straightBack += sp;
  // straight after the line up to turn 1's start
  const straightAhead = Math.max(0, t1.s - 25);
  const TOTAL = cfg.length ?? 340;
  // the lane ends before turn 1 when it can (at least 120 m after the line), the rest of it before the line
  let exitS = Math.min(Math.max(120, Math.min(straightAhead, TOTAL / 2 + 10)), L * 0.25);
  let back = Math.max(cfg.entryBefore ?? 0, TOTAL - exitS);
  // a short straight before the line: the lane takes more of the straight after it (and may run past turn 1)
  if (back > Math.max(150, straightBack)) { back = Math.max(150, straightBack); exitS = Math.min(L * 0.25, TOTAL - back); }
  const originalExit = exitS;
  // v61: a longer lane at both ends — the cars brake from race speed to the pit limit IN the lane (no slamming the
  // speed down to 80 at a short entry) and get back up to speed in it before they merge. The speed-limit lines and
  // the garages stay where they were; only the entry moves earlier and the exit later (default 250 m each way).
  // cfg.entryAt / exitAt put the ends at given lap distances instead (Alp Halqasi: the real circuit's positions).
  const origEntry = L - back;
  // how far the lane can run along the track there: not round the inside of a tight bend (the lane — offset from the
  // track — would turn tighter than any car could drive it)
  const reach = (from: number, dir: 1 | -1, want: number) => {
    let d = 0;
    for (; d < want; d += sp) {
      const i = wrap(Math.round((from + dir * d) / sp), n);
      const r = 1 / Math.max(1e-6, Math.abs(curv[i]));
      if (Math.sign(curv[i]) === side && r < 45) break;   // the pit side is the inside of the bend
    }
    return Math.max(0, d - 10);
  };
  let entryExt = reach(origEntry, -1, cfg.entryExtension ?? 250);
  const upgrade = t.data.roadUpgrade?.pitExitExtension ?? 0;
  let exitExt = upgrade + reach(originalExit + upgrade, 1, cfg.exitExtension ?? 250);
  if (cfg.entryAt !== undefined) entryExt = Math.max(0, ((origEntry - cfg.entryAt) % L + L) % L);
  if (cfg.exitAt !== undefined) exitExt = Math.max(0, cfg.exitAt - originalExit);
  const extension = exitExt;
  exitS += extension;
  const entryS = ((origEntry - entryExt) % L + L) % L;
  const mode = new Uint8Array(n), center = new Float32Array(n), inner = new Float32Array(n), outer = new Float32Array(n);
  const ramp = 55;
  const entrySample = Math.round(entryS / sp);
  const total = ((exitS - entryS) % L + L) % L;
  const laneInX = new Float32Array(n).fill(-1);
  for (let k = 0; k <= Math.round(total / sp); k++) {
    const sAlong = k * sp;
    const i = wrap(entrySample + k, n);
    const hwI = t.hw[i];
    const innerD = hwI + t.kerbWidth + 2.2;
    const full = innerD + 0.6 + 5.5;
    const rampIn = Math.min(1, sAlong / ramp), rampOut = Math.min(1, extension ? Math.max(0, total - sAlong) / (ramp + extension) : (total - sAlong) / ramp);
    const f = smoothstep(Math.min(rampIn, rampOut));
    let c = hwI - 1.5 + (full - (hwI - 1.5)) * f;
    // (v61) the added entry lane runs right beside the track (5.8 m wide, open — no pit wall), and only over its
    // last 60 m moves out to the walled pit lane
    if (sAlong < entryExt) {
      const near = hwI + 3.6;
      const g = smoothstep(Math.max(0, Math.min(1, (sAlong - (entryExt - 60)) / 60)));
      const cNear = hwI - 1.5 + (near - (hwI - 1.5)) * smoothstep(rampIn);
      c = cNear + (full - cNear) * g;
      laneInX[i] = Math.max(hwI + 0.3, c - 2.9);
    }
    center[i] = c;
    inner[i] = innerD;
    // Taper the outer asphalt edge back to the race surface without a transverse step.
    outer[i] = sAlong < entryExt ? Math.max(c + 2.9, c + 5.5 * smoothstep(Math.max(0, (sAlong - (entryExt - 60)) / 60)))
      : extension && rampOut < 1 ? hwI + (full + 5.5 - hwI) * smoothstep(rampOut) : c + 5.5;
    // (v61: the added lane before the original entry is open — no pit wall there: it runs beside the last corners,
    // and a wall at their exit made the cars running wide crash into it)
    mode[i] = rampIn < 1 || rampOut < 1 || sAlong < entryExt ? 1 : 2;
  }
  const w = side > 0 ? t.wallL : t.wallR;
  const run = side > 0 ? t.runL : t.runR;
  const style = side > 0 ? t.wallStyleL : t.wallStyleR;
  for (let i = 0; i < n; i++) {
    if (!mode[i]) continue;
    run[i] = SURFACE_IDS.indexOf('paved');
    if (mode[i] === 1) { w[i] = Math.max(w[i], outer[i] + 0.4); if (style[i] === WALL_STYLES.indexOf('tyres')) style[i] = WALL_STYLES.indexOf('tecpro'); }
    else { w[i] = inner[i]; style[i] = WALL_STYLES.indexOf('concrete'); }
    if (side > 0) t.kerbL[i] = 0; else t.kerbR[i] = 0;
  }
  const gap = side > 0 ? t.wallGapL : t.wallGapR;
  for (let i = 0; i < n; i++) if (Math.abs(w[wrap(i + 1, n)] - w[i]) > 1.5) gap[i] = 1;
  const limA = (origEntry + ramp + 8) % L, limB = (originalExit - ramp - 8 + L) % L;
  // the 10 garages (16 m apart) centred between the speed-limit lines
  const between = back + originalExit - 2 * (ramp + 8);
  const g0 = limA + Math.max(12, (between - 9 * 16) / 2);
  const garages: PitLane['garages'] = [];
  for (let k = 0; k < 10; k++) garages.push({ s: (g0 + k * 16) % L, team: k });
  const laneIn = new Float32Array(n);
  for (let i = 0; i < n; i++) if (mode[i]) {
    laneIn[i] = laneInX[i] >= 0 ? laneInX[i] : center[i] - 5.5;
    if (extension && i * sp <= exitS + sp && mode[i] === 1 && laneInX[i] < 0) laneIn[i] = Math.min(laneIn[i], t.hw[i] - 0.05);
  }
  return { side, entryS, exitS, mode, center, inner, outer, limitS: [limA, limB], garages, length: total, laneIn, exitExt: extension, entryExt };
}

const lerpArr = (a: number[], f: number, wrapAround: boolean) => {
  const N = a.length;
  if (!wrapAround) { const c = Math.max(0, Math.min(N - 1, f)); const i = Math.min(N - 2, Math.floor(c)); return a[i] + (a[i + 1] - a[i]) * (c - i); }
  const i = ((Math.floor(f) % N) + N) % N, j = (i + 1) % N;
  return a[i] + (a[j] - a[i]) * (f - Math.floor(f));
};
const inRuns = (runs: [number, number][] | undefined, s: number) => !!runs && runs.some(([a, b]) => s >= a && s <= b);

/** Lap-fraction lookup into a measured per-sample array (e.g. the wall shift) at built-track distance s. */
export function profileAt(t: BuiltTrack, arr: number[] | undefined, s: number) {
  const pr = t.data.profile;
  if (!pr || !arr) return 0;
  return lerpArr(arr, (s * (pr.length / t.length)) / pr.step, true);
}

/** Walls and run-off surfaces measured from the model, mapped onto the built spline by lap fraction. */
function applyProfile(data: TrackData, L: number, n: number, sp: number, hw: Float32Array, kerbW: number, o: {
  wallL: Float32Array; wallR: Float32Array; runL: Uint8Array; runR: Uint8Array; kerbL: Uint8Array; kerbR: Uint8Array; wallStyleL: Uint8Array; wallStyleR: Uint8Array;
}) {
  const pr = data.profile!;
  const k = pr.length / L;
  const concrete = WALL_STYLES.indexOf('concrete');
  for (let i = 0; i < n; i++) {
    const sm = i * sp * k;
    o.wallL[i] = lerpArr(pr.wallL, sm / pr.step, true);
    o.wallR[i] = lerpArr(pr.wallR, sm / pr.step, true);
    o.runL[i] = sid(inRuns(pr.asphaltL, sm) ? 'asphalt' : 'paved');
    o.runR[i] = sid(inRuns(pr.asphaltR, sm) ? 'asphalt' : 'paved');
    o.wallStyleL[i] = o.wallStyleR[i] = concrete;
    // street circuit: kerbs only where at least half a kerb fits before the wall
    if (o.wallL[i] < hw[i] + kerbW * 0.5) o.kerbL[i] = 0;
    if (o.wallR[i] < hw[i] + kerbW * 0.5) o.kerbR[i] = 0;
  }
}

/** No kerb scraps on measured street circuits: drop pieces shorter than 12 m (after walls and pit lane cut them). */
function dropKerbScraps(kerbL: Uint8Array, kerbR: Uint8Array, n: number, sp: number) {
  for (const k of [kerbL, kerbR]) {
    let a = -1;
    for (let i = 0; i <= n; i++) {
      const on = i < n && k[i] === 1;
      if (on && a < 0) a = i;
      if (!on && a >= 0) { if ((i - a) * sp < 12) k.fill(0, a, i); a = -1; }
    }
  }
}

/** Pit lane measured from the model: lane edges per sample, a pit wall only where the model has a wall. */
function measuredPit(t: BuiltTrack, mp: MeasuredPit): PitLane {
  const { n, spacing: sp, length: L } = t;
  const Lm = t.data.profile?.length ?? L;
  const k = L / Lm;
  const side = (mp.side === 'left' ? 1 : -1) as 1 | -1;
  const total = (mp.exit - mp.entry + Lm) % Lm;
  const mode = new Uint8Array(n), center = new Float32Array(n), inner = new Float32Array(n), outer = new Float32Array(n), laneIn = new Float32Array(n);
  const w = side > 0 ? t.wallL : t.wallR;
  const run = side > 0 ? t.runL : t.runR;
  const kerb = side > 0 ? t.kerbL : t.kerbR;
  for (let i = 0; i < n; i++) {
    const u = (i * sp / k - mp.entry + Lm) % Lm;   // measured metres from the entry
    if (u > total) continue;
    const a = lerpArr(mp.inner, u / mp.step, false), b = lerpArr(mp.outer, u / mp.step, false);
    const walled = inRuns(mp.wallRuns, u);
    mode[i] = walled ? 2 : 1;
    laneIn[i] = a; center[i] = (a + b) / 2; outer[i] = b;
    inner[i] = walled ? a - 0.45 : a;
    if (walled) w[i] = Math.min(w[i], inner[i]);
    else w[i] = Math.max(w[i], b + 0.4);
    run[i] = SURFACE_IDS.indexOf('asphalt');
    kerb[i] = 0;
  }
  const garages: PitLane['garages'] = [];
  for (let b = 0; b < mp.boxes; b++) {
    const u = mp.boxFrom + ((mp.boxTo - mp.boxFrom) * (b + 0.5)) / mp.boxes;
    garages.push({ s: (((mp.entry + u) % Lm) * k), team: b });
  }
  return {
    side, entryS: mp.entry * k, exitS: mp.exit * k, mode, center, inner, outer, laneIn,
    limitS: [((mp.entry + mp.limit[0]) % Lm) * k, ((mp.entry + mp.limit[1]) % Lm) * k],
    garages, length: total * k,
  };
}

const smoothstep = (x: number) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };

/* ------------------------------------------------------------------ */
/* Queries                                                             */
/* ------------------------------------------------------------------ */

export function projectOnTrack(t: BuiltTrack, x: number, z: number, hint: number, out: TrackProjection): TrackProjection {
  const n = t.n;
  let best = -1, bestD = Infinity;
  if (hint < 0) {
    for (let i = 0; i < n; i++) {
      const dx = x - t.px[i], dz = z - t.pz[i];
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
  } else {
    for (let j = -30; j <= 30; j++) {
      const i = wrap(hint + j, n);
      const dx = x - t.px[i], dz = z - t.pz[i];
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
  }
  const a = wrap(best - 1, n), b = wrap(best + 1, n);
  let i0 = best, f = 0;
  const fNext = segParam(t, best, b, x, z);
  if (fNext > 0) { i0 = best; f = Math.min(fNext, 1); }
  else { const fPrev = segParam(t, a, best, x, z); i0 = a; f = Math.max(0, Math.min(fPrev, 1)); }
  const i1 = wrap(i0 + 1, n);
  const cx = t.px[i0] + (t.px[i1] - t.px[i0]) * f;
  const cz = t.pz[i0] + (t.pz[i1] - t.pz[i0]) * f;
  const lnx = t.nx[i0] + (t.nx[i1] - t.nx[i0]) * f;
  const lnz = t.nz[i0] + (t.nz[i1] - t.nz[i0]) * f;
  out.i = i0; out.f = f;
  out.s = (i0 + f) * t.spacing;
  out.d = (x - cx) * lnx + (z - cz) * lnz;
  out.y = t.py[i0] + (t.py[i1] - t.py[i0]) * f + bankOffset(t, i0, out.d);
  return out;
}

/** Height of the (banked) surface relative to the centre line at lateral offset d. */
export function bankOffset(t: BuiltTrack, i: number, d: number) {
  const b = t.bank[i];
  if (b === 0) return 0;
  const lim = t.hw[i] + t.kerbWidth;
  return Math.tan(b) * Math.max(-lim, Math.min(lim, d));
}

function segParam(t: BuiltTrack, a: number, b: number, x: number, z: number) {
  const ex = t.px[b] - t.px[a], ez = t.pz[b] - t.pz[a];
  const l2 = ex * ex + ez * ez || 1;
  return ((x - t.px[a]) * ex + (z - t.pz[a]) * ez) / l2;
}

/** Surface id under a point at lateral offset d next to sample i. */
/** Only a slow outside exit with a broad paved escape area can host a raised strip. */
function findSausage(t: BuiltTrack): BuiltTrack['sausage'] {
  const steps = Math.ceil(8 / t.spacing);
  for (const side of [1, -1] as const) {
    const kerb = side > 0 ? t.kerbL : t.kerbR;
    const run = side > 0 ? t.runL : t.runR;
    const wall = side > 0 ? t.wallL : t.wallR;
    let streak = 0;
    for (let i = 0; i < t.n; i++) {
      // Outside the bend or on its exit. Placement starts beyond the complete regular kerb.
      const exit = t.curv[i] * side < -1 / 900;
      const lineClearance = t.hw[i] + t.kerbWidth - t.racing.offset[i] * side > 2.5;
      const room = wall[i] >= t.hw[i] + t.kerbWidth + 3;
      const clear = !(t.pit?.mode[i]) && !(t.zoneBits[i] & (ZONE_BITS.tunnel | ZONE_BITS.ariq));
      if (exit && lineClearance && room && clear && kerb[i] && run[i] === sid('paved') && t.racing.speed[i] < 40) streak++;
      else streak = 0;
      if (streak === steps + 1) return { side, start: i - steps, end: i };
    }
  }
  return undefined;
}

export const SAUSAGE = { gap: 0.2, width: 0.55, height: 0.05 } as const;

/** Width of the painted white line at the edge of the asphalt (m). */
const LINE_WIDTH = 0.25;

export function surfaceAt(t: BuiltTrack, i: number, d: number): number {
  const ad = Math.abs(d);
  const hw = t.hw[i];
  const proceduralEdge = !!(t.data.roadUpgrade || t.data.landmarksModel);
  if (proceduralEdge && ad <= hw + 0.05) return ad >= hw - 0.28 && ad <= hw - 0.02 ? 6 : 0;
  if (ad <= hw) return ad > hw - LINE_WIDTH ? 6 : 0; // painted white edge line
  const left = d > 0;
  const pit = t.pit;
  if (pit && pit.mode[i] && (pit.side > 0) === left && ad > pit.laneIn[i] && ad < pit.outer[i]) return 0;
  const raised = t.sausage;
  const raisedInner = hw + t.kerbWidth + SAUSAGE.gap;
  if (raised && i >= raised.start && i < raised.end && (raised.side > 0) === left &&
      ad >= raisedInner && ad <= raisedInner + SAUSAGE.width) return sid('sausage');
  if (ad <= hw + t.kerbWidth) return (left ? t.kerbL[i] : t.kerbR[i]) ? 1 : proceduralEdge ? 0 : (left ? t.runL[i] : t.runR[i]);
  return left ? t.runL[i] : t.runR[i];
}

/**
 * Unsigned distance from the centre line to the outer edge of the drivable area on one side at sample i:
 * the barrier, or the pit lane's outer wall where the lane runs on that side.
 */
export function drivableLimit(t: BuiltTrack, i: number, side: 1 | -1) {
  let w = side > 0 ? t.wallL[i] : t.wallR[i];
  const p = t.pit;
  if (p && p.mode[i] && p.side === side) w = Math.max(w, p.outer[i] + (p.mode[i] === 1 ? 0.4 : 0));
  // the garages open onto the lane: their back wall is the limit there
  if (p && p.side === side && !t.data.pitLane && inGarageRow(t, i * t.spacing, 1)) w = Math.max(w, p.outer[i] + GARAGE.depth);
  return w;
}

export function sampleAtS(t: BuiltTrack, s: number) {
  const L = t.length;
  const ss = ((s % L) + L) % L;
  const fi = ss / t.spacing;
  const i = Math.floor(fi) % t.n;
  return { i, f: fi - Math.floor(fi) };
}

export function inWingZone(t: BuiltTrack, s: number) {
  for (const [a, b] of t.wingZones) if (a <= b ? s >= a && s <= b : s >= a || s <= b) return true;
  return false;
}

/* ------------------------------------------------------------------ */
/* Racing line + speed profile                                         */
/* ------------------------------------------------------------------ */

/**
 * Minimum-curvature line (iterative relaxation inside the track edges). It
 * naturally runs outside → apex → outside through corners; target speeds come
 * from the car's grip (incl. downforce, banking, crests) with forward
 * acceleration and backward braking passes.
 */
export const Pedal = { Full: 0, Partial: 1, Coast: 2, Brake: 3 } as const;
export const LINE_COLOURS = [[0.13, 0.88, 0.42], [1, 0.82, 0.15], [1, 0.18, 0.15]] as const;

export interface SpeedProfile {
  speed: Float32Array;
  zone: Uint8Array;      // racing/AI phase: straight, corner, heavy brake
  pedal: Uint8Array;     // actual recommendation: full, partial, coast, brake
  colour: Uint8Array;    // green (full), yellow (partial or coast), red (brake)
  distance: Float32Array; // distance to the next sample on this path, metres
  brake: Float32Array;    // available net deceleration, m/s²
  coast: Float32Array;    // deceleration with both pedals released, m/s²
  traction: Float32Array; // available net acceleration, m/s²
  vCap: Float32Array;
  idealLapTime: number;
}

/** Closed-lap, quasi-static speed envelope. Forces come from the car model; the passes run only at preparation. */
export function computeSpeedProfile(t: BuiltTrack, ks: Float32Array, c: CarSpec, gripScale = 0.86,
  path?: Pick<RacingLine, 'x' | 'z' | 'offset'>): SpeedProfile {
  const { n, spacing } = t, g = 9.81;
  const grip = gripScale * (t.data.surfaceGrip ?? 1);
  const gears = c.gearRatios.map((ratio) => ratio * c.finalDrive);
  const rpmPerSpeed = 60 / (2 * Math.PI * c.wheelRadius);
  const vTop = Math.min(100, c.maxRpm / (rpmPerSpeed * gears[gears.length - 1]));
  const tableSize = 100;
  const lat = [new Float32Array(tableSize + 1), new Float32Array(tableSize + 1)];
  const lon = [new Float32Array(tableSize + 1), new Float32Array(tableSize + 1)];
  const front = [new Float32Array(tableSize + 1), new Float32Array(tableSize + 1)];
  const drag = [new Float32Array(tableSize + 1), new Float32Array(tableSize + 1)];
  const engine = new Float32Array(tableSize + 1), engineBrake = new Float32Array(tableSize + 1);
  for (let v = 0; v <= tableSize; v++) {
    for (const open of [0, 1]) {
      const straight = open === 1;
      lat[open][v] = gripAccel(c, v, grip, false, straight);
      lon[open][v] = gripAccel(c, v, grip, true, straight);
      const { df } = aeroDownforce(c, v, straight);
      front[open][v] = (c.frontWeight * c.mass * g + c.aeroBalance * df) / (c.mass * g + df);
      drag[open][v] = aeroDrag(c, v, straight) / c.mass;
    }
    let best = 0, ratioForBrake = gears[gears.length - 1];
    for (const ratio of gears) {
      const rpm = Math.max(c.idleRpm, v * rpmPerSpeed * ratio);
      if (rpm > c.maxRpm) continue;
      const drive = torqueAt(c, rpm) * ratio * c.driveEfficiency / c.wheelRadius;
      if (drive > best) { best = drive; ratioForBrake = ratio; }
    }
    engine[v] = best * 0.94 / c.mass;
    const rpm = Math.max(c.idleRpm, v * rpmPerSpeed * ratioForBrake);
    engineBrake[v] = (250 + 0.05 * rpm) * Math.sqrt(ratioForBrake / 4.4) / c.mass;
  }
  const tab = (T: Float32Array, v: number) => {
    const i = Math.min(tableSize - 1, Math.floor(v));
    return T[i] + (T[i + 1] - T[i]) * (v - i);
  };

  const distance = new Float32Array(n), slope = new Float32Array(n), bankAccel = new Float32Array(n);
  const surface = new Float32Array(n), rolling = new Float32Array(n), open = new Uint8Array(n);
  const x = path?.x ?? t.px, z = path?.z ?? t.pz;
  const y = (i: number) => t.py[i] + bankOffset(t, i, path?.offset[i] ?? 0);
  const rearAxle = c.wheelbase * c.frontWeight;
  const axles = [c.wheelbase - rearAxle, c.wheelbase - rearAxle, -rearAxle, -rearAxle];
  const wheels = [c.trackFront / 2, -c.trackFront / 2, c.trackRear / 2, -c.trackRear / 2];
  const perWheelSurface = !!(t.data.roadUpgrade || t.data.landmarksModel);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const rise = y(j) - y(i);
    distance[i] = Math.max(0.1, Math.hypot(x[j] - x[i], z[j] - z[i], rise));
    slope[i] = g * rise / distance[i];
    bankAccel[i] = -g * Math.sin(t.bank[i]);
    const prev = wrap(i - 1, n);
    const heading = Math.atan2(x[j] - x[prev], z[j] - z[prev]);
    const rel = heading - Math.atan2(t.tx[i], t.tz[i]);
    const sr = Math.sin(rel), cr = Math.cos(rel);
    const sy = Math.sin(heading), cy = Math.cos(heading);
    for (let wheel = 0; wheel < 4; wheel++) {
      const a = axles[wheel], b = wheels[wheel];
      const q = perWheelSurface ? wrap(Math.floor(i + (a * cr - b * sr) / spacing), n) : i;
      const wx = x[i] + a * sy + b * cy, wz = z[i] + a * cy - b * sy;
      const d = perWheelSurface ? (wx - t.px[q]) * t.nx[q] + (wz - t.pz[q]) * t.nz[q]
        : (path?.offset[i] ?? 0) + a * sr + b * cr;
      const sf = SURFACES[SURFACE_IDS[surfaceAt(t, q, d)]];
      surface[i] += sf.grip / 4;
      rolling[i] += g * sf.rollDrag / 4;
    }
    open[i] = Math.abs(ks[i]) < 0.002 && inWingZone(t, i * spacing) ? 1 : 0;
  }
  const load = (i: number, v: number) => surface[i] * Math.max(0.3, 1 - Math.max(-0.02, t.vcurv[i]) * v * v / g);
  const lateral = (i: number, v: number) => Math.abs(v * v * ks[i] - bankAccel[i]);
  const vCap = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const steer = Math.atan(c.wheelbase * Math.abs(ks[i]));
    let lo = 2, hi = vTop;
    for (let it = 0; it < 13; it++) {
      const v = (lo + hi) / 2;
      const ay = lateral(i, v);
      const use = ay / (tab(lat[open[i]], v) * load(i, v));
      // Keep lock in reserve for tyre slip and fast lateral transitions. A near-straight needs no fixed allowance.
      const slipReserve = 0.07 * Math.min(1, Math.max(use * 1.8, ay / (1.8 * g)));
      if (use <= 1 && steer + slipReserve <= maxSteerAt(c, v)) lo = v;
      else hi = v;
    }
    vCap[i] = lo;
  }
  const lateralReserve = (i: number, v: number, aero: number, shape: number) => {
    const use = Math.min(1, lateral(i, v) / (tab(lat[aero], v) * load(i, v)));
    return Math.sqrt(Math.max(0, 1 - (use * shape) ** 2));
  };
  const resistance = (i: number, v: number, aero: number) => tab(drag[aero], v) + rolling[i] + slope[i];
  const brakeLimit = c.maxBrakeForce * c.brakePressure / c.mass;
  const brakeForce = (i: number, v: number) => {
    const reserve = lateralReserve(i, v, 0, Math.max(1, c.comboShape));
    // Allow headroom for brake application, uneven tyre loads and steering transients.
    const tyre = tab(lon[0], v) * load(i, v) * c.brakeGrip * 0.64 * reserve;
    // Weight transfer shifts braking grip forwards. ABS can reduce either axle separately.
    const f = Math.min(0.9, tab(front[0], v) + Math.min(brakeLimit, tyre) * c.cgHeight / (g * c.wheelbase));
    return Math.min(brakeLimit * c.brakeBias, tyre * f) + Math.min(brakeLimit * (1 - c.brakeBias), tyre * (1 - f));
  };
  const level = c.energy.modes[c.deployMode]?.share ?? 0.3;
  let elec = c.hybridPower * level;
  const driveForce = (i: number, v: number) => {
    const aero = open[i], reserve = lateralReserve(i, v, aero, 1);
    const rear = Math.min(0.85, 1 - tab(front[aero], v) + 0.12);
    const tyre = tab(lon[aero], v) * load(i, v) * rear * reserve * c.driveGrip;
    const hybrid = Math.min(c.hybridForceMax, elec * hybridTaper(c, v) / Math.max(v, 8)) / c.mass;
    return Math.min(tyre, tab(engine, v) + hybrid);
  };
  const accel = (i: number, v: number) => driveForce(i, v) - resistance(i, v, open[i]);
  const decel = (i: number, v: number) => brakeForce(i, v) + resistance(i, v, 0);
  const limitSpeed = (v: number, a: number, ds: number) => Math.sqrt(Math.max(4, v * v + 2 * a * ds));
  const solve = () => {
    const v = Float32Array.from(vCap);
    for (let pass = 0; pass < 24; pass++) {
      let change = 0;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const next = Math.min(v[j], limitSpeed(v[i], accel(i, v[i]), distance[i]));
        change = Math.max(change, v[j] - next);
        v[j] = next;
      }
      for (let i = n - 1; i >= 0; i--) {
        const j = (i + 1) % n;
        const next = Math.min(v[i], limitSpeed(v[j], decel(i, v[j]), distance[i]));
        change = Math.max(change, v[i] - next);
        v[i] = next;
      }
      if (change < 0.001) break;
    }
    return v;
  };
  let speed = solve();
  if (elec > 0) {
    let harvest = 0, deploy = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, v = speed[i], dt = distance[i] / v;
      const a = (speed[j] ** 2 - v ** 2) / (2 * distance[i]);
      if (a < -resistance(i, v, 0)) {
        harvest += Math.min(c.harvestPower * Math.min(1, v / c.harvestFullSpeed), -a * c.mass * v) * dt;
      } else if (a > 0 || v > vTop - 1) deploy += hybridTaper(c, v) * dt;
      else harvest += c.partHarvestPower * 0.5 * dt;
    }
    const sustainable = harvest / Math.max(1, deploy * c.hybridPower);
    if (sustainable < level) { elec = c.hybridPower * sustainable; speed = solve(); }
  }

  const zone = new Uint8Array(n), pedal = new Uint8Array(n), colour = new Uint8Array(n);
  const brake = new Float32Array(n), traction = new Float32Array(n), coast = new Float32Array(n);
  let idealLapTime = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, v = speed[i], next = speed[j];
    const a = (next ** 2 - v ** 2) / (2 * distance[i]);
    const required = a + resistance(i, v, open[i]);
    const braking = a + resistance(i, v, 0) < -tab(engineBrake, v) - 0.3;
    pedal[i] = braking ? Pedal.Brake : required <= 0.25 && a < 0 ? Pedal.Coast
      : required >= driveForce(i, v) * 0.85 && required > 0.25 ? Pedal.Full : Pedal.Partial;
    // AI racecraft and auto-generated trackside boards still use heavy braking and corner phases.
    zone[i] = braking && a < -9 ? 2 : braking || (vCap[i] < vTop * 0.94 && v > vCap[i] * 0.97) ? 1 : 0;
    brake[i] = decel(i, next);
    coast[i] = resistance(i, v, open[i]) + tab(engineBrake, v);
    traction[i] = accel(i, v);
    idealLapTime += 2 * distance[i] / (v + next);
  }
  for (let i = 0; i < n; i++) {
    const previous = pedal[wrap(i - 1, n)], next = pedal[(i + 1) % n];
    const stable = previous === next && (previous === Pedal.Partial || previous === Pedal.Full) &&
      (pedal[i] === Pedal.Partial || pedal[i] === Pedal.Full) ? previous : pedal[i];
    colour[i] = stable === Pedal.Brake ? 2 : stable === Pedal.Full ? 0 : 1;
  }
  return { speed, zone, pedal, colour, distance, brake, coast, traction, vCap, idealLapTime };
}

/* ------------------------------------------------------------------ */
/* Wing Boost, braking zones, trackside placement, TV cameras          */
/* ------------------------------------------------------------------ */

function wingZones(t: BuiltTrack, ctrlToS: (c: number) => number): [number, number][] {
  const d = t.data, L = t.length;
  if (d.wingBoost?.length) return d.wingBoost.map((z) => [((z.start % L) + L) % L, ((z.end % L) + L) % L]);
  if (d.wingBoostAt?.length) return d.wingBoostAt.map(([a, b]) => [ctrlToS(a), ctrlToS(b)]);
  if (d.wingBoostZones?.length) return d.wingBoostZones.map(([a, b]) => [a * L, b * L]);
  // automatic zones: the longest full-throttle straights of the CENTRE line (its own speed profile), so a zone
  // stays put when the racing line or the track width changes; it starts 90 m after the corner exit and ends 40 m
  // before the braking point
  const runs = fullThrottleRuns(t, true);
  return runs.filter((r) => r.len > 130).slice(0, d.wingBoostCount ?? 1).map((r) => [((r.start + 90) % L), ((r.end - 40 + L) % L)] as [number, number]);
}

/** Continuous full-throttle, near-straight stretches of the racing line (or of the centre line), longest first. */
export function fullThrottleRuns(t: BuiltTrack, centre = false) {
  const { n, spacing: sp } = t;
  const z = centre ? computeSpeedProfile(t, t.curv, BASE_CAR).zone : t.racing.zone;
  const ok = (i: number) => z[i] === 0 && Math.abs(t.curv[i]) < 1 / 500;
  let s0 = 0;
  while (s0 < n && ok(s0)) s0++;
  if (s0 === n) return [{ start: 0, end: 0, len: t.length }];
  const runs: { start: number; end: number; len: number }[] = [];
  let cur = -1;
  for (let k = 1; k <= n; k++) {
    const i = (s0 + k) % n;
    if (ok(i)) { if (cur < 0) cur = s0 + k; }
    else if (cur >= 0) { runs.push({ start: (cur * sp) % t.length, end: ((s0 + k) * sp) % t.length, len: (s0 + k - cur) * sp }); cur = -1; }
  }
  return runs.sort((a, b) => b.len - a.len);
}

function brakeZones(t: BuiltTrack): BrakeZone[] {
  const { n, spacing: sp } = t;
  const v = t.racing.speed, z = t.racing.zone;
  const out: BrakeZone[] = [];
  for (let i = 0; i < n; i++) {
    const prev = (i - 1 + n) % n;
    if (!(z[i] === 2 && z[prev] !== 2)) continue;
    let j = i, guard = 0;
    while (z[j % n] === 2 && guard++ < n) j++;
    let mn = v[i];
    for (let k = 0; k < 120; k++) mn = Math.min(mn, v[(i + k) % n]);
    const after = (j + 15) % n;
    out.push({ start: i * sp, end: (j % n) * sp, entry: v[i], min: mn, side: t.curv[after] > 0 ? -1 : 1 });
  }
  // braking points flagged in the data file that the profile did not already cover
  normalizePoints(t.data).forEach((p, k) => {
    if (!p.brake) return;
    let bi = 0, bd = Infinity;
    for (let i = 0; i < n; i++) { const d = Math.abs(t.ctrlAt[i] - k); if (d < bd) { bd = d; bi = i; } }
    if (out.some((b) => Math.abs(b.start - bi * sp) < 150)) return;
    let mn = v[bi];
    for (let q = 0; q < 60; q++) mn = Math.min(mn, v[(bi + q) % n]);
    out.push({ start: bi * sp, end: (bi * sp + 80) % t.length, entry: v[bi], min: mn, side: t.curv[(bi + 40) % n] > 0 ? -1 : 1 });
  });
  return out.sort((a, b) => a.start - b.start);
}

function placeTrackside(t: BuiltTrack) {
  const L = t.length;
  if (t.data.autoTrackside === false) return;
  for (const b of t.brakeZones) {
    if ((b.entry - b.min) * 3.6 < 55) continue;
    for (const dist of [100, 50]) t.boards.push({ s: (b.end - dist + L) % L, side: b.side, label: String(dist) });
  }
  const every = Math.round(350 / t.spacing);
  for (let i = Math.round(120 / t.spacing); i < t.n; i += every) {
    const ahead = (i + Math.round(60 / t.spacing)) % t.n;
    t.marshals.push({ s: i * t.spacing, side: t.curv[ahead] > 0 ? -1 : 1 });
  }
  if (!t.data.objects) {
    const away = (-(t.pit?.side ?? 1)) as 1 | -1;
    t.stands.push({ s: 70, side: away, length: 160 });
    t.stands.push({ s: L - 170, side: away, length: 110 });
    const big = [...t.brakeZones].sort((a, b) => b.entry - b.min - (a.entry - a.min)).slice(0, 3);
    for (const b of big) t.stands.push({ s: (b.end + 20) % L, side: b.side, length: 90 });
  }
}

function computeTvCams(t: BuiltTrack) {
  const cams: { x: number; y: number; z: number }[] = [];
  const every = Math.round(230 / t.spacing);
  for (let i = 0; i < t.n; i += every) {
    const side = t.curv[i] > 0 ? -1 : 1;
    const dist = (side > 0 ? t.wallL[i] : t.wallR[i]) + 10;
    cams.push({ x: t.px[i] + t.nx[i] * dist * side, y: t.py[i] + 7 + (i % 3) * 2, z: t.pz[i] + t.nz[i] * dist * side });
  }
  return cams;
}

/* ------------------------------------------------------------------ */
/* Validation (editor & generator)                                     */
/* ------------------------------------------------------------------ */

export interface TrackIssue { kind: 'crossing' | 'sharp' | 'short' | 'pit'; message: { uz: string; en: string }; s?: number }

export function validateTrack(t: BuiltTrack): TrackIssue[] {
  const issues: TrackIssue[] = [];
  if (t.length < 2000) issues.push({ kind: 'short', message: { uz: `Trassa juda qisqa: ${(t.length / 1000).toFixed(2)} km (kamida 2 km)`, en: `Track too short: ${(t.length / 1000).toFixed(2)} km (minimum 2 km)` } });
  const { n } = t;
  const step = 3;
  let crossAt = -1;
  outer: for (let i = 0; i < n; i += step) {
    for (let j = i + step; j < n; j += step) {
      let dj = j - i; dj = Math.min(dj, n - dj);
      if (dj * t.spacing < 60) continue;
      const d = Math.hypot(t.px[i] - t.px[j], t.pz[i] - t.pz[j]);
      if (d < t.hw[i] + t.hw[j] + 4 && Math.abs(t.py[i] - t.py[j]) < 6) { crossAt = i; break outer; }
    }
  }
  if (crossAt >= 0) issues.push({ kind: 'crossing', s: crossAt * t.spacing, message: { uz: 'Trassa o‘zini kesib o‘tadi yoki juda yaqin keladi', en: 'The track crosses itself or comes too close to itself' } });
  let sharpAt = -1, minR = Infinity;
  for (let i = 0; i < n; i++) { const r = 1 / Math.max(1e-6, Math.abs(t.curv[i])); if (r < minR) { minR = r; sharpAt = i; } }
  if (minR < 11) issues.push({ kind: 'sharp', s: sharpAt * t.spacing, message: { uz: `Juda keskin burilish (radius ${minR.toFixed(0)} m, kamida 11 m)`, en: `Corner too sharp (radius ${minR.toFixed(0)} m, minimum 11 m)` } });
  if (!t.pit) issues.push({ kind: 'pit', message: { uz: 'Pit-yo‘lak uchun 1-burilish topilmadi', en: 'No turn 1 found for the pit lane' } });
  else {
    const p = t.pit;
    let bad = -1;
    for (let i = 0; i < n && bad < 0; i += 2) {
      if (!p.mode[i]) continue;
      const x = t.px[i] + t.nx[i] * p.outer[i] * p.side, z = t.pz[i] + t.nz[i] * p.outer[i] * p.side;
      for (let j = 0; j < n; j += 3) {
        let dj = Math.abs(j - i); dj = Math.min(dj, n - dj);
        if (dj * t.spacing < 150) continue;
        if (Math.hypot(x - t.px[j], z - t.pz[j]) < t.hw[j] + 3) { bad = i; break; }
      }
    }
    if (bad >= 0) issues.push({ kind: 'pit', s: bad * t.spacing, message: { uz: 'Pit-yo‘lak trassaning boshqa qismiga tegib ketadi', en: 'The pit lane runs into another part of the track' } });
  }
  return issues;
}
