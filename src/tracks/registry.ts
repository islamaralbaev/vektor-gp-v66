/**
 * Every playable circuit: built-in data files, the player's custom tracks
 * (localStorage), procedural tracks (share codes) and the Track of the Day.
 */
import type { TrackData } from './types';
import { TRACKS } from '../data/tracks';
import { load, save } from '../save/storage';
import { decodeGen, generateTrack, dailyCode } from './generator';
import { TEST_TRACK, TEST_TRACK_ID } from '../physics/testTrack';

const CUSTOM_KEY = 'custom-tracks';
const genCache = new Map<string, TrackData>();

export function loadCustomTracks(): TrackData[] {
  return load<TrackData[]>(CUSTOM_KEY, []);
}
export function saveCustomTrack(t: TrackData) {
  const list = loadCustomTracks().filter((x) => x.id !== t.id);
  list.push(t);
  return save(CUSTOM_KEY, list);
}
export function deleteCustomTrack(id: string) {
  save(CUSTOM_KEY, loadCustomTracks().filter((x) => x.id !== id));
}

/** Session-only track (editor test drive) */
let scratch: TrackData | null = null;
export function setScratchTrack(t: TrackData) { scratch = t; genCache.delete(t.id); }

export function todaysTrackId() { return `daily:${dailyCode().date}`; }

export function getTrackData(id: string): TrackData {
  const builtIn = TRACKS.find((t) => t.id === id);
  if (builtIn) return builtIn;
  if (scratch && scratch.id === id) return scratch;
  if (id === TEST_TRACK_ID) return TEST_TRACK;
  if (id.startsWith('custom:')) {
    const c = loadCustomTracks().find((t) => t.id === id);
    if (c) return c;
  }
  const cached = genCache.get(id);
  if (cached) return cached;
  if (id.startsWith('gen:')) {
    const g = decodeGen(id.slice(4));
    if (g) { const t = generateTrack(g.seed, g.opts); genCache.set(id, t); return t; }
  }
  if (id.startsWith('daily:')) {
    const [y, m, d] = id.slice(6).split('-').map(Number);
    const { code } = dailyCode(new Date(y, m - 1, d));
    const g = decodeGen(code)!;
    const t = generateTrack(g.seed, g.opts, id);
    const named: TrackData = { ...t, name: `${t.name} · ${id.slice(6)}`, nameEn: `${t.nameEn} · ${id.slice(6)}` };
    genCache.set(id, named);
    return named;
  }
  return TRACKS[0];
}

/** Built-in + custom, in menu order. */
export function listTracks(): TrackData[] {
  return [...TRACKS, ...loadCustomTracks()];
}

/* ---------- export / import ---------- */
export function trackToJson(t: TrackData) {
  return JSON.stringify({ format: 'vektor-gp-track', version: 1, track: t }, null, 1);
}
export function trackFromJson(text: string): TrackData {
  const o = JSON.parse(text);
  const t: TrackData = o.format === 'vektor-gp-track' ? o.track : o;
  if (!Array.isArray(t.points) || t.points.length < 4) throw new Error('No control points');
  return t;
}

/** Compact share code: VGT1.<base64url(deflated JSON)> (falls back to plain base64 without CompressionStream). */
export async function trackToShareCode(t: TrackData): Promise<string> {
  const compact = { n: t.name, w: t.width, th: t.theme, p: t.points.map((p) => (Array.isArray(p) ? p : [p.x, p.z, p.y ?? 0, p.w ?? 0, p.runoff ?? '', p.kerb === false ? 0 : 1, p.bank ?? 0])) };
  const bytes = new TextEncoder().encode(JSON.stringify(compact));
  let out = bytes;
  let tag = 'VGT0';
  if (typeof CompressionStream !== 'undefined') {
    const cs = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    out = new Uint8Array(await new Response(cs).arrayBuffer());
    tag = 'VGT1';
  }
  let bin = '';
  out.forEach((b) => (bin += String.fromCharCode(b)));
  return `${tag}.${btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}

export async function trackFromShareCode(code: string, base: TrackData): Promise<TrackData> {
  const [tag, body] = code.trim().split('.');
  if (!body || (tag !== 'VGT0' && tag !== 'VGT1')) throw new Error('Not a track share code');
  const bin = atob(body.replace(/-/g, '+').replace(/_/g, '/'));
  let bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  if (tag === 'VGT1') {
    const ds = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    bytes = new Uint8Array(await new Response(ds).arrayBuffer());
  }
  const c = JSON.parse(new TextDecoder().decode(bytes));
  return {
    ...base,
    id: `custom:${Date.now().toString(36)}`,
    name: c.n, nameEn: c.n, width: c.w, theme: c.th,
    points: c.p.map((q: (number | string)[]) => ({ x: +q[0], z: +q[1], y: +q[2], ...(+q[3] ? { w: +q[3] } : {}), ...(q[4] ? { runoff: q[4] } : {}), ...(q[5] === 0 ? { kerb: false } : {}), ...(+q[6] ? { bank: +q[6] } : {}) })),
  };
}
