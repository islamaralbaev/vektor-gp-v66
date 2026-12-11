import * as THREE from 'three';
import type { TimeOfDay, TrackData, TrackEnvironment } from './types';

/** Environment for the chosen time of day (falls back to the track default). */
export function getEnv(data: TrackData, timeOfDay: string): TrackEnvironment {
  return data.timesOfDay?.find((t) => t.id === timeOfDay)?.env ?? data.timesOfDay?.[0]?.env ?? data.env;
}

const dim = (c: string, k: number) => '#' + new THREE.Color(c).multiplyScalar(k).getHexString();

/**
 * Night race version of a circuit's environment (v51): dark sky with moon and stars, cool moonlight, enough ambient
 * light to read the road, and `lightsOn` — street lamps along both sides with pools of light on the asphalt, the
 * grandstand projectors and lit advertising switch on only with this.
 */
export function nightEnvFrom(base: TrackEnvironment): TrackEnvironment {
  return {
    ...base,
    skyTurbidity: 1,
    skyRayleigh: 0.2,
    sunElevation: 50,
    sunAzimuth: (base.sunAzimuth + 70) % 360,
    sunColor: '#bcd0ff',
    fogColor: '#0b1222',
    fogNear: Math.min(base.fogNear, 500),
    fogFar: Math.min(base.fogFar, 3400),
    groundColor: dim(base.groundColor, 0.72),
    groundColor2: dim(base.groundColor2, 0.72),
    // (v55: darker — the lamps now really light the road and the cars; between them it stays dim)
    ambient: 0.6,
    skyLight: '#6f86bd',
    sunIntensity: 0.5,
    treeColor: dim(base.treeColor, 0.7),
    mountainColor: base.mountainColor ? dim(base.mountainColor, 0.45) : '#1a2236',
    lightsOn: true,
    night: true,
    mist: 0,
  };
}

const NIGHT_LABEL = { uz: 'Tungi poyga', en: 'Night race' };

/** Every built-in circuit gets a night race option (unless it already has one). */
export function withNightRace(data: TrackData): TrackData {
  if (data.env.night || data.timesOfDay?.some((t) => t.env.night)) return data;
  const day: TimeOfDay[] = data.timesOfDay ?? [{ id: 'day', label: { uz: 'Kunduzgi poyga', en: 'Day race' }, env: data.env }];
  const base = day.find((t) => !t.env.lightsOn)?.env ?? data.env;
  return { ...data, timesOfDay: [...day, { id: 'night', label: NIGHT_LABEL, env: nightEnvFrom(base) }] };
}
