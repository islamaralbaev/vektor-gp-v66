import '../physics/shim-dom';
import { getBuiltTrack } from '../../src/game/session';
for (const id of (process.argv[2] ?? 'chorsu,chorsu_v2,lazurit').split(',')) {
  const t = getBuiltTrack(id);
  let maxStep = 0, at = 0, sumAbs = 0;
  const deg = Array.from(t.grade, (g) => Math.atan(g) * 180 / Math.PI);
  for (let i = 0; i < t.n; i++) { const d = Math.abs(deg[(i + 1) % t.n] - deg[i]); sumAbs += d; if (d > maxStep) { maxStep = d; at = i; } }
  // oscillation: sign changes of the grade derivative per 100 m
  let flips = 0; for (let i = 2; i < t.n; i++) { const a = deg[i - 1] - deg[i - 2], b = deg[i] - deg[i - 1]; if (a * b < 0 && Math.abs(b) > 0.02) flips++; }
  console.log(id, 'spacing', t.spacing.toFixed(2), 'grade° min/max', Math.min(...deg).toFixed(2), Math.max(...deg).toFixed(2), 'max step/sample', maxStep.toFixed(3), 'at s', (at * t.spacing).toFixed(0), 'mean |Δ|/100m', (sumAbs / t.length * 100).toFixed(2), 'flips/km', (flips / t.length * 1000).toFixed(1));
  const S = (process.env.S ?? '').split(',').filter(Boolean).map(Number);
  for (const s0 of S) { const i0 = Math.round(s0 / t.spacing); console.log('  s', s0, Array.from({ length: 40 }, (_, k) => deg[(i0 + k * 2) % t.n].toFixed(2)).join(' ')); }
}
