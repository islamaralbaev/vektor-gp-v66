import type { TrackData } from '../../tracks/types';

/**
 * Track 1 – "Shamolgoh Ring": a fast circuit with two long straights,
 * a heavy-braking hairpin, a chicane and flowing high-speed sweepers.
 * Edit the points to reshape the circuit; everything else is derived.
 */
export const SHAMOLGOH: TrackData = {
  id: 'shamolgoh',
  roadUpgrade: { extraWidth: 1, pitExitExtension: 50, kerbs: true },
  name: 'Shamolgoh Ring',
  nameEn: 'Shamolgoh Ring',
  country: 'Qazor',
  theme: 'circuit',
  description: {
    uz: "Uzun to'g'ri yo'llar va tez burilishlar. Dvigatel kuchi va kam qarshilik muhim.",
    en: 'Long straights and fast sweepers. Engine power and low drag matter most.',
  },
  points: [
    [-150, 0], [100, 0], [350, 0],                 // main straight
    [480, 8], [560, 60], [585, 150],               // T1 – braking right-hander
    [595, 300], [605, 440],                        // short straight
    [650, 550], [760, 610], [900, 620],            // T2 – fast sweeper
    [1010, 625],
    [1085, 660], [1110, 740], [1055, 805], [960, 812], // T3 – hairpin
    [700, 812], [430, 812],                        // back straight
    [320, 808], [275, 836], [215, 840], [168, 812], // T4/T5 – chicane
    [-40, 795], [-220, 788],
    [-380, 760], [-480, 690], [-525, 580],         // T6 – long sweeper
    [-532, 450],
    [-515, 360], [-542, 280], [-514, 200],         // T7-T9 – esses
    [-518, 105], [-470, 28], [-380, 2],            // T10 – last corner
  ],
  width: 14,
  kerbWidth: 1.1,
  defaultRunoff: { type: 'grass', width: 16 },
  runoff: [
    { from: 3, to: 6, side: 'outer', type: 'gravel', width: 30 },
    { from: 8, to: 10, side: 'outer', type: 'gravel', width: 26 },
    { from: 12, to: 15, side: 'outer', type: 'gravel', width: 30 },
    { from: 18, to: 21, side: 'both', type: 'gravel', width: 18 },
    { from: 24, to: 26, side: 'outer', type: 'gravel', width: 28 },
    { from: 28, to: 30, side: 'both', type: 'grass', width: 14 },
    { from: 31, to: 33, side: 'outer', type: 'gravel', width: 22 },
  ],
  sectors: [0.3, 0.64],
  wingBoostZones: [[0.955, 0.11], [0.5, 0.6]],
  pitSide: 'left',
  objects: [
    { kind: 'grandstand', at: 0.02, side: 'right', length: 160, label: 'SHAMOLGOH' },
    { kind: 'grandstand', at: 0.1, side: 'left', length: 90 },
    { kind: 'grandstand', at: 0.36, side: 'right', length: 110 },
    { kind: 'grandstand', at: 0.5, side: 'left', length: 120 },
    { kind: 'grandstand', at: 0.66, side: 'right', length: 80 },
    { kind: 'grandstand', at: 0.86, side: 'right', length: 90 },
    { kind: 'tower', at: 0.975, side: 'left' },
    { kind: 'billboard', at: 0.06, side: 'left', label: 'VEKTOR' },
    { kind: 'billboard', at: 0.18, side: 'right', label: 'QAZOR AIR' },
    { kind: 'billboard', at: 0.3, side: 'left', label: 'NIMBUS' },
    { kind: 'billboard', at: 0.45, side: 'right', label: 'SOLARIS OIL' },
    { kind: 'billboard', at: 0.58, side: 'left', label: 'VEKTOR' },
    { kind: 'billboard', at: 0.74, side: 'right', label: 'TEZKOR' },
    { kind: 'billboard', at: 0.9, side: 'left', label: 'KOI LAB' },
  ],
  env: {
    skyTurbidity: 6,
    skyRayleigh: 1.6,
    sunElevation: 38,
    sunAzimuth: 145,
    fogColor: '#b9cde0',
    fogNear: 350,
    fogFar: 1900,
    groundColor: '#4f7d32',
    groundColor2: '#5f8f3c',
    ambient: 0.55,
    sunIntensity: 2.4,
    treeColor: '#2f5a26',
    treeDensity: 0.8,
  },
  gameplay: { expertLapTarget: 67.1, recommendedSetup: 'lowDrag', tyreWear: 'medium', brakeWear: 'medium', safetyCarProbability: 0.25, rainChance: 0.2 },
  laps: 52,
};

export const TRACK = SHAMOLGOH;
