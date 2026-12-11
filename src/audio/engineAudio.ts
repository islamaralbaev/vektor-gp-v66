/**
 * Procedural car audio with the Web Audio API (no sample files yet):
 * engine tone following RPM, tyre squeal, wind, gear-shift clicks and impacts.
 * Phase 8 swaps in recorded samples through Howler.js on top of this mixer.
 */
import type { Settings } from '../game/store';

let ctx: AudioContext | null = null;

export function getAudioContext() {
  if (!ctx || ctx.state === 'closed') {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if ((ctx.state === 'suspended' || String(ctx.state) === 'interrupted') && !held) void ctx.resume().catch(() => {});
  return ctx;
}

/** v62: the app in the background (or the screen off) — every sound stops at once, the context is held suspended
 *  until the app is back in front */
let held = false;
export function holdAudio(hold: boolean) {
  held = hold;
  if (!ctx) return;
  if (hold) void ctx.suspend().catch(() => {});
  else void ctx.resume().catch(() => {});
}

function noiseBuffer(c: AudioContext, secs = 2) {
  const b = c.createBuffer(1, c.sampleRate * secs, c.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

/** another car's engine: the same saw + square tone as the player's, through a low-pass (v54: v53's new voices removed) */
interface Voice { osc: OscillatorNode; osc2: OscillatorNode; filter: BiquadFilterNode; gain: GainNode; pan: StereoPannerNode; nz?: BiquadFilterNode; nzG?: GainNode; nzSrc?: AudioBufferSourceNode }
function makeVoice(c: BaseAudioContext, out: AudioNode, style: EngineStyle = 'classic', noise?: AudioBuffer): Voice {
  const v2026 = style !== 'classic';
  const osc = c.createOscillator(); osc.type = 'sawtooth';
  if (style === 'v2026v2') osc.setPeriodicWave(v2026Wave(c)); else if (style === 'v2026') osc.setPeriodicWave(v2026V1Wave(c));
  const osc2 = c.createOscillator(); osc2.type = 'square';
  const g2 = c.createGain(); g2.gain.value = 0.35;
  const filter = c.createBiquadFilter(); filter.type = 'lowpass'; filter.Q.value = 2;
  const gain = c.createGain(); gain.gain.value = 0;
  const pan = c.createStereoPanner();
  if (style === 'v2026v2') { const vg = c.createGain(); vg.gain.value = 0.4; osc.connect(vg).connect(filter); } else osc.connect(filter);
  if (v2026) g2.gain.value = 0;
  osc2.connect(g2).connect(filter); filter.connect(gain).connect(pan).connect(out);
  osc.start(); osc2.start();
  // v59: the 2026 v2 car also has its combustion / exhaust noise (the player's engine has it; the other cars were
  // a bare tone): band-passed noise following the revs and the throttle
  if (style === 'v2026v2' && noise) {
    const src = c.createBufferSource(); src.buffer = noise; src.loop = true;
    const nz = c.createBiquadFilter(); nz.type = 'bandpass'; nz.Q.value = 0.9; nz.frequency.value = 1500;
    const nzG = c.createGain(); nzG.gain.value = 0;
    src.connect(nz).connect(nzG).connect(gain);
    src.start(0, Math.random());
    return { osc, osc2, filter, gain, pan, nz, nzG, nzSrc: src };
  }
  return { osc, osc2, filter, gain, pan };
}

/**
 * "2026 V6" v56.1 — fitted to the Honda 2026 power-unit reference (steady ~11 160 rpm) the user sent: the spectrum of
 * the synth (harmonics of the engine cycle 1–72 + the broadband combustion / exhaust noise up to ~14 kHz) matches the
 * recording within ~1–2 dB per harmonic and per ⅓-octave band. Only measured levels — no recorded audio is used.
 * V2026_DB: harmonic n of the cycle frequency (rpm / 120), dB vs the firing harmonic (6th).
 * V2026_NOISE_DB: noise filter magnitude (dB) at n × 93.03 Hz (fixed in Hz: exhaust / body resonances do not move with rpm).
 */
const V2026_DB = [-41.8,-41.5,-12.6,-21.8,-24.9,0.0,-34.5,-21.0,-15.4,-18.1,-25.9,-5.8,-23.1,-19.5,-19.6,-22.7,-22.1,-12.7,-27.7,-26.5,-18.3,-20.4,-15.0,-10.9,-24.4,-25.3,-20.5,-21.9,-22.7,-21.7,-28.0,-40.0,-23.0,-29.1,-32.6,-13.6,-27.0,-23.5,-19.2,-24.8,-40.0,-21.6,-26.7,-25.9,-25.9,-22.9,-29.0,-27.8,-23.7,-32.3,-18.2,-34.2,-29.5,-25.5,-39.5,-40.0,-18.3,-30.4,-26.6,-40.0,-22.2,-25.5,-25.3,-40.0,-24.2,-30.4,-28.4,-29.6,-23.5,-26.2,-28.6,-25.5];
const V2026_NOISE_DB = [-30.5,-20.5,-3.5,-16.4,-4.4,-11.9,-1.0,-10.1,-3.0,-6.5,-7.0,-6.5,-9.3,-8.4,-9.1,-7.4,-5.4,-5.9,-4.6,-9.0,-7.3,-3.0,-1.8,-4.4,-1.8,-8.1,-3.2,-5.6,-3.5,-6.2,-6.7,-4.6,-6.7,-2.1,-2.9,-3.2,-3.3,-5.8,-4.9,-4.4,-4.2,-6.7,-5.9,-4.9,-4.9,-5.3,-4.4,-6.6,-5.2,-3.2,-2.9,-3.8,-5.1,-4.2,-3.5,-0.8,-3.9,-0.7,-2.5,-0.3,-4.5,-2.5,-3.6,-2.3,-5.3,-3.5,-6.9,-4.6,-4.4,-3.3,-4.9,-6.2,-6.2,-5.6,-6.1,-5.2,-6.2,-6.5,-6.8,-7.7,-6.0,-7.1,-6.5,-8.3,-6.8,-7.8,-6.1,-6.7,-7.0,-8.1,-10.7,-10.1,-10.0,-10.0,-11.8,-9.5,-9.9,-10.3,-12.0,-11.2,-11.9,-12.6,-10.2,-10.9,-11.1,-12.7,-11.0,-13.0,-11.6,-12.0,-10.3,-11.8,-12.8,-12.0,-13.3,-11.6,-10.5,-10.8,-11.9,-12.1,-12.5,-12.7,-13.1,-13.0,-14.1,-13.1,-13.2,-13.2,-13.1,-13.4,-12.4,-13.5,-10.6,-11.9,-11.2,-14.5,-10.5,-9.8,-11.2,-14.2];
const V2026_FC = 93.03;

/**
 * "2026 V6" (v1, v56): one normalised wave of 48 harmonics (levels averaged over the three recordings), two copies
 * 0.4 % apart, gentle tanh clipping, throttle low-pass. Kept as an option next to the fitted v2.
 */
const V2026_V1_DB = [-41.3, -38.0, -15.4, -26.3, -32.3, 0.0, -28.2, -25.9, -13.3, -24.0, -28.3, -19.4, -31.8, -27.9, -27.3, -27.5, -26.7, -18.4, -30.8, -33.4, -25.7, -31.6, -27.4, -26.5, -34.0, -33.7, -30.3, -35.3, -34.0, -28.6, -36.4, -33.2, -29.0, -36.1, -34.5, -29.8, -37.8, -35.4, -30.1, -38.2, -39.3, -34.8, -38.6, -37.4, -34.9, -36.4, -40.2, -38.6];
function v2026V1Wave(c: BaseAudioContext) {
  const N = V2026_V1_DB.length + 1, re = new Float32Array(N), im = new Float32Array(N);
  for (let n = 1; n < N; n++) { const a = Math.pow(10, V2026_V1_DB[n - 1] / 20); const ph = (n * 2.39996) % (Math.PI * 2); re[n] = a * Math.cos(ph); im[n] = a * Math.sin(ph); }
  return c.createPeriodicWave(re, im);
}

/** engine sound styles: Klassik / 2026 V6 (v1) / 2026 V6 v2 (fitted to the recording, default) */
export type EngineStyle = 'classic' | 'v2026' | 'v2026v2';

/** harmonics `pick(n)` of the fitted table as one wave (absolute amplitudes, firing harmonic = 1) */
function v2026Wave(c: BaseAudioContext, pick: (n: number) => boolean = () => true) {
  const N = V2026_DB.length + 1, re = new Float32Array(N), im = new Float32Array(N);
  // sin(2π n f t + n·2.39996)
  for (let n = 1; n < N; n++) { if (!pick(n)) continue; const a = Math.pow(10, V2026_DB[n - 1] / 20); const ph = n * 2.39996; re[n] = a * Math.sin(ph); im[n] = a * Math.cos(ph); }
  return c.createPeriodicWave(re, im, { disableNormalization: true });
}

/** the noise-shaping impulse response (2048 taps, linear phase) — same design as the fit */
function v2026NoiseIR(c: BaseAudioContext) {
  const L = 2048, sr = c.sampleRate, K = L / 2 + 1;
  const mag = new Float64Array(K);
  const lf = V2026_NOISE_DB.map((_, k) => Math.log(V2026_FC * (k + 1)));
  for (let k = 0; k < K; k++) {
    const f = (k * sr) / L, x = Math.log(Math.max(f, 20));
    let g: number;
    if (x <= lf[0]) g = V2026_NOISE_DB[0] + 6;
    else if (x >= lf[lf.length - 1]) g = V2026_NOISE_DB[lf.length - 1];
    else { let j = 1; while (lf[j] < x) j++; const u = (x - lf[j - 1]) / (lf[j] - lf[j - 1]); g = V2026_NOISE_DB[j - 1] + u * (V2026_NOISE_DB[j] - V2026_NOISE_DB[j - 1]); }
    if (f > 15500) g -= ((f - 15500) / 300) * 6;
    mag[k] = Math.pow(10, g / 20);
  }
  const h = new Float32Array(L);
  for (let n = 0; n < L; n++) {
    let v = mag[0] + mag[K - 1] * (n % 2 ? -1 : 1);
    for (let k = 1; k < K - 1; k++) v += 2 * mag[k] * Math.cos((2 * Math.PI * k * n) / L);
    h[(n + L / 2) % L] = v / L;
  }
  for (let n = 0; n < L; n++) h[n] *= 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / (L - 1));
  const b = c.createBuffer(1, L, sr); b.getChannelData(0).set(h);
  return b;
}

let active: CarAudio | null = null;
/** Wing-flutter burst for the pigeon flock. */
export function playPigeons() { active?.flutter(); }

export class CarAudio {
  private sources: AudioScheduledSourceNode[] = [];
  private tails: AudioNode[] = [];
  private bursts = new Set<AudioBufferSourceNode>();
  private stopped = false;
  private hitAt = -1;
  private c: AudioContext;
  private master: GainNode;
  private engineGain: GainNode;
  private fxGain: GainNode;
  private oscA: OscillatorNode;
  private oscB: OscillatorNode;
  private oscSub: OscillatorNode;
  private engFilter: BiquadFilterNode;
  private squealGain: GainNode;
  private squealFilter: BiquadFilterNode;
  private windGain: GainNode;
  private rumbleGain: GainNode;
  private noise: AudioBuffer;
  private lastShift = -1;
  private lastHit = -1;
  private crowdGain: GainNode;
  private lastLit = 0;
  private voices: Voice[] = [];
  /** v59: the far field (all the cars beyond the nearest voices) */
  private bed: Voice | null = null;
  private crowdLfo: GainNode;
  private echoSend: GainNode;
  private dry: GainNode;

  private v2026: boolean;
  private style: EngineStyle;
  private v26Hi: { o: OscillatorNode; d: number }[] = [];

  constructor(c: AudioContext, style: EngineStyle = 'v2026v2') {
    this.c = c;
    this.style = style;
    this.v2026 = style !== 'classic';
    this.noise = noiseBuffer(c);
    this.master = c.createGain(); this.master.gain.value = 0;
    this.master.connect(c.destination);
    this.dry = c.createGain(); this.dry.connect(this.master);
    // echo for tunnel / narrow mahalla streets: short feedback delay + generated reverb tail
    this.echoSend = c.createGain(); this.echoSend.gain.value = 0;
    const conv = c.createConvolver();
    const len = Math.floor(c.sampleRate * 1.3);
    const ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3) * (i % 1100 < 30 ? 1.6 : 0.6); }
    conv.buffer = ir;
    this.tails.push(conv);
    const delay = c.createDelay(0.5); delay.delayTime.value = 0.09;
    this.tails.push(delay);
    const fb = c.createGain(); fb.gain.value = 0.32;
    this.tails.push(fb);
    this.echoSend.connect(conv).connect(this.master);
    this.echoSend.connect(delay); delay.connect(fb).connect(delay); delay.connect(this.master);
    this.engineGain = c.createGain(); this.engineGain.connect(this.dry); this.engineGain.connect(this.echoSend);
    this.fxGain = c.createGain(); this.fxGain.connect(this.dry); this.fxGain.connect(this.echoSend);

    this.engFilter = c.createBiquadFilter();
    this.engFilter.type = 'lowpass'; this.engFilter.Q.value = 3;
    const shaper = c.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const x = (i / 128) - 1; curve[i] = Math.tanh(x * 2.5); }
    shaper.curve = curve;
    const engMix = c.createGain(); engMix.gain.value = 0.22;
    this.oscA = c.createOscillator(); this.oscA.type = 'sawtooth';
    this.oscB = c.createOscillator(); this.oscB.type = 'square';
    this.oscSub = c.createOscillator(); this.oscSub.type = 'triangle';
    const gB = c.createGain(); gB.gain.value = 0.35;
    const gSub = c.createGain(); gSub.gain.value = 0.6;
    let v26Out: GainNode | null = null;
    if (style === 'v2026') {
      // v1 (v56): one wave over the engine-cycle frequency, two copies a fraction apart, gentle clipping
      const w = v2026V1Wave(c);
      this.oscA.setPeriodicWave(w); this.oscB.setPeriodicWave(w);
      gB.gain.value = 0.7; gSub.gain.value = 0;
      engMix.gain.value = 0.3;
      for (let i = 0; i < 256; i++) { const x = (i / 128) - 1; curve[i] = Math.tanh(x * 1.4); }
      shaper.curve = curve;
      this.engFilter.Q.value = 0.8;
    }
    if (style === 'v2026v2') {
      // "2026 V6" (fitted): the harmonic wave + shaped broadband noise, no clipping, no low-pass, no detuned copy
      // harmonics 1–24 on one steady oscillator; 25–72 in four interleaved groups, each on its own oscillator that
      // wanders a few hundredths of a percent — in a real engine the high harmonics are not phase-locked (cycle-to-
      // cycle variation), so their sum is a smooth roar, not a periodic buzz
      this.oscA.setPeriodicWave(v2026Wave(c, (n) => n <= 24));
      for (let g = 0; g < 4; g++) {
        const o = c.createOscillator(); o.setPeriodicWave(v2026Wave(c, (n) => n > 24 && n % 4 === g));
        o.connect(engMix); o.start(); this.sources.push(o); this.v26Hi.push({ o, d: 0 });
      }
      gB.gain.value = 0; gSub.gain.value = 0;
      v26Out = c.createGain(); v26Out.gain.value = 0.16;
      engMix.gain.value = 1;
      const conv = c.createConvolver(); conv.normalize = false; conv.buffer = v2026NoiseIR(c);
      const nsrc = c.createBufferSource(); nsrc.buffer = this.noise; nsrc.loop = true;
      const ng = c.createGain(); ng.gain.value = Math.sqrt(3);          // uniform noise → unit variance
      nsrc.connect(ng).connect(conv).connect(engMix); nsrc.start();
      this.sources.push(nsrc);
      this.tails.push(conv);
    }
    this.oscA.connect(engMix); this.oscB.connect(gB).connect(engMix); this.oscSub.connect(gSub).connect(engMix);
    if (v26Out) engMix.connect(v26Out).connect(this.engineGain);
    else engMix.connect(shaper).connect(this.engFilter).connect(this.engineGain);
    [this.oscA, this.oscB, this.oscSub].forEach((o) => o.start());

    const loop = (gain: GainNode, filter: BiquadFilterNode) => {
      const src = c.createBufferSource(); src.buffer = this.noise; src.loop = true;
      this.sources.push(src);
      src.connect(filter).connect(gain).connect(this.fxGain); src.start();
    };
    this.squealGain = c.createGain(); this.squealGain.gain.value = 0;
    this.squealFilter = c.createBiquadFilter(); this.squealFilter.type = 'bandpass'; this.squealFilter.frequency.value = 1100; this.squealFilter.Q.value = 12;
    loop(this.squealGain, this.squealFilter);
    this.windGain = c.createGain(); this.windGain.gain.value = 0;
    const wf = c.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 700;
    loop(this.windGain, wf);
    this.rumbleGain = c.createGain(); this.rumbleGain.gain.value = 0;
    const rf = c.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 140;
    loop(this.rumbleGain, rf);
    // crowd ambience / market chatter: band-passed noise with a slow, irregular swell
    this.crowdGain = c.createGain(); this.crowdGain.gain.value = 0;
    const cf = c.createBiquadFilter(); cf.type = 'bandpass'; cf.frequency.value = 900; cf.Q.value = 0.7;
    this.crowdLfo = c.createGain(); this.crowdLfo.gain.value = 0.6;
    const lfo = c.createOscillator(); lfo.frequency.value = 0.23;
    const lfoAmt = c.createGain(); lfoAmt.gain.value = 0.35;
    lfo.connect(lfoAmt).connect(this.crowdLfo.gain); lfo.start();
    const src = c.createBufferSource(); src.buffer = this.noise; src.loop = true;
    src.connect(cf).connect(this.crowdLfo).connect(this.crowdGain).connect(this.master); src.start();
    this.sources.push(src, lfo, this.oscA, this.oscB, this.oscSub);
    active = this;
  }

  /** Ambience levels: crowd 0..1, echo 0..1. */
  setAmbience(crowd: number, echo: number, vol: Settings['volume']) {
    const t = this.c.currentTime;
    this.crowdGain.gain.setTargetAtTime(crowd * 0.22 * vol.effects, t, 0.6);
    this.echoSend.gain.setTargetAtTime(echo * 0.45, t, 0.25);
  }

  flutter() {
    if (this.stopped || this.bursts.size >= 16) return;
    const c = this.c, t = c.currentTime;
    const src = c.createBufferSource(); src.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2600; f.Q.value = 1.2;
    const g = c.createGain(); g.gain.value = 0;
    for (let k = 0; k < 28; k++) { const tk = t + k * 0.055; g.gain.setValueAtTime(0.0, tk); g.gain.linearRampToValueAtTime(0.35 * (1 - k / 30), tk + 0.02); g.gain.linearRampToValueAtTime(0.0, tk + 0.05); }
    src.connect(f).connect(g).connect(this.fxGain);
    this.bursts.add(src);
    src.onended = () => { src.disconnect(); f.disconnect(); g.disconnect(); this.bursts.delete(src); };
    src.start(t, Math.random()); src.stop(t + 1.8);
  }

  update(p: { rpm: number; throttle: number; speed: number; slip: number; surfaceRumble: number; shiftEvent: number; hitEvent: number; hit: number; limiter: boolean; maxRpm?: number; brake?: number; hybrid?: number }, vol: Settings['volume'], active: boolean, own = true) {
    const t = this.c.currentTime;
    const ramp = 0.05;
    this.master.gain.setTargetAtTime(active ? vol.master : 0, t, 0.1);
    // v61: own = false (watching the race / out of it): our own car is completely silent — engine, tyres, wind,
    // kerbs — while the other cars, the crowd and the radio go on
    this.engineGain.gain.setTargetAtTime(own ? vol.engine * (0.35 + 0.65 * p.throttle) : 0, t, own ? ramp : 0.08);
    this.fxGain.gain.setTargetAtTime(vol.effects, t, ramp);
    // V6 turbo-hybrid: 3 firing pulses per revolution
    const wobble = p.limiter ? Math.sin(t * 90) * 120 : 0;
    const f = ((p.rpm + wobble) / 60) * 3;
    if (this.v2026) {
      const fc = f / 6;                                   // engine cycle: firing (6 per cycle) is the 6th harmonic
      this.oscA.frequency.setTargetAtTime(fc, t, 0.01);
      if (this.style === 'v2026') {
        this.oscB.frequency.setTargetAtTime(fc * 1.004, t, 0.02);
        this.engFilter.frequency.setTargetAtTime(1400 + p.throttle * 4200 + p.rpm * 0.15, t, 0.04);
      }
      for (const h of this.v26Hi) {
        h.d = Math.max(-0.0025, Math.min(0.0025, h.d * 0.97 + (Math.random() - 0.5) * 0.0012));
        h.o.frequency.setTargetAtTime(fc * (1 + h.d), t, 0.03);
      }
    } else {
      this.oscA.frequency.setTargetAtTime(f, t, 0.02);
      this.oscB.frequency.setTargetAtTime(f * 0.5, t, 0.02);
      this.oscSub.frequency.setTargetAtTime(f * 0.25, t, 0.02);
      this.engFilter.frequency.setTargetAtTime(500 + p.throttle * 2600 + p.rpm * 0.12, t, 0.04);
    }
    const ok = own ? 1 : 0;
    this.squealGain.gain.setTargetAtTime(ok * Math.min(0.5, Math.max(0, p.slip - 0.07) * 4) * Math.min(1, p.speed / 15), t, 0.05);
    this.squealFilter.frequency.setTargetAtTime(900 + p.slip * 900, t, 0.1);
    this.windGain.gain.setTargetAtTime(ok * Math.min(0.35, (p.speed / 90) ** 2 * 0.35), t, 0.2);
    this.rumbleGain.gain.setTargetAtTime(ok * p.surfaceRumble * Math.min(1, p.speed / 20) * 0.9, t, 0.05);
    if (this.lastShift >= 0 && p.shiftEvent !== this.lastShift && own) this.blip(1800, 0.05, 0.25);
    if (this.lastHit >= 0 && p.hitEvent !== this.lastHit && t - this.hitAt >= 0.1 && own) {
      this.hitAt = t;
      // impact: a low thud growing with the hit, plus a carbon crunch / scrape (band-passed noise) on harder hits
      this.blip(90, 0.25 + Math.min(0.5, p.hit / 30), Math.min(1, p.hit / 12));
      if (p.hit > 4) this.blip(1800, 0.2 + Math.min(0.4, p.hit / 40), Math.min(0.9, (p.hit - 3) / 12), 'bandpass');
    }
    this.lastShift = p.shiftEvent; this.lastHit = p.hitEvent;
  }

  /** Start lights: a beep for each red light, a higher one at lights out. */
  lights(lit: number, out: boolean, vol: Settings['volume']) {
    if (out) { if (this.lastLit > 0) this.tone(1320, 0.35, 0.18 * vol.effects); this.lastLit = 0; return; }
    if (lit > this.lastLit && lit > 0) this.tone(660, 0.16, 0.14 * vol.effects);
    this.lastLit = lit;
  }

  /** v58 race control: a short "radio" call — two soft tones with a click of static before them */
  private lastRadio = 0;
  radio(seq: number, vol: Settings['volume']) {
    if (seq === this.lastRadio) return;
    this.lastRadio = seq;
    const c = this.c, t = c.currentTime;
    if (this.stopped) return;
    const n = c.createBufferSource(); n.buffer = this.noise;
    const nf = c.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 1800; nf.Q.value = 0.8;
    const ng = c.createGain(); ng.gain.setValueAtTime(0.05 * vol.effects, t); ng.gain.linearRampToValueAtTime(0, t + 0.12);
    n.connect(nf).connect(ng).connect(this.master); n.start(t); n.stop(t + 0.14);
    n.onended = () => { n.disconnect(); nf.disconnect(); ng.disconnect(); };
    setTimeout(() => { this.tone(880, 0.11, 0.08 * vol.effects); setTimeout(() => this.tone(1175, 0.15, 0.08 * vol.effects), 130); }, 130);
  }

  private tone(freq: number, dur: number, vol: number) {
    if (this.stopped) return;
    const c = this.c, t = c.currentTime;
    const o = c.createOscillator(); o.type = 'square'; o.frequency.value = freq;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2400;
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.setValueAtTime(vol, t + dur - 0.03); g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(f).connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.02);
    o.onended = () => { o.disconnect(); f.disconnect(); g.disconnect(); };
  }

  /**
   * Other cars heard from the camera: up to `n` voices follow the nearest cars — their engine (same V6 tone, duller),
   * louder when close, panned left / right and Doppler-shifted (higher coming, lower going).
   */
  others(list: { id: number; rpm: number; throttle: number; dist: number; pan: number; closing: number }[], n: number, vol: Settings['volume']) {
    const c = this.c, t = c.currentTime;
    while (this.voices.length < n) this.voices.push(makeVoice(c, this.dry, this.style, this.noise));
    const sorted = list.filter((o) => o.dist < 600).sort((a, b) => a.dist - b.dist);
    const near = sorted.filter((o) => o.dist < 160).slice(0, n);
    // v59: every car beyond the nearest few is one shared background (the field heard from afar): its level is the
    // sum of theirs, its pitch their average revs — a phone does not run 20 engine voices
    {
      let lvl = 0, f = 0, w = 0;
      for (let k = near.length; k < sorted.length; k++) { const o = sorted[k]; const g = (0.4 + 0.6 * o.throttle) / (1 + (o.dist / 30) ** 2); lvl += g; f += o.rpm * g; w += g; }
      if (!this.bed && n > 0) this.bed = makeVoice(c, this.dry, this.style, this.noise);
      if (this.bed) {
        const f0 = w > 0 ? (f / w / 60) * 3 : 100;
        this.bed.osc.frequency.setTargetAtTime(this.v2026 ? f0 / 6 : f0, t, 0.2);
        this.bed.osc2.frequency.setTargetAtTime(f0 * 0.5, t, 0.2);
        this.bed.filter.frequency.setTargetAtTime(700, t, 0.2);
        this.bed.gain.gain.setTargetAtTime(Math.min(0.12, lvl * 0.35) * vol.engine, t, 0.25);
        this.bed.pan.pan.value = 0;
        if (this.bed.nz && this.bed.nzG) { this.bed.nz.frequency.setTargetAtTime(900, t, 0.2); this.bed.nzG.gain.setTargetAtTime(0.25, t, 0.2); }
      }
    }
    this.voices.forEach((v, k) => {
      const o = near[k];
      if (!o) { v.gain.gain.setTargetAtTime(0, t, 0.15); return; }
      const dop = 343 / Math.max(200, 343 - o.closing);          // closing > 0: coming nearer
      const f0 = (o.rpm / 60) * 3 * dop;           // same tone as the player's engine (3 pulses per revolution)
      v.osc.frequency.setTargetAtTime(this.v2026 ? f0 / 6 : f0, t, 0.03);
      v.osc2.frequency.setTargetAtTime(f0 * 0.5, t, 0.03);
      v.filter.frequency.setTargetAtTime(500 + o.throttle * 1800 + 2000 / (1 + o.dist / 15), t, 0.05);
      const g = (0.5 + 0.5 * o.throttle) / (1 + (o.dist / 14) ** 2);
      v.gain.gain.setTargetAtTime(Math.min(0.5, g) * vol.engine * 0.9, t, 0.05);
      v.pan.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, o.pan)), t, 0.05);
      if (v.nz && v.nzG) { v.nz.frequency.setTargetAtTime(Math.min(6000, 600 + f0 * 2.2), t, 0.05); v.nzG.gain.setTargetAtTime(0.18 + 0.5 * o.throttle, t, 0.05); }
    });
  }

  private blip(freq: number, dur: number, vol: number, type: BiquadFilterType = 'lowpass') {
    if (this.stopped || this.bursts.size >= 16) return;
    const c = this.c, t = c.currentTime;
    const src = c.createBufferSource(); src.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; if (type === 'bandpass') f.Q.value = 0.8;
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.fxGain);
    this.bursts.add(src);
    src.onended = () => { src.disconnect(); f.disconnect(); g.disconnect(); this.bursts.delete(src); };
    src.start(t, Math.random()); src.stop(t + dur + 0.05);
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    const t = this.c.currentTime;
    this.master.gain.setTargetAtTime(0, t, 0.05);
    const nodes = [...this.sources, ...this.bursts];
    if (active === this) active = null;
    const all = this.bed ? [...this.voices, this.bed] : this.voices;
    for (const v of all) { nodes.push(v.osc as unknown as AudioBufferSourceNode, v.osc2 as unknown as AudioBufferSourceNode); if (v.nzSrc) nodes.push(v.nzSrc); }
    setTimeout(() => { nodes.forEach((o) => { try { o.stop(); } catch { /* already stopped */ } }); for (const n of nodes) n.disconnect();
      for (const n of this.tails) n.disconnect();
      for (const v of all) { v.filter.disconnect(); v.gain.disconnect(); v.pan.disconnect(); v.nz?.disconnect(); v.nzG?.disconnect(); }
      this.echoSend.disconnect(); this.dry.disconnect(); this.master.disconnect();
      this.sources.length = 0; this.tails.length = 0; this.bursts.clear(); }, 300);
  }
}

/** Short UI click for menus. */
export function uiClick(vol: number) {
  const c = ctx;
  if (!c || vol <= 0) return;
  const t = c.currentTime;
  const o = c.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(880, t); o.frequency.exponentialRampToValueAtTime(440, t + 0.06);
  const g = c.createGain(); g.gain.setValueAtTime(0.08 * vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
  o.connect(g).connect(c.destination); o.start(t); o.stop(t + 0.1);
}
