/**
 * "Turtle" authoring: describe a circuit as straights and turns, get closed
 * Catmull-Rom control points back. Used to author the built-in circuits (the
 * resulting points are stored in the data files) and by the procedural generator.
 *
 * Headings: 0 = +x (east). Positive turn angles turn LEFT (anticlockwise on the map).
 * Two straights can be marked `free`: their lengths are solved so the loop closes exactly.
 */
import type { ControlPoint, RunoffKind } from './types';

interface Meta { w?: number; bank?: number; runoff?: RunoffKind; runoffL?: RunoffKind; runoffR?: RunoffKind; runoffWidth?: number; brake?: boolean; kerb?: boolean; y?: number }
export interface StraightSeg extends Meta { s: number; free?: boolean; fixed?: boolean }
export interface TurnSeg extends Meta { t: number; r: number; label?: string; name?: string }
export type Seg = StraightSeg | TurnSeg;

const isTurn = (g: Seg): g is TurnSeg => (g as TurnSeg).t !== undefined;

function walk(segs: Seg[], heading0: number, lengths: number[]) {
  // returns end displacement and the emitted points (relative to origin)
  let x = 0, z = 0, h = heading0;
  const pts: (ControlPoint & { dist: number })[] = [];
  let dist = 0;
  const fwd = (a: number) => [Math.sin(a), Math.cos(a)] as const; // world: forward = (sin ψ, cos ψ) with ψ measured from +z
  // convert "0 = east" heading to ψ: east = +x → ψ = π/2
  h = Math.PI / 2 - heading0;
  segs.forEach((g, k) => {
    const meta: ControlPoint = { x: 0, z: 0 };
    for (const key of ['w', 'bank', 'runoff', 'runoffL', 'runoffR', 'runoffWidth', 'brake', 'kerb'] as const) if (g[key] !== undefined) (meta as unknown as Record<string, unknown>)[key] = g[key];
    if (!isTurn(g)) {
      const len = lengths[k];
      const parts = Math.max(1, Math.ceil(len / 160));
      for (let p = 1; p <= parts; p++) {
        const [fx, fz] = fwd(h);
        x += fx * (len / parts); z += fz * (len / parts); dist += len / parts;
        pts.push({ ...(p === 1 ? meta : {}), x, z, dist, segIndex: k } as ControlPoint & { dist: number });
      }
    } else {
      const th = (g.t * Math.PI) / 180; // left positive
      const parts = Math.max(2, Math.ceil(Math.abs(g.t) / 22));
      const sgn = Math.sign(th);
      // ψ increases for a left turn
      for (let p = 1; p <= parts; p++) {
        const dpsi = (th / parts);
        const [lx, lz] = [Math.cos(h), -Math.sin(h)]; // left vector
        const cx = x + sgn * g.r * lx, cz = z + sgn * g.r * lz;
        h += dpsi;
        const [nlx, nlz] = [Math.cos(h), -Math.sin(h)];
        x = cx - sgn * g.r * nlx; z = cz - sgn * g.r * nlz;
        dist += g.r * Math.abs(dpsi);
        const extra: Partial<ControlPoint> = {};
        if (p === 1) Object.assign(extra, meta);
        if (p === Math.ceil(parts / 2) && g.label) { extra.label = g.label; if (g.name) extra.name = g.name; }
        pts.push({ ...extra, x, z, dist, segIndex: k } as ControlPoint & { dist: number });
      }
    }
  });
  return { x, z, h, pts, dist };
}

export interface TurtleResult { points: ControlPoint[]; length: number; headingError: number; free: number[] }

/**
 * Build closed control points. The loop is closed by adjusting the straights
 * as little as possible (weighted least squares; `fixed` straights keep their
 * length), then the whole layout is optionally scaled to `targetLength`
 * while fixed straights stay fixed.
 */
export function turtle(segs: Seg[], opts: { heading?: number; origin?: [number, number]; y0?: number; targetLength?: number } = {}): TurtleResult {
  const heading0 = ((opts.heading ?? 0) * Math.PI) / 180;
  const work = segs.map((g) => ({ ...g }));
  const straightIdx = work.map((g, k) => (!isTurn(g) && !(g as StraightSeg).fixed ? k : -1)).filter((k) => k >= 0);
  const lengthsOf = () => work.map((g) => (isTurn(g) ? 0 : (g as StraightSeg).s));
  const close = () => {
    for (let iter = 0; iter < 6; iter++) {
      const lengths = lengthsOf();
      const D = walk(work, heading0, lengths);
      if (Math.hypot(D.x, D.z) < 0.01) return;
      // direction of each adjustable straight
      const dirs = straightIdx.map((k) => { const l = lengths.slice(); l[k] += 1; const r = walk(work, heading0, l); return [r.x - D.x, r.z - D.z]; });
      const w = straightIdx.map((k) => Math.sqrt(Math.max(30, (work[k] as StraightSeg).s))); // longer straights absorb a little more
      let a = 0, b = 0, c = 0;
      dirs.forEach(([ux, uz], q) => { a += w[q] * ux * ux; b += w[q] * ux * uz; c += w[q] * uz * uz; });
      const det = a * c - b * b;
      if (Math.abs(det) < 1e-9) throw new Error('cannot close: straights all parallel');
      const lx = (-D.x * c + D.z * b) / det, lz = (-a * D.z + b * D.x) / det;
      straightIdx.forEach((k, q) => {
        const [ux, uz] = dirs[q];
        const g = work[k] as StraightSeg;
        g.s = Math.max(25, g.s + w[q] * (ux * lx + uz * lz));
      });
    }
  };
  close();
  if (opts.targetLength) {
    for (let iter = 0; iter < 8; iter++) {
      const total = walk(work, heading0, lengthsOf()).dist;
      const fixedLen = work.reduce((acc, g) => acc + (!isTurn(g) && (g as StraightSeg).fixed ? (g as StraightSeg).s : 0), 0);
      const f = (opts.targetLength - fixedLen) / (total - fixedLen);
      if (Math.abs(f - 1) < 0.002) break;
      work.forEach((g) => { if (isTurn(g)) g.r *= f; else if (!(g as StraightSeg).fixed) (g as StraightSeg).s *= f; });
      close();
    }
  }
  const lengths = lengthsOf();
  const res = walk(work, heading0, lengths);
  const total = res.dist;
  const ex = res.x, ez = res.z;
  const [ox, oz] = opts.origin ?? [0, 0];
  const ys: { d: number; y: number }[] = [{ d: 0, y: opts.y0 ?? 0 }];
  let acc = 0;
  work.forEach((g, k) => { acc += isTurn(g) ? g.r * Math.abs((g.t * Math.PI) / 180) : lengths[k]; if (g.y !== undefined) ys.push({ d: acc, y: g.y }); });
  ys.push({ d: total, y: opts.y0 ?? 0 });
  const yAt = (d: number) => {
    for (let q = 1; q < ys.length; q++) if (d <= ys[q].d) { const a = ys[q - 1], b = ys[q]; const f = b.d === a.d ? 1 : (d - a.d) / (b.d - a.d); return a.y + (b.y - a.y) * (f * f * (3 - 2 * f)); }
    return ys[ys.length - 1].y;
  };
  const points: ControlPoint[] = res.pts.slice(0, -1).map((p) => {
    const f = p.dist / total;
    const { dist: _d, segIndex: _s, ...rest } = p as ControlPoint & { dist: number; segIndex: number };
    void _d; void _s;
    return { ...rest, x: round(p.x - ex * f + ox), z: round(p.z - ez * f + oz), y: round(yAt(p.dist)) };
  });
  points.unshift({ x: ox, z: oz, y: opts.y0 ?? 0 }); // lap start / finish line
  const headingError = ((res.h - (Math.PI / 2 - heading0)) * 180) / Math.PI;
  return { points, length: total, headingError, free: straightIdx.map((k) => lengths[k]) };
}

const round = (v: number) => Math.round(v * 10) / 10;
