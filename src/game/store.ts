import type { SavedRace } from './raceSave';
import { lengthFromLaps } from './raceLength';
import { create } from 'zustand';
import type { Compound } from '../data/tyres';
import { load, save } from '../save/storage';
import { DEFAULT_RACE, type RaceSetup } from './race';
import { detectQuality } from './deviceTier';
import { TEAMS, MY_TEAM } from '../data/teams';

export type Screen = 'menu' | 'loading' | 'drive' | 'editor' | 'garage' | 'credits' | 'lobby' | 'training';
export type GameMode = 'practice' | 'timetrial' | 'race' | 'mp';
/** Time Trial opponent: Claude's ideal lap, own best, none, or an imported ghost ("imp:<index>"). */
export type TTGhost = 'claude' | 'best' | 'none' | `imp:${number}`;
export type CameraMode = 'chase' | 'chaseFar' | 'tcam' | 'cockpit' | 'nose' | 'tv';
export type Quality = 'low' | 'medium' | 'high';
export type Lang = 'uz' | 'en';

import type { StringKey } from '../i18n/strings';
import { DEFAULT_PHYSICS_LEVEL, getPhysicsLevel, isPhysicsLevel, type PhysicsLevel } from '../physics/physicsLevel';
export const CAM_KEYS: Record<CameraMode, StringKey> = { chase: 'cam.chase', chaseFar: 'cam.chaseFar', tcam: 'cam.tcam', cockpit: 'cam.cockpit', nose: 'cam.nose', tv: 'cam.tv' };
/** C key / camera button order. */
export const CAMERAS: CameraMode[] = ['chase', 'chaseFar', 'tcam', 'cockpit', 'nose', 'tv'];

export interface CamSettings {
  fov: { chase: number; tcam: number; cockpit: number; nose: number };
  seatY: number;      // m, cockpit seat up/down
  seatZ: number;      // m, cockpit seat forward/back
  headMove: boolean;  // "Bosh harakati"
  shake: number;      // 0..1 camera shake strength
}
export const DEFAULT_CAM: CamSettings = { fov: { chase: 60, tcam: 52, cockpit: 58, nose: 60 }, seatY: 0, seatZ: 0, headMove: true, shake: 1 };

export interface Settings {
  lang: Lang;
  /** "Fizika darajasi": Arcade / O'rta realistik / Simulyator (player and AI; in multiplayer the host's) */
  physicsLevel: PhysicsLevel;
  /** the one-time move to Fizika v2 (v50) is done */
  physicsV50?: boolean;
  /** the one-time move to the Monoposto-style touch layout (v52) is done */
  touchV52?: boolean;
  damageV53?: boolean;
  quality: Quality;
  /** "Tasvir aniqligi" (v52): render resolution on phones — auto (old, lowest), sharp (default), max (native) */
  sharpness?: Sharpness;
  /** v55 "HUD": full / compact (secondary info only when it changes or on a tap) / minimal */
  hudMode?: 'full' | 'compact' | 'minimal';
  /** v56 engine sound: the classic synth or the "2026 V6" tone measured from reference recordings */
  engineSound?: 'classic' | 'v2026' | 'v2026v2';
  engineV57?: boolean;
  camera: CameraMode;
  cam: CamSettings;
  /** traction: 0 off · 1 medium · 2 full; spinAssist = "Spin yordamchisi" */
  assists: { steering: boolean; braking: boolean; traction: 0 | 1 | 2; autoGear: boolean; racingLine: boolean; autoAero: boolean; spinAssist: boolean;
    /** "Avto gaz": the car accelerates by itself (touch players steer and brake) */
    autoThrottle?: boolean;
    /** "Avto tormoz": brakes by itself before corners */
    autoBrake?: boolean };
  /** on-screen touch controls ("Sensorli boshqaruv") and their layout */
  touch: TouchSettings;
  /** short vibrations: button presses, kerbs, wall impacts, gear shifts */
  haptics: boolean;
  /** the graphics level was picked automatically on the first launch (not chosen by the player yet) */
  qualityAuto?: boolean;
  ghost: boolean;
  showFps: boolean;
  volume: { master: number; engine: number; effects: number; music: number; menus: number };
  teamId: string;
  timeOfDay: string;
  debug: boolean;
  /** "Ishlash ko'rsatkichlari" (F3): FPS, frame-time graph, renderer statistics, spike log */
  perfOverlay: boolean;
  /** "G'ildirak debug": axle line and pivot per wheel */
  wheelDebug: boolean;
  /** "To'qnashuv debug": colliders red, barrier meshes blue, track edges white */
  collisionDebug: boolean;
  /** "Kamera kalibrlash" panel in the race view */
  camCalib: boolean;
  /** telemetry overlay (T): loads, slip, g-forces, aero */
  telemetry: boolean;
  /** "Aero debug": flap hinge axes and angles on every car */
  aeroDebug: boolean;
  /** "Balon fizikasi debug": slip angles, Ackermann, loads and friction circles of the focused car */
  tyreDebug?: boolean;
  /** "Poyga chizig'i debug": the old and new racing line around the car, turn-in / apex / exit and width used */
  lineDebug?: boolean;
  /** OVERTAKE (E / touch button): hold to use, or press once to switch on / off */
  overtakeToggle: boolean;
  weather: 'dry' | 'wet';
  /** damage: off ("O'chiq"), visual only ("Faqat vizual"), full ("To'liq": physics too) */
  damage: 'off' | 'visual' | 'light' | 'full';
  /** v58 race control: off = yellow flags only · real = the track's probability · many = every incident (testing) */
  safetyCar?: 'off' | 'real' | 'many';
  /** "Shina ajratmasi": a limited number of tyre sets per weekend per compound */
  tyreAllocation: boolean;
  /** "Shina yeyilishi": off · real (Soft ≈ 15–18 laps) · ×2 · ×3 (strategy in short races) */
  tyreWear: 'off' | 'real' | 'x2' | 'x3';
  /** the player's name (profile): driver 1 of "Mening jamoam", in the tower and the results */
  playerName: string;
  /** "Pit kamerasi": the player's own camera stays in the pit lane and at the stop, or the side camera at the box */
  pitCam: 'driver' | 'cinematic';
  /** "Ko'zgularda aks": the car's own small mirrors show a live rear image (an extra render pass; default off) */
  mirrorReflect: boolean;
}

/** "Shina yeyilishi" → wear multiplier. */
export const TYRE_WEAR_MUL: Record<Settings['tyreWear'], number> = { off: 0, real: 1, x2: 2, x3: 3 };

export const isTouch = typeof window !== 'undefined' && matchMedia('(pointer: coarse)').matches;

export type SteerType = 'buttons' | 'tilt' | 'slider';
export type Sharpness = 'auto' | 'sharp' | 'max';
export type TouchPreset = 'mono' | 'monoTilt' | 'classic' | 'tilt' | 'oneHand';
/** one on-screen control: centre as a fraction of the safe area, size factor (0.7 … 1.5) */
export interface CtlPos { x: number; y: number; s: number }
export interface TouchSettings {
  enabled: boolean;
  preset: TouchPreset;
  steer: SteerType;
  /** tilt: 0.5 … 2 (higher = less tilt for full lock), dead zone in degrees, calibrated centre (rad) */
  tiltSens: number;
  tiltDead: number;
  tiltCalib: number;
  /** 0.2 … 1 */
  opacity: number;
  /** positions moved in the layout editor, per preset */
  layouts: Partial<Record<TouchPreset, Record<string, CtlPos>>>;
}
export const DEFAULT_TOUCH: TouchSettings = {
  enabled: isTouch, preset: 'mono', steer: 'buttons', tiltSens: 1, tiltDead: 2, tiltCalib: 0, opacity: 0.75, layouts: {},
};

export const DEFAULT_SETTINGS: Settings = {
  lang: 'uz',
  quality: isTouch ? 'low' : 'medium',
  physicsLevel: getPhysicsLevel(),   // DEFAULT_PHYSICS_LEVEL (node test scripts: VGP_PHYSICS)
  camera: 'chase',
  cam: DEFAULT_CAM,
  assists: { steering: true, braking: true, traction: 2, autoGear: true, racingLine: true, autoAero: true, spinAssist: false, autoThrottle: false, autoBrake: false },
  touch: DEFAULT_TOUCH,
  haptics: true,
  ghost: true,
  showFps: false,
  volume: { master: 0.8, engine: 0.7, effects: 0.8, music: 0.5, menus: 0.6 },
  teamId: 'mine',
  timeOfDay: 'morning',
  debug: false,
  perfOverlay: false,
  wheelDebug: false,
  collisionDebug: false,
  camCalib: false,
  telemetry: false,
  aeroDebug: false,
  overtakeToggle: false,
  weather: 'dry',
  damage: 'light',
  tyreAllocation: false,
  tyreWear: 'real',
  playerName: 'O‘yinchi',
  pitCam: 'driver',
  mirrorReflect: false,
};

function loadSettings(): Settings {
  const s = load<Partial<Settings>>('settings', {});
  // first launch: pick the graphics level from the device (GPU, memory, cores, screen)
  const auto = s.quality === undefined ? detectQuality() : null;
  return {
    ...DEFAULT_SETTINGS, ...s,
    ...(auto ? { quality: auto, qualityAuto: true } : {}),
    // v50: Fizika v2 became the default — saves from before it (which could only hold 'mid' as their default) move to
    // v2 once; a level picked after that is kept
    physicsLevel: (s as { physicsV50?: boolean }).physicsV50 ? (isPhysicsLevel(s.physicsLevel) ? s.physicsLevel : DEFAULT_PHYSICS_LEVEL)
      : !isPhysicsLevel(s.physicsLevel) || s.physicsLevel === 'mid' ? DEFAULT_PHYSICS_LEVEL : s.physicsLevel,
    physicsV50: true,
    assists: (() => {
      const a = { ...DEFAULT_SETTINGS.assists, ...(s.assists ?? {}) };
      // older saves stored traction control as on/off
      const tc = a.traction as unknown;
      a.traction = tc === true ? 2 : tc === false ? 0 : ([0, 1, 2].includes(tc as number) ? (tc as 0 | 1 | 2) : 2);
      return a;
    })(),
    volume: { ...DEFAULT_SETTINGS.volume, ...(s.volume ?? {}) },
    // v52: the Monoposto-style layout became the default — the old default ("Klassik") moves to it once
    touch: (() => {
      const tch = { ...DEFAULT_TOUCH, ...(s.touch ?? {}), layouts: { ...(s.touch?.layouts ?? {}) } };
      if (!(s as { touchV52?: boolean }).touchV52 && tch.preset === 'classic') { tch.preset = 'mono'; tch.steer = 'buttons'; }
      return tch;
    })(),
    touchV52: true,
    // v53: "To'liq" took cars out at modest hits — the new default "Yengil" once for everybody
    ...(!(s as { damageV53?: boolean }).damageV53 && s.damage === 'full' ? { damage: 'light' as const } : {}),
    damageV53: true,
    // v57: "2026 V6" chosen in v56.1 was the fitted sound — now called "2026 V6 v2"
    ...(!(s as { engineV57?: boolean }).engineV57 && s.engineSound === 'v2026' ? { engineSound: 'v2026v2' as const } : {}),
    engineV57: true,
    cam: { ...DEFAULT_CAM, ...(s.cam ?? {}), fov: { ...DEFAULT_CAM.fov, ...(s.cam?.fov ?? {}) } },
    camera: CAMERAS.includes(s.camera as CameraMode) ? (s.camera as CameraMode) : 'chase',
    // teams that no longer exist (Tundra Racing became "Mening jamoam") → the player's own team
    teamId: TEAMS.some((t) => t.id === s.teamId) ? s.teamId! : MY_TEAM,
    tyreWear: (['off', 'real', 'x2', 'x3'] as const).includes(s.tyreWear as 'real') ? s.tyreWear! : 'real',
    pitCam: s.pitCam === 'cinematic' ? 'cinematic' : 'driver',
    mirrorReflect: s.mirrorReflect === true,
    playerName: typeof s.playerName === 'string' && s.playerName.trim() ? s.playerName.trim().slice(0, 24) : DEFAULT_SETTINGS.playerName,
  };
}

interface GameState {
  screen: Screen;
  mode: GameMode;
  trackId: string;
  paused: boolean;
  settingsOpen: boolean;
  panel: 'none' | 'generator' | 'daily' | 'race' | 'tt' | 'mp';
  raceSetup: RaceSetup;
  /** v58: a saved race to continue (set from the main menu, used once by the next race session) */
  pendingResume: SavedRace | null;
  /** compound fitted before a session (garage, race setup, pit menu) */
  tyreChoice: Compound;
  setTyreChoice: (c: Compound) => void;
  /** pit stop plan open (P, races: the tyres for the next stop) */
  pitMenu: boolean;
  setPitMenu: (b: boolean) => void;
  /** free practice: the car is in its garage, the garage menu is open */
  garageOpen: boolean;
  setGarageOpen: (b: boolean) => void;
  ttGhost: TTGhost;
  setRaceSetup: (p: Partial<RaceSetup>) => void;
  setTTGhost: (g: TTGhost) => void;
  /** Where to go when leaving a drive (editor test drives return to the editor). */
  returnTo: Screen;
  sessionId: number;      // bump to restart the driving session
  camera: CameraMode;
  settings: Settings;
  setTrack: (id: string) => void;
  setScreen: (s: Screen) => void;
  startSession: (mode: GameMode, trackId: string) => void;
  restart: () => void;
  setPaused: (p: boolean) => void;
  setSettingsOpen: (o: boolean) => void;
  setPanel: (p: GameState['panel']) => void;
  setReturnTo: (s: Screen) => void;
  cycleCamera: () => void;
  updateSettings: (patch: Partial<Settings>) => void;
  /** Car Setup screen: the track it edits, the mode to start afterwards (menu) or 'session' (pause menu) */
  setupScreen: { trackId: string; then: GameMode | 'session' | null } | null;
  openSetup: (trackId: string, then: GameMode | 'session' | null) => void;
  closeSetup: () => void;
  /** "Tugmalarni sozlash": the touch layout editor */
  layoutEditor: boolean;
  setLayoutEditor: (b: boolean) => void;
  /** Android back button on the main menu: "Chiqishni xohlaysizmi?" */
  exitAsk: boolean;
  setExitAsk: (b: boolean) => void;
  /** garage: show the active aero flaps open */
  garageAero: boolean;
  /** Car Builder: play the active aero open / close in a loop, and the X-ray view of the nose */
  garageAeroLoop: boolean;
  garageXRay: boolean;
  setGarageView: (v: { loop?: boolean; xray?: boolean }) => void;
  /** Car Builder "Ichki tuzilish": interior view, exploded view, group filter, selected part, hidden body panels */
  interior: { on: boolean; explode: boolean; filter: string | null; sel: number | null; hidden: string[]; /** building progress 0 … 1 (null = ready / not building) */ loading: number | null };
  setInterior: (v: Partial<GameState['interior']>) => void;
  setGarageAero: (b: boolean) => void;
}

export const useGame = create<GameState>((set, get) => ({
  screen: 'menu',
  mode: 'practice',
  // (v65: a saved choice of a circuit that is gone — "Oydin ko‘rfaz — 2016" — falls back to the 2026 one)
  trackId: ((id) => (id === 'marina_bay' ? 'moonlit_2026' : id))(load<string>('track', 'shamolgoh')),
  paused: false,
  settingsOpen: false,
  panel: 'none',
  returnTo: 'menu',
  pendingResume: null,
  raceSetup: (() => { const r = { ...DEFAULT_RACE, ...load<Partial<RaceSetup>>('race-setup', {}) }; if (!r.length) r.length = lengthFromLaps(r.laps); return r; })(),
  tyreChoice: load<Compound>('tyre', 'medium'),
  setTyreChoice: (tyreChoice) => { save('tyre', tyreChoice); set({ tyreChoice }); },
  pitMenu: false,
  setPitMenu: (pitMenu) => set({ pitMenu }),
  garageOpen: false,
  setGarageOpen: (garageOpen) => set({ garageOpen }),
  ttGhost: load<TTGhost>('tt-ghost', 'claude'),
  setRaceSetup: (p) => { const raceSetup = { ...get().raceSetup, ...p }; save('race-setup', raceSetup); set({ raceSetup }); },
  setTTGhost: (ttGhost) => { save('tt-ghost', ttGhost); set({ ttGhost }); },
  sessionId: 0,
  camera: loadSettings().camera,
  settings: loadSettings(),
  setTrack: (trackId) => { save('track', trackId); set({ trackId }); },
  setScreen: (screen) => set({ screen, paused: false }),
  startSession: (mode, trackId) => set({ mode, trackId, screen: 'loading', paused: false, camera: get().settings.camera }),
  restart: () => set((s) => ({ sessionId: s.sessionId + 1, paused: false })),
  setPaused: (paused) => set({ paused }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setPanel: (panel) => set({ panel }),
  setReturnTo: (returnTo) => set({ returnTo }),
  setupScreen: null,
  openSetup: (trackId, then) => set({ setupScreen: { trackId, then } }),
  closeSetup: () => set({ setupScreen: null }),
  layoutEditor: false,
  setLayoutEditor: (layoutEditor) => set({ layoutEditor }),
  exitAsk: false,
  setExitAsk: (exitAsk) => set({ exitAsk }),
  garageAero: false,
  garageAeroLoop: false,
  garageXRay: false,
  setGarageView: (v) => set((s) => ({ garageAeroLoop: v.loop ?? s.garageAeroLoop, garageXRay: v.xray ?? s.garageXRay })),
  interior: { on: false, explode: false, filter: null, sel: null, hidden: [], loading: null },
  setInterior: (v) => set((s) => ({ interior: { ...s.interior, ...v } })),
  setGarageAero: (garageAero) => set({ garageAero }),
  cycleCamera: () => {
    const camera = CAMERAS[(CAMERAS.indexOf(get().camera) + 1) % CAMERAS.length];
    // remember the last choice
    const settings = { ...get().settings, camera };
    save('settings', settings);
    set({ camera, settings });
  },
  updateSettings: (patch) => {
    const settings = { ...get().settings, ...patch };
    save('settings', settings);
    set({ settings });
  },
}));
