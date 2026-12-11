/** Versioned localStorage helpers. Every access is guarded (private mode, quota, disabled storage). */
const PREFIX = 'vektor-gp:v1:';

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function save(key: string, value: unknown) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function remove(key: string) {
  try { localStorage.removeItem(PREFIX + key); } catch { /* ignore */ }
}

export interface BestLapRecord {
  time: number;
  sectors: [number, number, number];
  profile: number[];   // lap time at every 10 m
  ghost: number[];     // x, y, z, yaw at 20 Hz (rounded)
  teamId: string;
  date: string;
}

export const bestLapKey = (trackId: string) => `best:${trackId}`;
export const loadBestLap = (trackId: string) => load<BestLapRecord | null>(bestLapKey(trackId), null);
export const saveBestLap = (trackId: string, rec: BestLapRecord) => save(bestLapKey(trackId), rec);
export const clearBestLaps = (ids: string[]) => ids.forEach((id) => remove(bestLapKey(id)));
