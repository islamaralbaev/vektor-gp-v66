/**
 * Lap-based checks with the Expert AI driving the real physics (no traffic): the energy store over several laps,
 * the refill from an empty battery and the tyre warm-up from the pit exit. Used by `npm run test:physics`.
 */
import type { BuiltTrack } from '../tracks/buildTrack';
import type { CarSpec } from '../data/carSpec';
import { createCarState, stepCar, DEFAULT_MODS, type CarInput } from './carPhysics';
import { AIDriver } from '../ai/driver';
import { freshTyres, slideCondition, tyreBaseGrip, tyreGripW, updateTyres, TYRES, type Compound } from '../data/tyres';

const DT = 1 / 60;
const ASSISTS = { steering: true, braking: true, traction: true, autoGear: true };

export interface EnergyLap {
  lap: number;
  time: number;
  minPct: number; maxPct: number; endPct: number;
  harvestMJ: number; deployMJ: number;
  brakeMJ: number; partMJ: number; liftMJ: number;
  tyreTemp: number;          // °C at the end of the lap
  inWindowAt: number;        // s into the run when the tyres first reached their window (NaN = not yet)
}

/**
 * `laps` flying laps from a standing start at the pit exit (start/finish line), fresh tyres from the blankets,
 * battery at `battery` (0..1), energy mode `opts.mode` (0 LOW · 1 MID · 2 QUALY). `holdBattery` keeps the charge at
 * 100 % (measures what the mode would use, unconstrained).
 */
export interface EnergyOpts { compound?: Compound; mode?: 0 | 1 | 2; overtake?: boolean; holdBattery?: boolean }
export function energyLaps(track: BuiltTrack, spec: CarSpec, laps = 3, battery = 1, opts: EnergyOpts = {}): EnergyLap[] & { fullAtLaps?: number } {
  const compound = opts.compound ?? 'medium';
  const L = track.length;
  const car = createCarState(track, 5, track.racing.offset[1]);
  car.battery = battery;
  car.energyMode = opts.mode ?? 1;
  const ai = new AIDriver({ id: 0, car, spec, track, difficulty: 'expert', personality: { brake: 0, consistency: 1, aggression: 0 }, aggression: 0, calib: 1 });
  ai.fixedEnergyMode = true;
  const input: CarInput = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
  const mods = { ...DEFAULT_MODS };
  const tyres = freshTyres(compound);
  const [lo] = TYRES[compound].optTemp;
  const out: EnergyLap[] & { fullAtLaps?: number } = [];
  let dist = 0, lapStart = 0, frame = 0, inWindowAt = NaN;
  let cur = { min: car.battery, max: car.battery, harvest: 0, deploy: 0, brake: 0, part: 0, lift: 0 };
  for (let step = 0; step < 60 * 200 * laps && out.length < laps; step++) {
    if (frame++ % 2 === 0) ai.plan({ others: [], time: car.time, started: true, far: false }, DT * 2);
    ai.control(DT, input);
    input.hybrid = !!opts.overtake;
    if (opts.holdBattery) car.battery = 1;
    const prevS = car.s;
    stepCar(car, input, DT, track, spec, ASSISTS, mods);
    updateTyres(tyres, DT, car, 0);
    mods.grip = tyreBaseGrip(tyres, 0);
    mods.gripW = tyreGripW(tyres, mods.gripW ?? [1, 1, 1, 1]);
    mods.slideCond = slideCondition(tyres, 0);
    if (Number.isNaN(inWindowAt) && tyres.temp >= lo) inWindowAt = car.time;
    let ds = car.s - prevS;
    if (ds < -L / 2) ds += L;
    if (ds > L / 2) ds -= L;
    dist += ds;
    const e = (kw: number) => kw * 1000 * DT / 1e6;
    cur.harvest += e(car.harvestKw); cur.deploy += e(car.deployKw);
    if (car.brake > 0.05) cur.brake += e(car.harvestKw); else if (car.throttle < 0.05) cur.lift += e(car.harvestKw); else cur.part += e(car.harvestKw);
    cur.min = Math.min(cur.min, car.battery); cur.max = Math.max(cur.max, car.battery);
    if (out.fullAtLaps === undefined && car.battery >= 0.99) out.fullAtLaps = dist / L;
    if (dist >= L * (out.length + 1)) {
      out.push({
        lap: out.length + 1, time: car.time - lapStart,
        minPct: cur.min * 100, maxPct: cur.max * 100, endPct: car.battery * 100,
        harvestMJ: cur.harvest, deployMJ: cur.deploy, brakeMJ: cur.brake, partMJ: cur.part, liftMJ: cur.lift,
        tyreTemp: tyres.temp, inWindowAt,
      });
      lapStart = car.time;
      cur = { min: car.battery, max: car.battery, harvest: 0, deploy: 0, brake: 0, part: 0, lift: 0 };
    }
  }
  return out;
}

export interface TyreLap { lap: number; time: number; wearW: number[]; tempW: number[]; slideMJ: number[]; spins: number }

/**
 * Tyre wear over `laps` laps with the Expert AI: `calib` > 1 makes it overdrive (later braking, faster corners →
 * slides, lock-ups and wheelspin = "aggressive"), wetness 0..1 for the rain tyres, `wearMul` the race-length factor.
 */
export function tyreLaps(track: BuiltTrack, spec: CarSpec, laps: number, compound: Compound,
  opts: { calib?: number; brake?: number; wet?: number; wearMul?: number; digital?: boolean; assists?: typeof ASSISTS | { steering: boolean; braking: boolean; traction: number; autoGear: boolean } } = {}): TyreLap[] {
  const L = track.length, wet = opts.wet ?? 0;
  const car = createCarState(track, 5, track.racing.offset[1]);
  car.energyMode = 1;
  const ai = new AIDriver({ id: 0, car, spec, track, difficulty: 'expert', personality: { brake: opts.brake ?? 0, consistency: 1, aggression: 0 }, aggression: 0, calib: opts.calib ?? 1 });
  ai.fixedEnergyMode = true;
  const input: CarInput = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
  const mods = { ...DEFAULT_MODS, wet };
  const tyres = freshTyres(compound);
  const out: TyreLap[] = [];
  let dist = 0, lapStart = 0, frame = 0, spins = 0, wasSpun = false, kbThrottle = 0;
  const slide = [0, 0, 0, 0];
  for (let step = 0; step < 60 * 200 * laps && out.length < laps; step++) {
    if (frame++ % 2 === 0) ai.plan({ others: [], time: car.time, started: true, far: false }, DT * 2);
    ai.control(DT, input);
    // "keyboard" driver: on/off pedals (full throttle out of corners → wheelspin, stabbed brakes)
    if (opts.digital) {
      const want = input.throttle > 0.3 ? 1 : 0;
      kbThrottle = want > kbThrottle ? Math.min(want, kbThrottle + 4 * DT) : want;   // key held: 0 → 100 % in 0.25 s
      input.throttle = kbThrottle; input.brake = input.brake > 0.08 ? 1 : 0;
    }
    const prevS = car.s;
    stepCar(car, input, DT, track, spec, opts.assists ?? ASSISTS, mods);
    updateTyres(tyres, DT, car, wet, opts.wearMul ?? 1);
    mods.grip = tyreBaseGrip(tyres, wet);
    mods.gripW = tyreGripW(tyres, mods.gripW ?? [1, 1, 1, 1]);
    mods.slideCond = slideCondition(tyres, wet);
    for (let w = 0; w < 4; w++) slide[w] += car.wheelWork[w] * DT / 1e6;
    const spun = Math.abs(Math.atan2(car.v, Math.max(1, Math.abs(car.u)))) > 0.5;
    if (spun && !wasSpun) spins++;
    wasSpun = spun;
    let ds = car.s - prevS;
    if (ds < -L / 2) ds += L;
    if (ds > L / 2) ds -= L;
    dist += ds;
    if (dist >= L * (out.length + 1)) {
      out.push({ lap: out.length + 1, time: car.time - lapStart, wearW: [...tyres.wearW], tempW: [...tyres.tempW], slideMJ: [...slide], spins });
      lapStart = car.time;
      slide.fill(0);
    }
  }
  return out;
}
