import '../physics/shim-dom';
import { getBuiltTrack } from '../../src/game/session';
for (const id of ['lazurit','alp_halqasi','chimgan','neonbay','marina_bay','moonlit_2026','greenwood','shamolgoh','chorsu','chorsu_v2']) {
  const t = getBuiltTrack(id); let mn = 1e9, at = 0; let low = 0;
  for (let i = 0; i < t.n; i++) { if (t.racing.speed[i] < mn) { mn = t.racing.speed[i]; at = i * t.spacing; } if (t.racing.speed[i] < 8) low++; }
  console.log(id.padEnd(14), 'min', mn.toFixed(1), 'm/s at', at.toFixed(0), '; < 8 m/s:', low * t.spacing, 'm');
}
