/**
 * Every camera setting in one place.
 *
 * The onboard cameras are calibrated from the loaded car model every time a car loads (carModel.ts →
 * calib): the cockpit eye comes from the driver_helmet node, the TV pod sits above and behind it and
 * rises until the helmet is out of the picture. The numbers here are the rules plus fine offsets, in
 * metres, in the car frame (+Z forward, +Y up, +X = the car's left). Tune them live with the
 * "Kamera kalibrlash" panel (Settings → Kamera) and paste the printed values back here.
 */
export const COCKPIT = {
  visorForward: 0.08,       // eye = helmet centre moved forward to the visor …
  eyeDown: 0.02,            // … and down a little
  offset: [0, 0, 0] as [number, number, number],   // calibration offset (m)
  pitchDeg: -2,
  fov: 58, fovMin: 50, fovMax: 75,        // vertical FOV (≈ 90° horizontal on 16:9)
  near: 0.02,
  haloColor: '#16181c',                   // dark carbon seen from inside
  seatRange: 0.08,                        // ± metres for the seat sliders
  head: {
    lateralPerG: 0.0075,  // m per g of lateral acceleration (towards the outside)
    lateralMax: 0.02,
    brakePerG: 0.006,     // m forward per g of braking
    brakeMax: 0.02,
    smoothing: 7,         // 1/s
    vibSpeed: 0.0012,     // m of vibration at 300 km/h
    vibKerb: 0.006,       // extra on kerbs / gravel
  },
  displayHz: 20,          // steering-wheel screen refresh
};

export const TCAM = {
  aboveHelmet: 0.20,      // m above the top of the helmet …
  behindHelmet: 0.40,     // … and behind its centre
  raiseStep: 0.02,        // raised in these steps while any part of the helmet is still in the picture
  maxRaise: 0.5,
  bodyClearance: 0.04,    // and kept this far above the bodywork (airbox) under it
  offset: [0, 0, 0] as [number, number, number],
  pitchDeg: -7,
  fov: 52, fovMin: 45, fovMax: 65,
  near: 0.05,
};

export const NOSE = {
  aheadOfAxle: 0.32,      // m ahead of the front axle, low on the nose
  aboveBody: 0.05,        // m above the nose surface
  pitchDeg: -2,
  fov: 60, fovMin: 50, fovMax: 75,
  near: 0.05,
};

export const CHASE = {
  // `back` is measured from the rear axle (≈1.59 m behind the car's centre), `lookAhead` from the centre,
  // so the whole car incl. the rear tyres stays in frame at the default FOV
  rearOffset: 1.59,
  near: { back: 5.5, up: 1.6, lookAhead: 4, lookUp: 0.75 },
  far: { back: 8, up: 2.4, lookAhead: 4, lookUp: 0.9 },
  fov0: 60, fovFast: 68, fastKmh: 330, fovMin: 50, fovMax: 75,
  spring: 70,          // position spring stiffness (1/s²)
  damping: 0.92,       // fraction of critical damping
  yawFollow: 5,        // 1/s, how quickly the camera swings behind the car
  wallMargin: 0.6,     // metres kept between the camera and a barrier
};

export const MIRRORS = {
  size: [256, 128] as const,
  hz: { high: 30, medium: 15, low: 0 },  // 0 = static texture
  fov: 52,
  // virtual camera looking backwards (car frame, m): just behind and above the rear wing — from the cockpit it
  // would only see the race car's closed bulkhead
  pos: [0, 1.15, -2.9] as const,
};

/** Speed effects (High quality only). */
export const SPEED_FX = {
  blurFromKmh: 200,
  blurFullKmh: 330,
  blurStrength: 0.022,  // radial sample spread at full speed
  clearRadius: 0.42,    // centre stays sharp
};

export const SWITCH_FADE_S = 0.25;
