/**
 * The one car: "Bolid 2026 v2", the modular car — separate parts (public/models/cars/v2/parts, built by
 * scripts/build-car-v2.mjs, npm run model:car-v2) assembled from src/cars/v2/assembly.ts.
 * The old one-piece "v1" is gone; saved builds that name it load as v2 (see normalizeBuild).
 */
const EXT = import.meta.env.VITE_MODEL_FORMAT === 'json' ? '.gltf.json' : '.glb';
export type CarModelId = 'v2';
export const CAR_MODELS: CarModelId[] = ['v2'];
export const CAR_V2_URLS = [`models/cars/v2/parts/car_v2${EXT}`, `models/cars/v2/parts/car_v2_lod1${EXT}`, `models/cars/v2/parts/car_v2_lod2${EXT}`] as const;
export const carUrl = (_model: CarModelId | undefined, lod: CarLod) => CAR_V2_URLS[lod];
export const DRACO_PATH = 'draco/';
export type CarLod = 0 | 1 | 2;

/** Model units → metres. The GLB is built at tyre radius 0.3635; the game car is ~5.6 m long. */
export const CAR_SCALE = 0.93;

/** Node names the loader looks for (falls back to a bounding-box search when missing). */
export const NODE = {
  body: 'body', halo: 'halo', helmet: 'driver_helmet', driverBody: 'driver_body', steering: 'steering_wheel',
  mirrorL: 'mirror_L', mirrorR: 'mirror_R', frontWing: 'front_wing', rearWing: 'rear_wing',
  anchors: { FL: 'wheel_FL', FR: 'wheel_FR', RL: 'wheel_RL', RR: 'wheel_RR' },
} as const;
/** Anything baked into a GLB that belongs to a wheel is stripped at load (rims are kept for the assemblies). */
export const WHEEL_NODE = /^(wheel_|rim|tread|sidewall|tyre|tire)/i;

/** Render layer for the player's own driver (hidden from the cockpit camera only). */
export const PLAYER_DRIVER_LAYER = 1;

/** LOD for the player car per graphics setting, and the switch distances for other cars (m). */
// (v65: Low uses Medium's model — the picture stays sharp; Low saves on shadows, materials and effects, not on shapes)
export const lodForQuality = (q: 'low' | 'medium' | 'high'): CarLod => (q === 'high' ? 0 : 1);
export const LOD_DIST: [number, number] = [22, 60];
