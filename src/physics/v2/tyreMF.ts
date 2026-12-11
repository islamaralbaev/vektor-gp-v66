/**
 * Fizika v2 tyre: Pacejka Magic Formula family (Pacejka, "Tire and Vehicle Dynamics"):
 *   F = D·sin(C·atan(B·x − E·(B·x − atan(B·x)))),  D = μ·Fz
 * with combined slip by similarity (normalised slips, one curve of the combined slip ρ). μ already holds the load
 * sensitivity, compound, temperature, wear, camber and surface (carPhysics computes it per wheel).
 */
import { CAR_2026 as P } from './car2026';

/* -------------------------------------------------------------------------------------------------------------
 * Combined slip used by the v2 car: the "simple Pacejka" similarity model of fastest-lap
 * (https://github.com/loganoz/fastest-lap, src/core/tire/tire_pacejka.hpp, Pacejka_simple_model,
 * MIT License, Copyright (c) 2021 Juan Manzanero — see licenses/fastest-lap-MIT.txt), ported to TypeScript.
 * Slip ratio and slip angle are normalised by their peak values; ρ = √(κn² + αn²) is the combined slip, and the
 * force follows one Magic Formula curve of ρ, split between x and y by κn / ρ and αn / ρ. The peak values move with
 * the load between two reference loads (Limebeer 2014 F1 tyre data in fastest-lap's database: κmax 0.11 → 0.10,
 * αmax 9° → 8° from 2000 N to 6000 N). μ comes from the game's tyre (load sensitivity, compound, temperature, wear).
 * ------------------------------------------------------------------------------------------------------------- */
const FZ1 = 2000, FZ2 = 6000;
const SX = Math.PI / (2 * Math.atan(P.Qx)), SY = Math.PI / (2 * Math.atan(P.Qy));
const lerpFz = (a: number, b: number, Fz: number) => a + (b - a) * Math.max(0, Math.min(1.5, (Fz - FZ1) / (FZ2 - FZ1)));
/** peak slip ratio / slip angle (rad) at this load */
export const kappaMax = (Fz: number) => lerpFz(P.kappaMax1, P.kappaMax2, Fz);
export const alphaMax = (Fz: number, rear: boolean) => lerpFz(P.alphaMax1, P.alphaMax2, Fz) * (rear ? P.alphaRear : 1);
export interface TyreForce { fx: number; fy: number; rho: number; latShare: number }
/** combined forces: fx along the wheel (+ = driving), fy sideways with the sign of α (the caller flips it) */
export function simpleCombined(kappa: number, alpha: number, Fz: number, muX: number, muY: number, rear: boolean, out: TyreForce) {
  const km = kappaMax(Fz), am = alphaMax(Fz, rear);
  const kn = kappa / km, an = alpha / am;
  const rho = Math.sqrt(kn * kn + an * an + 1e-12);
  const shx = Math.sin(P.Qx * Math.atan(SX * rho)), shy = Math.sin(P.Qy * Math.atan(SY * rho));
  out.fx = muX * Fz * shx * kn / rho;
  out.fy = muY * Fz * shy * an / rho;
  out.rho = rho;
  // share of the pure-slip lateral force left by the longitudinal slip (diagnostics: "rear lateral grip left")
  // (only the rear axle's is read: skipped for the fronts — v52)
  if (!rear) { out.latShare = 1; return out; }
  const ra = Math.abs(an) + 1e-9;
  const pure = Math.sin(P.Qy * Math.atan(SY * ra));
  out.latShare = pure > 1e-6 ? Math.min(1, Math.abs(shy * an / rho) / pure) : 1;
  return out;
}

/**
 * v52: the longitudinal force alone and its exact slope ∂fx/∂κ in one evaluation (one atan, sin, cos, sqrt) — for the
 * implicit wheel-speed step, which before evaluated the full combined model twice (value + finite difference).
 * Same curve as simpleCombined: fx = μx·Fz·g(ρ)·κn/ρ, g(ρ) = sin(Qx·atan(SX·ρ)).
 *   ∂fx/∂κ = μx·Fz/κmax · ( g'(ρ)·κn²/ρ² + g(ρ)·(αn² + ε)/ρ³ ),  g'(ρ) = cos(Qx·atan(SX·ρ))·Qx·SX / (1 + SX²ρ²)
 */
export function fxAndSlope(kappa: number, km: number, an: number, Fz: number, muX: number, out: { fx: number; slope: number }) {
  const kn = kappa / km;
  const r2 = kn * kn + an * an + 1e-12, rho = Math.sqrt(r2);
  const at = Math.atan(SX * rho), arg = P.Qx * at;
  const g = Math.sin(arg), gp = Math.cos(arg) * P.Qx * SX / (1 + SX * SX * r2);
  const C = muX * Fz;
  out.fx = C * g * kn / rho;
  out.slope = (C / km) * (gp * kn * kn / r2 + g * (an * an + 1e-12) / (r2 * rho));
  return out;
}
