/**
 * Lap and sector timing based on an unwrapped "progress" distance, so laps
 * only count when the car really drives forward across the line. Crossing
 * times are interpolated inside the physics tick for millisecond accuracy.
 */
export const PROFILE_STEP = 10; // metres between delta-profile samples

export type SectorColor = 'none' | 'yellow' | 'green' | 'purple';

export interface LapEvent {
  kind: 'sector' | 'lap';
  sector: number;     // 0..2
  time: number;       // sector or lap time
  valid: boolean;
  /** lap events: 'out' = started in the pit lane, 'in' = the car entered the pit lane during it, else a flying lap */
  lapKind?: LapKind;
}

/** 'hot' = flying lap, 'out' = started in the pit lane (out-lap), 'in' = ended in / entered the pit lane (in-lap). */
export type LapKind = 'hot' | 'in' | 'out';
export interface CompletedLap {
  time: number; valid: boolean; sectors: number[];
  kind: LapKind;
  /** compound fitted during the lap (lap list) */
  tyre?: string;
  /** an in-lap that ended in the garage before reaching the timing line (time = to the pit box) */
  toBox?: boolean;
}

export class LapTimer {
  readonly length: number;
  readonly bounds: number[];        // sector end distances within a lap: [s1, s2, L]
  progress: number;
  lap = 0;                          // 0 = out lap
  lapStart = 0;
  sector = 0;
  sectorStart = 0;
  sectorTimes: number[] = [];
  sectorColors: SectorColor[] = ['none', 'none', 'none'];
  valid = true;
  lastLap: number | null = null;
  lastLapValid = true;
  bestLap: number | null = null;          // all-time (saved) best
  sessionBest: number | null = null;
  bestSectors: (number | null)[] = [null, null, null];   // all-time
  sessionSectors: (number | null)[] = [null, null, null];
  profile: Float32Array;
  bestProfile: Float32Array | null = null;
  lastProfile: Float32Array | null = null;
  completedLaps: CompletedLap[] = [];
  /** the current lap started in the pit lane (out-lap) / the car entered the pit lane during it (in-lap) */
  startedInPit = false;
  enteredPit = false;
  /** compound for the lap list (set by the session) */
  tyre = '';

  constructor(length: number, sectorS: [number, number], startS: number) {
    this.length = length;
    this.bounds = [sectorS[0], sectorS[1], length];
    // start position is just before the line → negative progress
    this.progress = startS > length / 2 ? startS - length : startS;
    this.profile = new Float32Array(Math.ceil(length / PROFILE_STEP) + 1);
  }

  /** Advance by a wrapped track delta. Returns events that happened this tick. */
  update(prevS: number, s: number, t0: number, dt: number): LapEvent[] {
    let ds = s - prevS;
    if (ds > this.length / 2) ds -= this.length;
    if (ds < -this.length / 2) ds += this.length;
    const p0 = this.progress, p1 = p0 + ds;
    this.progress = p1;
    const events: LapEvent[] = [];
    if (ds <= 0) return events;

    // delta profile samples
    if (this.lap > 0) {
      const base = (this.lap - 1) * this.length;
      const a = Math.ceil((p0 - base) / PROFILE_STEP), b = Math.floor((p1 - base) / PROFILE_STEP);
      for (let k = Math.max(0, a); k <= b && k < this.profile.length; k++) {
        const pk = base + k * PROFILE_STEP;
        this.profile[k] = t0 + dt * ((pk - p0) / ds) - this.lapStart;
      }
    }

    // boundary crossings (handles several per tick in theory)
    for (;;) {
      const target = this.lap === 0 ? 0 : (this.lap - 1) * this.length + this.bounds[this.sector];
      if (!(p0 < target && p1 >= target)) break;
      const tc = t0 + dt * ((target - p0) / ds);
      if (this.lap === 0) {
        this.startLap(tc);
        continue;
      }
      const st = tc - this.sectorStart;
      this.sectorTimes[this.sector] = st;
      this.colorSector(this.sector, st);
      events.push({ kind: 'sector', sector: this.sector, time: st, valid: this.valid });
      this.sectorStart = tc;
      if (this.sector < 2) { this.sector++; continue; }
      // lap complete (also when the line is crossed in the pit lane: the timing line runs across it)
      const lapTime = tc - this.lapStart;
      const lapKind = this.lapKind();
      events.push({ kind: 'lap', sector: 2, time: lapTime, valid: this.valid, lapKind });
      this.completedLaps.push({ time: lapTime, valid: this.valid, sectors: this.sectorTimes.slice(), kind: lapKind, tyre: this.tyre });
      this.lastLap = lapTime;
      this.lastLapValid = this.valid;
      this.lastProfile = this.profile.slice();
      const lastK = Math.min(this.lastProfile.length - 1, Math.floor(this.length / PROFILE_STEP) + 1);
      this.lastProfile[lastK] = lapTime;
      this.startLap(tc);
    }
    return events;
  }

  lapKind(): LapKind { return this.enteredPit ? 'in' : this.startedInPit ? 'out' : 'hot'; }

  /**
   * The car went into its garage before the timing line: the in-lap ends at the pit box (kept in the list with
   * its time so far) and timing waits for the next crossing of the line (`progress` = distance to it).
   */
  endAtBox(time: number, s: number) {
    // only an in-lap that has not reached the line yet is listed (a lap that began in the pit lane — the line was
    // crossed on the way to the box — is just the stretch to the box, not a lap)
    if (this.lap > 0 && this.enteredPit && !this.startedInPit) {
      this.completedLaps.push({ time: time - this.lapStart, valid: this.valid, sectors: this.sectorTimes.slice(), kind: 'in', tyre: this.tyre, toBox: true });
    }
    this.lap = 0;
    this.progress = (s % this.length) - this.length;
    this.sector = 0; this.sectorTimes = []; this.valid = true; this.enteredPit = false; this.startedInPit = false;
    this.sectorColors = ['none', 'none', 'none'];
  }

  /** Leaving the garage: the next crossing of the line starts a lap (an out-lap if it is in the pit lane). */
  resetToLine(s: number) {
    if (this.lap > 0) return;
    this.progress = (s % this.length) - this.length;
  }

  private startLap(tc: number) {
    this.lap++;
    this.lapStart = tc;
    this.sectorStart = tc;
    this.sector = 0;
    this.valid = true;
    this.sectorTimes = [];
    this.profile.fill(0);
    this.profile[0] = 0;
    this.sectorColors = ['none', 'none', 'none'];
    this.enteredPit = false;
    this.startedInPit = this.inPitNow;
  }
  /** set every tick by the session: the car is in the pit lane (for out-lap / in-lap flags) */
  inPitNow = false;

  private colorSector(i: number, t: number) {
    if (!this.valid) { this.sectorColors[i] = 'yellow'; return; }
    const allBest = this.bestSectors[i], sesBest = this.sessionSectors[i];
    let c: SectorColor = 'yellow';
    if (allBest === null || t < allBest) { c = 'purple'; this.bestSectors[i] = t; }
    else if (sesBest === null || t < sesBest) c = 'green';
    if (sesBest === null || t < sesBest) this.sessionSectors[i] = t;
    this.sectorColors[i] = c;
  }

  invalidate() { if (this.lap > 0) this.valid = false; }

  current(time: number) { return this.lap > 0 ? time - this.lapStart : 0; }

  /** Live delta to the best lap at the current position (null when unknown). */
  delta(time: number): number | null {
    if (!this.bestProfile || this.lap === 0) return null;
    const dist = this.progress - (this.lap - 1) * this.length;
    const f = dist / PROFILE_STEP;
    const k = Math.floor(f);
    if (k < 1 || k + 1 >= this.bestProfile.length) return null;
    const ref = this.bestProfile[k] + (this.bestProfile[k + 1] - this.bestProfile[k]) * (f - k);
    if (ref <= 0) return null;
    return this.current(time) - ref;
  }
}

export function formatTime(t: number | null | undefined, signed = false): string {
  if (t === null || t === undefined || !isFinite(t)) return '-:--.---';
  const neg = t < 0;
  const a = Math.abs(t);
  const m = Math.floor(a / 60);
  const s = a - m * 60;
  const body = m > 0 ? `${m}:${s.toFixed(3).padStart(6, '0')}` : s.toFixed(3);
  if (signed) return (neg ? '−' : '+') + body;
  return (neg ? '−' : '') + body;
}
