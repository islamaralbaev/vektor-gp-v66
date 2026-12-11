/**
 * EVERY tunable number of the car physics, in one place ("sim-arcade": realistic feel, drivable on keyboard/touch).
 *
 *   CAR_PARAMS  — the default car (base for parts and the Car Setup screen)
 *   SURFACE_PARAMS — grip / drag per surface
 *   PHYSICS     — integration and assist constants
 *
 * Targets this file is tuned for (npm run test:physics prints the measured values):
 *   0–100 km/h ≈ 2.6 s · 0–200 km/h ≈ 4.8 s · top speed ≈ 330 km/h (balanced wings, E), ≈ 345 with the straight mode
 *   200→0 km/h ≈ 1.8 s · ≈ 5 g peak braking at high speed
 *   steady cornering, assists off: 2.0–2.5 g at 80–120 km/h · 3.0–3.5 g at 150–200 · 4.0–4.5 g at 250
 *   energy: a full battery lasts ≥ 20 s flat out; ≈ 8–9 MJ recovered per 5 km lap; refills from 0 in ≈ 1.3 laps
 *
 * Units: SI (kg, m, s, N, W) unless a name says otherwise (…Mm = millimetres, …Deg = degrees, …Rpm).
 */

export const CAR_PARAMS = {
  /* ------------------------------------------------------------------ chassis */
  /** FIA 2026 (Section C): minimum mass 724 kg + nominal tyre mass ≈ 768 kg with the driver, without fuel (the race
   *  adds the setup's fuel load; the Car Builder adds part weight / ballast on top) */
  mass: 768,
  cgHeight: 0.30,          // m
  wheelbase: 3.40,         // m (C2.3.3: ≤ 3400 mm)
  frontWeight: 0.45,       // static weight on the front axle (45 / 55)
  trackFront: 1.60,        // m between front tyre centres
  trackRear: 1.52,         // m (overall width ≤ 1.90 m with the tyres)
  yawInertia: 1030,        // kg·m² (shorter car than the 3.6 m one: ≈ × (3.4 / 3.6)²)
  width: 1.9,              // m (collision box = the 2026 maximum width)
  length: 5.6,             // m
  /** 2026 tyres on 18" rims (Pirelli sizes): front 275 mm wide, Ø ≈ 695 mm; rear 375 mm, Ø ≈ 690 mm.
   *  wheelRadius = the driven (rear) rolling radius: gearing, rpm; the per-axle radii turn each wheel */
  wheelRadius: 0.345,
  wheelRadiusF: 0.3475,
  wheelRadiusR: 0.345,
  tyreWidthF: 0.275,
  tyreWidthR: 0.375,

  /* ------------------------------------------------------------------ power unit */
  idleRpm: 4000,
  maxRpm: 12500,           // rev limiter
  peakTorqueRpm: 10500,
  /** combustion engine torque at the crank, Nm (peak ≈ 10 500 rpm, ≈ 380 kW ≈ 510 hp) */
  torqueCurve: [
    [3000, 170], [5000, 230], [7000, 285], [9000, 330], [10500, 352],
    [11500, 340], [12000, 322], [12500, 300], [13000, 200],
  ] as [number, number][],
  driveEfficiency: 0.93,
  throttleGamma: 1.7,      // pedal map: torque ∝ pedal^γ (gentle first half, full power at the end)
  /* ------------------------------------------------------------------ energy store + MGU-K (2026 style) */
  /** MGU-K power at the wheels, W: the energy modes deploy a share of it (parts scale it) */
  hybridPower: 350000,
  hybridForceMax: 5000,    // N cap at low speed: the MGU-K is mapped down in the low gears so corner exits stay drivable
  /** 2026-style derate: full electric power up to 290 km/h, then it fades out linearly (m/s). Keeps a full battery
   *  lasting a long straight and makes the top speed depend mostly on the engine and the drag */
  hybridTaperFrom: 80.6,   // 290 km/h
  hybridTaperTo: 94.4,     // 340 km/h
  // v59: as the 2026 Manual Override: full electric power kept to 337 km/h (it was 310) — the attacker's real edge at
  // the end of a straight
  overtakeTaperFrom: 93.6, // "Quvib o'tish rejimi" (within 1 s at the detection point) + OVERTAKE: full power to 337 km/h, fading by 360 …
  overtakeTaperTo: 100.0,
  overtakePower: 30000,    // … plus this much on top (W). Paid from the battery like any deployment
  batteryMJ: 4.0,          // usable energy (HUD 0–100 %)
  /**
   * Energy deployment modes. Deployment on full throttle (> 85 % pedal) = share × hybridPower × the high-speed derate.
   * Consumption scales with the share; the order is always LOW < MID < QUALY < OVERTAKE.
   *   LOW   "Tejamkor"        ≈ 45 % of QUALY's consumption — saving energy in the race (also "super-clips" on long straights)
   *   MID   "O‘rta"           ≈ 70 % — default race mode
   *   QUALY "Kvalifikatsiya"  100 % = the deployment of the previous version — default in qualifying / time trial / practice
   *   OVERTAKE (key E)        ≈ 130 % — only while active, on top of the selected mode; off at 0 % battery or under braking
   * Q cycles LOW → MID → QUALY. Index 0..2 = the selectable modes, 3 = OVERTAKE.
   */
  energy: {
    modes: [
      { id: 'low', share: 0.14 },
      { id: 'mid', share: 0.23 },
      { id: 'qualy', share: 0.35 },
      { id: 'overtake', share: 0.49 },
    ],
  },
  deployMode: 1 as 0 | 1 | 2 | 3,           // start mode (setup "Start energy mode"): 0 LOW · 1 MID · 2 QUALY · 3 OFF
  deployTaper: [0.0, 0.005] as [number, number], // deployment fades out only in the last 0.5 % of the charge
  /** recovery (MGU-K as a generator) */
  harvestPower: 525000,    // W under braking (+50 % over the previous 350 kW): × brake pedal × speed / harvestFullSpeed (capped at 1)
  harvestFullSpeed: 30,    // m/s (108 km/h) from which a full brake pedal recovers the full harvestPower
  liftHarvestPower: 100000, // W when lifting off (throttle < 5 %)
  partHarvestPower: 350000, // W at part throttle (5–85 %; deployment only above 85 %): the engine charges the battery in the corners
  clipPower: 100000,       // W "super-clipping" at the end of long straights (LOW mode, flat out, > 290 km/h, hardly accelerating)

  /* ------------------------------------------------------------------ gearbox */
  gearRatios: [6.40, 5.25, 4.31, 3.53, 2.90, 2.38, 1.95, 1.60],
  finalDrive: 2.875,       // × 0.345 / 0.36: the same road speed per gear as with the old 0.36 m wheel
  shiftTime: 0.03,         // s (seamless shift: torque cut)
  upshiftRpm: 11900,       // auto gearbox
  downshiftRpm: 7600,

  /* ------------------------------------------------------------------ aerodynamics */
  clA: 3.74,               // downforce coefficient × area (≈ 1.5 × weight at 250 km/h: 2026 cars run ≈ 30 % less than 2025); applied to the tyre loads
  cdA: 0.86,               // drag coefficient × area (corner mode, balanced wings; 2026-style low drag)
  aeroBalance: 0.45,       // fraction of downforce on the front axle
  /** active aero "To'g'ri yo'l rejimi" (straight mode): front + rear flaps open. The multipliers and the timing come
   *  from the rear-wing mechanism (ACTIVE_AERO below, Car Builder "Aktiv aero turi"); these are the Standart TOP values */
  straightDrag: 0.75,      // × drag   (−25 %)
  straightDown: 0.70,      // × downforce (−30 %)
  aeroTime: 0.25,          // s to open / close
  aeroFlip: 0,             // Macarena: share of the travel angle where the flap is vertical (pause there); 0 = standard flap
  /** ground effect: the floor works best near the optimum ride height */
  rideHeightMm: 30,        // static ride height (setup 1–50 maps to 20–60 mm)
  heaveMmPerKN: 0.6,       // mm the car sinks per kN of downforce (spring stiffness)
  groundOptMm: 18,         // dynamic ride height with the most floor downforce
  groundShare: 0.55,       // part of the downforce that comes from the floor
  groundLossPerMm: 0.018,  // floor downforce lost per mm above the optimum (kerbs, bumps, high setup)
  bottomMm: 9,             // below this the plank touches: floor stalls and the tyres lose grip
  bottomGripLoss: 0.25,

  /* ------------------------------------------------------------------ tyres (simplified Pacejka "Magic Formula") */
  tyreMu: 2.19,            // peak lateral friction at the nominal load (compound × temperature × wear from tyres.ts on top)
  tyreMuLong: 2.10,        // peak longitudinal friction at the nominal load
  loadSens: 0.19,          // load sensitivity exponent: μ ∝ (Fz / nominalLoad)^−loadSens → μ 12.5 % lower at twice the load
  nominalLoad: 1900,       // N per tyre
  /** Tyre model v2 (slip angle per wheel). Lateral curves: almost linear up to the peak, then a gentle drop */
  tyreB: 7.5, tyreC: 1.48, tyreE: -2.9,        // front: peak ≈ 8.2°, 95 % at 12°, 86 % at 20°
  tyreBR: 7.5, tyreCR: 1.40, tyreER: -6.0,     // rear (wider): peak ≈ 7.2°, 94 % at 12°, 88 % at 20°
  relaxLength: 0.5,        // m rolled before the slip angle (and the force) follows a steering change (first-order lag)
  longB: 16, longC: 1.55, longE: 0.1,          // longitudinal (peak slip ≈ 9 %)
  driveGrip: 0.80,         // share of the longitudinal peak usable under power (launch / traction)
  lowSpeedTraction: 0.07,  // + this share of driveGrip at standstill, fading out by lowSpeedTractionTo (corner exits)
  lowSpeedTractionTo: 30,  // m/s
  brakeGrip: 1.4,          // longitudinal grip under braking (carbon brakes + soft sim-arcade tyres)
  comboShape: 1.0,         // combined slip: how much longitudinal use eats lateral grip (1 = friction circle)
  slideLoss: 0.10,         // extra lateral grip lost past the peak on cold / worn tyres and in the wet (× condition)
  tcLatReserve: 0.45,      // Full traction control leaves at least this share of the rear grip for cornering
  tcLatReserveMedium: 0.22, // Medium traction control
  spinAssistYaw: 3200,     // "Spin yordamchisi": N·m per rad/s of yaw rate damped while the rear slides
  slideMu: 0.8,            // grip left while sliding / locked / spinning
  rearGrip: 1.16,          // wider rear tyres: rear peak grip above the front (≈ +8 % per kN after load sensitivity → mild understeer)
  relaxSpeed: 2.5,         // m/s (total speed) below which the kinematic model takes over

  /* ------------------------------------------------------------------ brakes */
  maxBrakeForce: 33000,    // N at full pedal and 100 % pressure (≈ 5 g with downforce at high speed)
  brakeBias: 0.58,         // front share
  brakePressure: 1.0,      // 0.8–1.0 from the setup
  lowSpeedBrake: 0.9,      // brake torque fade at very low speed (no instant stop)

  /* ------------------------------------------------------------------ differential */
  diffOn: 0.55,            // on-throttle lock 0..1: traction vs rotation
  diffOff: 0.45,           // off-throttle lock 0..1: stability on entry

  /* ------------------------------------------------------------------ suspension */
  rollShareFront: 0.52,    // share of lateral load transfer on the front axle (springs + anti-roll bars)
  rollGradDeg: 0.30,       // body roll per g of lateral acceleration (≈ 1.3° at 4.3 g; springs + anti-roll bars)
  pitchGradDeg: 0.12,      // body pitch per g (nose down under braking, ≈ 0.6° at 5 g)
  camberFrontDeg: -2.8,     // setup −3.5…−1.0
  camberRearDeg: -1.8,
  camberLatGain: 0.035,    // lateral μ per degree of negative camber beyond −1° (per wheel, at its rolled camber)
  camberRollGain: 0.6,     // camber change per degree of body roll (the outer wheel goes towards positive)
  camberLongLoss: 0.022,   // longitudinal μ lost per degree
  toeFrontDeg: 0.05,       // + toe-out: sharper turn-in
  toeRearDeg: 0.25,        // + toe-in: stability
  kerbRideMm: 22,          // kerbs lift the car (less floor downforce, vibration)
  tyreWear: 1,             // tyre wear multiplier (parts × setup; 1 = default car, balanced setup)

  /* ------------------------------------------------------------------ steering */
  maxSteer: 0.314,         // rad outer front wheel angle at standstill (= the 18° road-wheel lock)
  maxLockDeg: 18,          // the outer front wheel never turns more than this (road-wheel lock)
  /** Ackermann 0..1 (setup 0–100 %): 0 = parallel steering, 1 = both front wheels point at the turning centre on the
   *  rear axle line (the inner wheel turns more). More = sharper turn-in in slow corners, more front scrub; less =
   *  calmer in fast corners */
  ackermann: 0.4,
  steerSpeedFalloff: 30,   // m/s: higher keeps more lock at speed
  steerRate: 5.5,          // rad/s the front wheels can turn (smooths keyboard / touch)
  selfCentre: 0.08,        // pull of the wheels back to straight when there is no input (fraction per tick)
};

export type CarParams = typeof CAR_PARAMS;

/** Surface grip (× tyre μ), constant drag (× m·g), speed drag (× m per m/s), vibration, ride lift (mm). */
export const SURFACE_PARAMS = {
  asphalt: { grip: 1.0, rollDrag: 0.012, speedDrag: 0.0, bump: 0, lift: 0 },
  line:    { grip: 0.95, rollDrag: 0.012, speedDrag: 0.0, bump: 0, lift: 0 },     // painted lines (0.8 when wet)
  kerb:    { grip: 0.92, rollDrag: 0.016, speedDrag: 0.0, bump: 0.02, lift: 1 },  // lift: × kerbRideMm
  sausage: { grip: 0.88, rollDrag: 0.023, speedDrag: 0.0, bump: 0.028, lift: 1.7 }, // raised strip outside the normal kerb
  paved:   { grip: 0.85, rollDrag: 0.016, speedDrag: 0.0, bump: 0.006, lift: 0 }, // concrete run-off
  grass:   { grip: 0.5, rollDrag: 0.06, speedDrag: 0.03, bump: 0.012, lift: 0.5 },
  gravel:  { grip: 0.4, rollDrag: 0.34, speedDrag: 0.1, bump: 0.03, lift: 0.8 },
  sand:    { grip: 0.45, rollDrag: 0.26, speedDrag: 0.08, bump: 0.02, lift: 0.6 },
};
export const LINE_WET_GRIP = 0.8;

export const PHYSICS = {
  hz: 60,                  // fixed timestep of the game loop
  substeps: 4,             // tyre force sub-steps per tick
  gravity: 9.81,
  airDensity: 1.225,
  /** collision (Rapier): wall restitution / friction, car–car restitution / friction */
  wallRestitution: 0.12, wallFriction: 0.6,   // not bouncy; the car scrapes along a wall and loses speed
  carRestitution: 0.2, carFriction: 0.4,
  impactEvent: 1.5,        // m/s of velocity change that counts as a hit (sounds, damage, invalid lap)
};

/** Tyre wear and temperature (per tyre set, src/data/tyres.ts): warm-up from the pit exit in about one lap. */
export const TYRE_MODEL = {
  /** wear per tyre = compound rate × (baseWearPerKm × km + workWear × sliding energy in MJ): smooth driving wears little,
   *  sliding, wheelspin and lock-ups a lot. Tuned for the targets below on Neon Bay (5 km) with the Expert AI */
  baseWearPerKm: 0.0012,
  workWear: 0.0257,        // per MJ the tyre dissipates in its contact patch (|Fy·v_slip| + |Fx·v_slip|)
  /** life in laps (to 100 % wear, balanced setup, normal driving, dry; rain tyres in the wet) at "Real" wear — the
   *  same in every race length ("Shina yeyilishi" ×2 / ×3 for strategy in short races) */
  lifeLaps: { soft: [15, 18], medium: [25, 30], hard: [35, 40], inter: [25, 25], wet: [30, 30] } as Record<string, [number, number]>,
  /** grip lost by wear: 0–60 % → up to 5 %, 60–80 % → up to 10 %, then the cliff: 25 % at 100 % */
  wearGrip: [[0, 0], [0.6, 0.05], [0.8, 0.10], [1, 0.25]] as [number, number][],
  ambient: 26,             // °C
  startTemp: 75,           // out of the blankets
  heatSpeed: 107,          // °C added at 250 km/h steady
  heatWork: 0.22,          // °C per kW of sliding power in the contact patch (target, capped by heatWorkMax)
  heatWorkMax: 30,
  heatBrake: 22,
  heatRate: 0.011,         // 1/s towards the target (carcass: about one lap from the pit exit into the window)
  coolRate: 0.011,
  maxRise: 2.5,            // °C per second at most: one slide can't cook a tyre (no slide → hotter → more slide loop)
  tempFalloff: 30,         // °C outside the window for the full temperature penalty
  tempPenalty: 0.10,       // grip lost when far out of the window (at most 10 %)
};

/** Car Setup: after all settings are combined, every performance value stays within this band of the balanced setup. */
export const SETUP_LIMITS = { perfMin: 0.85, perfMax: 1.15 };

/**
 * 2026 active aero: the rear-wing mechanisms the Car Builder offers ("Aktiv aero turi"). The movable part is the
 * rear flap; it only rotates about an axis across the car. Open = straight mode. `drag` / `down` are the straight-mode
 * multipliers, `time` the seconds to open or close (the physics follows the actual flap angle during it), and the
 * visual hinge (`hinge` = share of the chord from the leading edge, `lift` m above the chord line for clearance) and
 * angle (`deg`, + = leading edge up).
 *   top    Standart – TOP:   hinge at the trailing edge, the leading edge rotates up
 *   mid    Standart – MID:   hinge at mid-chord, leading edge up, trailing edge down
 *   under  Standart – UNDER: hinge at the leading edge, the trailing edge rotates down
 *   macIn  Macarena – INNER: flips forward (towards the driver) and ends upside down, short pause at the vertical
 *   macOut Macarena – OUTER: flips backward and ends upside down
 * `flip` = share of the angle where the Macarena flap stands vertical (the travel pauses there); 0 = standard flap.
 * The front wing is the same for every option (upper flap 15°, second 10°, leading-edge hinges, actuator in the nose).
 */
export const ACTIVE_AERO = {
  mechanisms: {
    top:    { drag: 0.75, down: 0.70, time: 0.25, hinge: 0.9,  deg: 28,   flip: 0, lift: 0 },
    mid:    { drag: 0.75, down: 0.70, time: 0.25, hinge: 0.5,  deg: 28,   flip: 0, lift: 0 },
    under:  { drag: 0.75, down: 0.70, time: 0.25, hinge: 0.1,  deg: 28,   flip: 0, lift: 0 },
    // the closed flap sits ≈ 40° nose-down, so to end upside down and almost flat the inner flip turns 150° (vertical
    // after 50°) and the outer one 200° (vertical after 130°)
    macIn:  { drag: 0.70, down: 0.65, time: 0.40, hinge: 0.5, deg: -150, flip: 50 / 150, lift: 0.05 },
    macOut: { drag: 0.70, down: 0.65, time: 0.40, hinge: 0.5, deg: 200,  flip: 130 / 200, lift: 0.05 },
  },
  /** Macarena path: share of the travel time to reach the vertical, and the pause there (time share) */
  flipToVertical: 0.4,
  flipPause: 0.18,
};
export type AeroMechId = keyof typeof ACTIVE_AERO.mechanisms;
