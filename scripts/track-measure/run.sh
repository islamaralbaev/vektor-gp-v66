#!/usr/bin/env bash
# Measures src/data/tracks/marina_bay.ts from the source model (see README.md). Needs python3 with numpy, scipy, pillow.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); ROOT=$(cd "$HERE/../.." && pwd)
WORK="$HERE/.work"; mkdir -p "$WORK/mb"; cd "$WORK"
export PYTHONPATH="$HERE" MB_DIR="$WORK/mb"
node "$HERE/dump.mjs" "$ROOT/public/models/tracks/marina_bay_named.glb" "$WORK/mb"
for s in raster raster2 walls2 buildings hraster runoff centre measure measure2 pit export gen_ts final_render; do
  echo "== $s"; python3 "$HERE/$s.py"
done
echo "== colliders (exact barrier faces after the widening shift)"
cd "$ROOT" && npx esbuild scripts/track-measure/colliders-entry.ts --bundle --platform=node --format=esm --packages=external --outfile="$WORK/colliders.mjs" --log-level=error && node "$WORK/colliders.mjs" "$ROOT"
echo "done → src/data/tracks/marina_bay.ts + marina_bay.colliders.ts, top-down check image: $WORK/marina_topdown.png"
