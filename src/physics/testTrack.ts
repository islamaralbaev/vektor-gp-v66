import type { TrackData } from '../tracks/types';

/**
 * "Sinov poligoni" (proving ground): a 6 km straight with wide 300 m-radius ends. Not listed in the menus; used by
 * the physics tests (npm run test:physics and the in-game "Fizika sinovi" in Settings → Debug) and for test drives.
 */
const pts: [number, number][] = [];
for (let x = 0; x <= 6000; x += 500) pts.push([x, 0]);
for (let a = 30; a < 180; a += 30) pts.push([6000 + 300 * Math.sin((a * Math.PI) / 180), 300 - 300 * Math.cos((a * Math.PI) / 180)]);
for (let x = 6000; x >= 0; x -= 500) pts.push([x, 600]);
for (let a = 30; a < 180; a += 30) pts.push([-300 * Math.sin((a * Math.PI) / 180), 300 + 300 * Math.cos((a * Math.PI) / 180)]);

export const TEST_TRACK_ID = 'proving';
export const TEST_TRACK: TrackData = {
  id: TEST_TRACK_ID,
  name: 'Sinov poligoni',
  nameEn: 'Proving Ground',
  country: 'Vektor',
  theme: 'circuit',
  description: { uz: "Fizika sinovlari uchun 6 km to'g'ri yo'l.", en: 'A 6 km straight for physics tests.' },
  points: pts,
  width: 20,
  kerbWidth: 1.2,
  defaultRunoff: { type: 'paved', width: 30 },
  wingBoost: [{ start: 150, end: 5850 }],
  autoTrackside: false,
  env: {
    skyTurbidity: 6, skyRayleigh: 1.6, sunElevation: 40, sunAzimuth: 145,
    fogColor: '#b9cde0', fogNear: 600, fogFar: 4000, groundColor: '#4f7d32', groundColor2: '#5f8f3c',
    ambient: 0.55, sunIntensity: 2.4, treeColor: '#2f5a26', treeDensity: 0,
  },
  laps: 3,
};
