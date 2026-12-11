/**
 * v55: copies the headless training results (scripts/ai/.work/trained-<track>.json) into the game
 * (src/data/ai/), stamping each with the track's geometry hash (the geometry has not changed since training).
 */
import '../physics/shim-dom';
import fs from 'node:fs';
import { getTrackData } from '../../src/tracks/registry';
import { hashTrackGeometry } from '../../src/game/ghost';
fs.mkdirSync('src/data/ai', { recursive: true });
for (const f of fs.readdirSync('scripts/ai/.work').filter((x) => /^trained-[a-z0-9_]+\.json$/.test(x))) {
  const r = JSON.parse(fs.readFileSync('scripts/ai/.work/' + f, 'utf8'));
  r.trackHash = hashTrackGeometry(getTrackData(r.trackId));
  r.history = r.history.slice(-40);
  fs.writeFileSync('src/data/ai/' + f, JSON.stringify(r));
  console.log(f, r.trackId, 'best', r.bestLap.toFixed(3), 'old expert', r.oldExpertLap.toFixed(3), 'gens', r.generations);
}
