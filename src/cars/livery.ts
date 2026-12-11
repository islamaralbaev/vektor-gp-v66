/**
 * Livery painting. The body uses one canvas texture split into three
 * projections (right side, left side, top). A small shader picks the
 * projection from the surface normal, so patterns, numbers and stickers land
 * on the car without hand-made UVs and read correctly from every side.
 */
import * as THREE from 'three';
import { STICKER_SPONSORS, luminance, mix, type CarBuild, type ColorSlot, type Livery, type PatternLayer, type Sticker, type FontId } from './build';

// car-space extents covered by the texture (metres)
export const LZ0 = -2.65, LZ1 = 3.05, LYH = 1.12, LX0 = -1.05, LX1 = 1.05;
// regions in v (0 = canvas top)
const RP = [0, 0.3125], RN = [0.3125, 0.625], RT = [0.625, 1];

type View = 'P' | 'N' | 'T';
const VIEWS: View[] = ['P', 'N', 'T'];

export function slotColor(l: Livery, c: ColorSlot) {
  return c === 'white' ? '#f4f6f8' : c === 'black' ? '#0c0d10' : l[c];
}

/** Transform mapping car coordinates (z, w) → canvas pixels for one view (w = y on sides, x on top). */
function setView(ctx: CanvasRenderingContext2D, S: number, v: View) {
  const su = S / (LZ1 - LZ0);
  if (v === 'T') {
    const st = (S * (RT[1] - RT[0])) / (LX1 - LX0);
    ctx.setTransform(su, 0, 0, -st, -LZ0 * su, S * RT[0] + LX1 * st);
  } else {
    const r = v === 'P' ? RP : RN;
    const sv = (S * (r[1] - r[0])) / LYH;
    if (v === 'P') ctx.setTransform(-su, 0, 0, -sv, LZ1 * su, S * r[0] + LYH * sv);
    else ctx.setTransform(su, 0, 0, -sv, -LZ0 * su, S * r[0] + LYH * sv);
  }
}

/** Upright text frame in centimetres centred at car point (z, w), reading correctly from that view. */
function setTextFrame(ctx: CanvasRenderingContext2D, S: number, v: View, z: number, w: number, rot = 0) {
  const su = S / (LZ1 - LZ0) / 100;
  if (v === 'T') {
    const st = (S * (RT[1] - RT[0])) / (LX1 - LX0) / 100;
    // text right = car right (-x), text down = backwards (-z)
    ctx.setTransform(0, st, -su, 0, (z - LZ0) * su * 100, S * RT[0] + (LX1 - w) * st * 100);
  } else {
    const r = v === 'P' ? RP : RN;
    const sv = (S * (r[1] - r[0])) / LYH / 100;
    const ex = v === 'P' ? (LZ1 - z) * su * 100 : (z - LZ0) * su * 100;
    ctx.setTransform(su, 0, 0, sv, ex, S * r[0] + (LYH - w) * sv * 100);
  }
  if (rot) ctx.rotate(rot);
}

function clipView(ctx: CanvasRenderingContext2D, S: number, v: View) {
  const r = v === 'P' ? RP : v === 'N' ? RN : RT;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath();
  ctx.rect(0, S * r[0], S, S * (r[1] - r[0]));
  ctx.clip();
}

function eachView(ctx: CanvasRenderingContext2D, S: number, fn: (v: View) => void) {
  for (const v of VIEWS) {
    ctx.save();
    clipView(ctx, S, v);
    setView(ctx, S, v);
    fn(v);
    ctx.restore();
  }
}

const SWEEP: [number, number][] = [[-3.2, 0.37], [-2.65, 0.36], [-1.4, 0.31], [-0.3, 0.33], [0.6, 0.345], [1.45, 0.3], [2.25, 0.245], [3.05, 0.25], [3.6, 0.26]];
/** Height of the secondary-colour sweep line along the body side (smooth spline). */
export function sweepY(z: number) {
  let i = 1;
  while (i < SWEEP.length - 2 && z > SWEEP[i + 1][0]) i++;
  const [z1, p1] = SWEEP[i], [z2, p2] = SWEEP[i + 1];
  const p0 = SWEEP[i - 1][1], p3 = SWEEP[Math.min(SWEEP.length - 1, i + 2)][1];
  const t = Math.max(0, Math.min(1, (z - z1) / (z2 - z1)));
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

function sweepPath(ctx: CanvasRenderingContext2D, offset: number, close: boolean) {
  ctx.beginPath();
  for (let z = LZ0; z <= LZ1 + 0.01; z += 0.05) {
    const y = sweepY(z) + offset;
    if (z === LZ0) ctx.moveTo(z, y); else ctx.lineTo(z, y);
  }
  if (close) { ctx.lineTo(LZ1, -1); ctx.lineTo(LZ0, -1); ctx.closePath(); }
}

/** Region "below the sweep": lower body on the sides, outer sidepods / nose tip from above. */
function lowerRegion(ctx: CanvasRenderingContext2D, v: View) {
  if (v === 'T') {
    ctx.beginPath();
    ctx.rect(LZ0, 0.64, 3.0, 1); ctx.rect(LZ0, -1.64, 3.0, 1);
    ctx.rect(2.6, -1.2, 1, 2.4);
  } else sweepPath(ctx, 0, true);
}

function drawPattern(ctx: CanvasRenderingContext2D, v: View, p: PatternLayer, l: Livery) {
  const c = slotColor(l, p.color);
  ctx.globalAlpha = p.opacity;
  ctx.fillStyle = c;
  ctx.strokeStyle = c;
  const wMin = v === 'T' ? LX0 : 0, wMax = v === 'T' ? LX1 : LYH;
  switch (p.type) {
    case 'stripes': {
      if (v === 'T') {
        for (const s of [1, -1]) ctx.fillRect(LZ0, s * 0.035, LZ1 - LZ0, s * 0.04);
        for (const s of [1, -1]) ctx.fillRect(LZ0, s * 0.1, LZ1 - LZ0, s * 0.015);
      } else {
        for (const [o, w] of [[0.055, 0.03], [0.1, 0.012]]) {
          ctx.beginPath();
          for (let z = LZ0; z <= LZ1 + 0.01; z += 0.05) ctx.lineTo(z, sweepY(z) + o);
          for (let z = LZ1; z >= LZ0 - 0.01; z -= 0.05) ctx.lineTo(z, sweepY(z) + o + w);
          ctx.closePath(); ctx.fill();
        }
      }
      break;
    }
    case 'gradient': {
      const [r, gg, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
      const g2 = ctx.createLinearGradient(1.2, 0, -2.4, 0);
      g2.addColorStop(0, `rgba(${r},${gg},${b},0)`);
      g2.addColorStop(0.55, `rgba(${r},${gg},${b},0.75)`);
      g2.addColorStop(1, `rgba(${r},${gg},${b},1)`);
      ctx.fillStyle = g2;
      ctx.fillRect(LZ0, wMin - 1, LZ1 - LZ0, wMax - wMin + 2);
      break;
    }
    case 'girih': {
      const cell = 0.22;
      ctx.lineWidth = 0.011;
      const r1 = cell * 0.46, r2 = r1 * 0.62;
      for (let z = LZ0; z < LZ1 + cell; z += cell) {
        for (let w = wMin - cell; w < wMax + cell; w += cell) {
          ctx.beginPath();
          for (let k = 0; k < 16; k++) {
            const a = (k / 16) * Math.PI * 2 + Math.PI / 8;
            const r = k % 2 ? r2 : r1;
            ctx.lineTo(z + Math.cos(a) * r, w + Math.sin(a) * r);
          }
          ctx.closePath();
          ctx.globalAlpha = p.opacity * 0.35; ctx.fill();
          ctx.globalAlpha = p.opacity; ctx.stroke();
          // connecting kite lines to the cell corners
          ctx.beginPath();
          for (const [dz, dw] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
            ctx.moveTo(z + dz * r2 * 0.7, w + dw * r2 * 0.7);
            ctx.lineTo(z + dz * cell / 2, w + dw * cell / 2);
          }
          ctx.stroke();
        }
      }
      break;
    }
    case 'ikat': {
      const colW = 0.44, dh = 0.3;
      let col = 0;
      for (let z = LZ0; z < LZ1 + colW; z += colW, col++) {
        for (let w = wMin - dh + (col % 2) * dh / 2; w < wMax + dh; w += dh) {
          // feathered "abr" diamond: stepped, slightly jittered edges
          const steps = 12;
          const hw = colW * 0.36, hh = dh * 0.5;
          for (const [scale, colr, alpha] of [[1, c, 1], [0.5, mix(c, '#ffffff', 0.7), 0.9]] as [number, string, number][]) {
            ctx.fillStyle = colr;
            ctx.globalAlpha = p.opacity * alpha;
            for (let i = 0; i < steps; i++) {
              const t = (i + 0.5) / steps * 2 - 1;
              const ext = hw * scale * (1 - Math.abs(t)) + Math.sin(i * 12.9898 + z * 78.233 + w * 37.7) * 0.012;
              if (ext <= 0) continue;
              ctx.fillRect(z - ext, w + t * hh * scale - (hh * scale) / steps, ext * 2, (2 * hh * scale) / steps + 0.002);
            }
          }
        }
      }
      break;
    }
    case 'carbon': {
      ctx.save();
      lowerRegion(ctx, v);
      ctx.clip();
      const s = 0.035;
      for (let z = LZ0; z < LZ1; z += s) {
        for (let w = wMin - s; w < wMax; w += s) {
          const odd = (Math.round((z - LZ0) / s) + Math.round((w - wMin) / s)) % 2;
          ctx.fillStyle = odd ? '#1c1f24' : '#2a2e35';
          ctx.fillRect(z, w, s, s);
          ctx.fillStyle = odd ? '#25292f' : '#33373e';
          ctx.fillRect(z, w + (odd ? 0 : s * 0.5), s, s * 0.5);
        }
      }
      ctx.restore();
      break;
    }
    case 'chevron': {
      ctx.lineWidth = 0.05;
      ctx.lineJoin = 'miter';
      if (v === 'T') {
        for (let z = -2.1; z < 2.6; z += 0.34) {
          ctx.beginPath();
          ctx.moveTo(z - 0.12, -0.24); ctx.lineTo(z + 0.06, 0); ctx.lineTo(z - 0.12, 0.24);
          ctx.stroke();
        }
      } else {
        for (let k = 0; k < 4; k++) {
          const z = -2.3 + k * 0.2;
          ctx.beginPath();
          ctx.moveTo(z, 0.1); ctx.lineTo(z + 0.08, 0.1); ctx.lineTo(z + 0.36, 0.9); ctx.lineTo(z + 0.28, 0.9);
          ctx.closePath(); ctx.fill();
        }
      }
      break;
    }
  }
  ctx.globalAlpha = 1;
}

export const FONT_CSS: Record<Exclude<FontId, 'segment'>, string> = {
  block: '900 {s}px "Arial Black", "Helvetica Neue", Arial, sans-serif',
  italic: 'italic 900 {s}px "Arial Black", Arial, sans-serif',
  serif: 'bold {s}px Georgia, "Times New Roman", serif',
  mono: 'bold {s}px "Courier New", Courier, monospace',
  outline: '900 {s}px "Arial Black", Arial, sans-serif',
};

// 7-segment digits: a b c d e f g
const SEG = ['1111110', '0110000', '1101101', '1111001', '0110011', '1011011', '1011111', '1110000', '1111111', '1111011'];

/** Draw a race number centred at (0,0) in the current frame, height h (units of the frame). */
export function drawNumber(ctx: CanvasRenderingContext2D, num: number, font: FontId, h: number, fill: string, edge: string) {
  const text = String(num);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (font === 'segment') {
    const dw = h * 0.55, gap = h * 0.14, t = h * 0.13;
    const total = text.length * dw + (text.length - 1) * gap;
    for (let i = 0; i < text.length; i++) {
      const s = SEG[+text[i]];
      const x0 = -total / 2 + i * (dw + gap), y0 = -h / 2;
      const bars: [number, number, number, number][] = [
        [x0 + t * 0.6, y0, dw - t * 1.2, t], [x0 + dw - t, y0 + t * 0.6, t, h / 2 - t * 0.9], [x0 + dw - t, y0 + h / 2 + t * 0.3, t, h / 2 - t * 0.9],
        [x0 + t * 0.6, y0 + h - t, dw - t * 1.2, t], [x0, y0 + h / 2 + t * 0.3, t, h / 2 - t * 0.9], [x0, y0 + t * 0.6, t, h / 2 - t * 0.9],
        [x0 + t * 0.6, y0 + h / 2 - t / 2, dw - t * 1.2, t],
      ];
      bars.forEach((b, k) => {
        if (s[k] !== '1') return;
        ctx.fillStyle = edge; ctx.fillRect(b[0] - t * 0.25, b[1] - t * 0.25, b[2] + t * 0.5, b[3] + t * 0.5);
      });
      bars.forEach((b, k) => { if (s[k] === '1') { ctx.fillStyle = fill; ctx.fillRect(b[0], b[1], b[2], b[3]); } });
    }
    return;
  }
  ctx.font = FONT_CSS[font].replace('{s}', String(h * 1.25));
  ctx.lineJoin = 'round';
  if (font === 'outline') {
    ctx.lineWidth = h * 0.16; ctx.strokeStyle = edge; ctx.strokeText(text, 0, h * 0.05);
    ctx.lineWidth = h * 0.07; ctx.strokeStyle = fill; ctx.strokeText(text, 0, h * 0.05);
  } else {
    ctx.lineWidth = h * 0.14; ctx.strokeStyle = edge; ctx.strokeText(text, 0, h * 0.05);
    ctx.fillStyle = fill; ctx.fillText(text, 0, h * 0.05);
  }
}

/** Sticker centred at (0,0), fitting w × h (frame units). */
export function drawSticker(ctx: CanvasRenderingContext2D, s: Sticker, w: number, h: number, l: Livery) {
  if (s.kind === 'none') return;
  const sp = STICKER_SPONSORS[s.sponsor] ?? STICKER_SPONSORS[0];
  const text = (s.kind === 'text' ? s.text : sp.name) || ' ';
  const bg = s.kind === 'text' ? null : sp.bg;
  const fg = s.kind === 'text' ? (luminance(l.primary) > 0.55 ? '#111318' : '#ffffff') : sp.fg;
  const shape = s.kind === 'text' ? 'plain' : sp.shape;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let fs = h * 0.62;
  ctx.font = `900 ${fs}px "Arial Black", Arial, sans-serif`;
  const tw = ctx.measureText(text).width;
  const pad = h * 0.4;
  if (tw + pad * 2 > w) { fs *= w / (tw + pad * 2); ctx.font = `900 ${fs}px "Arial Black", Arial, sans-serif`; }
  const bw = Math.min(w, ctx.measureText(text).width + pad * 2), bh = h;
  if (bg) {
    ctx.fillStyle = bg;
    ctx.beginPath();
    if (shape === 'pill') ctx.roundRect(-bw / 2, -bh / 2, bw, bh, bh / 2);
    else if (shape === 'slant') { const k = bh * 0.35; ctx.moveTo(-bw / 2 + k, -bh / 2); ctx.lineTo(bw / 2 + k, -bh / 2); ctx.lineTo(bw / 2 - k, bh / 2); ctx.lineTo(-bw / 2 - k, bh / 2); ctx.closePath(); }
    else if (shape === 'box') ctx.roundRect(-bw / 2, -bh / 2, bw, bh, bh * 0.12);
    if (shape !== 'plain') ctx.fill();
  }
  if (shape === 'plain' || !bg) {
    ctx.lineWidth = fs * 0.18; ctx.lineJoin = 'round';
    ctx.strokeStyle = fg === '#ffffff' ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.5)';
    ctx.strokeText(text, 0, fs * 0.04);
  }
  ctx.fillStyle = fg;
  ctx.fillText(text, 0, fs * 0.04);
}

/** Paint the full body livery onto a square canvas. */
export function paintLivery(canvas: HTMLCanvasElement, b: CarBuild) {
  const S = canvas.width;
  const ctx = canvas.getContext('2d')!;
  const l = b.livery;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = l.primary;
  ctx.fillRect(0, 0, S, S);

  eachView(ctx, S, (v) => {
    // base: secondary lower body, accent pin-line
    lowerRegion(ctx, v);
    ctx.fillStyle = l.secondary;
    ctx.fill();
    ctx.strokeStyle = l.accent;
    if (v === 'T') {
      ctx.lineWidth = 0.022;
      ctx.beginPath();
      ctx.moveTo(LZ0, 0.64); ctx.lineTo(LZ0 + 3.0, 0.64); ctx.moveTo(LZ0, -0.64); ctx.lineTo(LZ0 + 3.0, -0.64);
      ctx.moveTo(2.6, -1.2); ctx.lineTo(2.6, 1.2);
      ctx.stroke();
    } else {
      ctx.lineWidth = 0.02;
      sweepPath(ctx, 0.012, false);
      ctx.stroke();
    }
    for (const p of l.layers) drawPattern(ctx, v, p, l);
  });

  // numbers
  const lightBody = luminance(l.primary) > 0.6;
  const numFill = luminance(l.accent) > 0.35 && Math.abs(luminance(l.accent) - luminance(l.primary)) > 0.25 ? l.accent : lightBody ? '#101216' : '#ffffff';
  const numEdge = luminance(numFill) > 0.5 ? '#0c0d10' : '#ffffff';
  ctx.save();
  clipView(ctx, S, 'T');
  setTextFrame(ctx, S, 'T', 2.18, 0);
  drawNumber(ctx, l.number, l.font, 24, numFill, numEdge);
  ctx.restore();
  for (const v of ['P', 'N'] as View[]) {
    ctx.save();
    clipView(ctx, S, v);
    setTextFrame(ctx, S, v, -1.08, 0.64);
    drawNumber(ctx, l.number, l.font, 27, numFill, numEdge);
    // driver name with a little three-colour flag by the cockpit
    setTextFrame(ctx, S, v, 0.32, 0.45);
    ctx.font = '900 7px "Arial Black", Arial, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 1.2; ctx.strokeStyle = lightBody ? 'rgba(255,255,255,0.7)' : 'rgba(0,0,0,0.6)';
    const name = l.driver.toUpperCase();
    ctx.strokeText(name, 0, 0);
    ctx.fillStyle = lightBody ? '#101216' : '#ffffff';
    ctx.fillText(name, 0, 0);
    const fw = ctx.measureText(name).width / 2 + 5;
    [l.primary, '#ffffff', l.accent].forEach((c, k) => { ctx.fillStyle = c; ctx.fillRect(-fw - 8, -3.6 + k * 2.4, 7, 2.4); });
    // stickers
    setTextFrame(ctx, S, v, -0.4, 0.42);
    drawSticker(ctx, l.stickers.sidepod, 74, 15, l);
    setTextFrame(ctx, S, v, -0.6, 0.8);
    drawSticker(ctx, l.stickers.cover, 34, 9, l);
    ctx.restore();
  }
}

/** Helmet: equirectangular canvas (front of the helmet at u = 0.25). */
export function paintHelmet(canvas: HTMLCanvasElement, l: Livery) {
  const ctx = canvas.getContext('2d')!;
  const W = canvas.width, H = canvas.height;
  const { color, color2, design } = l.helmet;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = color; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = color2;
  const band = (u: number, w: number) => { ctx.fillRect((u - w / 2) * W, 0, w * W, H * 0.62); };
  switch (design) {
    case 'stripe': band(0.25, 0.06); band(0.75, 0.06); ctx.fillRect(0, H * 0.5, W, H * 0.06); break;
    case 'chevron':
      for (const u of [0.25, 0.75]) {
        ctx.beginPath();
        ctx.moveTo((u - 0.12) * W, H * 0.62); ctx.lineTo(u * W, H * 0.15); ctx.lineTo((u + 0.12) * W, H * 0.62);
        ctx.lineTo((u + 0.07) * W, H * 0.62); ctx.lineTo(u * W, H * 0.32); ctx.lineTo((u - 0.07) * W, H * 0.62);
        ctx.fill();
      }
      break;
    case 'star': {
      const cx = 0.75 * W, cy = H * 0.38, r = H * 0.2;
      ctx.beginPath();
      for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; const rr = k % 2 ? r * 0.5 : r; ctx.lineTo(cx + Math.cos(a) * rr * 0.6, cy + Math.sin(a) * rr); }
      ctx.fill();
      ctx.fillRect(0, H * 0.6, W, H * 0.05);
      break;
    }
    case 'split': ctx.fillRect(0, 0, W, H * 0.32); break;
    case 'ikat':
      for (let k = 0; k < 8; k++) {
        const u = (k + 0.5) / 8 * W;
        ctx.beginPath(); ctx.moveTo(u, H * 0.08); ctx.lineTo(u + W / 22, H * 0.34); ctx.lineTo(u, H * 0.6); ctx.lineTo(u - W / 22, H * 0.34); ctx.fill();
      }
      break;
    default: break;
  }
  // lower rim
  ctx.fillStyle = '#16181c';
  ctx.fillRect(0, H * 0.78, W, H * 0.22);
}

/** Sticker decal for the wing endplates / rear wing top. */
export function paintDecal(canvas: HTMLCanvasElement, s: Sticker, l: Livery) {
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  drawSticker(ctx, s, canvas.width * 0.96, canvas.height * 0.8, l);
}

/**
 * Paint material with the projected livery (clearcoat on Medium/High). The car is built from separate parts whose
 * vertices are in their own frames: the projection reads the car-space copy of each vertex (attributes carPos /
 * carNormal), so the livery is continuous across the parts.
 */
export function createPaintMaterial(tex: THREE.Texture, physical: boolean) {
  const m = physical
    ? new THREE.MeshPhysicalMaterial({ roughness: 0.32, metalness: 0.12, clearcoat: 1, clearcoatRoughness: 0.06 })
    : new THREE.MeshStandardMaterial({ roughness: 0.34, metalness: 0.15 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.liveryMap = { value: tex };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLP;\nvarying vec3 vLN;\nattribute vec3 carPos;\nattribute vec3 carNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLP = carPos;\nvLN = carNormal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vLP;
varying vec3 vLN;
uniform sampler2D liveryMap;
vec2 lvSide(vec3 p) {
  float v = clamp(1.0 - p.y / ${LYH.toFixed(3)}, 0.004, 0.996) * ${(RP[1] - RP[0]).toFixed(4)};
  if (p.x >= 0.0) return vec2((${LZ1.toFixed(3)} - p.z) / ${(LZ1 - LZ0).toFixed(3)}, ${RP[0].toFixed(4)} + v);
  return vec2((p.z - (${LZ0.toFixed(3)})) / ${(LZ1 - LZ0).toFixed(3)}, ${RN[0].toFixed(4)} + v);
}
vec2 lvTop(vec3 p) {
  float v = clamp((${LX1.toFixed(3)} - p.x) / ${(LX1 - LX0).toFixed(3)}, 0.004, 0.996) * ${(RT[1] - RT[0]).toFixed(4)};
  return vec2((p.z - (${LZ0.toFixed(3)})) / ${(LZ1 - LZ0).toFixed(3)}, ${RT[0].toFixed(4)} + v);
}`)
      .replace('#include <map_fragment>', `
vec3 an = abs(normalize(vLN));
float wS = pow(an.x, 3.0) + 0.35 * pow(an.z, 3.0);
float wT = pow(an.y, 3.0);
vec4 cS = texture2D(liveryMap, lvSide(vLP));
vec4 cT = texture2D(liveryMap, lvTop(vLP));
diffuseColor.rgb *= (cS.rgb * wS + cT.rgb * wT) / max(wS + wT, 1e-4);`);
  };
  m.customProgramCacheKey = () => (physical ? 'livery-p' : 'livery-s') + '-v2';
  return m;
}
