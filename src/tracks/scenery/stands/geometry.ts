/**
 * Grandstand meshes (v51) built from a StandPlan: every row is a real terrace — tread, riser, a strip of seat backs
 * and a card of seated spectators — with aisles, a front wall carrying advertising, end walls, a rear wall and a
 * concourse, scaffolding under temporary stands, and one of three roofs (flat, cantilever, umbrella lobes).
 * Night extras (projector banks on the roof edge or on masts, their glow and soft light beams) are built only when
 * asked for. Everything is merged into a few non-indexed BufferGeometries per stand (world coordinates).
 */
import * as THREE from 'three';
import type { StandPlan } from './plan';
import { rng } from '../helpers';

type V3 = [number, number, number];

class Builder {
  pos: number[] = []; nor: number[] = []; col: number[] = []; uv: number[] = [];
  private c = new THREE.Color();
  /** quad a-b-c-d (any winding; materials are double sided). uvs for a, b, c, d */
  quad(a: V3, b: V3, c: V3, d: V3, color: THREE.ColorRepresentation, uvs?: [number, number][], alpha?: [number, number, number, number]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    this.c.set(color);
    const verts = [a, b, c, a, c, d];
    const idx = [0, 1, 2, 0, 2, 3];
    for (let k = 0; k < 6; k++) {
      const p = verts[k];
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(nx, ny, nz);
      const al = alpha ? alpha[idx[k]] : 1;
      this.col.push(this.c.r * al, this.c.g * al, this.c.b * al);
      const t = uvs ? uvs[idx[k]] : [0, 0];
      this.uv.push(t[0], t[1]);
    }
  }
  /** thin vertical box between two points (posts, columns, braces) */
  beam(a: V3, b: V3, w: number, color: THREE.ColorRepresentation) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    // two perpendicular directions
    const ax: V3 = Math.abs(dy / len) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const d: V3 = [dx / len, dy / len, dz / len];
    const p = norm(cross(d, ax)), q = norm(cross(d, p));
    const h = w / 2;
    const off = (o: V3, s1: number, s2: number): V3 => [o[0] + p[0] * s1 * h + q[0] * s2 * h, o[1] + p[1] * s1 * h + q[1] * s2 * h, o[2] + p[2] * s1 * h + q[2] * s2 * h];
    const sides: [number, number, number, number][] = [[1, 1, 1, -1], [1, -1, -1, -1], [-1, -1, -1, 1], [-1, 1, 1, 1]];
    for (const [a1, a2, b1, b2] of sides) this.quad(off(a, a1, a2), off(a, b1, b2), off(b, b1, b2), off(b, a1, a2), color);
  }
  get empty() { return this.pos.length === 0; }
  geometry(withUv = true, withColor = true) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    if (withColor) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (withUv) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    return g;
  }
}
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export interface StandMeshes {
  structure: THREE.BufferGeometry;   // vertex colours
  roof: THREE.BufferGeometry | null; // vertex colours
  seats: THREE.BufferGeometry;       // seat texture × vertex colour
  crowd: THREE.BufferGeometry;       // crowd texture
  ads: THREE.BufferGeometry;         // advertising strip texture
  flags: THREE.BufferGeometry | null;
  labels: { x: number; y: number; z: number; yaw: number; w: number; h: number; text: string }[];
  /** night only */
  glow: THREE.BufferGeometry | null;
  beams: THREE.BufferGeometry | null;
  /** fan flares: where coloured smoke rises from */
  emitters: { x: number; y: number; z: number }[];
  /** night only: points on the road lit by this stand's projectors */
  pools: { x: number; z: number }[];
  center: THREE.Vector3; radius: number;
}

const FAN = ['#ff7a00', '#ff7a00', '#e53935', '#fdd835', '#1e88e5', '#ffffff', '#43a047', '#8e24aa', '#00acc1'];

export function buildStand(p: StandPlan, opts: { quality: 'low' | 'medium' | 'high'; night: boolean; trackY: number }): StandMeshes {
  const r = rng(1000 + p.id * 97 + Math.round(Math.abs(p.cx)));
  const st = new Builder(), roof = new Builder(), seats = new Builder(), crowd = new Builder(), ads = new Builder(), flags = new Builder();
  const glow = new Builder(), beams = new Builder();
  const n = p.px.length, total = p.s[n - 1];
  // (v55: never below the highest road point beside it — on a climb the stand used to sink under the road level)
  const base = Math.max(Math.max(...p.gy), opts.trackY - 0.2, (p.roadY ?? -Infinity) + 0.15, p.minBase ?? -Infinity);
  const { rows, run, rise, podium } = p;
  const D = rows * run;
  const top = podium + (rows - 1) * rise; // last tread height above base

  // interpolated frame at arc length s
  const at = (s: number) => {
    s = Math.max(0, Math.min(total, s));
    let k = 1;
    while (k < n - 1 && p.s[k] < s) k++;
    const f = (s - p.s[k - 1]) / Math.max(1e-6, p.s[k] - p.s[k - 1]);
    const ox = p.ox[k - 1] + (p.ox[k] - p.ox[k - 1]) * f, oz = p.oz[k - 1] + (p.oz[k] - p.oz[k - 1]) * f;
    const l = Math.hypot(ox, oz) || 1;
    return { x: p.px[k - 1] + (p.px[k] - p.px[k - 1]) * f, z: p.pz[k - 1] + (p.pz[k] - p.pz[k - 1]) * f, ox: ox / l, oz: oz / l, g: p.gy[k - 1] + (p.gy[k] - p.gy[k - 1]) * f };
  };
  type F = ReturnType<typeof at>;
  const P = (f: F, u: number, h: number): V3 => [f.x + f.ox * u, base + h, f.z + f.oz * u];
  const G = (f: F, u: number, below = 1.2): V3 => [f.x + f.ox * u, Math.min(base, f.g) - below, f.z + f.oz * u];

  // segments: aisles every ~20 m split the stand into bays; bays into ≤ step m pieces
  const step = opts.quality === 'low' ? 6 : 3;
  const aisle = 1.3;
  const bays: [number, number][] = [];
  const nb = Math.max(1, Math.round(total / 20));
  for (let b = 0; b < nb; b++) {
    const a = (b * total) / nb + (b ? aisle / 2 : 0), e = ((b + 1) * total) / nb - (b < nb - 1 ? aisle / 2 : 0);
    bays.push([a, e]);
  }
  const pieces = (a: number, e: number) => {
    const out: [number, number][] = [];
    const m = Math.max(1, Math.ceil((e - a) / step));
    for (let q = 0; q < m; q++) out.push([a + ((e - a) * q) / m, a + ((e - a) * (q + 1)) / m]);
    return out;
  };
  const all = pieces(0, total);

  const wood = p.wooden;
  const cTread = wood ? '#9a6a3d' : p.scaffold ? '#a7afb8' : '#bfc2c6';
  const cRiser = wood ? '#7c522c' : p.scaffold ? '#6f7883' : '#8e9297';
  const cWall = wood ? '#6b4426' : p.kind === 'main' ? '#e9ecef' : '#b9bcc0';
  const cFront = '#1d2129';
  const cSteel = wood ? '#5a3a20' : '#59626d';
  const cRoof = wood ? '#6b4426' : p.kind === 'main' ? '#f2f4f6' : p.roof === 'umbrella' ? '#e8eef4' : '#d7dbe0';
  const cAisle = wood ? '#b68955' : '#d9dcdf';

  /* ---------- terraces (whole length, aisles included) */
  for (const [a, e] of all) {
    const fa = at(a), fe = at(e);
    for (let row = 0; row < rows; row++) {
      const u0 = row * run, u1 = u0 + run, h = podium + row * rise;
      st.quad(P(fa, u0, h), P(fe, u0, h), P(fe, u1, h), P(fa, u1, h), cTread);
      const hb = row === 0 ? (p.scaffold ? podium - 0.9 : -1) : h - rise;
      if (row === 0) {
        // front wall: advertising strip on the upper part
        if (p.scaffold) st.quad(P(fa, u0, hb), P(fe, u0, hb), P(fe, u0, h), P(fa, u0, h), cFront);
        else {
          st.quad(G(fa, u0), G(fe, u0), P(fe, u0, 0.25), P(fa, u0, 0.25), cFront);
          ads.quad(P(fa, u0 - 0.02, 0.25), P(fe, u0 - 0.02, 0.25), P(fe, u0 - 0.02, h - 0.05), P(fa, u0 - 0.02, h - 0.05), '#ffffff', [[a / 24 + p.id * 0.25, 0], [e / 24 + p.id * 0.25, 0], [e / 24 + p.id * 0.25, 1], [a / 24 + p.id * 0.25, 1]]);
        }
      } else st.quad(P(fa, u0, hb), P(fe, u0, hb), P(fe, u0, h), P(fa, u0, h), cRiser);
    }
    // concourse at the top and the rear wall / railing
    const hTop = top;
    st.quad(P(fa, D, hTop), P(fe, D, hTop), P(fe, D + 1.6, hTop), P(fa, D + 1.6, hTop), cTread);
    if (p.scaffold) {
      st.quad(P(fa, D + 1.6, hTop), P(fe, D + 1.6, hTop), P(fe, D + 1.6, hTop + 1.05), P(fa, D + 1.6, hTop + 1.05), '#2a3a55');
    } else {
      st.quad(G(fa, D + 1.6), G(fe, D + 1.6), P(fe, D + 1.6, hTop + 1.2), P(fa, D + 1.6, hTop + 1.2), cWall);
      // rear wall band (darker plinth)
      st.quad(G(fa, D + 1.62, 1.2), G(fe, D + 1.62, 1.2), P(fe, D + 1.62, Math.min(3, hTop)), P(fa, D + 1.62, Math.min(3, hTop)), wood ? '#4f321c' : '#8a8f96');
    }
  }
  // aisle stairs: light strips across the rows (half steps)
  for (let b = 1; b < nb; b++) {
    const sMid = (b * total) / nb;
    const fa = at(sMid - aisle / 2), fe = at(sMid + aisle / 2);
    for (let row = 0; row < rows; row++) {
      const u0 = row * run, h = podium + row * rise;
      st.quad(P(fa, u0 + 0.01, h + 0.02), P(fe, u0 + 0.01, h + 0.02), P(fe, u0 + run / 2, h + 0.02), P(fa, u0 + run / 2, h + 0.02), cAisle);
      st.quad(P(fa, u0 + run / 2, h + 0.02), P(fe, u0 + run / 2, h + 0.02), P(fe, u0 + run / 2, h + rise / 2), P(fa, u0 + run / 2, h + rise / 2), cRiser);
      st.quad(P(fa, u0 + run / 2, h + rise / 2), P(fe, u0 + run / 2, h + rise / 2), P(fe, u0 + run, h + rise / 2), P(fa, u0 + run, h + rise / 2), cAisle);
    }
  }

  /* ---------- end walls (closed) or end railings (scaffold) */
  for (const s of [0, total]) {
    const f = at(s);
    if (!p.scaffold) {
      for (let row = 0; row < rows; row++) {
        const u0 = row * run, u1 = u0 + run, h = podium + row * rise;
        st.quad(G(f, u0), G(f, u1), P(f, u1, h + 1.1), P(f, u0, h + 1.1), cWall);
      }
      st.quad(G(f, D), G(f, D + 1.6), P(f, D + 1.6, top + 1.2), P(f, D, top + 1.2), cWall);
    } else {
      st.quad(P(f, 0, podium + 1), P(f, D, top + 1), P(f, D, top + 1.08), P(f, 0, podium + 1.08), cSteel);
    }
  }

  /* ---------- scaffolding under temporary stands */
  if (p.scaffold) {
    const postEvery = Math.max(1, Math.round(4 / step));
    const cols = all.map(([a]) => a).concat([total]);
    cols.forEach((s, q) => {
      if (q % postEvery && q !== cols.length - 1) return;
      const f = at(s);
      for (let row = 0; row <= rows; row += 3) {
        const rr = Math.min(row, rows - 1);
        const u = Math.min(rr * run + run * 0.5, D);
        const h = podium + rr * rise;
        st.beam(G(f, u, 0.2), P(f, u, h), 0.12, cSteel);
      }
      st.beam(G(f, D + 1.5, 0.2), P(f, D + 1.5, top + 1.05), 0.12, cSteel);
      // diagonal brace in the rear plane to the next column
      const nxt = cols[Math.min(cols.length - 1, q + postEvery)];
      if (nxt !== s) {
        const g = at(nxt);
        st.beam(G(f, D + 1.5, -0.3), P(g, D + 1.5, top - 0.4), 0.08, cSteel);
        st.beam(G(f, D * 0.5, -0.3), P(g, D * 0.5, podium + rows * rise * 0.5 - 0.5), 0.07, cSteel);
      }
      // brace across the depth
      st.beam(G(f, 0.4, -0.3), P(f, D, top - 0.3), 0.07, cSteel);
    });
  }

  /* ---------- seats and spectators, bay by bay */
  const occupancy = 0.9 + r() * 0.08;
  const tile = 12; // metres of crowd texture
  const scheme = p.seats;
  for (let row = 0; row < rows; row++) {
    const u0 = row * run, h = podium + row * rise;
    const off = r() * 40;
    for (const [ba, be] of bays) for (const [a, e] of pieces(ba, be)) {
      const fa = at(a), fe = at(e);
      const blk = Math.floor(((a + e) / 2) / 14) + Math.floor(row / 6);
      const seatC = scheme.length > 3 ? scheme[Math.floor(r() * scheme.length)] : scheme[blk % scheme.length];
      if (opts.quality !== 'low') {
        const us = u0 + run * 0.7;
        seats.quad(P(fa, us, h), P(fe, us, h), P(fe, us, h + 0.5), P(fa, us, h + 0.5), seatC, [[a / 4, 0], [e / 4, 0], [e / 4, 1], [a / 4, 1]]);
      }
      if (r() > occupancy) continue; // a few empty seats
      const uc = u0 + run * 0.42;
      // (v55: a little lower card — the dark step between rows shows, so from afar the crowd reads as rows)
      crowd.quad(P(fa, uc, h - 0.02), P(fe, uc, h - 0.02), P(fe, uc, h + 1.08), P(fa, uc, h + 1.08), '#ffffff',
        [[(a + off) / tile, 0], [(e + off) / tile, 0], [(e + off) / tile, 1], [(a + off) / tile, 1]]);
    }
  }

  /* ---------- flags waved in the crowd */
  if (opts.quality !== 'low') {
    const count = Math.round(total / (opts.quality === 'high' ? 6 : 10));
    for (let q = 0; q < count; q++) {
      const s = r() * total, row = Math.floor(r() * rows);
      const f = at(s), h = podium + row * rise, u = row * run + run * 0.42;
      const c = FAN[Math.floor(r() * FAN.length)];
      const tx = -f.oz, tz = f.ox; // along the stand
      const pole0 = P(f, u, h + 1.0), pole1 = P(f, u, h + 2.6);
      flags.quad([pole0[0] - tx * 0.02, pole0[1], pole0[2] - tz * 0.02], [pole0[0] + tx * 0.02, pole0[1], pole0[2] + tz * 0.02], [pole1[0] + tx * 0.02, pole1[1], pole1[2] + tz * 0.02], [pole1[0] - tx * 0.02, pole1[1], pole1[2] - tz * 0.02], '#d8d8d8', [[0, 0], [0, 0], [0, 0], [0, 0]]);
      const w = 1.1 + r() * 0.5;
      flags.quad([pole1[0], pole1[1] - 0.75, pole1[2]], [pole1[0] + tx * w, pole1[1] - 0.75, pole1[2] + tz * w], [pole1[0] + tx * w, pole1[1], pole1[2] + tz * w], pole1, c, [[0, 0], [1, 0], [1, 1], [0, 1]]);
    }
  }

  /* ---------- roofs */
  const labels: StandMeshes['labels'] = [];
  const glowAt: { f: F; u: number; h: number }[] = [];
  if (p.roof === 'flat' || p.roof === 'cantilever') {
    const hb = top + 3.6, hf = top + (p.roof === 'cantilever' ? 6.2 : 4.2);
    const uf = -2.4, ub = D + 2.2;
    const yAt = (u: number) => hb + ((hf - hb) * (ub - u)) / (ub - uf);
    for (const [a, e] of all) {
      const fa = at(a), fe = at(e);
      roof.quad(P(fa, uf, hf), P(fe, uf, hf), P(fe, ub, hb), P(fa, ub, hb), cRoof);
      roof.quad(P(fa, uf, hf - 0.45), P(fe, uf, hf - 0.45), P(fe, ub, hb - 0.45), P(fa, ub, hb - 0.45), wood ? '#4f321c' : '#9aa1aa');
      // front fascia and rear edge
      roof.quad(P(fa, uf, hf - 1.5), P(fe, uf, hf - 1.5), P(fe, uf, hf + 0.1), P(fa, uf, hf + 0.1), p.kind === 'main' ? '#1b2a4a' : '#2b2f38');
      roof.quad(P(fa, ub, hb - 0.45), P(fe, ub, hb - 0.45), P(fe, ub, hb), P(fa, ub, hb), cSteel);
    }
    for (const s of [0, total]) {
      const f = at(s);
      roof.quad(P(f, uf, hf - 1.5), P(f, ub, hb - 0.45), P(f, ub, hb), P(f, uf, hf + 0.1), cRoof);
    }
    // columns at the rear with a stay to the roof's middle; trusses under the roof
    const every = p.kind === 'main' ? 12 : 15;
    const nc = Math.max(1, Math.round(total / every));
    for (let q = 0; q <= nc; q++) {
      const f = at((q * total) / nc);
      st.beam(G(f, D + 2, 0.2), P(f, D + 2, yAt(D + 2) - 0.4), 0.55, cSteel);
      st.beam(P(f, D + 2, yAt(D + 2) - 0.45), P(f, D * 0.35, yAt(D * 0.35) - 0.45), 0.3, cSteel);
      st.beam(P(f, D + 2, top + 1.2), P(f, D * 0.6, yAt(D * 0.6) - 0.45), 0.22, cSteel);
      if (p.kind === 'main') st.beam(P(f, D + 2, yAt(D + 2) - 0.45), P(f, uf + 0.2, hf - 0.5), 0.35, cSteel);
    }
    // projector banks hang under the front edge
    for (let s = 6; s < total - 3; s += 13) glowAt.push({ f: at(s), u: uf + 0.6, h: hf - 1.9 });
    // the name on the fascia
    if (p.label) {
      const mid = at(total / 2);
      const w = Math.min(total * 0.5, 44);
      const pt = P(mid, uf - 0.05, hf - 0.7);
      labels.push({ x: pt[0], y: pt[1], z: pt[2], yaw: Math.atan2(-mid.ox, -mid.oz), w, h: w / 4 > 1.5 ? 1.5 : w / 4, text: p.label });
    }
  } else if (p.roof === 'umbrella') {
    const mod = 14;
    const nm = Math.max(1, Math.round(total / mod));
    const len = total / nm;
    const uf = -2, ub = D + 1.6;
    const yBase = top + 3.4;
    const sub = opts.quality === 'low' ? 3 : 6, subU = opts.quality === 'low' ? 2 : 4;
    const yU = (s: number, u: number) => {
      const q = ((s % len) / len) * 2 - 1;     // -1..1 across a lobe
      const w = ((u - uf) / (ub - uf)) * 2 - 1;
      return yBase + 2.2 * (1 - q * q) * (1 - 0.35 * w * w) + (ub - u) * 0.08;
    };
    for (let m = 0; m < nm; m++) {
      for (let a = 0; a < sub; a++) for (let b = 0; b < subU; b++) {
        const s0 = m * len + (a * len) / sub, s1 = m * len + ((a + 1) * len) / sub - (a === sub - 1 ? 0.25 : 0);
        const u0 = uf + ((ub - uf) * b) / subU, u1 = uf + ((ub - uf) * (b + 1)) / subU;
        const f0 = at(s0), f1 = at(s1);
        const col = m % 2 ? cRoof : '#cfd8e3';
        roof.quad(P(f0, u0, yU(s0, u0)), P(f1, u0, yU(s1 - 1e-3, u0)), P(f1, u1, yU(s1 - 1e-3, u1)), P(f0, u1, yU(s0, u1)), col);
      }
      // stem: column from the rear to under the lobe's centre
      const fc = at(m * len + len / 2);
      st.beam(G(fc, D + 1.8, 0.2), P(fc, D + 1.8, yU(m * len + len / 2, D + 1.8) - 0.1), 0.5, cSteel);
      st.beam(P(fc, D + 1.8, top + 1.5), P(fc, D * 0.45, yU(m * len + len / 2, D * 0.45) - 0.1), 0.25, cSteel);
      glowAt.push({ f: at(m * len + len / 2), u: uf + 0.5, h: yU(m * len + len / 2, uf) - 0.6 });
    }
  } else if (opts.night) {
    // open stands: light masts behind the stand
    const nm = Math.max(1, Math.round(total / 32));
    for (let q = 0; q < nm; q++) {
      const f = at(((q + 0.5) * total) / nm);
      const hM = top + 11;
      st.beam(G(f, D + 3.5, 0.2), P(f, D + 3.5, hM), 0.4, '#4a4f58');
      st.beam(P(f, D + 3.5 - 0.1, hM), P(f, D + 3.5 - 0.1, hM + 1.6), 1.6, '#2a2e35');
      glowAt.push({ f, u: D + 2.6, h: hM + 0.8 });
    }
  }

  if (p.label && !labels.length) {
    const mid = at(total / 2);
    const w = Math.min(total * 0.45, 30);
    const pt = P(mid, -0.06, podium * 0.55);
    labels.push({ x: pt[0], y: pt[1], z: pt[2], yaw: Math.atan2(-mid.ox, -mid.oz), w, h: Math.min(podium * 0.8, w / 4), text: p.label });
  }

  /* ---------- night: projector glow and beams onto the track */
  const pools: StandMeshes['pools'] = [];
  if (opts.night) {
    for (const { f, u, h } of glowAt) {
      const src = P(f, u, h);
      // the lamp face, tilted toward the road
      const tx = -f.oz, tz = f.ox;
      const w = 1.1, hh = 0.5;
      st.beam([src[0] - tx * w, src[1] + 0.35, src[2] - tz * w], [src[0] + tx * w, src[1] + 0.35, src[2] + tz * w], 0.9, '#2a2e35');
      glow.quad([src[0] - tx * w - f.ox * 0.5, src[1] - hh + 0.35, src[2] - tz * w - f.oz * 0.5], [src[0] + tx * w - f.ox * 0.5, src[1] - hh + 0.35, src[2] + tz * w - f.oz * 0.5],
        [src[0] + tx * w - f.ox * 0.5, src[1] + hh + 0.35, src[2] + tz * w - f.oz * 0.5], [src[0] - tx * w - f.ox * 0.5, src[1] + hh + 0.35, src[2] - tz * w - f.oz * 0.5], '#fff6dc');
      // beam: a flattened cone toward the road (≈ 14 m beyond the stand front)
      const reach = u + 16;
      const tgt: V3 = [f.x - f.ox * 16, opts.trackY + 0.2, f.z - f.oz * 16];
      const segs = 6, R0 = 0.7, R1 = 5.5;
      // (v55: the beams onto the road are not drawn any more — they distracted; kept for reference: segs = 0)
      for (let k = 0; k < 0 * segs; k++) {
        const a0 = (k / segs) * Math.PI * 2, a1 = ((k + 1) / segs) * Math.PI * 2;
        const ring = (pt: V3, R: number, ang: number): V3 => [pt[0] + tx * Math.cos(ang) * R, pt[1] + Math.sin(ang) * R * 0.45, pt[2] + tz * Math.cos(ang) * R];
        beams.quad(ring(src, R0, a0), ring(src, R0, a1), ring(tgt, R1, a1), ring(tgt, R1, a0), '#ffe9b8', undefined, [0.03, 0.03, 0, 0]);
      }
      void reach;
      pools.push({ x: tgt[0], z: tgt[2] });
    }
  }

  /* ---------- fan flares */
  const emitters: StandMeshes['emitters'] = [];
  const ne = Math.max(1, Math.round(total / 26));
  for (let q = 0; q < ne; q++) {
    const s = ((q + 0.2 + r() * 0.6) * total) / ne, row = 2 + Math.floor(r() * Math.max(1, rows - 4));
    const f = at(s);
    const pt = P(f, row * run + run * 0.4, podium + row * rise + 1.6);
    emitters.push({ x: pt[0], y: pt[1], z: pt[2] });
  }

  const center = new THREE.Vector3(p.cx, base + top / 2, p.cz);
  return {
    structure: st.geometry(false, true),
    roof: roof.empty ? null : roof.geometry(false, true),
    seats: seats.geometry(true, true),
    crowd: crowd.geometry(true, false),
    ads: ads.geometry(true, false),
    flags: flags.empty ? null : flags.geometry(true, true),
    labels,
    glow: glow.empty ? null : glow.geometry(false, true),
    beams: beams.empty ? null : beams.geometry(false, true),
    emitters, pools, center, radius: p.radius + top,
  };
}
