import type { TrackEnvironment } from '../../tracks/types';

/** Day: the model's own look under the sun. */
export const MARINA_DAY: TrackEnvironment = {
  skyTurbidity: 6,
  skyRayleigh: 1.6,
  sunElevation: 52,
  sunAzimuth: 135,
  sunColor: '#fff4e0',
  fogColor: '#c6d3dd',
  fogNear: 700,
  fogFar: 4200,
  groundColor: '#55605a',
  groundColor2: '#4b5650',
  groundTexture: 'paving',
  ambient: 0.9,
  skyLight: '#cfe0ff',
  sunIntensity: 2.6,
  treeColor: '#2e5a35',
  treeDensity: 0,
  treeStyle: 'broadleaf',
};

/**
 * Night: only the sky changes — dark sky with moon and stars; the sun becomes cool moonlight and the ambient
 * light stays high enough that road, walls and cars read clearly. No lamps, no emissive, no material changes.
 */
export const MARINA_NIGHT: TrackEnvironment = {
  skyTurbidity: 1,
  skyRayleigh: 0.2,
  sunElevation: 48,
  sunAzimuth: 210,
  sunColor: '#bcd0ff',
  fogColor: '#0c1426',
  fogNear: 600,
  fogFar: 3600,
  groundColor: '#2a3038',
  groundColor2: '#232830',
  groundTexture: 'paving',
  ambient: 0.85,  // (v55: a little darker — lamps now light the road)
  skyLight: '#8ea8e0',
  sunIntensity: 0.8,
  treeColor: '#1d3a26',
  treeDensity: 0,
  treeStyle: 'broadleaf',
  mountainColor: '#1a2236',
  night: true,
};
