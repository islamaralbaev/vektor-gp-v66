/**
 * "Fizika darajasi" — how forgiving the car is when braking / lifting into a corner. One table, read by driveCar.
 *
 * Where the rear's lateral grip went under braking (measured with scripts/physics/trail-brake.ts):
 *  1. friction circle: ABS holds each rear tyre at ~97 % of its braking grip in a straight line, which leaves
 *     √(1 − 0.97²) ≈ 24 % for cornering; when the driver turns in still on the brakes, ABS only backs off once the
 *     tyre already makes lateral force — but it cannot, so the rear stays "used up" (a trap, not a slow release);
 *  2. engine braking on the rear axle came on top of the service brake and was not seen by ABS, with a step after
 *     every downshift (rpm jumps → more engine-braking torque) → rear lock on downshifts;
 *  3. pitch: weight leaves the rear axle (load-sensitive tyres lose a little less than in proportion).
 *
 * Simulyator keeps the v48 behaviour exactly (every value here neutral). O'rta realistik and Arcade:
 *  - rearBrakeKeep: the rear tyres keep at least this share of their lateral grip while braking / engine braking
 *    (ABS distributes the rear braking within that budget; with ABS off and a locked wheel this does not apply);
 *  - absRearReserve: ABS leaves this share of the rear's grip for cornering as soon as the wheel is turned
 *    (no trap: decided from the steering input, not from the lateral force the tyre can no longer make);
 *  - engBrake: engine-braking torque scale; engBrakeRamp: seconds over which it builds after a downshift / lift
 *    (rev-matched downshift: no torque step); engBrakeAbs: ABS counts engine braking on the rear axle;
 *  - longTransfer: share of the longitudinal (pitch) load transfer (anti-dive / anti-squat geometry in a game).
 *
 * v50 — on the throttle and with worn / hot tyres (measured with scripts/physics/throttle-oversteer.ts):
 *  4. traction control left only `tcLatReserve` (45 %) of the rear's LATERAL grip: in the friction circle the
 *     longitudinal share was √(1 − 0.45²) ≈ 89 % — full throttle with the wheel turned took the rear to the edge;
 *  5. the MGU-K came in as one step when the pedal passed 85 % (up to 350 kW extra at once);
 *  6. hot / worn tyres (over their window after a few laps: Chorsu 113–117 °C on softs) lose grip AND let go
 *     further past the peak (slide condition) on top of it.
 *  - tcRearKeep: with TC on, the rear keeps at least this share of its lateral grip as soon as the wheel is turned
 *    (× steering; Medium TC × 0.8); noTcRearKeep: the same with TC off (0 = none);
 *  - driveRamp: seconds the drive torque takes to follow a sudden pedal (smooth torque map); deployRamp: seconds the
 *    MGU-K takes to build up to its power (no step at the 85 % pedal point);
 *  - tyreCond: share of the tyre-condition grip loss (temperature, wear, flat spots) and of the extra loss past the
 *    peak that the car feels (1 = all of it);
 *  - brakeByWire: the rear axle's TOTAL braking (calipers + engine braking) is held at the brake balance's rear
 *    share — the rear calipers give way to the engine braking (2026 cars: rear brake-by-wire with the MGU-K).
 */
/** bumped whenever the car's behaviour changes (saved AI training results from an older physics are not used) */
export const PHYSICS_VERSION = 50;

export type PhysicsLevel = 'arcade' | 'mid' | 'sim' | 'v2';

export interface PhysicsLevelParams {
  rearBrakeKeep: number;
  absRearReserve: number;
  engBrake: number;
  engBrakeRamp: number;
  engBrakeAbs: boolean;
  longTransfer: number;
  tcRearKeep: number;
  noTcRearKeep: number;
  driveRamp: number;
  deployRamp: number;
  tyreCond: number;
  brakeByWire: boolean;
  /** 1 = the v1 tyre model (force demand + friction circle), 2 = Fizika v2 (wheel spin, Magic Formula combined slip) */
  model: 1 | 2;
}

export const PHYSICS_LEVELS: Record<PhysicsLevel, PhysicsLevelParams> = {
  //            rear keeps    ABS rear reserve  engine brake  ramp (s)  ABS sees it  pitch transfer
  arcade: { rearBrakeKeep: 0.92, absRearReserve: 0.6, engBrake: 0.5, engBrakeRamp: 0.35, engBrakeAbs: true, longTransfer: 0.65,
    tcRearKeep: 0.9, noTcRearKeep: 0.6, driveRamp: 0.15, deployRamp: 0.4, tyreCond: 0.5, brakeByWire: true, model: 1 },
  mid:    { rearBrakeKeep: 0.86, absRearReserve: 0.45, engBrake: 0.75, engBrakeRamp: 0.25, engBrakeAbs: true, longTransfer: 0.85,
    tcRearKeep: 0.85, noTcRearKeep: 0, driveRamp: 0.12, deployRamp: 0.3, tyreCond: 0.75, brakeByWire: true, model: 1 },
  sim:    { rearBrakeKeep: 0, absRearReserve: 0, engBrake: 1, engBrakeRamp: 0, engBrakeAbs: false, longTransfer: 1,
    tcRearKeep: 0, noTcRearKeep: 0, driveRamp: 0, deployRamp: 0, tyreCond: 1, brakeByWire: false, model: 1 },
  // Fizika v2 (src/physics/v2): wheel speeds as states, Magic Formula combined slip, slip-ratio ABS / TC, LSD,
  // brake-by-wire; full pitch transfer; engine braking rev-matched
  v2:     { rearBrakeKeep: 0, absRearReserve: 0, engBrake: 0.85, engBrakeRamp: 0.25, engBrakeAbs: true, longTransfer: 0.85,
    tcRearKeep: 0, noTcRearKeep: 0, driveRamp: 0.1, deployRamp: 0.3, tyreCond: 0.7, brakeByWire: true, model: 2 },
};

export const PHYSICS_LEVEL_IDS: PhysicsLevel[] = ['arcade', 'mid', 'sim', 'v2'];
export const DEFAULT_PHYSICS_LEVEL: PhysicsLevel = 'v2';

// (headless checks: VGP_PHYSICS=sim|mid|arcade picks the level for node scripts)
const envLevel = typeof process !== 'undefined' ? (process as { env?: Record<string, string | undefined> }).env?.VGP_PHYSICS : undefined;
let currentId: PhysicsLevel = envLevel === 'arcade' || envLevel === 'mid' || envLevel === 'sim' || envLevel === 'v2' ? envLevel : DEFAULT_PHYSICS_LEVEL;
/** The level every car uses (player and AI alike; in multiplayer the host's). */
export let LEVEL: PhysicsLevelParams = PHYSICS_LEVELS[currentId];

export const isPhysicsLevel = (v: unknown): v is PhysicsLevel => v === 'arcade' || v === 'mid' || v === 'sim' || v === 'v2';
export function setPhysicsLevel(id: PhysicsLevel | string | null | undefined) {
  currentId = isPhysicsLevel(id) ? id : DEFAULT_PHYSICS_LEVEL;
  LEVEL = PHYSICS_LEVELS[currentId];
}
export const getPhysicsLevel = () => currentId;
