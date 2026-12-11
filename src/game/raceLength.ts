/**
 * v58 race length: 5 laps · 10 laps · 25 % · 50 % · 100 % of a Grand Prix distance (305 km).
 * Laps for a share f: n = ⌊305 km·f ÷ lap length⌋; if n laps reach 304 km·f the race is n laps, otherwise n + 1
 * (the distance is never more than one lap short of the target).
 */
export type RaceLength = 'l5' | 'l10' | 'p25' | 'p50' | 'p100';
export const RACE_LENGTHS: RaceLength[] = ['l5', 'l10', 'p25', 'p50', 'p100'];
export const GP_KM = 305, GP_MIN_KM = 304;
const SHARE: Record<RaceLength, number> = { l5: 0, l10: 0, p25: 0.25, p50: 0.5, p100: 1 };

export function lapsFor(len: RaceLength, lapM: number): number {
  if (len === 'l5') return 5;
  if (len === 'l10') return 10;
  const f = SHARE[len], target = GP_KM * 1000 * f, stop = GP_MIN_KM * 1000 * f;
  const n = Math.floor(target / lapM);
  return Math.max(1, n * lapM >= stop ? n : n + 1);
}
export const raceKm = (laps: number, lapM: number) => (laps * lapM) / 1000;
export function lengthLabel(len: RaceLength) {
  return len === 'l5' ? '5' : len === 'l10' ? '10' : `${Math.round(SHARE[len] * 100)} %`;
}
/** old setups (laps 1 / 3 / 5 / 10) → the new choice */
export function lengthFromLaps(laps: number): RaceLength { return laps >= 10 ? 'l10' : 'l5'; }
