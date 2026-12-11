/**
 * Built-in circuits. Every file in this folder that exports `TRACK` is picked up
 * automatically — adding a circuit only needs a new data file.
 */
import type { TrackData } from '../../tracks/types';
import { withNightRace } from '../../tracks/env';

const modules = import.meta.glob<{ TRACK?: TrackData }>('./*.ts', { eager: true });
const ORDER = ['lazurit', 'alp_halqasi', 'chimgan', 'neonbay', 'moonlit_2026', 'greenwood', 'shamolgoh', 'chorsu', 'chorsu_v2'];

export const TRACKS: TrackData[] = Object.values(modules)
  .map((m) => m.TRACK)
  .filter((t): t is TrackData => !!t)
  .map(withNightRace)
  .sort((a, b) => {
    const ia = ORDER.indexOf(a.id), ib = ORDER.indexOf(b.id);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.name.localeCompare(b.name);
  });
