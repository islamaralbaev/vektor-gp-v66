/**
 * v61 (TEST, to be removed later) — the player's lap as a telemetry JSON (free practice → telemetry → "TEST: shu
 * aylana JSON ini yuklab olish"): a sample every 2 m along the lap and the braking points, so a hot lap can be
 * compared with the AI's / the shown braking markers.
 */
import type { CarState } from '../physics/carPhysics';
import type { BuiltTrack } from '../tracks/buildTrack';

export const TELEMETRY_FORMAT = 'vektorgp-lap-telemetry';
const STEP_M = 2;

export interface TelemetrySample {
  s: number; x: number; z: number; speed: number; throttle: number; brake: number; steer: number; gear: number; rpm: number;
  ers: { deployKw: number; harvestKw: number; battery: number; mode: number; overtake: boolean };
  aero: { open: boolean; t: number };
  tyre: { compound: string; wear: number; temp: number };
}
export interface BrakePoint { s: number; corner: string | null; entryKmh: number; minKmh: number; minAtS: number; lengthM: number }
export interface TelemetryLap {
  format: string; v: 1; trackId: string; trackName: string; lapNumber: number; time: number; valid: boolean; sectors: number[];
  setup: unknown; car: string; recordedAt: string; stepM: number; samples: TelemetrySample[]; brakePoints: BrakePoint[];
}

export class LapTelemetry {
  private samples: TelemetrySample[] = [];
  private nextS = 0;
  private lastS = -1;
  laps: TelemetryLap[] = [];

  constructor(private track: BuiltTrack) {}

  reset() { this.samples = []; this.nextS = 0; this.lastS = -1; }

  sample(c: CarState, steer: number, tyres: { compound: string; wear: number; temp: number }) {
    // (a new lap starts at the line: s wraps from L to 0)
    if (this.lastS >= 0 && c.s < this.lastS - this.track.length / 2) { this.nextS = 0; }
    this.lastS = c.s;
    if (c.s < this.nextS) return;
    this.nextS = Math.floor(c.s / STEP_M) * STEP_M + STEP_M;
    const r = (v: number, k = 100) => Math.round(v * k) / k;
    this.samples.push({
      s: r(c.s, 10), x: r(c.x), z: r(c.z), speed: r(Math.hypot(c.u, c.v) * 3.6, 10), throttle: r(c.throttle), brake: r(c.brake), steer: r(steer, 1000),
      gear: c.gear, rpm: Math.round(c.rpm),
      ers: { deployKw: Math.round(c.deployKw), harvestKw: Math.round(c.harvestKw), battery: r(c.battery, 1000), mode: c.energyMode, overtake: !!c.hybridActive },
      aero: { open: !!c.wingOpen, t: r(c.aeroT) },
      tyre: { compound: tyres.compound, wear: r(tyres.wear, 1000), temp: Math.round(tyres.temp) },
    });
  }

  /** the lap just completed: keep it (the last 10) and start the next */
  finish(meta: { lapNumber: number; time: number; valid: boolean; sectors: number[]; setup: unknown; car: string }) {
    const samples = this.samples.filter((x) => x.s >= 0);
    this.reset();
    if (samples.length < 20) return null;
    const lap: TelemetryLap = {
      format: TELEMETRY_FORMAT, v: 1, trackId: this.track.data.id, trackName: this.track.data.name, ...meta,
      recordedAt: new Date().toISOString(), stepM: STEP_M, samples, brakePoints: brakePoints(samples, this.track),
    };
    this.laps.push(lap);
    if (this.laps.length > 10) this.laps.shift();
    return lap;
  }
}

/** where the brake went on (> 10 %), the speed there, the lowest speed before the throttle came back, the corner */
export function brakePoints(samples: TelemetrySample[], t: BuiltTrack): BrakePoint[] {
  const out: BrakePoint[] = [];
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i];
    if (!(a.brake <= 0.1 && b.brake > 0.1)) continue;
    let j = i, minV = b.speed, minS = b.s;
    while (j < samples.length && (samples[j].brake > 0.05 || samples[j].throttle < 0.3)) {
      if (samples[j].speed < minV) { minV = samples[j].speed; minS = samples[j].s; }
      j++;
      if (samples[j]?.s - b.s > 600) break;
    }
    // the nearest corner after the braking point (within 400 m)
    let corner: string | null = null, best = 400;
    for (const c of t.corners) { const d = ((c.s - b.s) % t.length + t.length) % t.length; if (d < best) { best = d; corner = c.name ? `${c.label} ${c.name}` : c.label; } }
    out.push({ s: b.s, corner, entryKmh: a.speed, minKmh: minV, minAtS: minS, lengthM: Math.round(((minS - b.s) % t.length + t.length) % t.length) });
    i = j;
  }
  return out;
}

/** save the lap: Android app → Downloads/VektorGP + the share sheet (native bridge); a browser → a download */
export function downloadLap(lap: TelemetryLap): string {
  const name = `vektorgp_${lap.trackId}_lap${lap.lapNumber}_${lap.time.toFixed(3).replace('.', '-')}.json`;
  const text = JSON.stringify(lap);
  const nat = (globalThis as unknown as { VGPNative?: { saveAndShare?: (n: string, t: string, m: string) => string } }).VGPNative;
  if (nat?.saveAndShare) return nat.saveAndShare(name, text, 'application/json') || '';
  const blob = new Blob([text], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  return name;
}
