import type { SurfaceType } from '../data/carSpec';

/**
 * Editable data-file format for a circuit.
 * Ranges called `from`/`to` are continuous control-point parameters
 * (0 = first point, 1 = second point, …). They are inclusive and may wrap past the end.
 */

/** Run-off kind a control point can carry (applies from that point to the next one that sets it). */
export type RunoffKind = 'grass' | 'gravel' | 'sand' | 'asphalt' | 'wall';

/**
 * One spline control point. Only x and z are required. Metadata is optional:
 * `w` and `bank` are interpolated between points that set them; run-off settings
 * stay in effect until another point changes them.
 */
export interface ControlPoint {
  x: number;
  y?: number;               // elevation in metres
  z: number;
  w?: number;               // asphalt width in metres (12–16 typical)
  bank?: number;            // banking in degrees; positive raises the LEFT edge, negative = off-camber for a left-hander
  runoff?: RunoffKind;      // both sides
  runoffL?: RunoffKind;
  runoffR?: RunoffKind;
  runoffWidth?: number;     // metres from kerb to barrier
  brake?: boolean;          // a braking zone starts at this point
  kerb?: boolean;           // force kerbs on (true) or off (false) until the next point
  label?: string;           // corner label shown in debug view, e.g. "T3"
  name?: string;            // corner name, e.g. "Ko'kaldosh Climb"
}

/** Runoff override for a range of control points. */
export interface RunoffZone {
  from: number;
  to: number;
  side: 'left' | 'right' | 'both' | 'outer';
  type: Exclude<SurfaceType, 'asphalt' | 'kerb' | 'line'>;
  width: number; // metres between kerb and barrier
}

export interface WidthZone { from: number; to: number; width: number }

export type WallStyle = 'tecpro' | 'concrete' | 'paxsa' | 'arcade' | 'tyres';
export interface WallZone { from: number; to: number; side: 'left' | 'right' | 'both'; style: WallStyle }

/** Special stretches: tunnel = covered and darker, echo = audio reverb, pigeons = flock trigger. */
export interface TrackZone { kind: 'tunnel' | 'echo' | 'pigeons' | 'trellis' | 'ariq' | 'stringLights'; from: number; to: number }

export interface Corner { label: string; name?: string; at: number }

export interface TrackObject {
  kind: 'grandstand' | 'billboard' | 'tower' | 'marshal';
  wooden?: boolean;
  at: number;               // fraction of lap (0..1)
  side: 'left' | 'right';
  length?: number;          // metres along track
  label?: string;
}

/** Free-standing scenery placed in world coordinates (x, z in metres; y follows the terrain). */
export interface Landmark {
  kind: string;
  x: number;
  z: number;
  rot?: number;             // radians around Y
  scale?: number;
  [extra: string]: unknown;
}

/** Scenery repeated along a stretch of track (control-point range), outside the barriers. */
export interface TrackDressing {
  kind: 'chinorRow' | 'bazaarRow' | 'crowdRow' | 'parkedCars' | 'cityBlocks' | 'mahallaHouses';
  from: number;
  to: number;
  spacing?: number;         // metres between items
  offset?: number;          // metres beyond the barrier
  side?: 'left' | 'right' | 'both';
  kindOf?: string;          // variant hint, e.g. 'carpets' for wall decoration only
}

export interface TrackEnvironment {
  skyTurbidity: number;
  skyRayleigh: number;
  sunElevation: number;     // degrees
  sunAzimuth: number;       // degrees
  sunColor?: string;
  fogColor: string;
  fogNear: number;
  fogFar: number;
  groundColor: string;
  groundColor2: string;
  groundTexture?: 'grass' | 'paving';
  ambient: number;
  skyLight?: string;
  sunIntensity: number;
  treeColor: string;
  treeDensity: number;      // 0..1
  treeStyle?: 'conifer' | 'broadleaf';
  lightsOn?: boolean;       // evening: string lights, illuminated domes, floodlights
  mountainColor?: string;
  night?: boolean;          // dark sky with stars instead of the daylight sky model
  mist?: number;            // 0..1 low-lying mist banks
}

export interface TimeOfDay { id: string; label: { uz: string; en: string }; env: TrackEnvironment }

export interface Gameplay {
  expertLapTarget: number;          // seconds for Expert AI
  recommendedSetup: 'balanced' | 'highDownforce' | 'lowDrag' | 'wet';
  tyreWear: 'low' | 'low-medium' | 'medium' | 'high';
  brakeWear: 'low' | 'medium' | 'high';
  safetyCarProbability: number;     // 0..1 per race
  rainChance: number;               // 0..1
}

export type TrackTheme = 'circuit' | 'chorsu' | 'samarqand' | 'harbour' | 'mountain' | 'night' | 'desert' | 'forest' | 'city';

/** Wing Boost zone as distances along the spline in metres (start may be larger than end when it crosses the line). */
export interface WingBoostRange { start: number; end: number }

export interface PitConfig {
  side?: 'left' | 'right' | 'auto';   // auto = outside of turn 1
  entryBefore?: number;               // at least this many metres of the lane before the start line
  /** @deprecated the lane now rejoins before turn 1 where the straight allows (kept for saved custom tracks) */
  exitAfterT1?: number;
  length?: number;                    // the lane's length, entry to exit (default 340 m)
  /** v61: extra lane before the original entry / after the original exit (default 250 m each) */
  entryExtension?: number;
  exitExtension?: number;
  /** v61: the lane's entry / exit at these lap distances instead (a real circuit's own positions) */
  entryAt?: number;
  exitAt?: number;
}

/**
 * Track-side data measured from a 3D model (scripts/track-measure). Distances along the lap are metres of
 * `length` (the measured lap) and are mapped onto the built spline by lap fraction.
 */
export interface MeasuredProfile {
  length: number;
  step: number;                       // metres between samples
  avgWidth?: number;                  // average drivable width (m), for the menu
  wallL: number[]; wallR: number[];   // centre → wall/fence distance (collision strips)
  shiftL?: number[]; shiftR?: number[];                          // how far the model's walls/fences are moved out
  asphaltL?: [number, number][]; asphaltR?: [number, number][];   // run-off that is asphalt (elsewhere concrete)
}

/** A pit lane measured from a 3D model instead of the procedural one. */
export interface MeasuredPit {
  side: 'left' | 'right';
  entry: number; exit: number;        // metres along the lap where the lane leaves / rejoins
  step: number;                       // metres between lane samples (from the entry)
  inner: number[]; outer: number[];   // lane edges as centre distances
  wallRuns: [number, number][];       // metres from the entry where a pit wall separates lane and track
  limit: [number, number];            // speed-limit lines, metres from the entry
  boxes: number;                      // team pit boxes (stop positions)
  boxFrom: number; boxTo: number;     // metres from the entry
}

/** The circuit's look comes from a GLB drawn as it is; physics never touches it. */
export interface TrackModel {
  url: string;
  yOffset?: number;                   // the model is placed this much up/down (track data heights match)
  credit: { title: string; author: string; url: string; license: string };
}

export interface TrackData {
  id: string;
  name: string;
  nameEn: string;
  country: string;
  theme: TrackTheme;
  description: { uz: string; en: string };
  /**
   * Closed centripetal Catmull-Rom spline. Either ControlPoint objects (x, y, z + metadata)
   * or the compact tuple form [x, z, elevation?].
   */
  points: (ControlPoint | [number, number, number?])[];
  width: number;               // default asphalt width in metres
  surfaceGrip?: number;        // track-wide grip multiplier (street circuits < 1)
  widthZones?: WidthZone[];
  kerbWidth?: number;
  kerbStyle?: 'red-white' | 'blue-white';
  defaultRunoff?: { type: RunoffZone['type']; width: number };
  runoff?: RunoffZone[];
  wallStyle?: WallStyle;
  wallZones?: WallZone[];
  zones?: TrackZone[];
  corners?: Corner[];
  /** Sector boundaries as lap fractions (start/finish is 0). Omit for three roughly equal sectors. */
  sectors?: [number, number];
  /** Wing Boost zones in metres along the spline (preferred). */
  wingBoost?: WingBoostRange[];
  /** Number of Wing Boost zones to place automatically on the longest straights when none are given. */
  wingBoostCount?: number;
  /** Older forms: [start, end] lap fractions or control-point parameters. */
  wingBoostZones?: [number, number][];
  sectorsAt?: [number, number];
  wingBoostAt?: [number, number][];
  pitSide?: 'left' | 'right';
  pit?: PitConfig;
  /** Opt-in: preserve custom circuits and legacy measured geometry. */
  roadUpgrade?: { extraWidth: number; pitExitExtension: number; kerbs: boolean };
  /**
   * Closed barriers (street circuits): no step in a barrier is left open — run-off ends taper into the next
   * barrier (at most `taper` m sideways per m along, default 0.3), the pit lane outer wall joins the ramp walls,
   * the pit wall ends in crash cushions, a ground skirt runs ≥ 6 m under every barrier, and tunnels are closed.
   */
  closedBarriers?: boolean | { taper?: number };
  objects?: TrackObject[];
  /** Automatically place grandstands, marshal posts and distance boards (default true). */
  autoTrackside?: boolean;
  landmarks?: Landmark[];
  dressing?: TrackDressing[];
  env: TrackEnvironment;
  timesOfDay?: TimeOfDay[];
  gameplay?: Gameplay;
  laps?: number;               // full race distance (default ≈ 305 km)
  profile?: MeasuredProfile;
  pitLane?: MeasuredPit;
  model?: TrackModel;
  landmarksModel?: TrackModel; // scenery only, no road or collision faces
  /** Wall colliders on the real barrier faces (model circuits): polylines [x0, z0, x1, z1, …], height in metres. */
  colliders?: { height: number; lines: number[][] };
}
