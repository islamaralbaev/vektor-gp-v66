import type { TrackData } from '../../tracks/types';
import { CHORSU } from './chorsu';
import { CHORSU_ROUTE } from '../maps/chorsu-osm';

export const TRACK: TrackData = {
  id: 'chorsu_v2',
  name: 'Chorsu V2 — Chorsu–G‘afur G‘ulom',
  nameEn: 'Chorsu V2 — Chorsu–Gʻafur Gʻulom',
  country: CHORSU.country,
  theme: 'chorsu',
  description: {
    uz: 'Navoiy, Hadra, Chorsu bozori, Abdulla Qodiriy bog‘i va G‘afur G‘ulom metrosi atrofidagi shahar poygasi.',
    en: 'A city race around Navoiy Street, Hadra, Chorsu Bazaar, Abdulla Qodiriy Park and Gʻafur Gʻulom metro.',
  },
  points: CHORSU_ROUTE,
  width: 13,
  surfaceGrip: 0.93,
  widthZones: [
    { from: 61, to: 3, width: 15 },
    { from: 10, to: 17, width: 11.5 },
    { from: 40, to: 50, width: 13.5 },
  ],
  kerbWidth: 0.85,
  defaultRunoff: { type: 'paved', width: 1.9 },
  runoff: [
    { from: 6.5, to: 9.5, type: 'paved', side: 'outer', width: 7 },
    { from: 44, to: 50, type: 'paved', side: 'outer', width: 6 },
    { from: 57, to: 62.8, type: 'paved', side: 'outer', width: 5 },
  ],
  roadUpgrade: { extraWidth: 0, pitExitExtension: 50, kerbs: true },
  wallStyle: 'concrete',
  closedBarriers: true,
  pit: { side: 'left', length: 350 },
  sectorsAt: [12, 43],
  corners: [
    { label: 'T1', name: 'Beruniy', at: 4.3 },
    { label: 'T2', name: 'Chorsu', at: 8 },
    { label: 'T3', name: 'Saqichmon', at: 12 },
    { label: 'T4', name: 'Zarqaynar', at: 18 },
    { label: 'T5', name: 'Qodiriy bog‘i', at: 28 },
    { label: 'T6', name: 'G‘afur G‘ulom', at: 41 },
    { label: 'T7', name: 'Sebzor', at: 46 },
    { label: 'T8', name: 'Zulfiyaxonim', at: 49 },
    { label: 'T9', name: 'Abay', at: 57 },
    { label: 'T10', name: 'Navoiy', at: 62 },
  ],
  wingBoostCount: 2,
  objects: [
    { kind: 'grandstand', at: 0.018, side: 'right', length: 95, label: 'CHORSU V2' },
    { kind: 'grandstand', at: 0.93, side: 'right', length: 80, label: 'TOSHKENT' },
  ],
  dressing: [
    { kind: 'chinorRow', from: 0, to: 64.5, offset: 8.5, spacing: 25 },
    { kind: 'bazaarRow', from: 9, to: 12, spacing: 15, side: 'right' },
    { kind: 'crowdRow', from: 13, to: 17, spacing: 6 },
    { kind: 'crowdRow', from: 58.5, to: 64.5, spacing: 7, side: 'right' },
  ],
  env: CHORSU.env,
  timesOfDay: CHORSU.timesOfDay,
  gameplay: { expertLapTarget: 0, recommendedSetup: 'highDownforce', tyreWear: 'low-medium', brakeWear: 'high', safetyCarProbability: 0.7, rainChance: 0.15 },
  laps: 55,
};
