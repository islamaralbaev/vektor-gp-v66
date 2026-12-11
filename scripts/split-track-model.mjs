#!/usr/bin/env node
/**
 * The single-file build is hosted where one file may be at most ~15 MB, so the circuit GLB is cut into byte
 * parts (no re-encoding — joined back into the identical file by src/tracks/model/trackModel.ts).
 *   node scripts/split-track-model.mjs dist-single/models/tracks/marina_bay_named.glb
 */
import fs from 'node:fs';
import path from 'node:path';
const file = process.argv[2];
const PART = 12 * 1024 * 1024;
const buf = fs.readFileSync(file);
const parts = [];
for (let o = 0, k = 0; o < buf.length; o += PART, k++) {
  const name = `${path.basename(file)}.part${k}.wasm`; // .wasm: a binary type the host serves as-is
  fs.writeFileSync(path.join(path.dirname(file), name), buf.subarray(o, o + PART));
  parts.push(name);
}
fs.writeFileSync(file + '.parts.json', JSON.stringify({ size: buf.length, parts }));
console.log(`${file}: ${buf.length} bytes → ${parts.length} parts`);
