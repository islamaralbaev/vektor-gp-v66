> **v66 iOS tayyorlash:** iPhone/iPad loyihasi, Mac/Windows ko‘rsatmalari va tekshiruvlar uchun [README-IOS.md](README-IOS.md) ni o‘qing. iOS native build/signing hali Mac’da bajarilishi kerak.

# Vektor GP — open-wheel racing (web)

React + TypeScript + Vite, Three.js via @react-three/fiber/drei, Zustand, custom 60 Hz vehicle physics.
All teams, drivers, circuits and sponsors are fictional. UI is Uzbek (Latin) with an English toggle.

```bash
npm install
npm run dev          # http://localhost:5173
npm run build        # production build → dist/
npm run build:single # one self-contained index.html → dist-single/
npm run server       # LAN multiplayer server on port 3000 (serves dist/ too)
```

## Phase 1 (done)
- 2 circuits: **Shamolgoh Ring** (fast permanent circuit) and **Chorsu Grand Circuit** (Tashkent old-town street circuit)
- Physics at a fixed 60 Hz (4 tyre sub-steps), "sim-arcade" — see **Physics** below
- Assists: steering, ABS (cornering-aware), traction control, auto gearbox, racing line (green/yellow/red)
- Cameras (C): chase, T-cam, cockpit, TV
- Lap & sector timing with interpolated crossings, live delta, purple/green/yellow sectors, track-limit invalidation,
  best lap + ghost saved in localStorage; time trial starts on a flying lap
- HUD, minimap, pause menu, settings (language, Low/Medium/High graphics, assists, volumes), loading tips
- Procedural audio (engine by RPM, shifts, tyre squeal, impacts, crowd/market ambience, tunnel echo, pigeons)
- Debug view (G key or Settings): spline + control points, edges/barriers, sectors, corner names,
  braking points with entry→apex speed, racing line, Wing Boost zones, TV cameras + telemetry panel

## Folders
```
src/physics   carParams.ts (EVERY physics number), carPhysics.ts (vehicle model), model.ts (tyre/aero/engine
              building blocks), world.ts (Rapier collisions), setup.ts (Car Setup → physics), activeAero.ts,
              physicsTests.ts + testTrack.ts (proving ground)
src/ai        lineFollower.ts (racing-line follower; phase 2 AI builds on it)
src/tracks    buildTrack.ts (spline → samples, walls, zones, racing line & speed profile),
              terrain.ts, trackGeometry.ts, TrackScene.tsx, textures.ts, scenery/ (old-town props & landmarks)
src/cars      parts.ts (parts catalogue → stats & physics), build.ts (builds, liveries, team cars, share codes),
              modelCar.ts + useCarModel.tsx (detailed GLB car, LODs), carModel.ts + geometry.ts (procedural car),
              livery.ts (paint projection), garageSave.ts
scripts       process-car2026.mjs (car model pipeline)
src/camera    CameraRig.tsx
src/game      store.ts (Zustand), session.ts (60 Hz sim), lapTimer.ts, DriveScene.tsx, DebugOverlay.tsx
src/ui        menus, HUD, settings, styles
src/audio     engineAudio.ts
src/data      carSpec.ts, teams.ts, tracks/*.ts  ← editable game data
src/save      storage.ts (versioned localStorage)
```

## Track system
Each circuit is one data file in `src/data/tracks/` that exports `TRACK` — it is registered automatically
(`import.meta.glob`), nothing else needs editing. The core is a closed centripetal Catmull-Rom spline:

```ts
points: [
  { x: 0, y: 0, z: 0 },                                         // lap start / finish line
  { x: 160, z: 0, w: 15, runoff: 'asphalt', runoffWidth: 22 },  // width + run-off from here on
  { x: 640, z: -40, y: 6, bank: 4, brake: true, label: 'T1', name: 'Registon Hairpin' },
  { x: 700, z: -120, runoffL: 'wall', runoffR: 'gravel', kerb: false },
  …
]
```

Per point: `w` width (interpolated), `y` elevation, `bank` degrees (+ raises the left edge, − = off-camber
for a left-hander), `runoff` / `runoffL` / `runoffR` = grass | gravel | sand | asphalt | wall (stays in effect until
changed), `runoffWidth`, `brake` (braking-zone marker), `kerb` (force on/off), `label`/`name` (corner names).

Computed automatically (`src/tracks/buildTrack.ts`): length, three near-equal sectors on straight-ish spots,
start line, 20-slot staggered grid, pit lane (splits ~300 m before the line, rejoins after turn 1, own walls,
speed-limit lines, ten team garages), kerbs on apexes and exits, tyre walls outside gravel traps, the racing line
(minimum curvature → outside–apex–outside) with target speeds and green/yellow/red zones, Wing Boost zones
(`wingBoost: [{ start, end }]` in metres, or `wingBoostCount` for automatic placement on the longest straights),
braking zones, 100/50 m boards, marshal posts, grandstands, TV cameras, terrain that follows elevation, minimap.
Track limits: a lap is deleted when all four wheels are past the white lines.

Validation (`validateTrack`) checks self-crossing, corners sharper than 11 m radius, length < 2 km and the pit lane.
Debug view (G) shows spline, control points, sectors, corner names, braking points, racing line, pit lane.

`src/tracks/turtle.ts` lets you author with straights and turns instead of coordinates (the six new circuits were
made this way and stored as control points); it closes the loop with a least-squares fit and scales to a target length.

## Circuits
| Circuit | Length | Corners | Expert AI target | Rain | Setup |
|---|---|---|---|---|---|
| Port Lazurit Street Circuit | 4.20 km | 19 | 1:43.1 | 20 % | High downforce |
| Chimgan Hills | 5.10 km | 16 | 1:35.2 | 30 % | High downforce |
| Neon Bay Night Race | 5.00 km | 18 | 1:42.4 | 10 % | Balanced |
| Greenwood Forest Circuit | 4.90 km | 17 | 1:35.1 | 60 % | Wet |
| Shamolgoh Ring | 4.48 km | 14 | 1:11 | 20 % | Low drag |
| Chorsu Grand Circuit | 4.66 km | 17 | 1:38 | 15 % | High downforce |
| Oydin Ko‘rfaz (3D model) | 5.05 km | 19 | 2:21.8 | 25 % | High downforce |

Expert targets are ≈ 2.5 % above the computed ideal lap (an expert still loses a little to traffic and mistakes).

### "Oydin Ko‘rfaz" — a circuit drawn from a 3D model (`marina_bay`)
`public/models/tracks/marina_bay_named.glb` (CC-BY-4.0, "Dave Bored", see Credits) is loaded with GLTFLoader and
shown **as it is** — its own materials, textures, alpha and UVs; nothing merged or re-encoded. Node names and
`userData.category` (drivable_road, wall, fence, building, …) say what each part is. The only edit: walls and
fences are moved 0.5 m outward (`profile.shiftL/R`) because the circuit is 1 m wider than the model.

Everything the game simulates is measured from the same file into an ordinary data file
(`npm run measure:track` → `scripts/track-measure/run.sh`, python3 + numpy/scipy/pillow → `src/data/tracks/marina_bay.ts`):
centre line from `098_decal_racing_line_rubber` recentred between the white edge lines `114`, height and crossfall
fitted to the drivable surfaces (≤ 1 cm), invisible wall strips every 2 m from `wall` + `fence` only, road +0.5 m a side
(less near buildings/grandstands, 50 m transitions), pit lane beside the pit straight with 12 boxes in front of
`087_pit_garages_building`. Kerbs are the game's own, auto-placed from the curvature, drawn flat over the model.
Night changes only the sky (moon, stars) and the light (moonlight + ambient). For the single-file build the GLB is
split into byte parts (`scripts/split-track-model.mjs`) and joined again when loading.

## Track editor, generator, Track of the Day
- **Editor** (main menu → Trassa muharriri): click to add points, drag to move, per-point width / elevation /
  banking / run-off / kerbs / braking flag; close loop, auto-smooth, start line, pit side, Wing Boost zones;
  live validation; Test drive; Save (localStorage), JSON export/import, share code (`VGT1.…`, deflate + base64).
  Saved tracks appear in the track list for Practice and Time Trial (and Quick Race once it exists).
- **Generator**: seed + length / style / elevation / environment → share code `VGP-<seed>-<LSET>`; the same code
  always rebuilds the same track. Guarantees: no self-crossing, a fixed long main straight, slow + medium + fast
  corners (checked on the speed profile), a valid pit lane — retried deterministically until all pass.
- **Track of the Day**: seed from today's date, local top-10 time-trial leaderboard.

## Physics ("sim-arcade")
All numbers live in `src/physics/carParams.ts`. Per wheel: simplified Pacejka (Magic Formula) lateral and longitudinal
force, friction ellipse, load sensitivity, camber/toe, surface grip (asphalt 1.0, kerb 0.92, painted line 0.95 / 0.8
wet, concrete run-off 0.85, grass 0.5, gravel 0.4 + strong drag), tyre temperature / wear / compound from `tyres.ts`.
Longitudinal and lateral weight transfer; drag and downforce ∝ v² with ground effect (ride height, kerbs, bottoming);
active aero; ~1000 hp (≈ 510 hp engine + 360 kW electric from the battery, deployment by mode, Hybrid Boost E);
8 gears, 0.03 s shifts; brakes with bias and pressure (front lock-up when the bias is too far forward); limited-slip
differential; speed-sensitive self-centring steering. Assists (steering, ABS, TC, auto gears, Avto aero, racing
line) sit on top. Rapier (`@dimforge/rapier3d-compat`) only resolves contacts with walls, barriers and other cars; the
forces come from our model every tick. Same code for player and AI.

Targets (`npm run test:physics`, also Settings → **Fizika sinovi**): 0–100 km/h ≈ 2.6 s, 0–200 ≈ 4.8 s, ≈ 340 km/h
in straight mode, 200→0 ≈ 1.8 s, ≈ 5 g peak braking, ≈ 4.5 g in fast corners. Settings → **Sinov poligonida
haydash** drives the 6 km proving ground. **T** shows the telemetry overlay (speed, gear, rpm, g-forces, per-wheel
load, slip angle, slip ratio, tyre temperature, downforce, ride height).

## Car Setup ("Mashina sozlamalari")
From the menu (before Practice, Time Trial, Race), the garage header and the pause menu in Practice / Time Trial.
Simple view (Downforce, Balance, Suspension stiffness, Brake bias) or Advanced: wings 0–50, differential on/off
throttle, gearing (or automatic for the track), camber, toe, springs 1–41, anti-roll bars 1–21, ride height 1–50,
brake pressure and bias, tyre pressures, fuel (race) and hybrid mode. Every slider maps onto real physics numbers
(`src/physics/setup.ts → applySetup`). Presets (balanced, high downforce, low drag, wet) and the track's recommended
one; saved per track and per car with up to 5 named setups and copy-from-another-track. Live summary bars; after a
Practice lap a balance hint ("…understeer — old qanotni 2–3 ga oshiring") and a before/after comparison (lap time,
sectors, top speed, minimum corner speed). Player ghosts store the setup they were driven with.

## Active aero (2026 rules)
In the marked zones every car may switch to **To‘g‘ri yo‘l rejimi** (Space or the Avto aero assist): drag −28 %,
downforce −34 %; it closes on braking, at the end of the zone or with Space (open in a corner = less grip).
**Quvib o‘tish rejimi**: within 1.0 s of the car ahead at a zone's detection point → extra hybrid power with E
until the next detection point. HUD: AERO: BURILISH / TO‘G‘RI YO‘L and OVERTAKE. The rear wing's two upper elements
and the front wing's two upper flaps sit on their own hinges and move (rear ≈ 28°, front ≈ 12°, 0.25 s eased) with a
blue LED strip on the rear-wing endplates — on every car and in every camera.

## Car Builder (garage)
Menu → **Mashina quruvchi / Car Builder**. The car sits on a turntable in a studio (drag to orbit, pinch/scroll to zoom).
- **Qismlar / Parts** — 12 categories (nose, front wing, sidepods, engine cover & fin, rear wing, floor & diffuser,
  engine, gearbox, suspension, brakes, rims, mirrors), 3–6 options each. Every option changes the model *and* the
  physics (`src/cars/parts.ts`: downforce, drag, aero balance, power, brakes, grip, tyre wear, fuel use, reliability,
  shift time, weight). Hover an option to preview its effect on the stat bars (green = gain, red = loss).
- Rules: minimum weight 790 kg (lighter builds carry ballast), budget 120 points per build.
- **Karyera / Career** shows locked parts; unlock them with points earned on track (clean lap +10, personal best +25).
  **Tezkor poyga / Quick Race** has everything unlocked.
- **Bo‘yoq / Livery** — preset palettes (incl. Uzbek majolica), primary/secondary/accent colours, up to 4 pattern layers
  (stripes, gradient, girih geometric, ikat/atlas, carbon, chevron), race number with 6 fonts, driver name, sponsor or
  own-text stickers on sidepod, engine cover, front and rear wing, helmet colours & design, rim and halo colours, random.
- **Saqlash / Save** — 5 slots with thumbnails, load / overwrite / delete, "use in races", share codes (`VGC1.…`).
- The chosen car is driven in every mode (menu → Mashina); without one, the team car is used. Team cars are built from
  the same parts, chosen from each team's strengths, so all 10 teams look different.
- Every visual category changes the look (`src/cars/variants.ts`): nose, front wing, sidepods, engine cover/fin, rear
  wing, floor/diffuser, rims and mirrors. The part on the default build is the untouched model; the other options are
  modified copies of the model's own geometry (smooth displacement fields, no seams; rims are built from the model's
  wheel cover). Used everywhere the car appears (garage, races, AI cars of that team, multiplayer, ghost).
  **Faol aero** in the garage header opens the flaps.
- Model budget: ~9.4k triangles on Low, ~19k on Medium/High (clearcoat paint, env reflections, exhaust haze).
  The rain light blinks on a wet track and when the hybrid harvests.

## The Safety car model (v60)
Model: "2021 | Aston Martin Vantage F1 Safety Car" — kevin, CC-BY-4.0. O'zgartirishlar: brend belgilari olib
tashlangan, manba modelning yashil rangi (#00543a) + laym chiziq + oq "SAFETY CAR" yozuvi, soddalashtirilgan salon
(v61, faqat LOD0), g'ildiraklar qayta yig'ilgan, soddalashtirilgan LOD lar, chiroqlar qatlami.
Ovoz (v61): "Zandvoort 2021 onboard yozuvi, huquq egasining ruxsati bilan" — `scripts/build-sc-audio.py` halqalarga
ajratadi (`public/audio/sc/`, 70 KB). (Credited in-game, menu → **Mualliflar**; in the
game it is only called "Safety car".)
`npm run model:safety-car` (`scripts/build-safety-car.mjs`) turns the unchanged source
(`scripts/src-models/safety_car_source.glb`, 8.4 MB, 232k triangles, 86 meshes) into
`public/models/safety_car/sc_lod0.glb`, `sc_lod1.glb`, `sc_lod2.glb` (~40k / 12k / 3k triangles, Draco, WebP
textures ≤ 512 px, ~460 KB together): badges, emblems, plate, logo strip, centre caps and the modelled nose / boot
badges removed, interior / engine bay / underbody removed, one primitive per material, neutral `sc_*` names.
The build fails if any name in the output still names a maker; the list of every node / mesh / material / texture
is written to `scripts/src-models/safety_car_build.json`. In game: `src/game/safetyCarModel.ts` +
`SafetyCarModel` in `src/game/RaceControlFX.tsx` (box-model fallback on Low graphics or a load failure).

## The car (one design, one loader)
Every car in the game — player, AI, multiplayer, garage, Car Builder, ghost — is built by `src/cars/carModel.ts`
from one GLB; there is no other car geometry (a dev check logs an error if a car has more than one body root or a
mesh that does not come from the GLB or the wheel system; `window.__carCheck()` in dev).

Model: “NEW F1 CAR 2026 redesign” by Abu Saif (Sketchfab), CC BY 4.0, credited in-game (menu → **Mualliflar**).
`npm run model:car` (`scripts/process-car2026.mjs`) turns the original (`scripts/src-models/car_2026_source.glb`)
into `public/models/car_2026.glb`, `car_2026_lod1.glb`, `car_2026_lod2.glb` (~204k / 71k / 15k triangles, Draco,
plus `.gltf.json` copies for hosts that only serve text):
- re-centred (+Z forward, +X = left, ground at y = 0, front axle at 54 % of the wheelbase), built at tyre radius
  0.3635 and scaled in game by `CAR_SCALE` (0.93 → ~5.6 m long)
- split into named nodes: `body`, `halo`, `mirror_L/R` (+ mirror glass), `front_wing`, `rear_wing`,
  `rim_FL/FR/RL/RR`, empties `wheel_FL/FR/RL/RR` at the hub centres; the tyres are dropped (procedural in game)
- the source cockpit is empty, so the script adds `driver_helmet`, `driver_body` and `steering_wheel` (with a
  `wheel_screen` for the live display); a new design can ship its own nodes with these names
- materials by name: `paint` gets the livery, `halo` the halo colour (dark carbon from the cockpit), etc.

Wheels (`src/cars/wheels.ts`): `wheelAnchor_XX → steerPivot (rotation.y) → spinPivot (rotation.x) → rim + tyre`,
each wheel a detachable unit for pit stops; rims are re-centred on the axle; every wheel rolls at its own speed
(yaw rate, wheelspin, lock-ups). Above ~60 km/h a spin-blur disc fades in and the tyre texture is smeared round
the wheel so it never strobes backwards. Settings → Kamera → **G‘ildirak debug** shows axle lines and pivots.

Tyres (`src/cars/tyreVisuals.ts`, `src/data/tyres.ts`): lathe geometry (96/64/32 segments), sidewalls with the
invented brand **TURON** and the Uzbek compound name, compound colour ring, slick or grooved tread (normal map),
dirt and marbles blended in with wear. Five compounds — YUMSHOQ (red), O‘RTA (yellow), QATTIQ (white),
ORALIQ (green), YOMG‘IR (blue) — with dry/wet grip, wear rate and temperature window in `tyres.ts`. Choose them in
the Car Builder, the Quick Race setup or with **P** (pit menu, car stopped); the AI picks for the weather. The HUD
shows compound, wear and temperature; the tower shows every car's compound.

## Visuals
Grandstands with instanced crowds, catch fences, tyre walls, distance boards, flag-waving marshals, team-coloured
garages, sponsor boards, lamps/floodlights, skid marks and a rubbered-in line; per-theme skylines (domes & minarets,
city, skyscrapers, snowy peaks, dunes, forest), harbour water with yachts, bridges, tunnel; night sky with stars and
fireworks, wind-blown sand and heat haze, mist. Wet track (menu → Ob-havo): darker glossy asphalt, puddles, lower
grip, and a dry line that forms along the racing line over ~6 minutes. Shadows on High only; distant trees,
buildings, props and crowds are simplified or hidden on Low/Medium.

## Quick Race (AI)
Setup: track (built-in, custom or generated), 1–19 AI, 1/3/5/10 laps, difficulty Oson 88% / O‘rta 94% / Qiyin 98% /
Ekspert 100% of the ideal pace, aggression slider, grid position. Each track gets a minimum-curvature racing line and a
speed profile with braking points (cached; debug view G colours the line by target speed). Expert pace is calibrated per
track in a Web Worker to the track's Expert lap target (±0.5 s). AI uses the player's physics: pure pursuit with
speed-dependent look-ahead and PID speed control, slipstream, inside-line overtakes, one defensive move, avoidance,
recovery after spins, active aero (same rules as the player) and Hybrid Boost to attack/defend. The AI drives the
track's recommended Car Setup with small per-team variations.

## Time Trial — "Claude'ga qarshi"
Claude's ideal lap is simulated in a worker (cached per track) and recorded at 30 Hz. Ghost choice: Claude / your best /
none (or imported). Cyan ghost fades near the camera; live delta, sector deltas (green better, purple best ever),
ghost dot on the minimap. After each lap: sector table, speed graph and Uzbek tips per corner. Ghosts are saved in
localStorage and can be exported/imported as files.

## Cameras
All offsets in `src/camera/cameras.ts` (car frame: +Z forward, +Y up, ground under the centre). C cycles
Orqa (yaqin) → Orqa (uzoq) → T-kamera → Kokpit → Burun; the choice is remembered. The onboard cameras are
calibrated from the loaded car (`src/camera/onboard.ts`): the cockpit eye is the driver_helmet centre moved to the
visor (+8 cm forward, −2 cm), inside the helmet — the player's driver is on its own render layer that only the
cockpit camera skips; the TV pod sits 20 cm above the helmet and 40 cm behind its centre and rises in 2 cm steps
until no part of the helmet is in the picture. Fine offsets: Settings → Kamera → **Kamera kalibrlash** (live
sliders, "print" gives the values for `cameras.ts`). Cockpit extras: dark-carbon halo from inside, live wheel
display (gear, speed, delta, battery, rev LEDs) and gloves turning ±180° with the steering, real mirrors (render target, 30 Hz High / 15 Hz Medium / static on Low), head movement with G-forces
("Bosh harakati"). Settings → Kamera: FOV per camera, seat height/forward, head movement, shake. High quality adds a
radial speed blur above 200 km/h.

## Multiplayer (LAN, 2–8 o‘yinchi) — o‘qituvchi uchun qisqa yo‘riqnoma
1. O‘qituvchi kompyuterida (bir marta): `npm install`, so‘ng `npm run build`.
2. Serverni ishga tushiring: `npm run server`. Ekranda manzil chiqadi, masalan `http://192.168.1.10:3000`.
3. O‘quvchilar o‘sha Wi‑Fi/tarmoqda brauzerda shu manzilni ochadi → **Multiplayer** → ismini yozadi → **Ulanish**.
4. Kimdir **Xona yaratish** bosadi va 4 harfli kodni aytadi (masalan `KXRT`). Boshqalar **Xonaga qo‘shilish** →
   kodni yozadi yoki ro‘yxatdan xonani tanlaydi. Har kim rang tanlaydi; Car Builder’dagi mashinasi bilan chiqadi.
5. O‘quvchilar **Tayyorman!** bosadi. Xona egasi trassa, aylanalar sonini va AI bilan to‘ldirishni tanlab
   **Poygani boshlash** bosadi. Start chiroqlari hamma ekranda bir vaqtda o‘chadi.
6. Poygadan keyin natijalar chiqadi; **Yana bir poyga** xonani saqlab qoladi.

**Sinf rejimi:** xona yaratishda “Sinf rejimi” belgilansa, o‘qituvchi o‘zi haydamaydi — proyektorda katta jadval va
TV kamera ko‘rinadi (jadvaldagi ismni bosib mashinani tanlash mumkin, “Poygani tugatish” tugmasi bor).
Agar o‘quvchi uzilib qolsa, 10 soniya ichida qayta ulansa o‘rni saqlanadi, aks holda mashinasi yo‘qoladi.
Tarmoq ishlamasa: Windows Firewall 3000-portga ruxsat bersin; hamma bitta tarmoqda bo‘lsin.
Bir kishilik rejimlar serversiz ham to‘liq ishlaydi.

Technical: the server (`server/index.mjs`, Node + `ws`) is authoritative for rooms, lobby, loading, light timing, lap
counting via sector checkpoints, finish order and results; each client simulates its own car (the host also runs the AI
fill) and sends 20 Hz states that the server sanity-checks (top speed, teleports, progress rate). Remote cars use a
100 ms interpolation buffer with short extrapolation; contacts with them bounce only the local car. Clocks are synced
NTP-style from pings.

## Testing
Keyboard: ↑/W throttle, ↓/S brake (hold at standstill to reverse), ←→/AD steer, Shift/X up, Ctrl/Z down,
Space active aero (straight mode), E Hybrid Boost (+ overtake mode power), C camera, L racing line, G debug view,
T telemetry, R back to track, P pit, Esc pause.

```
npm run test:physics     # acceleration, top speed, braking, cornering vs the targets in carParams.ts
npm run test:collision   # Rapier + face colliders: the car stops < 10 cm from every visible barrier
```
