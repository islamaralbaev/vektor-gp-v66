/** Procedural canvas textures (no image downloads needed). Cached per key. */
import * as THREE from 'three';

const cache = new Map<string, THREE.Texture>();

function make(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, repeat = true, aniso = 12) {
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = aniso;
  cache.set(key, t);
  return t;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function speckle(g: CanvasRenderingContext2D, w: number, h: number, base: string, colors: string[], count: number, size: number, seed: number) {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  const r = rng(seed);
  for (let i = 0; i < count; i++) {
    g.fillStyle = colors[Math.floor(r() * colors.length)];
    g.globalAlpha = 0.25 + r() * 0.5;
    const s = size * (0.5 + r());
    g.fillRect(r() * w, r() * h, s, s);
  }
  g.globalAlpha = 1;
}

export const asphaltTex = () => make('asphalt', 512, 512, (g, w, h) => {
  // (the rubbered-in racing line is darkened by the road shader, along the real line)
  speckle(g, w, h, '#3b3e44', ['#2c2f34', '#4a4d53', '#55585e', '#33363b'], 26000, 2.2, 7);
}, true, 8);

export const grassTex = (a: string, b: string) => make('grass' + a + b, 512, 512, (g, w, h) => {
  speckle(g, w, h, a, [b, a, '#3d6b28', '#6c9a45'], 30000, 3, 11);
  // mowing stripes
  g.globalAlpha = 0.08; g.fillStyle = '#ffffff';
  for (let y = 0; y < h; y += 64) g.fillRect(0, y, w, 32);
  g.globalAlpha = 1;
});

export const gravelTex = () => make('gravel', 256, 256, (g, w, h) => speckle(g, w, h, '#c9b48a', ['#b39d72', '#ddd0b0', '#9c8862', '#efe4c8'], 9000, 2.5, 3));
export const sandTex = () => make('sand', 256, 256, (g, w, h) => speckle(g, w, h, '#e0c48e', ['#d4b77d', '#ecd6a8', '#c8a96d'], 7000, 2, 5));

export const kerbTex = (a = '#d42020', b = '#e8e8e8', ribbed = false) => make('kerb' + a + b + (ribbed ? '-ribbed' : ''), 64, 128, (g, w, h) => {
  g.fillStyle = b; g.fillRect(0, 0, w, h);
  g.fillStyle = a; g.fillRect(0, 0, w, h / 2);
  if (ribbed) for (let y = 0; y < h; y += 8) {
    g.fillStyle = 'rgba(35,28,24,0.21)'; g.fillRect(0, y, w, 2);
    g.fillStyle = 'rgba(255,248,232,0.15)'; g.fillRect(0, y + 2, w, 2);
  }
  g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, 0, 6, h);
});

export const barrierTex = () => make('barrier', 256, 64, (g, w, h) => {
  const cols = ['#1f5fd1', '#f2f2f2'];
  for (let i = 0; i < 8; i++) { g.fillStyle = cols[i % 2]; g.fillRect((i * w) / 8, 0, w / 8, h); }
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, h - 8, w, 8);
  g.fillStyle = 'rgba(255,255,255,0.2)'; g.fillRect(0, 0, w, 4);
});

export const checkerTex = () => make('checker', 128, 32, (g, w, h) => {
  const s = 16;
  for (let x = 0; x < w; x += s) for (let y = 0; y < h; y += s) {
    g.fillStyle = ((x + y) / s) % 2 === 0 ? '#111' : '#f4f4f4';
    g.fillRect(x, y, s, s);
  }
});

export const crowdTex = () => make('crowd', 512, 128, (g, w, h) => {
  g.fillStyle = '#2a2d36'; g.fillRect(0, 0, w, h);
  const r = rng(99);
  const cols = ['#e74c3c', '#f1c40f', '#3498db', '#ecf0f1', '#2ecc71', '#e67e22', '#9b59b6', '#1abc9c', '#ffffff', '#ff6fa8'];
  for (let y = 4; y < h; y += 10) for (let x = 2; x < w; x += 7) {
    if (r() < 0.15) continue;
    g.fillStyle = cols[Math.floor(r() * cols.length)];
    g.fillRect(x + r() * 2, y + r() * 2, 4, 6);
    g.fillStyle = '#e8c39e'; g.fillRect(x + 1 + r(), y - 2, 3, 3);
  }
});

export const garageTex = () => make('garage', 1024, 128, (g, w, h) => {
  g.fillStyle = '#d9dde3'; g.fillRect(0, 0, w, h);
  const cols = ['#1e4fd8', '#d4231c', '#00b39b', '#202227', '#7b2ff7', '#5a6470', '#ffb300', '#e8eef5', '#ff5a5f', '#2f9e44'];
  for (let i = 0; i < 10; i++) {
    const x = 10 + i * (w / 10);
    g.fillStyle = '#20232a'; g.fillRect(x, 26, w / 10 - 20, h - 26);
    g.fillStyle = cols[i]; g.fillRect(x, 14, w / 10 - 20, 12);
  }
}, false);

export const textTex = (label: string, bg = '#0b0d12', fg = '#ffffff', accent = '#ff3b2f') => make('text:' + label + bg + fg, 512, 128, (g, w, h) => {
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = accent; g.fillRect(0, h - 14, w, 14);
  g.fillStyle = fg;
  g.font = 'italic 900 72px Saira, "Arial Black", sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(label, w / 2, h / 2 - 6, w - 30);
}, false);

/* ---------------- old-town / street textures ---------------- */

export const pavingTex = (a: string, b: string) => make('paving' + a + b, 512, 512, (g, w, h) => {
  speckle(g, w, h, a, [b, a, '#a88f6c', '#d8c3a0'], 16000, 2.5, 21);
  g.strokeStyle = 'rgba(80,60,40,0.18)'; g.lineWidth = 2;
  for (let y = 0; y <= h; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  for (let y = 0; y < h; y += 64) for (let x = (y / 64) % 2 ? 32 : 0; x <= w; x += 64) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 64); g.stroke(); }
});

export const concreteWallTex = () => make('concreteWall', 512, 64, (g, w, h) => {
  g.fillStyle = '#d9d6cf'; g.fillRect(0, 0, w, h);
  const cols = ['#1aa6b7', '#f4f1ea', '#1b3f9e', '#f4f1ea'];
  for (let i = 0; i < 4; i++) { g.fillStyle = cols[i]; g.fillRect((i * w) / 4 + 4, 10, w / 4 - 8, h - 22); }
  g.fillStyle = '#ffffff'; g.font = 'italic 900 26px Saira, "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('CHORSU', w / 8, h / 2 - 5); g.fillText('VEKTOR GP', (w * 5) / 8, h / 2 - 5);
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, h - 6, w, 6);
});

export const fenceTex = () => make('fence', 64, 64, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  g.strokeStyle = 'rgba(200,205,210,0.9)'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(0, 0); g.lineTo(w, h); g.moveTo(w, 0); g.lineTo(0, h); g.stroke();
  g.fillStyle = '#7d8590'; g.fillRect(0, 0, 4, h);
});

export const paxsaTex = () => make('paxsa2', 512, 128, (g, w, h) => {
  speckle(g, w, h, '#b99872', ['#a98861', '#c9ab84', '#8f7151', '#d8bc94'], 7000, 2.2, 31);
  // rammed-earth courses (paxsa is laid in thick layers) and straw fibres
  g.strokeStyle = 'rgba(110,82,52,0.35)'; g.lineWidth = 2;
  for (const y of [34, 70, 104]) { g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= w; x += 32) g.lineTo(x, y + Math.sin(x * 0.05) * 1.5); g.stroke(); }
  const r = rng(5); g.strokeStyle = 'rgba(230,205,150,0.35)'; g.lineWidth = 1;
  for (let i = 0; i < 260; i++) { const x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 3 + r() * 4, y + (r() - 0.5) * 2); g.stroke(); }
  // timber beam ends under the eave
  g.fillStyle = '#5a3a20';
  for (let x = 12; x < w; x += 46) g.fillRect(x, 4, 10, 8);
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, h - 8, w, 8);
});

/**
 * A wall texture drawn with x along the wall and y down, turned for the wall ribbons (their u runs up the wall,
 * v along it): canvas x → along (v), canvas y → height (u, bottom = 0).
 */
export function wallUpright(src: THREE.Texture) {
  const key = 'up:' + (src.userData.key ?? src.uuid);
  const hit = cache.get(key);
  if (hit) return hit;
  const img = src.image as HTMLCanvasElement;
  const c = document.createElement('canvas'); c.width = img.height; c.height = img.width;
  const g = c.getContext('2d')!;
  // new (x, y) = (h − 1 − oldY, oldX)
  g.translate(img.height, 0); g.rotate(Math.PI / 2);
  g.drawImage(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = src.anisotropy;
  cache.set(key, t);
  return t;
}

export const arcadeTex = () => make('arcade', 256, 128, (g, w, h) => {
  g.fillStyle = '#c4a57c'; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(110,80,50,0.35)';
  for (let y = 0; y < h; y += 8) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  for (let k = 0; k < 2; k++) {
    const x = k * 128 + 18, aw = 92;
    g.fillStyle = '#3d2c1d';
    g.beginPath(); g.moveTo(x, h); g.lineTo(x, 52); g.quadraticCurveTo(x + aw / 2, 6, x + aw, 52); g.lineTo(x + aw, h); g.fill();
    g.fillStyle = '#1aa6b7'; g.fillRect(x - 6, 52, 6, h - 52); g.fillRect(x + aw, 52, 6, h - 52);
    // goods glimpsed inside the arches
    const cols = ['#c0392b', '#e1a531', '#8e5a2b', '#2e8b57', '#d35400'];
    for (let j = 0; j < 9; j++) { g.fillStyle = cols[j % cols.length]; g.beginPath(); g.arc(x + 12 + j * 9, h - 10, 6, Math.PI, 0); g.fill(); }
  }
});

/** Turquoise & cobalt majolica with a simple 8-point star lattice. */
export const majolicaTex = (base = '#1fa3b4', line = '#163f9a', accent = '#f3efe2') => make('maj' + base + line, 256, 256, (g, w, h) => {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  const s = 64;
  for (let y = 0; y < h; y += s) for (let x = 0; x < w; x += s) {
    const cx = x + s / 2, cy = y + s / 2;
    g.fillStyle = line;
    g.beginPath();
    for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; const r = k % 2 ? 13 : 26; g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
    g.closePath(); g.fill();
    g.fillStyle = accent; g.beginPath(); g.arc(cx, cy, 6, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1.5; g.strokeRect(x + 1, y + 1, s - 2, s - 2);
  }
  // glaze sheen variation
  const r = rng(77);
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(255,255,255,${r() * 0.08})`; g.fillRect(r() * w, r() * h, 6, 6); }
});

export const brickTex = (base = '#c8a77a') => make('brick' + base, 256, 256, (g, w, h) => {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  const r = rng(13);
  for (let y = 0; y < h; y += 16) for (let x = (y / 16) % 2 ? -16 : 0; x < w; x += 32) {
    g.fillStyle = `rgba(${120 + r() * 40},${85 + r() * 30},${50 + r() * 20},0.25)`;
    g.fillRect(x + 1, y + 1, 30, 14);
  }
  g.strokeStyle = 'rgba(240,225,200,0.5)'; g.lineWidth = 1;
  for (let y = 0; y <= h; y += 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
});

/** Pishtaq portal: pointed arch framed by tile bands (abstract pattern, no text). */
export const portalTex = () => make('portal', 512, 512, (g, w, h) => {
  g.fillStyle = '#c9a77a'; g.fillRect(0, 0, w, h);
  const band = (x: number, y: number, bw: number, bh: number) => { g.fillStyle = '#163f9a'; g.fillRect(x, y, bw, bh); g.fillStyle = '#1fa3b4'; for (let i = 0; i < Math.max(bw, bh); i += 18) { if (bw > bh) g.fillRect(x + i, y + 4, 9, bh - 8); else g.fillRect(x + 4, y + i, bw - 8, 9); } };
  band(20, 20, w - 40, 36); band(20, 20, 36, h - 20); band(w - 56, 20, 36, h - 20);
  // calligraphic-looking frieze (abstract strokes)
  g.strokeStyle = '#f3efe2'; g.lineWidth = 3;
  for (let x = 70; x < w - 70; x += 22) { g.beginPath(); g.moveTo(x, 50); g.quadraticCurveTo(x + 8, 28, x + 14, 46); g.stroke(); }
  // arch niche
  const ax = 120, aw = w - 240, top = 120;
  g.fillStyle = '#1fa3b4';
  g.beginPath(); g.moveTo(ax - 14, h); g.lineTo(ax - 14, top + 120); g.quadraticCurveTo(ax + aw / 2, top - 40, ax + aw + 14, top + 120); g.lineTo(ax + aw + 14, h); g.fill();
  g.fillStyle = '#1a2235';
  g.beginPath(); g.moveTo(ax, h); g.lineTo(ax, top + 130); g.quadraticCurveTo(ax + aw / 2, top - 10, ax + aw, top + 130); g.lineTo(ax + aw, h); g.fill();
  // muqarnas hint
  g.strokeStyle = 'rgba(31,163,180,0.6)'; g.lineWidth = 2;
  for (let k = 0; k < 5; k++) { g.beginPath(); g.arc(ax + aw / 2, top + 150 + k * 6, 40 + k * 22, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); }
  g.fillStyle = '#6b4a2a'; g.fillRect(ax + aw / 2 - 40, h - 150, 80, 150);
});

export const suzaniTex = () => make('suzani', 128, 192, (g, w, h) => {
  g.fillStyle = '#efe4cc'; g.fillRect(0, 0, w, h);
  const r = rng(9);
  const cols = ['#b5172b', '#e05a2a', '#1b3f9e', '#2e7d4f'];
  for (let i = 0; i < 7; i++) {
    const x = 20 + r() * (w - 40), y = 20 + r() * (h - 40), rad = 12 + r() * 14;
    g.fillStyle = cols[i % cols.length]; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#efe4cc'; g.beginPath(); g.arc(x, y, rad * 0.45, 0, Math.PI * 2); g.fill();
  }
  g.strokeStyle = '#b5172b'; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6);
}, false);

export const carpetTex = () => make('carpet', 128, 192, (g, w, h) => {
  g.fillStyle = '#8e1b22'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#1b2a5a'; g.lineWidth = 10; g.strokeRect(8, 8, w - 16, h - 16);
  g.fillStyle = '#e8c87a';
  for (let y = 40; y < h - 30; y += 36) { g.beginPath(); g.moveTo(w / 2, y - 14); g.lineTo(w / 2 + 22, y); g.lineTo(w / 2, y + 14); g.lineTo(w / 2 - 22, y); g.fill(); }
}, false);

export const leafTex = () => make('leaf', 128, 128, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  const r = rng(3);
  for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(${50 + r() * 40},${110 + r() * 60},${30 + r() * 30},0.95)`; g.beginPath(); g.ellipse(r() * w, r() * h, 6, 3.5, r() * Math.PI, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = 'rgba(80,60,30,0.9)'; g.fillRect(0, h / 2 - 2, w, 4); g.fillRect(w / 2 - 2, 0, 4, h);
});

export const smokeTex = () => make('smoke', 64, 64, (g, w, h) => {
  const grd = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
  grd.addColorStop(0, 'rgba(255,255,255,0.55)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
}, false);

/** Spark: a small hot core with a soft glow (points would otherwise draw as hard squares close to the camera). */
export const sparkTex = () => make('spark', 32, 32, (g, w, h) => {
  const grd = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.25, 'rgba(255,255,255,0.85)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
}, false);

export const tyreWallTex = () => make('tyrewall', 256, 64, (g, w, h) => {
  g.fillStyle = '#16171a'; g.fillRect(0, 0, w, h);
  for (let row = 0; row < 3; row++) for (let x = (row % 2) * 10; x < w + 20; x += 21) {
    g.fillStyle = '#0c0c0e'; g.beginPath(); g.arc(x, 11 + row * 21, 10, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#2a2b30'; g.lineWidth = 2; g.beginPath(); g.arc(x, 11 + row * 21, 6, 0, Math.PI * 2); g.stroke();
  }
  // conveyor belt band with sponsor colours
  g.fillStyle = '#c8202a'; g.fillRect(0, 22, w, 6);
  g.fillStyle = '#f0f0f0'; g.fillRect(0, 44, w, 4);
});

/** Building facade with windows; `lit` makes most windows glow (night). */
export const windowsTex = (base: string, glass: string, lit = false) => make('win' + base + glass + lit, 128, 256, (g, w, h) => {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  let s = 77;
  const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let y = 6; y < h - 4; y += 14) for (let x = 6; x < w - 4; x += 14) {
    const on = lit ? r() < 0.68 : r() < 0.15;
    g.fillStyle = on ? (lit ? ['#ffd98a', '#9fe8ff', '#ffffff', '#ff8ad8'][Math.floor(r() * 4)] : '#d9e8f2') : glass;
    g.fillRect(x, y, 8, 9);
  }
});

export const flagTex = (color: string) => make('flag' + color, 32, 32, (g, w, h) => { g.fillStyle = color; g.fillRect(0, 0, w, h); });

export const snowGroundTex = () => make('snowground', 256, 256, (g, w, h) => speckle(g, w, h, '#7a7c48', ['#8a8650', '#6c7040', '#9b8f55', '#b07a3a'], 9000, 3, 41));

/* ------------------------------------------------------------------ */
/* Chorsu upgrade: normal maps, richer tiles, gates, vines, plane trees */
/* ------------------------------------------------------------------ */

/**
 * Tangent-space normal map from a canvas texture's brightness (bright = raised). Linear colour space, same wrap
 * and repeat as the source. `strength` scales the slope; `invert` makes dark lines raised instead (grout).
 */
export function normalFrom(src: THREE.Texture, strength = 2, invert = false) {
  const key = 'n:' + (src.userData.key ?? src.uuid) + strength + invert;
  const hit = cache.get(key);
  if (hit) return hit;
  const img = src.image as HTMLCanvasElement;
  const w = img.width, h = img.height;
  const data = img.getContext('2d')!.getImageData(0, 0, w, h).data;
  const H = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) { const l = (data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11) / 255; H[i] = invert ? 1 - l : l; }
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!; const out = g.createImageData(w, h);
  const at = (x: number, y: number) => H[((y + h) % h) * w + ((x + w) % w)];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength;
    const len = Math.hypot(dx, dy, 1);
    const o = (y * w + x) * 4;
    out.data[o] = ((-dx / len) * 0.5 + 0.5) * 255; out.data[o + 1] = ((dy / len) * 0.5 + 0.5) * 255; out.data[o + 2] = ((1 / len) * 0.5 + 0.5) * 255; out.data[o + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = src.wrapS; t.wrapT = src.wrapT; t.repeat.copy(src.repeat); t.anisotropy = src.anisotropy;
  cache.set(key, t);
  return t;
}

/** Majolica, finer: girih stars, small glazed tiles with grout, a little colour variation per tile. 512². */
export const majolicaHiTex = (base = '#1fa3b4', line = '#163f9a', accent = '#f3efe2') => {
  const t = make('majHi' + base + line, 512, 512, (g, w, h) => {
    g.fillStyle = '#d9d2c2'; g.fillRect(0, 0, w, h);     // grout
    const r = rng(19);
    const tile = 16;
    for (let y = 0; y < h; y += tile) for (let x = 0; x < w; x += tile) {
      const c = new THREE.Color(base).offsetHSL((r() - 0.5) * 0.02, (r() - 0.5) * 0.08, (r() - 0.5) * 0.07);
      g.fillStyle = '#' + c.getHexString(); g.fillRect(x + 1, y + 1, tile - 2, tile - 2);
    }
    const s = 128;
    for (let y = 0; y < h; y += s) for (let x = 0; x < w; x += s) {
      const cx = x + s / 2, cy = y + s / 2;
      g.fillStyle = line;
      g.beginPath();
      for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2 + Math.PI / 16; const rr = k % 2 ? 26 : 52; g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
      g.closePath(); g.fill();
      g.strokeStyle = accent; g.lineWidth = 3; g.stroke();
      g.fillStyle = '#f2b63c';
      g.beginPath(); for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; g.lineTo(cx + Math.cos(a) * 14, cy + Math.sin(a) * 14); } g.closePath(); g.fill();
      g.fillStyle = accent; g.beginPath(); g.arc(cx, cy, 5, 0, Math.PI * 2); g.fill();
      // corner quarter-stars join the lattice
      for (const [qx, qy] of [[x, y], [x + s, y], [x, y + s], [x + s, y + s]]) { g.fillStyle = accent; g.beginPath(); g.arc(qx, qy, 9, 0, Math.PI * 2); g.fill(); }
    }
  });
  t.userData.key = 'majHi' + base + line;
  return t;
};

/** Fired brick with deep mortar joints (for the normal map) and a hazarbaf-style pattern band. */
export const brickHiTex = (base = '#c8a77a') => {
  const t = make('brickHi' + base, 256, 256, (g, w, h) => {
    g.fillStyle = '#e6d6b8'; g.fillRect(0, 0, w, h);
    const r = rng(23);
    for (let y = 0; y < h; y += 16) for (let x = (y / 16) % 2 ? -16 : 0; x < w; x += 32) {
      const c = new THREE.Color(base).offsetHSL((r() - 0.5) * 0.02, (r() - 0.5) * 0.06, (r() - 0.5) * 0.1);
      g.fillStyle = '#' + c.getHexString(); g.fillRect(x + 1.5, y + 1.5, 29, 13);
    }
  });
  t.userData.key = 'brickHi' + base;
  return t;
};

/** Two tiers of tiled, arched niches (madrasah facade beside the pishtaq). Tiles horizontally. */
export const nicheTex = () => {
  const t = make('niche', 256, 256, (g, w, h) => {
    g.fillStyle = '#c8a77a'; g.fillRect(0, 0, w, h);
    const r = rng(29);
    for (let y = 0; y < h; y += 8) for (let x = (y / 8) % 2 ? -8 : 0; x < w; x += 16) { g.fillStyle = `rgba(${120 + r() * 50},${85 + r() * 30},${50 + r() * 20},0.22)`; g.fillRect(x + 1, y + 1, 14, 6); }
    for (const [y0, hh] of [[12, 110], [140, 110]]) {
      const x0 = 34, aw = w - 68;
      g.fillStyle = '#1fa3b4'; g.fillRect(x0 - 10, y0, aw + 20, hh);   // tile frame
      g.fillStyle = '#163f9a'; for (let k = 0; k < (aw + 20) / 10; k++) g.fillRect(x0 - 10 + k * 10, y0 + 3, 5, 4);
      g.fillStyle = '#2a2018';
      g.beginPath(); g.moveTo(x0, y0 + hh); g.lineTo(x0, y0 + 46); g.quadraticCurveTo(x0 + aw / 2, y0 + 2, x0 + aw, y0 + 46); g.lineTo(x0 + aw, y0 + hh); g.fill();
      // inner niche: lighter back wall with a lattice window
      g.fillStyle = '#5b4632'; g.fillRect(x0 + 14, y0 + 52, aw - 28, hh - 58);
      g.strokeStyle = 'rgba(31,163,180,0.8)'; g.lineWidth = 1.5;
      for (let k = 0; k < 6; k++) { g.beginPath(); g.moveTo(x0 + 14, y0 + 52 + k * 9); g.lineTo(x0 + aw - 14, y0 + 52 + k * 9); g.stroke(); }
    }
  });
  t.userData.key = 'niche';
  return t;
};

/** Carved wooden mahalla gate: double doors under a pointed arch, carved panels. Transparent above the arch. */
export const carvedGateTex = () => make('gate', 256, 384, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  const top = 70;
  const arch = () => { g.beginPath(); g.moveTo(8, h); g.lineTo(8, top + 40); g.quadraticCurveTo(w / 2, top - 70, w - 8, top + 40); g.lineTo(w - 8, h); g.closePath(); };
  g.fillStyle = '#4a2d16'; arch(); g.fill();
  g.save(); arch(); g.clip();
  const r = rng(31);
  // wood grain
  for (let i = 0; i < 300; i++) { g.strokeStyle = `rgba(${90 + r() * 40},${55 + r() * 25},${25 + r() * 15},0.35)`; const x = r() * w; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + (r() - 0.5) * 6, h); g.stroke(); }
  // two doors, each with 4 carved panels (rosettes)
  for (let d = 0; d < 2; d++) {
    const x0 = 22 + d * (w / 2 - 12), pw = w / 2 - 34;
    for (let k = 0; k < 4; k++) {
      const y0 = top + 30 + k * 66;
      g.fillStyle = '#3a2210'; g.fillRect(x0, y0, pw, 56);
      g.strokeStyle = '#8a5a30'; g.lineWidth = 2; g.strokeRect(x0 + 4, y0 + 4, pw - 8, 48);
      const cx = x0 + pw / 2, cy = y0 + 28;
      g.strokeStyle = '#a57040'; g.lineWidth = 2;
      for (let p = 0; p < 8; p++) { const a = (p / 8) * Math.PI * 2; g.beginPath(); g.ellipse(cx + Math.cos(a) * 10, cy + Math.sin(a) * 10, 9, 4, a, 0, Math.PI * 2); g.stroke(); }
      g.fillStyle = '#c58a4a'; g.beginPath(); g.arc(cx, cy, 4, 0, Math.PI * 2); g.fill();
    }
  }
  g.fillStyle = '#26160a'; g.fillRect(w / 2 - 2, top, 4, h);              // door split
  g.fillStyle = '#b8894a'; g.beginPath(); g.arc(w / 2 - 10, h * 0.62, 4, 0, Math.PI * 2); g.arc(w / 2 + 10, h * 0.62, 4, 0, Math.PI * 2); g.fill(); // knockers
  g.restore();
  g.strokeStyle = '#2a170a'; g.lineWidth = 8; arch(); g.stroke();
}, false);

/** Grape vine leaves with bunches (alpha cut-out). */
export const vineTex = () => make('vine', 256, 256, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  const r = rng(37);
  const leaf = (x: number, y: number, s: number, a: number) => {
    g.save(); g.translate(x, y); g.rotate(a); g.scale(s, s);
    g.fillStyle = `rgb(${55 + r() * 40},${115 + r() * 50},${35 + r() * 25})`;
    g.beginPath();
    for (let k = 0; k <= 10; k++) { const t2 = (k / 10) * Math.PI * 2; const rr = 10 * (0.75 + 0.25 * Math.cos(t2 * 5)); g.lineTo(Math.cos(t2) * rr, Math.sin(t2) * rr * 0.9); }
    g.fill();
    g.strokeStyle = 'rgba(30,60,20,0.6)'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -8); g.moveTo(0, 0); g.lineTo(6, -5); g.moveTo(0, 0); g.lineTo(-6, -5); g.stroke();
    g.restore();
  };
  // woody canes
  g.strokeStyle = '#5b4128'; g.lineWidth = 3;
  for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(0, 30 + k * 60); g.bezierCurveTo(w * 0.3, k * 60, w * 0.6, 60 + k * 60, w, 30 + k * 60); g.stroke(); }
  for (let i = 0; i < 150; i++) leaf(r() * w, r() * h, 0.9 + r() * 0.8, r() * 6.28);
  // bunches of grapes
  for (let i = 0; i < 9; i++) {
    const x = 20 + r() * (w - 40), y = 20 + r() * (h - 40), col = r() < 0.5 ? '#5a2a5e' : '#b9c45a';
    for (let k = 0; k < 14; k++) { g.fillStyle = col; g.beginPath(); g.arc(x + (r() - 0.5) * 10 * (1 - k / 14), y + k * 1.6, 2.6, 0, Math.PI * 2); g.fill(); }
  }
});

/** Plane-tree (chinor) foliage card: palmate leaves, alpha cut-out, light at the top edge. */
export const chinorLeafTex = () => make('chinorLeaf', 256, 256, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  const r = rng(41);
  const cx = w / 2, cy = h / 2;
  for (let i = 0; i < 230; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * (w * 0.46);
    const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d * 0.85;
    const shade = 0.75 + 0.35 * (1 - y / h);
    g.fillStyle = `rgb(${Math.round((60 + r() * 30) * shade)},${Math.round((115 + r() * 40) * shade)},${Math.round((40 + r() * 20) * shade)})`;
    g.save(); g.translate(x, y); g.rotate(r() * 6.28); const s = 0.8 + r() * 0.7; g.scale(s, s);
    g.beginPath();
    for (let k = 0; k <= 12; k++) { const t2 = (k / 12) * Math.PI * 2; const rr = 9 * (0.6 + 0.4 * Math.abs(Math.cos(t2 * 2.5))); g.lineTo(Math.cos(t2) * rr, Math.sin(t2) * rr); }
    g.fill(); g.restore();
  }
  // a few twigs
  g.strokeStyle = 'rgba(110,95,70,0.9)'; g.lineWidth = 2;
  for (let k = 0; k < 5; k++) { const a = r() * Math.PI * 2; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * 70, cy + Math.sin(a) * 60); g.stroke(); }
});

/** Pale, flaking plane-tree bark. */
export const barkTex = () => make('bark', 128, 256, (g, w, h) => {
  speckle(g, w, h, '#c9bfa6', ['#a99f86', '#ddd4bd', '#8c8670', '#b8b29b'], 900, 9, 43);
  g.strokeStyle = 'rgba(90,80,60,0.35)'; g.lineWidth = 1;
  const r = rng(47);
  for (let i = 0; i < 60; i++) { const x = r() * w, y = r() * h; g.beginPath(); g.ellipse(x, y, 6 + r() * 10, 3 + r() * 5, 0, 0, Math.PI * 2); g.stroke(); }
});

/** Invented Uzbek-style sponsor banner for barriers: ornament border, name, small emblem. */
export const sponsorTex = (name: string, bg: string, fg: string, orn: string) => make('sp:' + name + bg, 512, 64, (g, w, h) => {
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = orn;
  for (let x = 0; x < w; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 8, 7); g.lineTo(x + 16, 0); g.fill(); g.beginPath(); g.moveTo(x, h); g.lineTo(x + 8, h - 7); g.lineTo(x + 16, h); g.fill(); }
  // emblem: 8-point star
  g.fillStyle = orn; g.beginPath();
  for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; const rr = k % 2 ? 9 : 18; g.lineTo(40 + Math.cos(a) * rr, h / 2 + Math.sin(a) * rr); }
  g.fill();
  g.fillStyle = fg; g.font = '800 34px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(name, w / 2 + 20, h / 2 + 2);
}, false);

/* ---------------- grandstands (v51) ---------------- */

/**
 * Seated spectators for the grandstand rows: one row of people, waist up, on transparent ground (alpha-tested).
 * 1024 px = 12 m of row → ~0.5 m per person. Shirts, caps, a few with arms raised or a scarf held up.
 */
export const standCrowdTex = () => make('standCrowd', 1024, 128, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  const r = rng(4242);
  const shirts = ['#e53935', '#ff7a00', '#ff7a00', '#fdd835', '#1e88e5', '#ffffff', '#f1f1f1', '#212121', '#43a047', '#8e24aa', '#00acc1', '#1d4fb8', '#c62828', '#7b8794', '#f48fb1'];
  const skins = ['#f1c9a5', '#e0ac69', '#c68642', '#8d5524', '#f6d7b8'];
  const hairs = ['#1b1b1b', '#3b2a1a', '#6b4a2b', '#c8a165', '#2b2b2b'];
  const slot = 42; // px per person
  for (let pass = 0; pass < 2; pass++) for (let x = (pass ? slot / 2 : 0) + 4; x < w; x += slot) {
    if (r() < (pass ? 0.55 : 0.04)) continue;
    const cx = x + (r() - 0.5) * 8;
    const lift = pass ? 0 : 8 + r() * 6;           // back people sit a bit higher in the card
    const stand = r() < 0.12;
    const shirt = shirts[Math.floor(r() * shirts.length)];
    const top = (stand ? 34 : 52) - lift;
    const bw = 30 + r() * 6;
    // torso with shoulders
    g.fillStyle = shirt;
    g.beginPath();
    g.moveTo(cx - bw / 2, h); g.lineTo(cx - bw / 2, top + 14); g.quadraticCurveTo(cx - bw / 2, top + 4, cx - bw / 4, top + 3);
    g.lineTo(cx + bw / 4, top + 3); g.quadraticCurveTo(cx + bw / 2, top + 4, cx + bw / 2, top + 14); g.lineTo(cx + bw / 2, h); g.closePath(); g.fill();
    // shading at the sides
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(cx + bw / 2 - 5, top + 10, 5, h - top - 10);
    const skin = skins[Math.floor(r() * skins.length)];
    // arms raised (cheering) or a scarf
    if (r() < 0.16) {
      g.strokeStyle = skin; g.lineWidth = 5; g.lineCap = 'round';
      g.beginPath(); g.moveTo(cx - bw / 2 + 3, top + 10); g.lineTo(cx - bw / 2 - 4, top - 24); g.stroke();
      g.beginPath(); g.moveTo(cx + bw / 2 - 3, top + 10); g.lineTo(cx + bw / 2 + 4, top - 24); g.stroke();
    } else if (r() < 0.1) {
      g.fillStyle = shirts[Math.floor(r() * shirts.length)];
      g.fillRect(cx - bw / 2 - 6, top - 18, bw + 12, 9);
      g.fillStyle = skin; g.fillRect(cx - bw / 2 - 6, top - 12, 5, 22); g.fillRect(cx + bw / 2 + 1, top - 12, 5, 22);
    }
    // neck + head
    g.fillStyle = skin;
    g.fillRect(cx - 4, top - 4, 8, 9);
    g.beginPath(); g.ellipse(cx, top - 13, 9.5, 11.5, 0, 0, Math.PI * 2); g.fill();
    // hair or cap
    const cap = r();
    if (cap < 0.3) {
      g.fillStyle = shirts[Math.floor(r() * shirts.length)];
      g.beginPath(); g.ellipse(cx, top - 19, 10.5, 6.5, 0, Math.PI, 0); g.fill();
      g.fillRect(cx - 2, top - 20, 15, 3);
    } else {
      g.fillStyle = hairs[Math.floor(r() * hairs.length)];
      g.beginPath(); g.ellipse(cx, top - 18, 10, 7, 0, Math.PI, 0); g.fill();
    }
  }
  // (v55) shade the lower bodies: each row gets a dark band at its foot, so rows stay distinct in the distance
  g.globalCompositeOperation = 'source-atop';
  const gr = g.createLinearGradient(0, h * 0.45, 0, h);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.55)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'source-over';
}, true, 8);

/** Seat backs, 8 per tile (4 m), white so the vertex colour paints them. */
export const seatTex = () => make('seats', 256, 32, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  const s = w / 8;
  for (let k = 0; k < 8; k++) {
    const x = k * s + 3;
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(x, h); g.lineTo(x, 8); g.quadraticCurveTo(x, 1, x + 7, 1); g.lineTo(x + s - 13, 1); g.quadraticCurveTo(x + s - 6, 1, x + s - 6, 8); g.lineTo(x + s - 6, h);
    g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x, h - 8, s - 6, 8);
  }
});

/** Advertising strip for the stands' front walls: invented sponsors on coloured panels (24 m per tile). */
export const adStripTex = (names: string[]) => make('adstrip' + names.join(), 1024, 64, (g, w, h) => {
  const bgs = ['#0b3d91', '#d4231c', '#111317', '#ffb300', '#00897b', '#5e35b1', '#ffffff', '#e65100'];
  const fgs = ['#ffffff', '#ffffff', '#ffd23f', '#111317', '#ffffff', '#ffffff', '#d4231c', '#ffffff'];
  const per = w / 4;
  for (let k = 0; k < 4; k++) {
    const q = k % names.length;
    g.fillStyle = bgs[q % bgs.length]; g.fillRect(k * per, 0, per, h);
    g.fillStyle = fgs[q % fgs.length];
    g.font = 'italic 900 40px Saira, "Arial Black", sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(names[q], k * per + per / 2, h / 2 + 2, per - 16);
  }
});
