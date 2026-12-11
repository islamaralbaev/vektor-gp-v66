/**
 * The car's physical specification. All base numbers live in src/physics/carParams.ts (one file to tune);
 * the Car Builder parts and the Car Setup screen produce a modified copy per car.
 */
import { CAR_PARAMS, SURFACE_PARAMS, type CarParams } from '../physics/carParams';

export type CarSpec = CarParams;

/** The default car (parts at their reference choice, default setup). */
export const BASE_CAR: CarSpec = { ...CAR_PARAMS, torqueCurve: CAR_PARAMS.torqueCurve.map((p) => [...p] as [number, number]), gearRatios: [...CAR_PARAMS.gearRatios] };

/** Surface grip / drag table. */
export type SurfaceType = keyof typeof SURFACE_PARAMS;
export const SURFACES = SURFACE_PARAMS;
