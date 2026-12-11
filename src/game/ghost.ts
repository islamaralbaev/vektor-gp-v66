/**
 * Ghost laps: recorded samples (time, position, yaw, speed, gear) at 30 Hz plus the
 * lap's time-at-distance profile (for the live delta), sector times and a speed
 * trace (for the comparison graph). Ghosts are saved per track in localStorage and
 * can be exported / imported as small JSON files so students can race each other.
 */
import type { CarSetup } from '../physics/setup';
import { load, save } from '../save/storage';
import { PROFILE_STEP } from './lapTimer';
import type { Pose } from './session';

export const GHOST_FORMAT = 'vektor-gp-ghost';
export const GHOST_STRIDE = 7; // t, x, y, z, yaw, speed, gear

export interface GhostData {
  format: typeof GHOST_FORMAT;
  v: 2;
  kind: 'claude' | 'player' | 'imported';
  trackId: string;
  trackHash: string;
  trackName: string;
  driver: string;
  car: string;
  time: number;
  sectors: number[];
  profile: number[];   // lap time at every PROFILE_STEP metres
  speeds: number[];    // m/s at every PROFILE_STEP metres
  samples: number[];   // GHOST_STRIDE values per frame at 30 Hz
  date: string;
  /** Car Setup the lap was driven with (player ghosts) */
  setup?: CarSetup;
}

/** Short stable hash of a track definition (ghosts only play on the identical track). */
export function hashTrack(data: unknown): string {
  const s = JSON.stringify(data);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

/**
 * v55: hash of what shapes the driving only (the line, widths, walls, kerbs, surfaces, pit) — not the scenery, the
 * environment or the times of day — so a trained AI stays valid when the sky or the stands change.
 */
export function hashTrackGeometry(data: unknown): string {
  const d = (data ?? {}) as Record<string, unknown>;
  const { env, timesOfDay, name, nameEn, description, landmarks, objects, scenery, theme, landmarksModel, gameplay, ...rest } = d;
  void env; void timesOfDay; void name; void nameEn; void description; void landmarks; void objects; void scenery; void theme; void landmarksModel; void gameplay;
  return hashTrack(rest);
}

/** Interpolated playback of a ghost. */
export class GhostPlayer {
  readonly data: GhostData;
  private frames: number;
  constructor(data: GhostData) {
    this.data = data;
    this.frames = Math.floor(data.samples.length / GHOST_STRIDE);
  }
  /** Pose at lap time `t` (null past the end). */
  pose(t: number, out: Pose & { speed?: number; gear?: number }): (Pose & { speed?: number; gear?: number }) | null {
    const S = this.data.samples, n = this.frames;
    if (n < 2 || t < 0) return null;
    // samples are ~1/30 s apart: start from the expected index, then walk
    let k = Math.min(n - 2, Math.max(0, Math.floor(t * 30) - 1));
    while (k > 0 && S[k * GHOST_STRIDE] > t) k--;
    while (k < n - 2 && S[(k + 1) * GHOST_STRIDE] < t) k++;
    if (t > S[(n - 1) * GHOST_STRIDE]) return null;
    const a = k * GHOST_STRIDE, b = a + GHOST_STRIDE;
    const span = S[b] - S[a] || 1 / 30;
    const f = Math.max(0, Math.min(1, (t - S[a]) / span));
    out.x = S[a + 1] + (S[b + 1] - S[a + 1]) * f;
    out.y = S[a + 2] + (S[b + 2] - S[a + 2]) * f;
    out.z = S[a + 3] + (S[b + 3] - S[a + 3]) * f;
    let dy = S[b + 4] - S[a + 4];
    if (dy > Math.PI) dy -= Math.PI * 2;
    if (dy < -Math.PI) dy += Math.PI * 2;
    out.yaw = S[a + 4] + dy * f;
    out.speed = S[a + 5] + (S[b + 5] - S[a + 5]) * f;
    out.gear = f < 0.5 ? S[a + 6] : S[b + 6];
    return out;
  }
  /** Ghost lap time at lap distance `dist` (for the live delta). */
  timeAt(dist: number): number | null {
    const p = this.data.profile;
    const f = dist / PROFILE_STEP, k = Math.floor(f);
    if (k < 1 || k + 1 >= p.length || !p[k + 1]) return null;
    return p[k] + (p[k + 1] - p[k]) * (f - k);
  }
}

// ---------- storage ----------
const key = (hash: string) => `ghosts:${hash}`;
export const loadGhosts = (trackHash: string) => load<GhostData[]>(key(trackHash), []).filter((g) => g && g.format === GHOST_FORMAT);
export function saveGhost(g: GhostData) {
  const list = loadGhosts(g.trackHash).filter((x) => !(x.kind === g.kind && x.driver === g.driver && x.kind !== 'imported'));
  list.push(g);
  // keep the best few (claude + own best + up to 6 imported)
  const trimmed = [...list.filter((x) => x.kind !== 'imported'), ...list.filter((x) => x.kind === 'imported').sort((a, b) => a.time - b.time).slice(0, 6)];
  if (!save(key(g.trackHash), trimmed)) save(key(g.trackHash), trimmed.filter((x) => x.kind !== 'imported'));
}
export const deleteGhost = (g: GhostData) => save(key(g.trackHash), loadGhosts(g.trackHash).filter((x) => !(x.kind === g.kind && x.driver === g.driver && x.time === g.time)));

export function ghostFileName(g: GhostData) {
  const safe = (s: string) => s.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
  return `${safe(g.trackName)}_${safe(g.driver)}_${g.time.toFixed(3)}.vgpghost.json`;
}

/** Download a ghost as a JSON file. Returns false where downloads are blocked. */
export function exportGhost(g: GhostData): boolean {
  try {
    const blob = new Blob([JSON.stringify(g)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = ghostFileName(g);
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return true;
  } catch { return false; }
}

/** Parse an imported ghost file (validated); null if it is not a ghost. */
export function parseGhost(text: string): GhostData | null {
  try {
    const g = JSON.parse(text) as GhostData;
    if (g.format !== GHOST_FORMAT || g.v !== 2 || !Array.isArray(g.samples) || !Array.isArray(g.profile) || !(g.time > 0)) return null;
    if (g.samples.length > 200000 || g.profile.length > 20000) return null;
    if (!g.samples.every((v) => typeof v === 'number' && isFinite(v))) return null;
    return {
      format: GHOST_FORMAT, v: 2, kind: 'imported', trackId: String(g.trackId), trackHash: String(g.trackHash), trackName: String(g.trackName).slice(0, 40),
      driver: String(g.driver || '?').slice(0, 20), car: String(g.car || '').slice(0, 24), time: +g.time,
      sectors: (g.sectors ?? []).slice(0, 3).map(Number), profile: g.profile.map(Number), speeds: (g.speeds ?? []).map(Number), samples: g.samples, date: String(g.date ?? ''),
    };
  } catch { return null; }
}
