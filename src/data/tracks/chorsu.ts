import type { TrackData, TrackEnvironment } from '../../tracks/types';

/**
 * "Chorsu Grand Circuit" – a stylised street circuit in Tashkent's old town
 * around the Chorsu Bazaar. Not an exact map: a game-friendly interpretation.
 * Anticlockwise, ~4.68 km, 17 corners, 18 m elevation change.
 *
 * Coordinates: x = east, z = south (metres), third value = elevation.
 * Control-point indices are referenced by the zone lists below.
 */

const MORNING: TrackEnvironment = {
  skyTurbidity: 9, skyRayleigh: 2.2, sunElevation: 13, sunAzimuth: 105, sunColor: '#ffd29a',
  fogColor: '#e9d3b4', fogNear: 180, fogFar: 1500,
  groundColor: '#aaa49a', groundColor2: '#9a9489', groundTexture: 'paving',
  ambient: 0.85, skyLight: '#ffe6c4', sunIntensity: 2.8,
  treeColor: '#4f7a34', treeDensity: 0.35, treeStyle: 'broadleaf', mountainColor: '#c9b9a8',
};
const MIDDAY: TrackEnvironment = {
  ...MORNING,
  skyTurbidity: 3, skyRayleigh: 0.9, sunElevation: 68, sunAzimuth: 170, sunColor: '#fffaf0',
  fogColor: '#cfe0ee', fogNear: 400, fogFar: 2200, ambient: 0.7, skyLight: '#eaf4ff', sunIntensity: 3.3, mountainColor: '#a9bccb',
};
const EVENING: TrackEnvironment = {
  ...MORNING,
  skyTurbidity: 12, skyRayleigh: 3.5, sunElevation: 3, sunAzimuth: 255, sunColor: '#ff9a5a',
  fogColor: '#4a4058', fogNear: 160, fogFar: 1500, ambient: 1.0, skyLight: '#9aa6e8', sunIntensity: 1.5,
  lightsOn: true, mountainColor: '#3a3648',
};

export const CHORSU: TrackData = {
  id: 'chorsu',
  roadUpgrade: { extraWidth: 0, pitExitExtension: 50, kerbs: true },
  name: 'Chorsu Grand Circuit',
  nameEn: 'Chorsu Grand Circuit',
  country: 'Oʻzbekiston',
  theme: 'chorsu',
  description: {
    uz: "Toshkentning qadimiy qalbida, Chorsu gumbazlari ostidagi ko'cha treki. Ko'kaldosh tepaligiga ko'tarilish, tor mahalla ko'chalari va bozor rastalari ostidan o'tish — bu yerda bir xato ham devorga olib boradi.",
    en: "A street circuit in the ancient heart of Tashkent, beneath the domes of Chorsu. A climb to the Ko'kaldosh hill, narrow mahalla lanes and a run under the bazaar's trading rows — here a single mistake puts you in the wall.",
  },
  points: [
    [-350, 0, 0], [-100, 0, 0], [150, 0, 0], [380, 0, 0],            // 0-3   main straight (Wing Boost 1)
    [445, 1, 0], [482, 6, 0], [510, 12, 0], [540, 6, 0],            // 4-7   T1 "Chorraha" (right)
    [560, -16, 0.2], [570, -52, 0.6],                                  // 8-9   T2 (left)
    [576, -112, 2.5], [586, -190, 6], [606, -270, 10],                // 10-12 T3 "Ko'kaldosh Climb"
    [638, -340, 14], [688, -395, 17], [735, -430, 18],                // 13-15 … blind crest
    [765, -470, 18], [770, -525, 18], [745, -575, 18],                // 16-18 T4-T5 "Juma Esses"
    [700, -605, 18], [650, -625, 18], [590, -640, 17.5],              // 19-21 T6
    [450, -650, 14], [250, -655, 10], [60, -652, 7],                  // 22-24 "Circus Straight" (downhill)
    [-85, -651, 6], [-118, -648, 5.6], [-140, -635, 5.3],               // 25-27 T7 "Hazrati Imom Hairpin"
    [-148, -614, 5.1], [-138, -595, 5], [-115, -582, 5],                 // 28-30 T8
    [100, -470, 4.6], [270, -330, 4], [430, -200, 3.5],               // 31-33 back straight (Wing Boost 2)
    [470, -168, 3.3], [486, -138, 3.2], [468, -115, 3],               // 34-36 T9 "Mahalla Labyrinth"
    [420, -108, 2.8], [365, -106, 2.6], [345, -92, 2.4],              // 37-39 T10
    [335, -76, 2.2], [310, -70, 2], [255, -71, 1.8],                  // 40-42 T11
    [228, -80, 1.7], [216, -104, 1.6], [204, -128, 1.5],              // 43-45 T12-T13
    [180, -140, 1.4], [100, -143, 1.2], [40, -146, 1.1],              // 46-48 T14
    [-10, -162, 1], [-110, -170, 0.8], [-230, -172, 0.5],             // 49-51 T15 "Market Rows Tunnel"
    [-300, -198, 0.3], [-382, -196, 0.1],                             // 52-53
    [-450, -170, 0], [-505, -140, 0], [-530, -90, 0],                 // 54-56 T16-T17 "Dome Curve"
    [-522, -40, 0], [-490, -8, 0], [-430, 0, 0],                      // 57-59
  ],
  width: 13,
  surfaceGrip: 0.93, // dusty street asphalt, lower grip than a permanent circuit
  widthZones: [
    { from: 58, to: 3.5, width: 14 },     // wide avenue
    { from: 24.5, to: 30.5, width: 12 },  // hairpin
    { from: 34.5, to: 49.5, width: 11 },  // mahalla – narrowest
    { from: 49.5, to: 53.8, width: 12 },  // tunnel
  ],
  kerbWidth: 0.9,
  defaultRunoff: { type: 'paved', width: 3.2 },
  runoff: [
    { from: 3.5, to: 9, side: 'outer', type: 'paved', width: 14 },  // T1 escape road
    { from: 25, to: 30, side: 'outer', type: 'paved', width: 9 },
    { from: 34.6, to: 49.5, side: 'both', type: 'paved', width: 0.7 }, // walls right at the edge
    { from: 49.5, to: 53.8, side: 'both', type: 'paved', width: 1.4 },
    { from: 54, to: 58.5, side: 'outer', type: 'paved', width: 6 },
    { from: 58.5, to: 3.4, side: 'both', type: 'paved', width: 4 },
  ],
  wallStyle: 'concrete',
  wallZones: [
    { from: 34.6, to: 49.6, side: 'both', style: 'paxsa' },
    { from: 49.6, to: 53.8, side: 'both', style: 'arcade' },
  ],
  zones: [
    { kind: 'tunnel', from: 50.2, to: 53.4 },
    { kind: 'echo', from: 34.8, to: 53.6 },
    { kind: 'pigeons', from: 24.5, to: 30.5 },
    { kind: 'trellis', from: 40.5, to: 47.5 },
    { kind: 'ariq', from: 35.5, to: 48.5 },
    { kind: 'stringLights', from: 36.5, to: 53.6 },
  ],
  corners: [
    { label: 'T1', name: 'Chorraha', at: 6 }, { label: 'T2', at: 8.4 },
    { label: 'T3', name: "Ko'kaldosh Climb", at: 12.5 },
    { label: 'T4', name: 'Juma Esses', at: 16.6 }, { label: 'T5', at: 18 }, { label: 'T6', at: 20.2 },
    { label: 'T7', name: 'Hazrati Imom', at: 26.6 }, { label: 'T8', at: 29 },
    { label: 'T9', name: 'Mahalla', at: 35.2 }, { label: 'T10', at: 39.2 }, { label: 'T11', at: 41 },
    { label: 'T12', at: 43.4 }, { label: 'T13', at: 45.3 }, { label: 'T14', at: 48.6 },
    { label: 'T15', name: 'Market Rows', at: 52 },
    { label: 'T16', name: 'Dome Curve', at: 55 }, { label: 'T17', at: 57.4 },
  ],
  sectors: [0.33, 0.66],
  sectorsAt: [21.3, 34.2],
  wingBoostZones: [[0.97, 0.1], [0.55, 0.65]],
  wingBoostAt: [[58.6, 3.3], [30.8, 33.4]],
  pitSide: 'right',
  closedBarriers: true,
  objects: [
    { kind: 'grandstand', at: 0.06, side: 'right', length: 150, label: 'CHORSU' },
    { kind: 'grandstand', at: 0.1, side: 'right', length: 70 },
    { kind: 'grandstand', at: 0.135, side: 'left', length: 60 },
    { kind: 'grandstand', at: 0.575, side: 'left', length: 80, label: 'TOSHKENT' },
    { kind: 'billboard', at: 0.03, side: 'left', label: 'OQ OLTIN' },
    { kind: 'billboard', at: 0.12, side: 'right', label: 'SAMO CHOY' },
    { kind: 'billboard', at: 0.24, side: 'left', label: 'BARAKA MOTORS' },
    { kind: 'billboard', at: 0.4, side: 'left', label: 'TOSHKENT NON' },
    { kind: 'billboard', at: 0.47, side: 'right', label: 'ZIYO TELECOM' },
    { kind: 'billboard', at: 0.62, side: 'right', label: 'PAXTA OIL' },
    { kind: 'billboard', at: 0.95, side: 'right', label: 'SHIRIN NAVAT' },
  ],
  landmarks: [
    { kind: 'mainDome', x: -445, z: -85, radius: 43, squash: 0.78 },
    { kind: 'smallDome', x: -362, z: -92, radius: 11 }, { kind: 'smallDome', x: -330, z: -132, radius: 9 },
    { kind: 'smallDome', x: -322, z: -48, radius: 9 }, { kind: 'smallDome', x: -285, z: -95, radius: 10 },
    { kind: 'smallDome', x: -248, z: -132, radius: 8 }, { kind: 'smallDome', x: -246, z: -52, radius: 8 },
    { kind: 'smallDome', x: -395, z: -140, radius: 8 },
    { kind: 'madrasah', x: 840, z: -505, rot: -Math.PI / 2 },
    { kind: 'silverMosque', x: -150, z: -716, rot: 0.37 },   // outside the Hazrati Imom hairpin
    { kind: 'circus', x: 250, z: -745, radius: 34 },
    { kind: 'imamComplex', x: -250, z: -618, rot: Math.PI / 2 },
    { kind: 'pigeonPlaza', x: -192, z: -612, count: 140 },
    { kind: 'metro', x: -230, z: 62, rot: Math.PI },
  ],
  dressing: [
    { kind: 'chinorRow', from: 21.6, to: 24.6, spacing: 22, offset: 11 },
    { kind: 'chinorRow', from: 30.5, to: 33.4, spacing: 30, offset: 10 },
    { kind: 'bazaarRow', from: 49.6, to: 53.8, spacing: 7 },       // stalls inside the trading rows
    { kind: 'bazaarRow', from: 54.2, to: 58.4, spacing: 9 },       // stalls around the dome
    { kind: 'bazaarRow', from: 36.5, to: 39.5, spacing: 12 },
    { kind: 'crowdRow', from: 58.6, to: 3.2, spacing: 2.2 },
    { kind: 'crowdRow', from: 4, to: 9, spacing: 2.4 },
    { kind: 'crowdRow', from: 25, to: 30, spacing: 2.6 },
    { kind: 'crowdRow', from: 54.5, to: 58.4, spacing: 2.6 },
    { kind: 'crowdRow', from: 14.5, to: 16, spacing: 2.8 },
    { kind: 'parkedCars', from: 10, to: 13.5, spacing: 9 },
    { kind: 'parkedCars', from: 31, to: 33.4, spacing: 11 },
    { kind: 'parkedCars', from: 46.2, to: 48.6, spacing: 8 },
    { kind: 'cityBlocks', from: 9.3, to: 14.5 },
    { kind: 'cityBlocks', from: 22, to: 24.5 },
    { kind: 'cityBlocks', from: 30.8, to: 34.3 },
    { kind: 'mahallaHouses', from: 34.8, to: 49.5 },
    { kind: 'cityBlocks', from: 1, to: 3.5 },
  ],
  env: MORNING,
  timesOfDay: [
    { id: 'morning', label: { uz: 'Tonggi bozor', en: 'Morning Bazaar' }, env: MORNING },
    { id: 'midday', label: { uz: 'Peshin', en: 'Midday' }, env: MIDDAY },
    { id: 'evening', label: { uz: 'Kechki chiroqlar', en: 'Evening Lights' }, env: EVENING },
  ],
  gameplay: {
    expertLapTarget: 81.4,
    recommendedSetup: 'highDownforce',
    tyreWear: 'low-medium',
    brakeWear: 'high',
    safetyCarProbability: 0.7,
    rainChance: 0.15,
  },
  laps: 59,
};

export const TRACK = CHORSU;
