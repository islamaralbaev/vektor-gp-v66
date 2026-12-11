/**
 * A car build = chosen parts + livery. Player cars, team/AI cars and the
 * garage all use this one shape, so every car on track is assembled from the
 * same modular catalogue.
 */
import { COMPOUNDS, type Compound } from '../data/tyres';
import { CATEGORIES, DEFAULT_PARTS, normalizeParts, type PartChoice } from './parts';
import { TEAMS, getTeam, type Team } from '../data/teams';
import { mulberry } from '../tracks/generator';
import { CAR_MODELS, type CarModelId } from './carConfig';

export type PatternType = 'stripes' | 'gradient' | 'girih' | 'ikat' | 'carbon' | 'chevron';
export type ColorSlot = 'primary' | 'secondary' | 'accent' | 'white' | 'black';
export type FontId = 'block' | 'italic' | 'serif' | 'mono' | 'outline' | 'segment';
export type StickerSlot = 'sidepod' | 'cover' | 'frontWing' | 'rearWing';
export type HelmetDesign = 'solid' | 'stripe' | 'chevron' | 'star' | 'split' | 'ikat';

export interface PatternLayer { type: PatternType; color: ColorSlot; opacity: number }
export interface Sticker { kind: 'none' | 'sponsor' | 'text'; sponsor: number; text: string }

export interface Livery {
  primary: string;
  secondary: string;
  accent: string;
  layers: PatternLayer[];
  number: number;
  font: FontId;
  driver: string;
  stickers: Record<StickerSlot, Sticker>;
  helmet: { color: string; color2: string; design: HelmetDesign };
  rimColor: string;
  haloColor: string;
}

export interface CarBuild {
  v: 1;
  name: string;
  parts: PartChoice;
  livery: Livery;
  /** tyre compound fitted before a session (garage / race setup) */
  tyre?: Compound;
  /** car version: always "Bolid 2026 v2" (the modular car); older saves may say "v1" and are converted on load */
  model?: CarModelId;
}

export const PATTERNS: PatternType[] = ['stripes', 'gradient', 'girih', 'ikat', 'carbon', 'chevron'];
export const COLOR_SLOTS: ColorSlot[] = ['primary', 'secondary', 'accent', 'white', 'black'];
export const FONTS: FontId[] = ['block', 'italic', 'serif', 'mono', 'outline', 'segment'];
export const STICKER_SLOTS: StickerSlot[] = ['sidepod', 'cover', 'frontWing', 'rearWing'];
export const HELMET_DESIGNS: HelmetDesign[] = ['solid', 'stripe', 'chevron', 'star', 'split', 'ikat'];
export const MAX_LAYERS = 4;

/** Invented sponsors for car stickers (shared with the trackside billboards). */
export const STICKER_SPONSORS: { name: string; bg: string; fg: string; shape: 'pill' | 'box' | 'slant' | 'plain' }[] = [
  { name: 'VEKTOR', bg: '#0b0d12', fg: '#ffffff', shape: 'slant' },
  { name: 'TEZKOR OIL', bg: '#ffcc00', fg: '#111111', shape: 'box' },
  { name: 'ZIYO TELECOM', bg: '#1679ff', fg: '#ffffff', shape: 'pill' },
  { name: 'BARAKA MOTORS', bg: '#ffffff', fg: '#c0182b', shape: 'box' },
  { name: 'OQ OLTIN', bg: '#f4efe3', fg: '#1b5e20', shape: 'pill' },
  { name: 'NOVA TECH', bg: '#7b2ff7', fg: '#ffffff', shape: 'slant' },
  { name: 'QUYOSH ENERGIYA', bg: '#ff7a00', fg: '#ffffff', shape: 'box' },
  { name: 'KARVON', bg: '#3a2a1c', fg: '#e8c38a', shape: 'plain' },
  { name: 'LUMEN', bg: '#111111', fg: '#22e1ff', shape: 'pill' },
  { name: 'SAMO CHOY', bg: '#1f6b3a', fg: '#ffffff', shape: 'slant' },
];

export interface Palette { id: string; name: { uz: string; en: string }; colors: [string, string, string] }
export const PALETTES: Palette[] = [
  { id: 'majolica', name: { uz: 'O‘zbek majolikasi', en: 'Uzbek majolica' }, colors: ['#1aa3b8', '#1d3c8f', '#ffffff'] },
  { id: 'registan', name: { uz: 'Registon oltini', en: 'Registan gold' }, colors: ['#d9a521', '#203a74', '#f4efe3'] },
  { id: 'atlas', name: { uz: 'Atlas', en: 'Ikat silk' }, colors: ['#c8102e', '#f5b700', '#1b1b1b'] },
  { id: 'neon', name: { uz: 'Tungi neon', en: 'Night neon' }, colors: ['#15131f', '#ff2e88', '#22e1ff'] },
  { id: 'qizilqum', name: { uz: 'Qizilqum', en: 'Red sands' }, colors: ['#e8c38a', '#b5532a', '#3a2a1c'] },
  { id: 'chinor', name: { uz: 'Chinor', en: 'Plane tree' }, colors: ['#1f6b3a', '#e7e1c8', '#d4a017'] },
  { id: 'silver', name: { uz: 'Kumush', en: 'Silver' }, colors: ['#c9ced6', '#1b1f27', '#00c2a8'] },
  { id: 'night', name: { uz: 'Tun', en: 'Midnight' }, colors: ['#0d1b2a', '#e0e1dd', '#ff9f1c'] },
];

const noSticker = (): Sticker => ({ kind: 'none', sponsor: 0, text: '' });

export function defaultLivery(): Livery {
  const [p, s, a] = PALETTES[0].colors;
  return {
    primary: p, secondary: s, accent: a,
    layers: [{ type: 'girih', color: 'white', opacity: 0.35 }, { type: 'stripes', color: 'accent', opacity: 1 }],
    number: 7, font: 'block', driver: 'O‘YINCHI',
    stickers: {
      sidepod: { kind: 'sponsor', sponsor: 2, text: '' },
      cover: { kind: 'sponsor', sponsor: 0, text: '' },
      frontWing: { kind: 'sponsor', sponsor: 1, text: '' },
      rearWing: { kind: 'text', sponsor: 0, text: 'TOSHKENT' },
    },
    helmet: { color: '#ffffff', color2: s, design: 'ikat' },
    rimColor: '#20232a', haloColor: '#16181c',
  };
}

export function defaultBuild(name = 'Vektor 01'): CarBuild {
  return { v: 1, name, model: 'v2', parts: { ...DEFAULT_PARTS }, livery: defaultLivery() };
}

const HEX = /^#[0-9a-f]{6}$/i;
const col = (v: unknown, d: string) => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : d);
const str = (v: unknown, d: string, max: number) => (typeof v === 'string' ? v.slice(0, max) : d);
const pick = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);

/** Validate anything loaded from storage or a share code into a safe build. */
export function normalizeBuild(raw: unknown): CarBuild {
  const r = (raw ?? {}) as Partial<CarBuild>;
  const d = defaultLivery();
  const l = (r.livery ?? {}) as Partial<Livery>;
  const st = (l.stickers ?? {}) as Partial<Record<StickerSlot, Partial<Sticker>>>;
  const h = (l.helmet ?? {}) as Partial<Livery['helmet']>;
  return {
    v: 1,
    name: str(r.name, 'Vektor 01', 20) || 'Vektor 01',
    parts: normalizeParts(r.parts as Record<string, string>),
    livery: {
      primary: col(l.primary, d.primary), secondary: col(l.secondary, d.secondary), accent: col(l.accent, d.accent),
      layers: Array.isArray(l.layers)
        ? l.layers.slice(0, MAX_LAYERS).map((x) => ({
            type: pick(x?.type, PATTERNS, 'stripes'), color: pick(x?.color, COLOR_SLOTS, 'accent'),
            opacity: Math.max(0.1, Math.min(1, Number(x?.opacity) || 1)),
          }))
        : d.layers,
      number: Math.max(0, Math.min(99, Math.round(Number(l.number ?? d.number)) || 0)),
      font: pick(l.font, FONTS, 'block'),
      driver: str(l.driver, d.driver, 14),
      stickers: Object.fromEntries(STICKER_SLOTS.map((k) => {
        const s = st[k] ?? {};
        return [k, {
          kind: pick(s.kind, ['none', 'sponsor', 'text'] as const, 'none'),
          sponsor: Math.max(0, Math.min(STICKER_SPONSORS.length - 1, Math.round(Number(s.sponsor) || 0))),
          text: str(s.text, '', 14),
        }];
      })) as Record<StickerSlot, Sticker>,
      helmet: { color: col(h.color, d.helmet.color), color2: col(h.color2, d.helmet.color2), design: pick(h.design, HELMET_DESIGNS, 'solid') },
      rimColor: col(l.rimColor, d.rimColor),
      haloColor: col(l.haloColor, d.haloColor),
    },
    tyre: pick(r.tyre, COMPOUNDS, 'medium'),
    // the one car: a saved "v1" (or no model at all) loads as v2
    model: pick(r.model, CAR_MODELS, 'v2'),
  };
}

const rgb = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const hex = (c: number[]) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
export const luminance = (h: string) => { const [r, g, b] = rgb(h); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
export const mix = (a: string, b: string, t: number) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * t)); };

function hsl(h: number, s: number, l: number) {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return hex([f(0) * 255, f(8) * 255, f(4) * 255]);
}

/** A random but tasteful livery (harmonised hues, readable number). */
export function randomLivery(seed = Math.random() * 1e9, keep?: Livery): Livery {
  const r = mulberry(Math.floor(seed));
  const usePalette = r() < 0.35;
  let p: string, s: string, a: string;
  if (usePalette) [p, s, a] = PALETTES[Math.floor(r() * PALETTES.length)].colors;
  else {
    const h = r() * 360;
    const scheme = Math.floor(r() * 3);
    p = hsl(h, 0.55 + r() * 0.4, 0.3 + r() * 0.35);
    s = scheme === 0 ? hsl(h, 0.5, 0.12 + r() * 0.1) : scheme === 1 ? hsl((h + 180) % 360, 0.6, 0.45) : '#f2f4f7';
    a = hsl((h + 40 + r() * 280) % 360, 0.85, 0.55 + r() * 0.15);
  }
  const n = 1 + Math.floor(r() * 3);
  const layers: PatternLayer[] = [];
  for (let i = 0; i < n; i++) {
    layers.push({ type: PATTERNS[Math.floor(r() * PATTERNS.length)], color: COLOR_SLOTS[Math.floor(r() * 4)], opacity: 0.35 + Math.round(r() * 13) / 20 });
  }
  const stick = (): Sticker => (r() < 0.8 ? { kind: 'sponsor', sponsor: Math.floor(r() * STICKER_SPONSORS.length), text: '' } : noSticker());
  return {
    primary: p, secondary: s, accent: a, layers,
    number: keep?.number ?? 1 + Math.floor(r() * 98),
    font: FONTS[Math.floor(r() * FONTS.length)],
    driver: keep?.driver ?? defaultLivery().driver,
    stickers: { sidepod: stick(), cover: stick(), frontWing: stick(), rearWing: stick() },
    helmet: { color: r() < 0.5 ? a : '#ffffff', color2: p, design: HELMET_DESIGNS[Math.floor(r() * HELMET_DESIGNS.length)] },
    rimColor: r() < 0.5 ? '#20232a' : r() < 0.5 ? a : '#c9ced6',
    haloColor: r() < 0.6 ? '#16181c' : s,
  };
}

/** Team (and AI) cars: parts follow the team's strengths, livery follows its colours. */
const teamCache = new Map<string, CarBuild>();
export function teamBuild(team: Team | string, driverIndex = 0): CarBuild {
  const t = typeof team === 'string' ? getTeam(team) : team;
  const key = t.id + ':' + driverIndex;
  const hit = teamCache.get(key);
  if (hit) return hit;
  const i = TEAMS.indexOf(t);
  const r = mulberry(i * 7919 + 13);
  const opt = (cat: (typeof CATEGORIES)[number]['id']) => CATEGORIES.find((c) => c.id === cat)!.options;
  const pickOf = (cat: (typeof CATEGORIES)[number]['id']) => { const list = opt(cat); return list[Math.floor(r() * list.length)].id; };
  const aero = t.stats.aero, eng = t.stats.engine, rel = t.stats.reliability;
  const parts: PartChoice = {
    nose: pickOf('nose'),
    frontWing: aero > 88 ? 'high' : aero < 78 ? 'low' : 'balanced',
    sidepods: rel > 88 ? 'bulky' : aero > 85 ? 'undercut' : pickOf('sidepods'),
    cover: pickOf('cover'),
    rearWing: aero > 88 ? 'high' : aero < 78 ? 'low' : 'medium',
    floor: aero > 86 ? 'aggressive' : 'standard',
    engine: eng > 89 ? 'power' : rel > 87 ? 'eco' : 'balanced',
    gearbox: eng > 86 ? 'quick' : rel > 84 ? 'durable' : 'standard',
    suspension: pickOf('suspension'),
    brakes: eng > 85 ? 'performance' : 'standard',
    rims: pickOf('rims'),
    mirrors: pickOf('mirrors'),
    // like 2026: the teams run different rear-wing active aero mechanisms
    aeroMech: (['top', 'macIn', 'mid', 'macOut', 'under'] as const)[i % 5],
  };
  const designs: PatternType[][] = [['stripes'], ['gradient', 'stripes'], ['chevron'], ['girih'], ['carbon', 'stripes'], ['ikat'], ['gradient'], ['stripes', 'chevron'], ['gradient', 'girih'], ['carbon']];
  const layers = designs[i % designs.length].map((type, k) => ({ type, color: (k === 0 ? 'secondary' : 'accent') as ColorSlot, opacity: type === 'girih' || type === 'ikat' ? 0.45 : type === 'carbon' ? 0.8 : 1 }));
  const sp = (n: number): Sticker => ({ kind: 'sponsor', sponsor: (i * 3 + n) % STICKER_SPONSORS.length, text: '' });
  const b: CarBuild = {
    v: 1,
    name: t.name,
    model: 'v2',
    parts,
    livery: {
      primary: t.primary, secondary: t.secondary, accent: t.accent, layers,
      number: ((i * 2 + driverIndex) % 98) + 2,
      font: FONTS[i % FONTS.length],
      driver: t.drivers[driverIndex].split(' ').pop()!.toUpperCase(),
      stickers: { sidepod: sp(0), cover: { kind: 'text', sponsor: 0, text: t.name.split(' ')[0].toUpperCase() }, frontWing: sp(1), rearWing: sp(2) },
      helmet: { color: driverIndex ? t.secondary : t.accent, color2: t.primary, design: HELMET_DESIGNS[(i + driverIndex) % HELMET_DESIGNS.length] },
      rimColor: i % 3 === 0 ? t.accent : '#20232a',
      haloColor: i % 2 ? t.secondary : '#16181c',
    },
  };
  teamCache.set(key, b);
  return b;
}

// ---------- share codes ----------
const b64url = (u8: Uint8Array) => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream) {
  const out = new Response(new Blob([data]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

/** Compact, copy-pasteable code: VGC1.<deflate-raw base64url> (VGC0 = plain base64 fallback). */
export async function buildToCode(b: CarBuild): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(normalizeBuild(b)));
  if (typeof CompressionStream !== 'undefined') {
    try { return 'VGC1.' + b64url(await pipe(json, new CompressionStream('deflate-raw'))); } catch { /* fall through */ }
  }
  return 'VGC0.' + b64url(json);
}

export async function buildFromCode(code: string): Promise<CarBuild | null> {
  const c = code.trim().replace(/\s+/g, '');
  const m = /^VGC([01])\.([A-Za-z0-9_-]+)$/.exec(c);
  if (!m) return null;
  try {
    let bytes = unb64url(m[2]);
    if (m[1] === '1') bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
    return normalizeBuild(JSON.parse(new TextDecoder().decode(bytes)));
  } catch { return null; }
}
