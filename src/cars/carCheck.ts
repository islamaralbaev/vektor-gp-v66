/**
 * Dev-only sanity check: exactly one car mesh per car.
 *  - every car root (userData.carRoot) has exactly ONE body root (userData.carBody)
 *  - every mesh inside a car comes from the car GLB, the wheel system, active aero or the interior (userData.carPart)
 *  - no car-looking meshes live outside a car root, and there are no more car roots than cars
 * Logs console.error for each problem; returns the problems (used by automated checks).
 */
import type * as THREE from 'three';

const ALLOWED = new Set(['merged', 'glb', 'wheel', 'debug', 'aero', 'interior', 'skin', 'garage', 'seal']);
const CARLIKE = /(car|wheel|tyre|tire|rim|helmet|halo|wing|chassis|bolid)/i;

export function checkCars(scene: THREE.Object3D, expectedCars?: number): string[] {
  const problems: string[] = [];
  const roots: THREE.Object3D[] = [];
  // (each car keeps one instance per LOD, only one of them visible: count the visible ones)
  scene.traverse((o) => { if (o.userData.carRoot && !o.userData.ghost && o.visible) roots.push(o); });
  for (const r of roots) {
    const id = r.userData.carId ?? r.uuid.slice(0, 6);
    let bodies = 0;
    r.traverse((o) => { if (o.userData.carBody) bodies++; });
    if (bodies !== 1) problems.push(`car ${id}: ${bodies} body roots (expected 1)`);
    r.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (!ALLOWED.has(m.userData.carPart)) problems.push(`car ${id}: mesh "${m.name || m.type}" is not from the car GLB or the wheel system`);
    });
  }
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.userData.carPart || m.userData.category) return; // category = a circuit model's part (e.g. 065_ferris_wheel)
    let p: THREE.Object3D | null = m.parent, inCar = false;
    while (p) { if (p.userData.carRoot) { inCar = true; break; } p = p.parent; }
    if (!inCar && CARLIKE.test(m.name) && m.geometry?.attributes.position?.count > 200) problems.push(`stray car-like mesh "${m.name}" outside any car`);
  });
  if (expectedCars !== undefined && roots.length > expectedCars) problems.push(`${roots.length} car roots for ${expectedCars} cars (overlapping cars)`);
  for (const p of problems) console.error('[car check]', p);
  return problems;
}
