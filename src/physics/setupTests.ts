/**
 * Setup effect checks for `npm run test:physics`: every slider alone at its min and max, the presets, and the
 * worst stacking combinations, as % of the balanced setup per performance value (must stay within 85–115 %).
 */
import type { CarSpec } from '../data/carSpec';
import {
  applySetup, applySetupRaw, DEFAULT_SETUP, normalizeSetup, perfRatios, PERF_IDS, PERF_LIMIT, PRESETS, SETUP_RANGES,
  type CarSetup, type PerfId, type PresetId,
} from './setup';

export interface SetupRow { label: string; raw: Record<PerfId, number>; clamped: Record<PerfId, number> }

const BASE_S: CarSetup = normalizeSetup({ ...DEFAULT_SETUP, autoGearing: false });

function row(spec: CarSpec, label: string, patch: Partial<CarSetup>): SetupRow {
  const s = normalizeSetup({ ...BASE_S, ...patch });
  const base = applySetupRaw(spec, BASE_S);
  // fuel is not part of the spec: the session adds it as mass (70 kg in the balanced setup)
  const fuel = (sp: CarSpec) => ({ ...sp, mass: sp.mass + (s.fuelKg - BASE_S.fuelKg) });
  return {
    label,
    raw: perfRatios(fuel(applySetupRaw(spec, s)), base),
    clamped: perfRatios(fuel(applySetup(spec, s)), base),
  };
}

/** Each slider alone at min and max. */
export function sliderTable(spec: CarSpec): SetupRow[] {
  const out: SetupRow[] = [];
  for (const k of Object.keys(SETUP_RANGES) as (keyof typeof SETUP_RANGES)[]) {
    const [a, b] = SETUP_RANGES[k];
    out.push(row(spec, `${k} ${a}`, { [k]: a }), row(spec, `${k} ${b}`, { [k]: b }));
  }
  out.push(row(spec, 'wings 0/0', { frontWing: 0, rearWing: 0 }), row(spec, 'wings 50/50', { frontWing: 50, rearWing: 50 }));
  return out;
}

/** Presets and deliberately stacked extremes (everything pushing one value the same way). */
export function stackTable(spec: CarSpec): SetupRow[] {
  const out: SetupRow[] = [];
  for (const id of Object.keys(PRESETS) as PresetId[]) out.push(row(spec, `preset ${id}`, PRESETS[id]));
  out.push(row(spec, 'stack: least grip', { frontWing: 0, rearWing: 0, rideF: 50, rideR: 50, springF: 41, springR: 41, arbF: 21, arbR: 21, tyreF: 25, tyreR: 25, camberF: -1, camberR: -1 }));
  out.push(row(spec, 'stack: max downforce', { frontWing: 50, rearWing: 50, rideF: 1, rideR: 1, springF: 1, springR: 1, tyreF: 19.5, tyreR: 19.5, camberF: -3.5, camberR: -3.5, gearing: 0, toeF: 0.5, toeR: 0.5 }));
  out.push(row(spec, 'stack: least top speed', { frontWing: 50, rearWing: 50, gearing: 0, toeF: 0.5, toeR: 0.5 }));
  out.push(row(spec, 'stack: worst braking', { brakePressure: 80, brakeBias: 70, camberF: -3.5, camberR: -3.5, tyreF: 25, tyreR: 25, frontWing: 0, rearWing: 0 }));
  out.push(row(spec, 'stack: worst wear', { camberF: -3.5, camberR: -3.5, toeF: 0.5, toeR: 0.5, tyreF: 19.5, tyreR: 19.5, frontWing: 0, rearWing: 0 }));
  out.push(row(spec, 'stack: least stable', { diffOff: 10, toeR: 0, arbF: 1, arbR: 21, springF: 1, springR: 41, rideF: 1, rideR: 50, frontWing: 50, rearWing: 0, tyreF: 19.5, tyreR: 25 }));
  out.push(row(spec, 'stack: least traction', { diffOn: 10, springR: 41, tyreR: 25, tyreF: 19.5, camberR: -3.5, rideR: 50 }));
  return out;
}

export const inBand = (r: Record<PerfId, number>) => PERF_IDS.every((k) => r[k] >= PERF_LIMIT[0] - 1e-3 && r[k] <= PERF_LIMIT[1] + 1e-3);
