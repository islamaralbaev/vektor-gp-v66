/**
 * Fizika v2 — the 2026 car's numbers the new model adds to the car spec (src/physics/carParams.ts, which already
 * carries the FIA 2026 chassis / power numbers and stays the base for parts and setups).
 *
 * Every number says where it comes from:
 *   [FIA]  FIA 2026 Formula 1 Technical Regulations, Section C, Issue 17 (2026-04-28)
 *   [PUB]  published 2026 figures (FIA / F1 / Pirelli / Brembo press material, see docs/FIZIKA_V2_MANBALAR.md)
 *   [MF]   Pacejka, "Tire and Vehicle Dynamics" — Magic Formula structure; values typical for a racing slick
 *   [EST]  our estimate (no public number), tuned with npm run test:physics-v2
 *
 * Chassis / power (in CAR_PARAMS, checked by the v2 test):
 *   mass 768 kg incl. driver + nominal tyre mass, fuel extra [FIA C4 / PUB: 722 kg + ≈46 kg tyres]
 *   wheelbase ≤ 3.40 m, width ≤ 1.90 m [FIA C2 / PUB], 18" rims; tyres 25 mm (front) / 30 mm (rear) narrower than 2025 [PUB]
 *   ICE ≈ 400 kW + MGU-K 350 kW [PUB], harvest ≤ ≈ 8.5 MJ per lap [PUB]
 *   aero: ≈ −30 % downforce, ≈ −55 % drag vs 2025 [PUB]; active front + rear wings (corner / straight mode)
 *   brakes: front discs 325–345 mm, rear 260–280 mm, ≤ 34 mm thick; front hydraulic, rear brake-by-wire [FIA / PUB]
 */
export const CAR_2026 = {
  /* ---------------- wheels and driveline (rotational degrees of freedom) ---------------- */
  /** wheel + tyre + brake disc / bell, kg·m² [EST: 18" wheel ≈ 9 kg, tyre ≈ 10–12 kg, r ≈ 0.35 m] */
  wheelInertiaF: 1.1,
  wheelInertiaR: 1.25,
  /** engine + MGU-K rotating inertia at the crank, kg·m² (felt at the wheels × ratio²) [EST] */
  engineInertia: 0.032,
  /** brake disc diameters (m), for the torque split and the HUD [FIA: front 325–345, rear 260–280 mm] */
  discF: 0.345,
  discR: 0.27,

  /* ---------------- tyre: Magic Formula family (Pacejka), combined slip by similarity ---------------- */
  /** longitudinal / lateral peak μ (× the spec's μ, which includes compound, temperature, wear through the mods):
   *  the slick brakes a little harder than it corners at the same load [EST, tuned to the 2026 braking (≈ 4.5–5 g at 300 km/h)] */
  muXbrake: 1.30,
  muXdrive: 0.81,
  /** combined slip ("simple Pacejka" of fastest-lap, MIT — src/physics/v2/tyreMF.ts): peak slip ratio and slip
   *  angle at 2000 N / 6000 N per tyre [fastest-lap database, Limebeer 2014 F1 tyre: κ 0.11 → 0.10, α 9° → 8°];
   *  the wider rear peaks a little earlier [EST]; Q = shape past the peak (1.9 in that database) [EST 1.6: the 2026
   *  slick keeps more grip sliding, gentler for keyboard players] */
  kappaMax1: 0.11, kappaMax2: 0.10,
  alphaMax1: (9 * Math.PI) / 180, alphaMax2: (8 * Math.PI) / 180,
  alphaRear: 0.97,
  Qx: 1.6, Qy: 1.6,
  /* ---------------- driving aids of v2 (slip-ratio targets) ---------------- */
  /** ABS holds the braking wheel at this × its peak slip ratio (inside the combined peak when also cornering) [EST] */
  absTarget: 1.0,
  /** … and on the rear, with the wheel turned, keeps at least this normalised slip angle's worth for cornering [EST] */
  absRearSteer: 0.9,
  /** traction control: Full keeps the driven wheels' combined slip ρ at this × the peak (the slip ratio it allows
   *  shrinks as the tyre also works sideways), Medium a little past it [EST] */
  tcTargetFull: 0.75,
  tcTargetMedium: 0.85,
  /** limited-slip differential: preload (N·m) + lock share of the input torque (setup diffOn / diffOff) [EST] */
  diffPreload: 60,

  /** sliding power → wear / heat: the v2 tyre slides less for the same lap than v1's, so its contact-patch work is
   *  scaled to keep the compounds' life targets (TYRE_MODEL.lifeLaps) [tuned with npm run test:race] */
  workScale: 1.45,
  /** … plus this share × wetness (rain tyres: their life targets in the wet) [tuned with npm run test:tyres] */
  workScaleWet: 0.15,

  /** integration sub-steps per 1/60 s tick (the wheel spin is solved implicitly, so 8 is stable) */
  substeps: 6,
};

export type Car2026 = typeof CAR_2026;
