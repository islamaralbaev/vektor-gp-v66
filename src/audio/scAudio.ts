/**
 * v61 — the Safety car's engine: THE REAL RECORDING (Zandvoort 2021 onboard, V8; used with the rights holder's
 * permission), cut by scripts/build-sc-audio.py into seamless loops (on-throttle low / mid / high revs, overrun,
 * idle) and an upshift. Here they are cross-faded and re-pitched by the SC's engine speed and throttle; heard from the
 * camera: quieter and duller with distance, panned, Doppler-shifted; from inside the car (its in-car camera) closer
 * and muffled by the cabin.
 */
import type { Settings } from '../game/store';

interface LoopInfo { file: string; kind: 'on' | 'off' | 'idle'; rpm: number }
interface Manifest { loops: LoopInfo[]; shift: { file: string } | null }

interface Voice { info: LoopInfo; src: AudioBufferSourceNode; gain: GainNode }

export interface ScSoundInput {
  rpm: number; throttle: number;
  /** metres from the camera, −1 … 1 left / right, closing speed m/s (> 0 coming nearer) */
  dist: number; pan: number; closing: number;
  /** the camera is inside the SC */
  onboard: boolean;
  /** the SC is on duty / moving (parked: silent) */
  running: boolean;
  gear: number;
}

export class ScEngineSound {
  private voices: Voice[] = [];
  private out: GainNode;
  private filter: BiquadFilterNode;
  private panner: StereoPannerNode;
  private shiftBuf: AudioBuffer | null = null;
  private lastGear = 0;
  private ready = false;
  private stopped = false;

  constructor(private c: AudioContext, base = (import.meta.env?.BASE_URL ?? './')) {
    this.out = c.createGain(); this.out.gain.value = 0;
    this.filter = c.createBiquadFilter(); this.filter.type = 'lowpass'; this.filter.frequency.value = 9000;
    this.panner = c.createStereoPanner();
    this.filter.connect(this.panner).connect(this.out).connect(c.destination);
    void this.load(base.replace(/\/?$/, '/') + 'audio/sc/');
  }

  private async load(dir: string) {
    try {
      const m = (await (await fetch(dir + 'sc_engine.json')).json()) as Manifest;
      const get = async (f: string) => this.c.decodeAudioData(await (await fetch(dir + f)).arrayBuffer());
      const bufs = await Promise.all(m.loops.map((l) => get(l.file)));
      if (m.shift) this.shiftBuf = await get(m.shift.file);
      if (this.stopped) return;
      m.loops.forEach((info, k) => {
        const src = this.c.createBufferSource();
        src.buffer = bufs[k]; src.loop = true;
        const gain = this.c.createGain(); gain.gain.value = 0;
        src.connect(gain).connect(this.filter);
        src.start(this.c.currentTime + 0.01, Math.random() * bufs[k].duration);
        this.voices.push({ info, src, gain });
      });
      this.ready = true;
    } catch (e) {
      console.warn('[sc audio] not loaded', e);
    }
  }

  /** the loops' levels for these revs / this throttle (the two nearest recordings in revs share it) */
  static mix(loops: LoopInfo[], rpm: number, throttle: number): number[] {
    const w = loops.map(() => 0);
    const on = loops.map((l, i) => ({ l, i })).filter((o) => o.l.kind === 'on').sort((a, b) => a.l.rpm - b.l.rpm);
    const off = loops.map((l, i) => ({ l, i })).filter((o) => o.l.kind !== 'on').sort((a, b) => a.l.rpm - b.l.rpm);
    const share = (set: typeof on, k: number) => {
      if (!set.length) return;
      if (rpm <= set[0].l.rpm) { w[set[0].i] += k; return; }
      if (rpm >= set[set.length - 1].l.rpm) { w[set[set.length - 1].i] += k; return; }
      for (let j = 0; j < set.length - 1; j++) {
        const a = set[j], b = set[j + 1];
        if (rpm >= a.l.rpm && rpm <= b.l.rpm) {
          const f = Math.log(rpm / a.l.rpm) / Math.log(b.l.rpm / a.l.rpm || 1.0001);
          // equal-power cross-fade
          w[a.i] += k * Math.cos(f * Math.PI / 2); w[b.i] += k * Math.sin(f * Math.PI / 2);
          return;
        }
      }
    };
    const thr = Math.max(0, Math.min(1, throttle));
    share(on, Math.sin(thr * Math.PI / 2));
    share(off, Math.cos(thr * Math.PI / 2));
    return w;
  }

  update(p: ScSoundInput, vol: Settings['volume'], active: boolean) {
    if (!this.ready || this.stopped) return;
    const t = this.c.currentTime;
    const loops = this.voices.map((v) => v.info);
    const w = ScEngineSound.mix(loops, Math.max(900, p.rpm), p.throttle);
    const dop = 343 / Math.max(200, 343 - Math.max(-80, Math.min(80, p.closing)));
    this.voices.forEach((v, k) => {
      v.gain.gain.setTargetAtTime(w[k], t, 0.06);
      const rate = Math.max(0.45, Math.min(1.8, Math.max(900, p.rpm) / v.info.rpm)) * (p.onboard ? 1 : dop);
      v.src.playbackRate.setTargetAtTime(rate, t, 0.04);
    });
    // distance (and the cabin from inside): level and brightness
    const near = p.onboard ? 1 : 1 / (1 + (p.dist / 16) ** 2);
    const level = !active || !p.running ? 0 : (p.onboard ? 0.55 : Math.min(0.9, 1.3 * near)) * vol.master * vol.engine;
    this.out.gain.setTargetAtTime(level, t, 0.1);
    this.filter.frequency.setTargetAtTime(p.onboard ? 1700 : 2200 + 9000 / (1 + p.dist / 25), t, 0.1);
    this.panner.pan.setTargetAtTime(p.onboard ? 0 : Math.max(-0.85, Math.min(0.85, p.pan)), t, 0.05);
    // upshift: the recorded shift, once per gear change up
    if (p.gear > this.lastGear && this.lastGear > 0 && this.shiftBuf && level > 0.01) {
      const s = this.c.createBufferSource(); s.buffer = this.shiftBuf;
      const g = this.c.createGain(); g.gain.value = 0.6;
      s.connect(g).connect(this.filter);
      s.onended = () => { s.disconnect(); g.disconnect(); };
      s.start();
    }
    this.lastGear = p.gear;
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    const t = this.c.currentTime;
    this.out.gain.setTargetAtTime(0, t, 0.05);
    setTimeout(() => {
      for (const v of this.voices) { try { v.src.stop(); } catch { /* stopped */ } v.src.disconnect(); v.gain.disconnect(); }
      this.filter.disconnect(); this.panner.disconnect(); this.out.disconnect();
    }, 300);
  }
}
