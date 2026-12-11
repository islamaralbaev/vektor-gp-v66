# Track data sources

## shpilberg_track.json → Alp Halqasi (`src/data/tracks/alp_halqasi.ts`)
- Centre line and track widths: **TUM Institute of Automotive Technology, racetrack-database**
  (https://github.com/TUMFTM/racetrack-database), licensed under the **GNU LGPL-3.0**
  (https://www.gnu.org/licenses/lgpl-3.0.html). The file is kept here unchanged; you may replace it with another
  version and rebuild the circuit with `python3 scripts/tracks/alp-from-json.py`.
- Elevation (`y`): an estimated profile (no survey data).
- Changes made for the game: centre recentred by (wLeft − wRight) / 2, a control point every 8 m, elevation and
  width smoothed (Gaussian, ≈ 24 m / 20 m), corner labels from `turns`, active-aero zones from `straight_mode_zones`.
- No real circuit name, logo or branding is used in the game ("Alp Halqasi" / "Alpine Ring").
