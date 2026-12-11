/** Physics cost with 20 cars (AI driving, no render): ms per 60 Hz tick. `npm run bench:physics` */
import { BASE_CAR } from '../../src/data/carSpec';
import { buildTrack } from '../../src/tracks/buildTrack';
import { TRACK as NEONBAY } from '../../src/data/tracks/neonbay';
import { createCarState, stepCar, DEFAULT_MODS, type CarInput } from '../../src/physics/carPhysics';
import { AIDriver } from '../../src/ai/driver';
import * as T from '../../src/data/tyres';

const track = buildTrack(NEONBAY);
const N = 20, DT = 1 / 60;
const cars = Array.from({ length: N }, (_, k) => {
  const car = createCarState(track, 10 + k * 60, track.racing.offset[1]);
  const ai = new AIDriver({ id: k, car, spec: BASE_CAR, track, difficulty: 'expert', personality: { brake: 0, consistency: 1, aggression: 0 }, aggression: 0, calib: 1 });
  const input: CarInput = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
  return { car, ai, input, mods: { ...DEFAULT_MODS }, tyres: T.freshTyres('medium') };
});
const ticks = 60 * 60;
const run = (measure: boolean) => {
  let phys = 0;
  for (let i = 0; i < ticks; i++) {
    for (const c of cars) {
      if (i % 2 === 0) c.ai.plan({ others: [], time: c.car.time, started: true, far: false }, DT * 2);
      c.ai.control(DT, c.input);
      const t0 = performance.now();
      stepCar(c.car, c.input, DT, track, BASE_CAR, { steering: true, braking: true, traction: true, autoGear: true }, c.mods);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if ((T as any).tyreGripW) (T.updateTyres as any)(c.tyres, DT, c.car, 0, 1); else (T.updateTyres as any)(c.tyres, DT, Math.abs(c.car.u), Math.max(c.car.slipF, c.car.slipR), 0, c.car.brake, 0, 1);
      phys += performance.now() - t0;
    }
  }
  return phys / ticks;
};
run(false);
const ms = Math.min(run(true), run(true));
console.log(`20 cars: physics + tyres ${ms.toFixed(3)} ms per tick (${(ms / 16.67 * 100).toFixed(1)} % of a 60 FPS frame)`);
