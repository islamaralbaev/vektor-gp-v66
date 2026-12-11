/**
 * Interior materials: procedural textures (drawn once on canvases and shared by every car), so nothing inside the
 * car is a flat colour — carbon twill, brushed aluminium / titanium, steel, gold heat foil, rubber, copper windings,
 * anodised fittings, harness webbing, wiring sleeves.
 */
import * as THREE from 'three';

type Draw = (g: CanvasRenderingContext2D, s: number) => void;
const texCache = new Map<string, THREE.CanvasTexture>();
function canvasTex(key: string, size: number, draw: Draw, repeat = 1, color = true) {
  const k = key + size;
  let t = texCache.get(k);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  t = new THREE.CanvasTexture(c);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  t.userData.shared = true;
  texCache.set(k, t);
  return t;
}
// deterministic noise
let seed = 1;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

/** 2×2 twill carbon weave */
const carbonDraw = (base: number): Draw => (g, s) => {
  const n = 16, w = s / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const twill = ((i + Math.floor(j / 2) * 2 + j) % 4) < 2;
    const grad = twill ? g.createLinearGradient(i * w, 0, (i + 1) * w, 0) : g.createLinearGradient(0, j * w, 0, (j + 1) * w);
    const c0 = base + (twill ? 10 : 0), c1 = base + (twill ? 34 : 24);
    grad.addColorStop(0, `rgb(${c0},${c0},${c0 + 3})`); grad.addColorStop(0.5, `rgb(${c1},${c1},${c1 + 4})`); grad.addColorStop(1, `rgb(${c0},${c0},${c0 + 3})`);
    g.fillStyle = grad; g.fillRect(i * w, j * w, w, w);
  }
};
/** brushed metal: fine streaks */
const brushedDraw = (r: number, gr: number, b: number, spread = 22): Draw => (g, s) => {
  seed = 7;
  g.fillStyle = `rgb(${r},${gr},${b})`; g.fillRect(0, 0, s, s);
  for (let i = 0; i < s * 3; i++) {
    const y = rnd() * s, l = 20 + rnd() * s * 0.6, x = rnd() * s, v = (rnd() - 0.5) * spread;
    g.strokeStyle = `rgba(${r + v},${gr + v},${b + v},0.55)`; g.lineWidth = 0.6 + rnd();
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + l, y); g.stroke();
  }
};
/** crinkled gold heat foil */
const foilDraw: Draw = (g, s) => {
  seed = 11;
  g.fillStyle = '#c99a2e'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 260; i++) {
    const x = rnd() * s, y = rnd() * s, r = 6 + rnd() * 22, l = 0.5 + rnd() * 0.5;
    g.fillStyle = `rgba(${Math.round(255 * l)},${Math.round(215 * l)},${Math.round(90 * l)},0.35)`;
    g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 5; k++) g.lineTo(x + (rnd() - 0.5) * r * 2, y + (rnd() - 0.5) * r * 2); g.closePath(); g.fill();
  }
};
/** harness webbing: a tight woven stripe pattern */
const webbingDraw = (hex: string): Draw => (g, s) => {
  g.fillStyle = hex; g.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 3) { g.fillStyle = y % 6 ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.10)'; g.fillRect(0, y, s, 1.5); }
  for (let x = 0; x < s; x += 8) { g.fillStyle = 'rgba(0,0,0,0.1)'; g.fillRect(x, 0, 1, s); }
  g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(0, 2, s, 2); g.fillRect(0, s - 4, s, 2); // stitched edges
};
/** rubber grip: fine dimples */
const rubberDraw: Draw = (g, s) => {
  g.fillStyle = '#121214'; g.fillRect(0, 0, s, s);
  for (let y = 4; y < s; y += 8) for (let x = (y / 8) % 2 ? 4 : 0; x < s; x += 8) { g.fillStyle = '#060607'; g.beginPath(); g.arc(x, y, 2.2, 0, Math.PI * 2); g.fill(); }
};
/** copper windings */
const copperDraw: Draw = (g, s) => {
  for (let y = 0; y < s; y += 4) { const l = 0.75 + 0.25 * Math.sin(y); g.fillStyle = `rgb(${Math.round(196 * l)},${Math.round(110 * l)},${Math.round(60 * l)})`; g.fillRect(0, y, s, 3); g.fillStyle = '#5a2e14'; g.fillRect(0, y + 3, s, 1); }
};
/** anodised metal: brushed with a colour */
const anodDraw = (hex: string): Draw => (g, s) => {
  g.fillStyle = hex; g.fillRect(0, 0, s, s);
  seed = 5;
  for (let i = 0; i < s * 2; i++) { const y = rnd() * s; g.fillStyle = `rgba(255,255,255,${0.04 + rnd() * 0.06})`; g.fillRect(0, y, s, 0.7); }
};
/** painted metal with a fine orange-peel noise */
const paintDraw = (hex: string): Draw => (g, s) => {
  g.fillStyle = hex; g.fillRect(0, 0, s, s);
  seed = 3;
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${rnd() > 0.5 ? '255,255,255' : '0,0,0'},0.05)`; g.fillRect(rnd() * s, rnd() * s, 2, 2); }
};
/** braided sleeve (wiring) */
const sleeveDraw = (hex: string): Draw => (g, s) => {
  g.fillStyle = hex; g.fillRect(0, 0, s, s);
  for (let i = -s; i < s * 2; i += 6) {
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i + s, s); g.stroke();
    g.beginPath(); g.moveTo(i + s, 0); g.lineTo(i, s); g.stroke();
  }
};

/** aluminium honeycomb core (crash structures): hexagon cells */
const honeyDraw: Draw = (g, s) => {
  g.fillStyle = '#8d9096'; g.fillRect(0, 0, s, s);
  const r = s / 16, h = r * Math.sqrt(3);
  g.strokeStyle = '#d9dce0'; g.lineWidth = 1.6;
  for (let row = -1; row < s / h + 1; row++) for (let col = -1; col < s / (r * 1.5) + 1; col++) {
    const cx = col * r * 1.5, cy = row * h + (col % 2 ? h / 2 : 0);
    g.beginPath();
    for (let k = 0; k <= 6; k++) { const a = (k / 6) * Math.PI * 2; const x = cx + Math.cos(a) * r * 0.92, y = cy + Math.sin(a) * r * 0.92; if (k) g.lineTo(x, y); else g.moveTo(x, y); }
    g.stroke();
    g.fillStyle = 'rgba(30,32,36,0.55)'; g.fill();
  }
};

/** aramid (fuel cell bladder): a golden weave */
const kevlarDraw: Draw = (g, s) => {
  const n = 16, w = s / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const a = (i + j) % 2 === 0;
    g.fillStyle = a ? '#b8932f' : '#9c7a22'; g.fillRect(i * w, j * w, w, w);
    g.fillStyle = 'rgba(255,240,180,0.18)'; if (a) g.fillRect(i * w, j * w + w * 0.4, w, w * 0.2); else g.fillRect(i * w + w * 0.4, j * w, w * 0.2, w);
  }
};
/** heat-tinted inconel (exhaust): brushed with straw / blue bands */
const inconelDraw: Draw = (g, s) => {
  const grad = g.createLinearGradient(0, 0, s, 0);
  grad.addColorStop(0, '#8a8f99'); grad.addColorStop(0.35, '#b39a6a'); grad.addColorStop(0.6, '#6e5a8c'); grad.addColorStop(1, '#4f6286');
  g.fillStyle = grad; g.fillRect(0, 0, s, s);
  seed = 9;
  for (let i = 0; i < s * 2; i++) { g.fillStyle = `rgba(255,255,255,${0.03 + rnd() * 0.05})`; g.fillRect(rnd() * s, rnd() * s, 0.8, 18 + rnd() * 30); }
};

/** radiator core: louvred fins between flat tubes */
const radiatorDraw: Draw = (g, s) => {
  g.fillStyle = '#7d828a'; g.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 16) {
    g.fillStyle = '#c4c8ce'; g.fillRect(0, y, s, 4);
    for (let x = 0; x < s; x += 3) { g.fillStyle = x % 6 ? '#5d6168' : '#a3a8af'; g.fillRect(x, y + 4, 1.5, 12); }
  }
};

export type InteriorMat =
  | 'carbon' | 'carbonInner' | 'carbonMatte' | 'aluminium' | 'titanium' | 'steel' | 'goldFoil' | 'rubber' | 'copper'
  | 'anodBlue' | 'anodRed' | 'anodGold' | 'harnessRed' | 'harnessBlack' | 'extinguisher' | 'wireRed' | 'wireBlue' | 'wireBlack'
  | 'wireYellow' | 'orangeHV' | 'buttonRed' | 'buttonYellow' | 'buttonGreen' | 'buttonWhite' | 'plastic' | 'ccDisc'
  | 'honeycomb' | 'carbonDS' | 'kevlar' | 'inconel' | 'radiator';

const matCache = new Map<string, THREE.MeshStandardMaterial>();
/** Shared interior material (lazily created). */
export function imat(name: InteriorMat): THREE.MeshStandardMaterial {
  let m = matCache.get(name);
  if (m) return m;
  const S = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
  switch (name) {
    case 'carbon': m = S({ map: canvasTex('carbon', 256, carbonDraw(18), 6), roughness: 0.38, metalness: 0.25 }); break;
    case 'carbonInner': m = S({ map: canvasTex('carbonIn', 256, carbonDraw(10), 10), roughness: 0.6, metalness: 0.1, side: THREE.FrontSide }); break;
    case 'carbonMatte': m = S({ map: canvasTex('carbonM', 256, carbonDraw(14), 5), roughness: 0.72, metalness: 0.08 }); break;
    case 'aluminium': m = S({ map: canvasTex('alu', 256, brushedDraw(176, 180, 186)), roughness: 0.32, metalness: 0.9 }); break;
    case 'titanium': m = S({ map: canvasTex('ti', 256, brushedDraw(128, 132, 140, 26)), roughness: 0.36, metalness: 0.85 }); break;
    case 'steel': m = S({ map: canvasTex('steel', 256, brushedDraw(150, 152, 156, 14)), roughness: 0.28, metalness: 0.95 }); break;
    case 'goldFoil': m = S({ map: canvasTex('foil', 256, foilDraw), roughness: 0.25, metalness: 1 }); break;
    case 'rubber': m = S({ map: canvasTex('rubber', 128, rubberDraw, 4), roughness: 0.95, metalness: 0 }); break;
    case 'copper': m = S({ map: canvasTex('copper', 128, copperDraw, 2), roughness: 0.35, metalness: 0.9 }); break;
    case 'anodBlue': m = S({ map: canvasTex('anB', 128, anodDraw('#1f5fd6')), roughness: 0.35, metalness: 0.8 }); break;
    case 'anodRed': m = S({ map: canvasTex('anR', 128, anodDraw('#c81e24')), roughness: 0.35, metalness: 0.8 }); break;
    case 'anodGold': m = S({ map: canvasTex('anG', 128, anodDraw('#b88a2a')), roughness: 0.35, metalness: 0.85 }); break;
    case 'harnessRed': m = S({ map: canvasTex('webR', 128, webbingDraw('#c4161c'), 1), roughness: 0.85, metalness: 0, side: THREE.DoubleSide }); break;
    case 'harnessBlack': m = S({ map: canvasTex('webK', 128, webbingDraw('#1d1e22'), 1), roughness: 0.85, metalness: 0, side: THREE.DoubleSide }); break;
    case 'extinguisher': m = S({ map: canvasTex('ext', 128, paintDraw('#c8161d')), roughness: 0.4, metalness: 0.3 }); break;
    case 'wireRed': m = S({ map: canvasTex('slR', 64, sleeveDraw('#b3242a'), 6), roughness: 0.7 }); break;
    case 'wireBlue': m = S({ map: canvasTex('slB', 64, sleeveDraw('#2453b3'), 6), roughness: 0.7 }); break;
    case 'wireBlack': m = S({ map: canvasTex('slK', 64, sleeveDraw('#1a1b1e'), 6), roughness: 0.75 }); break;
    case 'wireYellow': m = S({ map: canvasTex('slY', 64, sleeveDraw('#d6a514'), 6), roughness: 0.7 }); break;
    case 'orangeHV': m = S({ map: canvasTex('slO', 64, sleeveDraw('#f06a10'), 6), roughness: 0.6 }); break;
    case 'buttonRed': m = S({ map: canvasTex('bR', 64, paintDraw('#e3262c')), roughness: 0.45, emissive: '#3a0506', emissiveIntensity: 0.6 }); break;
    case 'buttonYellow': m = S({ map: canvasTex('bY', 64, paintDraw('#f0c419')), roughness: 0.45, emissive: '#3a2d00', emissiveIntensity: 0.6 }); break;
    case 'buttonGreen': m = S({ map: canvasTex('bG', 64, paintDraw('#22c45e')), roughness: 0.45, emissive: '#00300f', emissiveIntensity: 0.6 }); break;
    case 'buttonWhite': m = S({ map: canvasTex('bW', 64, paintDraw('#e6e8ec')), roughness: 0.5 }); break;
    case 'plastic': m = S({ map: canvasTex('pl', 64, paintDraw('#1c1d21')), roughness: 0.6, metalness: 0.05 }); break;
    case 'honeycomb': m = S({ map: canvasTex('honey', 256, honeyDraw, 3), roughness: 0.45, metalness: 0.7 }); break;
    case 'carbonDS': m = S({ map: canvasTex('carbon', 256, carbonDraw(18), 6), roughness: 0.42, metalness: 0.2, side: THREE.DoubleSide }); break;
    case 'kevlar': m = S({ map: canvasTex('kevlar', 256, kevlarDraw, 4), roughness: 0.7, metalness: 0.05 }); break;
    case 'inconel': m = S({ map: canvasTex('inconel', 256, inconelDraw), roughness: 0.4, metalness: 0.85 }); break;
    case 'radiator': m = S({ map: canvasTex('radiator', 256, radiatorDraw, 3), roughness: 0.5, metalness: 0.75 }); break;
    case 'ccDisc': m = S({ map: canvasTex('cc', 128, brushedDraw(58, 58, 60, 18)), roughness: 0.75, metalness: 0.2 }); break;
  }
  m!.userData.shared = true;
  matCache.set(name, m!);
  return m!;
}
