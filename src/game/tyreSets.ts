/**
 * Tyre allocation ("Shina ajratmasi", optional setting): a limited number of sets per compound for a weekend on a
 * track. Used sets keep their wear; a set comes back to the allocation when the car returns to the garage.
 * Without the setting every compound is always available as a new set.
 */
import { load, save } from '../save/storage';
import { freshTyres, type Compound, type TyreState } from '../data/tyres';

/** Sets per weekend (like the sporting regulations: most of them softs). */
export const ALLOCATION: Record<Compound, number> = { soft: 8, medium: 3, hard: 2, inter: 4, wet: 3 };

export interface TyreSet { id: number; compound: Compound; wear: number; wearW: number[]; used: boolean }

const key = (trackId: string) => 'tyre-alloc:' + trackId;

export function loadAllocation(trackId: string): TyreSet[] {
  const saved = load<TyreSet[] | null>(key(trackId), null);
  if (Array.isArray(saved) && saved.length) return saved;
  return newWeekend(trackId);
}
export function newWeekend(trackId: string): TyreSet[] {
  const sets: TyreSet[] = [];
  let id = 1;
  for (const c of Object.keys(ALLOCATION) as Compound[]) for (let k = 0; k < ALLOCATION[c]; k++) sets.push({ id: id++, compound: c, wear: 0, wearW: [0, 0, 0, 0], used: false });
  save(key(trackId), sets);
  return sets;
}
export function saveAllocation(trackId: string, sets: TyreSet[]) { save(key(trackId), sets); }

/** A fitted tyre state from a set (keeps its wear; temperature back to the blanket temperature). */
export function fitSet(set: TyreSet): TyreState {
  const t = freshTyres(set.compound);
  t.wear = set.wear; t.wearW = set.wearW.slice();
  return t;
}
/** Store the wear of the fitted set back into the allocation. */
export function returnSet(sets: TyreSet[], id: number | null, tyres: TyreState) {
  const s = sets.find((x) => x.id === id);
  if (!s) return;
  s.wear = tyres.wear; s.wearW = tyres.wearW.slice(); s.used = true;
}
/** The best set of a compound: a new one first, else the least worn. */
export function bestSet(sets: TyreSet[], c: Compound, except: number | null) {
  const of = sets.filter((s) => s.compound === c && s.id !== except);
  return of.find((s) => !s.used) ?? of.sort((a, b) => a.wear - b.wear)[0] ?? null;
}
