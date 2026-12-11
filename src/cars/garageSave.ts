/**
 * Saved custom cars (max 5, with thumbnails), the car used in races, and the
 * career points / unlocked parts. All in localStorage via save/storage.ts.
 */
import { load, save } from '../save/storage';
import { normalizeBuild, teamBuild, defaultBuild, type CarBuild } from './build';
import { CATEGORIES } from './parts';

export const MAX_SLOTS = 5;

export interface SavedCar { id: string; build: CarBuild; thumb: string | null; updated: string }

export function loadCars(): SavedCar[] {
  const raw = load<SavedCar[]>('cars', []);
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_SLOTS).map((c) => ({
    id: typeof c?.id === 'string' ? c.id : Math.random().toString(36).slice(2, 10),
    build: normalizeBuild(c?.build),
    thumb: typeof c?.thumb === 'string' && c.thumb.startsWith('data:image/') ? c.thumb : null,
    updated: typeof c?.updated === 'string' ? c.updated : new Date().toISOString(),
  }));
}

export function saveCars(list: SavedCar[]) {
  // thumbnails are the bulky part: if storage is full, retry without them
  if (!save('cars', list.slice(0, MAX_SLOTS))) save('cars', list.slice(0, MAX_SLOTS).map((c) => ({ ...c, thumb: null })));
}

/** Car used in races: a saved slot id, or null = the selected team's car. */
export const loadActiveCarId = () => load<string | null>('active-car', null);
export const saveActiveCarId = (id: string | null) => save('active-car', id);

/** Garage work-in-progress (survives leaving the garage). */
export const loadDraft = (): CarBuild => normalizeBuild(load<unknown>('car-draft', defaultBuild()));
export const saveDraft = (b: CarBuild) => save('car-draft', b);

/** The build the player drives: active saved car, else the team car. */
export function playerBuild(teamId: string): CarBuild {
  const id = loadActiveCarId();
  if (id) {
    const c = loadCars().find((x) => x.id === id);
    if (c) return c.build;
  }
  const b = teamBuild(teamId);
  // the team car carries the player's name (profile) on it
  const name = load<{ playerName?: string }>('settings', {}).playerName?.trim() || 'O‘yinchi';
  return { ...b, livery: { ...b.livery, driver: name.split(' ').pop()!.toUpperCase().slice(0, 12) } };
}

// ---------- career points & unlocks ----------
export interface CareerProgress { points: number; unlocked: string[] }
const key = (cat: string, id: string) => cat + ':' + id;

export function loadCareer(): CareerProgress {
  const c = load<CareerProgress>('career', { points: 0, unlocked: [] });
  return { points: Math.max(0, Number(c?.points) || 0), unlocked: Array.isArray(c?.unlocked) ? c.unlocked.filter((x) => typeof x === 'string') : [] };
}
export const saveCareer = (c: CareerProgress) => save('career', c);

export function isUnlocked(c: CareerProgress, cat: string, id: string) {
  const opt = CATEGORIES.find((x) => x.id === cat)?.options.find((x) => x.id === id);
  return !opt || opt.unlock === 0 || c.unlocked.includes(key(cat, id));
}

export function unlockPart(cat: string, id: string): CareerProgress | null {
  const c = loadCareer();
  const opt = CATEGORIES.find((x) => x.id === cat)?.options.find((x) => x.id === id);
  if (!opt || isUnlocked(c, cat, id) || c.points < opt.unlock) return null;
  const next = { points: c.points - opt.unlock, unlocked: [...c.unlocked, key(cat, id)] };
  saveCareer(next);
  return next;
}

/** Points earned on track (laps, personal bests). Returns the new total. */
export function awardPoints(n: number) {
  const c = loadCareer();
  c.points += n;
  saveCareer(c);
  return c.points;
}

/** Parts in a build that are still locked in career. */
export function lockedParts(b: CarBuild, c = loadCareer()) {
  return CATEGORIES.filter((cat) => !isUnlocked(c, cat.id, b.parts[cat.id])).map((cat) => cat.id);
}
