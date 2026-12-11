/**
 * A driving session: owns the mutable simulation (track, cars, timing, ghosts,
 * race control) outside React so the 60 Hz loop never triggers re-renders.
 * UI reads from it on its own animation frame.
 *
 * Every car is a RaceCar; cars[0] is always the local player. AI cars decide at
 * 20 Hz (15 Hz far away) and steer every physics tick; physics is the 60 Hz model
 * (AI cars far from the player: 30 Hz, see step()).
 */
import { RaceControl } from './raceControl';
import { raceCalib as levelCalib } from '../ai/racePace';
import { buildTrack, drivableLimit, type BuiltTrack } from '../tracks/buildTrack';
import { getTrackData } from '../tracks/registry';
import type { CarSpec } from '../data/carSpec';
import { summarize } from '../cars/parts';
import { playerBuild, awardPoints } from '../cars/garageSave';
import type { CarBuild } from '../cars/build';
import { createCarState, resetToTrack, driveCar, settleCar, nextEnergyMode, type CarInput, type CarModifiers, type CarState } from '../physics/carPhysics';
import { PhysicsWorld, physicsReady } from '../physics/world';
import { autoAeroWant } from '../physics/activeAero';
import { recommendedSetup, teamSetup, fuelLaps, FUEL_PER_KM, type CarSetup } from '../physics/setup';
import { currentSetup, specWithSetup, LapAnalyzer, type LapStats } from './setups';
import { LapTimer, PROFILE_STEP, type LapEvent } from './lapTimer';
import { drainActions, type DriverControls } from '../input/keyboard';
import { sampleControls } from '../input/controls';
import { getProfile, type AIProfile } from '../ai/profile';
import { setPhysicsLevel, type PhysicsLevel } from '../physics/physicsLevel';
import { loadBestLap, saveBestLap, load, save, type BestLapRecord } from '../save/storage';
import { useGame, TYRE_WEAR_MUL, type GameMode } from './store';
import type { StringKey } from '../i18n/strings';
import { getTeam, teamName, TEAMS } from '../data/teams';
import { teamBuild } from '../cars/build';
import { AIDriver, randomPersonality, type Difficulty } from '../ai/driver';
import { TYRES, compoundFor, flatSpotTyres, freshTyres, slideCondition, tyreBaseGrip, tyreGripW, updateTyres, type Compound } from '../data/tyres';
import { Race, makeRaceCar, aiLineup, gridOrder, type RaceCar, type RaceSetup } from './race';
import { GhostPlayer, hashTrack, saveGhost, GHOST_FORMAT, type GhostData } from './ghost';
import { LapTelemetry } from './lapTelemetry';
import { teamBox, inPitLane, inLimiterZone, atBox, garagePose, boxPose, posePath, pointAt, dsAlong, serviceAt, PIT_LIMIT, type PitBox, type PoseYaw } from './pit';
import { maxSteerAt } from '../physics/carPhysics';
import { garageRooms } from '../tracks/garages';
import { perfMark } from './perf';
import { garageScene } from '../tracks/scenery/Garage';
import { bayOffset } from '../tracks/garages';
import { applyImpact, damageMods, garageRepair, pitRepair, type ImpactKind } from '../physics/damage';
import { loadAllocation, saveAllocation, fitSet, returnSet, bestSet, type TyreSet } from './tyreSets';
import type { EnergyMode } from '../physics/carPhysics';

export const DT = 1 / 60;
const GHOST_HZ = 30;
const BOX_LOG = 12;
/** beyond this distance from the player an AI car is "far": decisions at 15 Hz, vehicle model at 30 Hz */
const FAR_M = 250;
const trackCache = new Map<string, BuiltTrack>();

export function getBuiltTrack(id: string) {
  let t = trackCache.get(id);
  if (!t) { t = buildTrack(getTrackData(id)); trackCache.set(id, t); }
  return t;
}
/** Forget a cached build (editor test drives rebuild the same id). */
export function invalidateBuiltTrack(id: string) { trackCache.delete(id); }

export interface Pose { x: number; y: number; z: number; yaw: number }
export interface HudMessage { id: number; key: StringKey; extra?: string; tone: 'info' | 'good' | 'warn' | 'bad'; until: number }

/** A completed Time Trial lap vs the ghost (comparison screen). */
export interface LapComparison {
  time: number; sectors: number[]; profile: number[]; speeds: number[]; valid: boolean;
  ghost: GhostData;
}

export interface SessionOptions {
  race?: RaceSetup;
  ghost?: GhostData | null;       // Time Trial opponent
  /** expert pace multiplier for AI (from the track simulation) */
  aiCalib?: number;
  seed?: number;
  /** multiplayer grid from the server (mode 'mp') */
  multiplayer?: MpSetup;
}

/** One car on a multiplayer grid. Local = my car or (host) my AI; everything else is remote. */
export interface MpCar { netId: string; slot: number; kind: 'player' | 'ai'; local: boolean; name: string; color: string; build: CarBuild }
export interface MpSetup {
  /** v58: this client is the room's host (decides yellow / VSC / SC) */
  isHost?: boolean;
  timeOfDay: string; physicsLevel?: PhysicsLevel; cars: MpCar[]; myNetId: string | null; laps: number; difficulty: Difficulty; seed: number }

/** damage settings with physical effects (and retirement): "Yengil" and "To'liq" */
const dmgPhysics = (s: string) => s === 'full' || s === 'light';

export class Session {
  readonly track: BuiltTrack;
  spec: CarSpec;
  /** the player's Car Setup on this track and its version (bumped on every change, for lap comparisons) */
  setup: CarSetup;
  setupVersion = 0;
  readonly timeOfDay: string | null;
  private assistProfile: AIProfile;
  /** practice / time trial laps with their setup version (balance hints, before/after comparison) */
  lapStats: LapStats[] = [];
  private analyzer: LapAnalyzer;
  /** v61 (test): the player's laps in free practice as telemetry (JSON download) */
  telemetry: LapTelemetry;
  /** The car the player drives (custom build or team car). */
  readonly build: CarBuild;
  readonly mode: GameMode;
  readonly trackHash: string;
  car: CarState;
  prev: Pose;
  render: Pose & { steer: number };
  input: CarInput = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
  controls: DriverControls = { throttle: 0, brake: 0, steer: 0, hybrid: false };
  timer: LapTimer;
  best: BestLapRecord | null;
  messages: HudMessage[] = [];
  private msgId = 0;
  private lastWingAvail = false;
  private beachedFor = 0;
  wallTime = 0;
  private aiSeenSc: CarState | null = null;
  private aiSeen = { n: -1, all: [] as { id: number; car: CarState; progress: number }[], lists: [] as { id: number; car: CarState; progress: number }[][], ctx: { others: [] as { id: number; car: CarState; progress: number }[], time: 0, started: false, far: false } };
  /** the scene is built and pre-warmed (shaders, textures, buffers): the loading curtain lifts and time starts */
  ready = false;
  frame = 0;
  /** far AI cars run the vehicle model at 30 Hz (tests switch it off to compare) */
  farHalfRate = true;
  /** Fireworks/celebration trigger (lap or race finish). */
  celebrate = 0;
  /** Track wetness 0..1 and dry-line progress 0..1 (grows over the session). */
  wet = 0;
  dryLine = 0;
  mods: CarModifiers;
  /** Optional non-keyboard driver (touch/gamepad in phase 3, autopilot for tests). */
  controller: ((s: Session) => DriverControls) | null = null;

  /** all cars; [0] = local player */
  cars: RaceCar[] = [];
  player: RaceCar;
  race: Race | null = null;
  /** Time Trial opponent ghost */
  ghost: GhostPlayer | null = null;
  comparison: LapComparison | null = null;
  // player lap recording (ghost + comparison)
  private rec: number[] = [];
  private recSpeeds: number[] = [];
  private recLast = -1;
  /** network hook: called after every physics tick (multiplayer sends state) */
  onTick: ((s: Session) => void) | null = null;
  /** network hook: remote cars are moved by the network layer before collisions */
  remoteUpdate: ((s: Session) => void) | null = null;
  /** classroom spectator (no car of its own) */
  readonly spectator: boolean = false;
  /** the session's random seed (grid, AI personalities) — a saved race is rebuilt with it */
  seed = 0;
  /** v58 race control: yellow flags, VSC, Safety car (races only) */
  rc: RaceControl | null = null;
  /** multiplayer host: sends the race-control state (set by mpSession) */
  rcSend?: (rc: RaceControl) => void;
  /**
   * Race: the player's car is out (too much damage, or stuck after a crash for more than 10 s): the reason for the
   * "Mashina jiddiy shikastlandi" screen; `watching` = the player chose to watch the rest of the race.
   */
  retire: { reason: string; reasonEn: string; at: number } | null = null;
  /**
   * Pit stop log (race): every step of the player's stop with the session time — request (P), pit entry, limiter,
   * the box ahead, stopped in the box, the crew's steps, release, lane exit. Printed in dev builds.
   */
  pitLog: { t: number; step: string; info?: string }[] = [];
  private pitWatch = { lane: false, lim: false, near: false, served: false };
  logPit(step: string, info?: string) {
    this.pitLog.push({ t: +this.wallTime.toFixed(2), step, info });
    if (this.pitLog.length > 200) this.pitLog.shift();
    if (import.meta.env?.DEV && !this.controller) console.info(`[pit ${this.wallTime.toFixed(2)} s] ${step}${info ? ' — ' + info : ''}`);
  }
  watching = false;
  /** v61 watching: the cameras follow the Safety car itself (chase / TV / in-car) */
  watchSc = false;
  /** v59 watching: simulation speed (1, 2, 4) and "show the results now" */
  timeScale = 1;
  resultsNow = false;
  /** v62: the race is over for this session — results are final, the simulation and the sound stop (no race left
   *  running in the background behind the results or after leaving) */
  ended = false;
  endRace() {
    const race = this.race;
    if (!race || this.ended) return;
    if (race.phase !== 'done') { race.phase = 'done'; race.doneAt = this.wallTime; }
    this.ended = true; this.watching = false; this.watchSc = false; this.timeScale = 1; this.resultsNow = true;
  }
  /** v59 two-compound rule (50 % / 100 % dry races): the compounds the player has raced on, a reminder, the check */
  readonly playerCompounds = new Set<string>();
  private compoundRule = { warned: 0, checked: false, wet: false };
  private checkCompoundRule() {
    const race = this.race, me = this.player, r = this.compoundRule;
    if (!race || !this.rc || r.checked || !race.started || this.mode !== 'race') return;
    const len = race.setup.length;
    if (len !== 'p50' && len !== 'p100') { r.checked = true; return; }
    const comp = me.tyres.compound;
    if (comp === 'inter' || comp === 'wet' || this.wet > 0.25) r.wet = true;
    if (!this.retire && !me.finished) { this.playerCompounds.add(comp); }
    const dry = [...this.playerCompounds].filter((c) => c === 'soft' || c === 'medium' || c === 'hard');
    if (r.wet || dry.length >= 2) { if (me.finished || this.retire) r.checked = true; return; }
    const left = race.setup.laps - me.timer.completedLaps.length;
    if (!me.finished && ((left <= 10 && r.warned === 0) || (left <= 3 && r.warned === 1))) { r.warned++; this.say('rule.twoCompounds', 'warn', undefined, 6); }
    if (me.finished) { r.checked = true; this.rc.addPenalty(me, this.wallTime, 30, 'rule.twoCompoundsPen'); }
    if (this.retire) r.checked = true;
  }
  /** v59: leave the race from the pause menu and watch it (the car parks in the pit lane / is taken away) */
  retireToWatch() {
    if (this.retire || this.spectator || !this.race) return;
    this.retire = { reason: 'Poygadan chiqdingiz', reasonEn: 'You left the race', at: this.wallTime };
    this.player.damage.retired = true;
    this.watching = true;
    this.watchNext(0, 'leader');
  }
  /** v59: the car the cameras follow while watching — the next / previous in the running order, the leader, the car
   *  right behind the Safety car, or the closest fight */
  watchNext(dir: number, pick?: 'leader' | 'sc' | 'battle') {
    const race = this.race;
    if (!race) return;
    const running = race.order.filter((rc) => !rc.cleared && !rc.damage.retired && rc !== this.player);
    if (!running.length) return;
    if (pick === 'leader') { this.focus = running[0]; return; }
    if (pick === 'sc') {
      const sc = this.rc?.sc;
      if (sc && sc.phase !== 'gone') {
        const L = this.track.length;
        let best = running[0], bd = Infinity;
        for (const rc of running) { const g = ((sc.car.s - rc.car.s) % L + L) % L; if (g < bd) { bd = g; best = rc; } }
        this.focus = best;
      } else this.focus = running[0];
      return;
    }
    if (pick === 'battle') {
      let best = running[0], bg = Infinity;
      for (let k = 1; k < running.length; k++) {
        const a = running[k - 1], b = running[k];
        if (a.finished || b.finished) continue;
        const g = b.gap - a.gap;
        if (g >= 0 && g < bg) { bg = g; best = b; }
      }
      this.focus = best;
      return;
    }
    const k = running.indexOf(this.focus);
    this.focus = running[((k < 0 ? 0 : k + dir) % running.length + running.length) % running.length];
  }
  private stuckFor = 0;
  /** the car the cameras and HUD follow (the player, or any car for a spectator) */
  focus!: RaceCar;
  /** Rapier collision world (walls + cars); null only if the WASM failed to load */
  world: PhysicsWorld | null = null;

  constructor(trackId: string, mode: GameMode, opts: SessionOptions = {}) {
    this.mode = mode;
    this.track = getBuiltTrack(trackId);
    this.trackHash = hashTrack(this.track.data);
    const st = useGame.getState();
    this.build = playerBuild(st.settings.teamId);
    this.setup = currentSetup(this.track.data);
    this.spec = specWithSetup(summarize(this.build.parts).spec, this.setup, this.track);
    this.analyzer = new LapAnalyzer(this.track);
    this.telemetry = new LapTelemetry(this.track);
    const racing = mode === 'race' || mode === 'mp';
    const mp = mode === 'mp' ? opts.multiplayer ?? null : null;
    this.timeOfDay = mp?.timeOfDay ?? null;
    // "Fizika darajasi": the player's setting (multiplayer: the host's) — every car, player and AI, uses it
    setPhysicsLevel(mp?.physicsLevel ?? st.settings.physicsLevel);
    if (mp) opts = { ...opts, race: { aiCount: 0, laps: mp.laps, difficulty: mp.difficulty, aggression: 0.5, start: 'pole' }, seed: mp.seed };
    const mine = mp?.cars.find((c) => c.netId === mp.myNetId) ?? null;
    /** classroom host: watches, drives nothing */
    this.spectator = !!mp && !mine;
    // practice starts from the grid; time trial starts on a flying lap; races on the grid
    const flying = mode === 'timetrial';
    let startS = this.track.length - (flying ? 420 : 45), startD = flying ? 0 : -2.5;
    const total = racing ? 1 + (opts.race?.aiCount ?? 0) : 1;
    const seed = opts.seed ?? Math.floor(Math.random() * 1e9);
    this.seed = seed;
    const playerSlot = mp ? (mine?.slot ?? 0) : racing && opts.race ? gridOrder(total, opts.race.start, seed) : 0;
    if (racing) { const g = this.track.grid[playerSlot]; startS = g.s; startD = g.d; }
    const team = getTeam(st.settings.teamId);
    this.player = makeRaceCar({
      id: 0, kind: 'player', name: mine?.name || st.settings.playerName || 'O‘yinchi', team: teamName(team, st.settings.lang), color: mine?.color ?? this.build.livery.primary,
      build: this.build, track: this.track, s: startS, d: startD,
    });
    if (mine) this.player.netId = mine.netId;
    this.player.teamId = st.settings.teamId;
    this.player.spec = this.spec;
    this.assistProfile = getProfile(this.track, this.spec, 0.86);
    this.player.setup = this.setup;
    this.car = this.player.car;
    if (flying) { this.car.u = 52; this.car.gear = 6; this.car.rpm = 10500; }
    // energy mode: races start in the setup's "Start energy mode" (MID by default); time trial in QUALY; free
    // practice leaves the garage in the garage menu's start mode (OFF for the out-lap by default)
    this.car.energyMode = racing ? this.setup.deploy : mode === 'practice' ? 3 : 2;
    this.prev = this.player.prev;
    Object.assign(this.prev, { x: this.car.x, y: this.car.y, z: this.car.z, yaw: this.car.yaw });
    this.render = this.player.render;
    Object.assign(this.render, this.prev, { steer: 0 });
    this.player.input = this.input;
    this.mods = this.player.mods;
    this.timer = this.player.timer;
    if (!this.spectator) this.cars.push(this.player);
    this.focus = this.player;

    if (mp) {
      const seed2 = opts.seed ?? 1;
      mp.cars.forEach((mc, k) => {
        if (mc.netId === mp.myNetId) return;
        const g = this.track.grid[Math.min(mc.slot, this.track.grid.length - 1)];
        const rc = makeRaceCar({ id: k + 1, kind: mc.local ? 'ai' : 'remote', name: mc.name, team: mc.build.name, color: mc.color, build: mc.build, track: this.track, s: g.s, d: g.d, setup: mc.local ? recommendedSetup(this.track.data) : undefined });
        rc.netId = mc.netId;
        if (mc.local) {
          rc.ai = new AIDriver({
            id: rc.id, car: rc.car, spec: rc.spec, track: this.track, difficulty: mp.difficulty,
            personality: randomPersonality(seed2 + k * 31), aggression: 0.5, calib: levelCalib(trackId, mp.difficulty) ?? opts.aiCalib ?? 1, seed: seed2 + k,
          });
        }
        this.cars.push(rc);
      });
      if (this.spectator && this.cars.length) this.focus = this.cars[0];
      this.race = new Race(this.track, opts.race!, this.cars, 0, seed);
      this.race.externalStart = true;
    } else if (racing && opts.race) {
      const lineup = aiLineup(opts.race.aiCount, st.settings.teamId);
      let slot = 0;
      lineup.forEach((seat, k) => {
        if (slot === playerSlot) slot++;
        const g = this.track.grid[Math.min(slot, this.track.grid.length - 1)];
        slot++;
        // the player's teammate drives the same livery as the player (number + 1)
        const build = seat.team.id === st.settings.teamId
          ? { ...teamBuild(seat.team, seat.idx), livery: { ...this.build.livery, number: (this.build.livery.number % 98) + 1, driver: seat.team.drivers[seat.idx].split(' ').pop()!.toUpperCase() } }
          : teamBuild(seat.team, seat.idx);
        const rc = makeRaceCar({ id: k + 1, kind: 'ai', name: seat.team.drivers[seat.idx], team: teamName(seat.team, st.settings.lang), color: build.livery.primary, build, track: this.track, s: g.s, d: g.d, setup: teamSetup(this.track.data, seat.team.id) });
        rc.teamId = seat.team.id;
        rc.ai = new AIDriver({
          id: rc.id, car: rc.car, spec: rc.spec, track: this.track, difficulty: opts.race!.difficulty,
          personality: randomPersonality(seed + k * 31), aggression: opts.race!.aggression, calib: levelCalib(trackId, opts.race!.difficulty) ?? opts.aiCalib ?? 1, seed: seed + k,
        });
        this.cars.push(rc);
      });
      this.race = new Race(this.track, opts.race, this.cars, 0, seed);
    }
    if (this.race) {
      this.rc = new RaceControl(this, { mirror: !!mp && !mp.isHost, seed: opts.seed ?? 1 });
      const rcRef = this.rc;
      this.race.penaltyOf = (id) => rcRef.penaltyOf(id);
    }

    if (physicsReady()) {
      this.world = new PhysicsWorld(this.track);
      for (const rc of this.cars) this.world.addCar(rc.car, rc.spec, rc.kind === 'remote');
    }

    // pit box / garage of the player's team; free practice starts in the garage
    this.pitBox = teamBox(this.track, Math.max(0, TEAMS.findIndex((tm) => tm.id === st.settings.teamId)));
    if (st.settings.tyreAllocation && !this.spectator) {
      this.tyreSets = loadAllocation(trackId);
      const set = bestSet(this.tyreSets, st.tyreChoice, null);
      if (set) { this.fittedSet = set.id; set.used = true; saveAllocation(trackId, this.tyreSets); }
    }
    this.nextCompound = st.tyreChoice;

    this.best = loadBestLap(trackId);
    this.wet = st.settings.weather === 'wet' ? 1 : 0;
    // tyres: the player's choice; the AI picks for the weather and the race length
    this.player.tyres = this.tyreSets && this.fittedSet !== null ? fitSet(this.tyreSets.find((x) => x.id === this.fittedSet)!) : freshTyres(st.tyreChoice);
    if (mode === 'practice') { this.setFuel(30); if (this.pitBox && !this.spectator) this.enterGarage(); }
    const laps = this.race?.setup.laps ?? 5;
    // "Shina yeyilishi": real wear (Soft ≈ 15–18 laps), or off / ×2 / ×3 — the same in every session and race length
    this.raceWear = TYRE_WEAR_MUL[st.settings.tyreWear] ?? 1;
    // (v58: a Grand Prix distance (50 / 100 %) is planned with a stop — the first stint's compound is chosen for about
    // half of it)
    const lenSet = this.race?.setup.length, stint1 = lenSet === 'p50' || lenSet === 'p100' ? Math.ceil(laps * 0.5) : laps;
    this.cars.forEach((rc, k) => { if (rc.kind === 'ai') rc.tyres = freshTyres(compoundFor(this.wet, stint1, seed + k * 7, Math.max(0.01, this.raceWear))); });
    // fuel (races): the player carries the setup's load; the AI fills up for the distance plus one lap
    if (racing) {
      const lapKm = this.track.length / 1000;
      for (const rc of this.cars) {
        if (rc.kind === 'remote') continue;
        // nobody carries more than the distance needs plus two laps (extra fuel would only be dead weight)
        const need = (laps + (rc === this.player ? 2 : 1)) * lapKm * FUEL_PER_KM;
        // (v58: the player too — fuel for the race distance + 2 laps; the setup's load is for practice / time trial)
        rc.fuel = Math.min(110, need);
        rc.mods.extraMass = rc.fuel;
      }
      void fuelLaps;
    }
    if (this.best && !racing) {
      this.timer.bestLap = this.best.time;
      this.timer.bestSectors = [...this.best.sectors];
      this.timer.bestProfile = Float32Array.from(this.best.profile);
    }
    if (mode === 'timetrial' && opts.ghost) this.ghost = new GhostPlayer(opts.ghost);
    void TEAMS;
  }

  /** tyre wear multiplier from the race length (1 = full race distance or no race) */
  raceWear = 1;
  /** OVERTAKE switched on by a press (toggle setting) */
  overtakeLatch = false;
  /** OVERTAKE touch button held (hold setting) */
  touchOvertake = false;

  /** Q / the mode button next to the battery: OFF → LOW → MID → QUALY → OFF (every session and mode). */
  cycleEnergyMode() {
    this.car.energyMode = nextEnergyMode(this.car.energyMode);
  }

  /** Touch OVERTAKE button: press / release. */
  overtakeButton(down: boolean) {
    if (useGame.getState().settings.overtakeToggle) { if (down) this.overtakeLatch = !this.overtakeLatch; }
    else this.touchOvertake = down;
  }

  say(key: StringKey, tone: HudMessage['tone'] = 'info', extra?: string, secs = 2.6) {
    this.messages = this.messages.filter((m) => m.key !== key);
    this.messages.push({ id: ++this.msgId, key, extra, tone, until: this.wallTime + secs });
    if (this.messages.length > 3) this.messages.shift();
  }

  /** One fixed 60 Hz tick. */
  step() {
    // v62: a finished race stands still behind its results (nothing runs in the background)
    if (this.ended) { drainActions(); return; }
    const race0 = this.race;
    if (race0 && this.mode !== 'mp' && !this.spectator) {
      const fin = race0.playerFinishedAt !== null && this.wallTime - race0.playerFinishedAt > 3 && !this.watching;
      const over = race0.phase === 'done' && race0.doneAt !== null && this.wallTime - race0.doneAt > 1.5;
      if (fin || over) { this.endRace(); return; }
    }
    const st = useGame.getState();
    const assists = st.settings.assists;
    this.wallTime += DT;
    this.frame++;

    // one-shot actions
    let shiftUp = false, shiftDown = false, wing = false;
    for (const a of drainActions()) {
      switch (a) {
        case 'shiftUp': shiftUp = true; break;
        case 'shiftDown': shiftDown = true; break;
        case 'wing': wing = true; break;
        case 'camera': st.cycleCamera(); break;
        // multiplayer never stops the simulation: the pause menu is only an overlay
        case 'pause': st.setPaused(true); if (this.mode !== 'mp') return; break;
        case 'reset': this.resetCar(); break;
        case 'pit': st.setPitMenu(!st.pitMenu); if (this.race && !st.pitMenu) this.logPit('request (P)', `compound ${this.nextCompound}`); break;
        case 'line': st.updateSettings({ assists: { ...assists, racingLine: !assists.racingLine } }); break;
        case 'debug': st.updateSettings({ debug: !st.settings.debug }); break;
        case 'telemetry': st.updateSettings({ telemetry: !st.settings.telemetry }); break;
        case 'energyMode': this.cycleEnergyMode(); break;
        case 'overtake': if (st.settings.overtakeToggle) this.overtakeLatch = !this.overtakeLatch; break;
      }
    }

    const w = this.player.mods.gripW;
    const grip = (this.player.mods.grip ?? 1) * (w ? Math.min(w[0], w[1], w[2], w[3]) : 1);
    this.controls = this.controller ? this.controller(this) :
      sampleControls(DT, this.car, this.track, Math.max(0.4, Math.min(1, grip)), this.assistProfile);
    // out of the race: the car stays where it stopped
    if (this.retire) this.controls = { throttle: 0, brake: 1, steer: 0, hybrid: false };
    const inp = this.input;
    inp.throttle = this.controls.throttle;
    inp.brake = this.controls.brake;
    inp.steer = this.controls.steer;
    if (this.race) this.pitAssist(inp);
    // OVERTAKE: held (E / touch button) or switched on and off; it switches itself off at 0 % and under braking
    if (this.overtakeLatch && (this.car.battery <= 0.001 || inp.brake > 0.1)) this.overtakeLatch = false;
    inp.hybrid = st.settings.overtakeToggle ? this.overtakeLatch : (this.controls.hybrid || this.touchOvertake);
    // active aero: Space toggles; the "Avto aero" assist opens it on straights and closes it before corners
    let aero = wing;
    if (assists.autoAero && !wing) {
      const c0 = this.car;
      // the assist only OPENS (with enough straight ahead); closing is the rules' job (zone end, brakes, crash)
      aero = !c0.wingOpen && c0.wingAvailable && autoAeroWant(this.track, c0.s, c0.u, false) && this.controls.brake < 0.1;
    }
    inp.shiftUp = shiftUp; inp.shiftDown = shiftDown; inp.wingBoost = aero; inp.wingSource = wing ? 'manual' : 'assist';

    if (this.mode === 'practice') {
      this.sessionLeft = Math.max(0, this.sessionLeft - DT);
      // (session summary, v54)
      const v = Math.hypot(this.car.u, this.car.v);
      if (v > this.topSpeed) this.topSpeed = v;
      this.distance += v * DT;
    }
    this.pitTick();

    const race = this.race;
    if (race && !race.externalStart) {
      if (race.updateLights(this.wallTime, this.car.time)) this.say('msg.go', 'good', undefined, 1.6);
    }
    const started = !race || race.started;

    // tyres: wetness under each car (the dry line grows over ~6 minutes), wear and temperature → grip
    for (const rc of this.cars) {
      if (rc.kind === 'remote') continue;
      const c = rc.car;
      let local = 0;
      if (this.wet > 0) {
        if (rc === this.player) this.dryLine = Math.min(1, this.dryLine + DT / 360);
        const offLine = Math.abs(c.d - this.track.racing.offset[c.trackIdx]);
        const onLine = 1 - Math.min(1, Math.max(0, (offLine - 0.8) / 1.8));
        local = this.wet * (1 - this.dryLine * onLine) * (1 - this.dryLine * 0.3);
      }
      if (!race || race.started) updateTyres(rc.tyres, DT, c, local, (rc.spec.tyreWear ?? 1) * this.raceWear);
      rc.mods.grip = tyreBaseGrip(rc.tyres, local);
      rc.mods.gripW = tyreGripW(rc.tyres, rc.mods.gripW ?? [1, 1, 1, 1]);
      // the AI feels its worn tyres: a little slower everywhere (speed ∝ √grip), so it doesn't fall off the cliff —
      // and its compound, cold tyres and the wet: speed ∝ √grip of the worst tyre (the profile is for grip 1)
      rc.mods.slideCond = slideCondition(rc.tyres, local);
      if (rc.ai) { const w = rc.mods.gripW, g = rc.mods.grip * Math.min(w[0], w[1], w[2], w[3]), sc = 0.9 + 0.1 * rc.mods.slideCond; rc.ai.tyreGrip = Math.sqrt(Math.max(0.4, Math.min(1.05, g))) * sc; rc.ai.gripRel = Math.sqrt(Math.max(0.4, Math.min(1.05, g / TYRES[rc.tyres.compound].dryGrip))) * sc; }
      flatSpotTyres(rc.tyres, DT, Math.abs(c.u), Math.max(c.lockF, c.lockR), Math.atan2(c.v, Math.max(1, Math.abs(c.u))));
      rc.mods.flatSpot = rc.tyres.flat ?? 0;
    }
    if (this.pitHold > 0) { this.pitHold -= DT; this.car.u = 0; this.car.v = 0; this.car.r = 0; }

    // AI decisions: 20 Hz near the player, 15 Hz far away (steering and pedals follow the plan every tick)
    const aiT0 = performance.now();
    const px = this.car.x, pz = this.car.z;
    // (the lists of "the other cars" are built once and reused: no allocation per plan — no garbage, no GC pauses)
    // (v61: the Safety car — on the track, in the pit lane or parked in its spot — is one more car the AI sees: it
    // follows it down the pit lane and never drives into it)
    // (parked in its spot — clear of the lane — it is left out: the AI took a standing car in the lane ahead for a hazard)
    const scS = this.rc?.sc;
    const scCar = scS && ((scS.phase !== 'gone' && scS.phase !== 'wait') || scS.park === 'driving') ? scS.car : null;
    if (this.aiSeen.n !== this.cars.length || this.aiSeenSc !== scCar) {
      this.aiSeen.n = this.cars.length;
      this.aiSeenSc = scCar;
      this.aiSeen.all = this.cars.map((o) => ({ id: o.id, car: o.car, progress: o.timer.progress }));
      const scE = scCar ? [{ id: -1, car: scCar, progress: 0 }] : [];
      this.aiSeen.lists = this.cars.map((rc) => [...this.aiSeen.all.filter((o) => o.car !== rc.car), ...scE]);
    }
    let fresh = false;
    for (let k = 0; k < this.cars.length; k++) {
      const rc = this.cars[k];
      if (!rc.ai || rc.cleared) continue;
      const far = (rc.car.x - px) ** 2 + (rc.car.z - pz) ** 2 > FAR_M * FAR_M;
      rc.far = far;
      const every = far ? 4 : 3;
      if ((this.frame + k) % every === 0) {
        if (!fresh) { fresh = true; for (let q = 0; q < this.cars.length; q++) { const e = this.aiSeen.all[q], o = this.cars[q]; e.car = o.car; e.progress = o.timer.progress; } }
        const ctx = this.aiSeen.ctx;
        ctx.others = this.aiSeen.lists[k]; ctx.time = this.wallTime; ctx.started = started; ctx.far = far;
        rc.ai.plan(ctx, DT * every);
      }
      rc.ai.control(DT, rc.input);
    }
    perfMark.ai(performance.now() - aiT0);

    // physics for every local car: our vehicle model sets the velocities, Rapier moves the bodies and resolves
    // wall / car contacts, then each car is placed on the track again
    const clock0 = this.car.time;
    const moving: RaceCar[] = [];
    for (const rc of this.cars) {
      if (rc.kind === 'remote') continue;
      const c = rc.car;
      rc.prev.x = c.x; rc.prev.y = c.y; rc.prev.z = c.z; rc.prev.yaw = c.yaw;
      if (!started) {
        // on the grid: engine revs only, the car stays put
        c.time += DT;
        c.u = 0; c.v = 0; c.r = 0;
        c.rpm += ((rc.input.throttle > 0.1 ? 4000 + rc.input.throttle * 7500 : 4000) - c.rpm) * 0.15;
        continue;
      }
      if (rc.scripted) continue;
      if (rc === this.player && this.pitPhase === 'service') { c.u = 0; c.v = 0; c.r = 0; c.time += DT; continue; }
      // AI pit stop at the box: the crew changes the tyres while the car stands on the jacks
      if (rc.ai?.pit?.phase === 'stop') {
        c.u = 0; c.v = 0; c.r = 0; c.time += DT;
        if (!rc.svc || this.serviceTick(rc)) { rc.ai.pit.phase = 'out'; rc.lift = 0; rc.wheelsOff = 0; }
        continue;
      }
      rc.prevS = c.s; rc.t0 = c.time;
      rc.mods.wet = this.wet * (1 - this.dryLine * 0.5);
      // pit limiter: 80 km/h between the speed-limit lines in the pit lane (no aero, no OVERTAKE)
      const limited = inLimiterZone(this.track, c);
      if (rc === this.player) this.limiter = limited;
      {
        if (limited) {
          if (c.u > PIT_LIMIT - 0.4) rc.input.throttle = 0;
          if (c.u > PIT_LIMIT + 1.5) rc.input.brake = Math.max(rc.input.brake, 0.35);
          rc.input.wingBoost = false; rc.input.hybrid = false;
        }
      }
      // far AI cars (out of sight, > FAR_M from the player): the vehicle model at 30 Hz — every other tick one
      // double step; in between the car rolls on with its velocities (Rapier still moves and collides it at 60 Hz).
      // Not at low speed, off the asphalt or in the pit lane (the model needs its 60 Hz there).
      const half = this.farHalfRate && rc.far && !!rc.ai && c.u > 25 && !c.offTrack && !rc.ai.pit;
      if (half && (this.frame + rc.id) % 2 === 1) { c.time += DT; moving.push(rc); continue; }
      driveCar(c, rc.input, half ? DT * 2 : DT, this.track, rc.spec, rc.kind === 'player' ? assists : (rc.ai?.assists ?? AI_ASSISTS), rc.mods);
      if (half) c.time -= DT;
      moving.push(rc);
      // fuel burns with distance and throttle; the car gets lighter, and an empty tank leaves only limp power
      if ((this.race || this.mode === 'practice') && rc.fuel > 0) {
        rc.fuel = Math.max(0, rc.fuel - (Math.max(0, c.u) * DT / 1000) * FUEL_PER_KM * (0.35 + 0.65 * c.throttle));
        rc.mods.extraMass = rc.fuel;
        if (rc.fuel === 0) { rc.mods.power = 0.25; if (rc === this.player) this.say('msg.fuelOut', 'bad', undefined, 4); }
      }
      if (rc === this.player && !this.race && this.timer.lap > 0) this.analyzer.sample(c, rc.input.steer, DT, rc.spec.maxRpm);
      // v61 (test): free practice — every lap's telemetry for the JSON download
      if (rc === this.player && this.mode === 'practice' && this.timer.lap > 0) this.telemetry.sample(c, rc.input.steer, rc.tyres);
    }
    this.remoteUpdate?.(this);
    if (this.world) this.world.step();
    else for (const rc of moving) {
      const c = rc.car;
      c.yaw += c.r * DT;
      const sy = Math.sin(c.yaw), cy = Math.cos(c.yaw);
      c.x += (c.u * sy + c.v * cy) * DT; c.z += (c.u * cy - c.v * sy) * DT;
    }
    for (const rc of moving) {
      const c = rc.car;
      settleCar(c, this.track, DT);
      this.keepInWorld(rc);
      this.damageTick(rc);
      // pit lane: the timing line runs across it; entering it during a lap makes that lap an in-lap, a lap that
      // starts in it is an out-lap; driving in the lane is not "off track"
      const inPit = inPitLane(this.track, c);
      rc.timer.inPitNow = inPit;
      if (inPit && !rc.wasInPit && rc.timer.lap > 0) rc.timer.enteredPit = true;
      rc.wasInPit = inPit;
      rc.timer.tyre = rc.tyres.compound;
      const lap0 = rc.timer.lap;
      // timing (track limits: all four wheels off; never in the pit lane)
      if (c.offTrack && !inPit && rc.timer.valid && rc.timer.lap > 0) {
        rc.timer.invalidate();
        if (rc === this.player) this.say('msg.invalid', 'bad');
      }
      const events = rc.timer.update(rc.prevS, c.s, rc.t0, DT);
      // left the garage and reached the line on the track: the out-lap row (it has no lap time of its own)
      if (rc === this.player && lap0 === 0 && rc.timer.lap === 1 && this.outLapFrom !== null) {
        if (!rc.timer.startedInPit) rc.timer.completedLaps.push({ time: c.time - this.outLapFrom, valid: true, sectors: [], kind: 'out', tyre: rc.tyres.compound });
        this.outLapFrom = null;
      }
      for (const e of events) this.onTimingEvent(rc, e);
    }
    this.checkBox();
    if (race) this.watchPit();
    if (race?.started) this.aiPits(race);
    if (race?.started) this.checkRetire();
    race?.update(this.wallTime);
    // v58 race control: flags, VSC, Safety car — no OVERTAKE / straight mode while the race is neutralised
    if (race && this.rc) {
      this.rc.tick(DT);
      if (this.rc.neutralised) for (const rc of this.cars) { rc.mods.overtake = false; rc.mods.wingAllowed = false; if (rc.car.wingOpen && rc.kind !== 'remote') rc.car.wingOpen = false; }
      if (this.rcSend && this.frame % 15 === 0) this.rcSend(this.rc);
      this.checkCompoundRule();
      // v59: the gear cap (VSC 3rd, Safety car 7th until the queue)
      for (const rc of this.cars) if (rc.kind !== 'remote') rc.mods.maxGear = this.rc.gearCap(rc.id);
    }
    if (race?.overtakeEvents.length) {
      if (race.overtakeEvents.includes(this.player.id)) this.say('msg.overtake', 'good', undefined, 2.6);
      race.overtakeEvents.length = 0;
    }

    // player lap recording (ghost samples at 30 Hz, speed every 10 m)
    const c = this.car;
    if (this.timer.lap > 0) {
      const lt = this.timer.current(c.time);
      const f = Math.floor(lt * GHOST_HZ);
      if (f !== this.recLast) {
        this.recLast = f;
        this.rec.push(+lt.toFixed(3), +c.x.toFixed(3), +c.y.toFixed(3), +c.z.toFixed(3), +c.yaw.toFixed(4), +c.u.toFixed(2), c.gear);
      }
      const dist = this.timer.progress - (this.timer.lap - 1) * this.track.length;
      const k = Math.floor(dist / PROFILE_STEP);
      if (k >= 0 && this.recSpeeds[k] === undefined) this.recSpeeds[k] = +c.u.toFixed(2);
    }
    void clock0;

    // wing boost hint
    if (c.wingAvailable && !this.lastWingAvail && !c.wingOpen) this.say('msg.wingReady', 'good', undefined, 1.6);
    this.lastWingAvail = c.wingAvailable;

    // beached → automatic recovery
    if (c.beached && this.pitPhase === 'track') {
      if (this.beachedFor === 0) this.say('msg.beached', 'warn', undefined, 2.2);
      this.beachedFor += DT;
      if (this.beachedFor > 2) { this.resetCar(); this.beachedFor = 0; }
    } else this.beachedFor = 0;

    this.messages = this.messages.filter((m) => m.until > this.wallTime);
    this.onTick?.(this);
  }

  private onTimingEvent(rc: RaceCar, e: LapEvent) {
    if (e.kind !== 'lap') return;
    if (this.race) {
      const res = this.race.onLap(rc, e.time, e.valid, this.wallTime);
      if (res.fastest && this.race.started && rc.timer.completedLaps.length > 0) this.say('msg.fastestLap', 'good', `${rc.short} ${e.time.toFixed(3)}`, 2.6);
      if (rc !== this.player) return;
      if (res.finished) { this.celebrate++; this.say('msg.finished', 'good', `P${rc.position}`, 4); }
      else this.say('msg.lapComplete', e.valid ? 'info' : 'bad', `${Math.min(this.race.setup.laps, rc.timer.completedLaps.length + 1)}/${this.race.setup.laps}`, 2.4);
      this.resetRecording();
      return;
    }
    if (rc !== this.player) return;
    const t = this.timer;
    this.celebrate++;
    // setup feedback: lap stats with the setup version, and a balance hint in practice
    const lastSectors = t.completedLaps[t.completedLaps.length - 1]?.sectors ?? [];
    const stats = this.analyzer.finish(this.setupVersion, e.time, e.valid, lastSectors);
    if (this.mode === 'practice') this.telemetry.finish({ lapNumber: t.completedLaps.length, time: e.time, valid: e.valid, sectors: lastSectors, setup: this.setup, car: this.build.name });
    this.lapStats.push(stats);
    if (this.lapStats.length > 30) this.lapStats.shift();
    if (this.mode === 'practice') this.say(stats.hints[0], stats.hints[0] === 'hint.balanced' ? 'good' : 'info', undefined, 7);
    if (e.valid && this.track.data.id.startsWith('daily:')) {
      const key = 'daily-lb:' + this.track.data.id.slice(6);
      const list = load<DailyEntry[]>(key, []);
      list.push({ time: e.time, at: new Date().toISOString(), teamId: useGame.getState().settings.teamId });
      list.sort((a, b) => a.time - b.time);
      save(key, list.slice(0, 10));
    }
    const lapSamples = this.rec.slice();
    const lapSpeeds = Array.from({ length: Math.ceil(this.track.length / PROFILE_STEP) + 1 }, (_, k) => this.recSpeeds[k] ?? 0);
    const sectors = (t.completedLaps[t.completedLaps.length - 1]?.sectors ?? [0, 0, 0]) as [number, number, number];
    const profile = t.lastProfile ? Array.from(t.lastProfile, (v) => Math.round(v * 1000) / 1000) : [];
    const isBest = e.valid && (t.bestLap === null || e.time < t.bestLap);
    if (e.valid && (t.sessionBest === null || e.time < t.sessionBest)) t.sessionBest = e.time;
    if (isBest) {
      t.bestLap = e.time;
      t.bestProfile = t.lastProfile ? Float32Array.from(t.lastProfile) : null;
      // legacy 20 Hz ghost kept for older saves; the 30 Hz ghost goes to the ghost store
      const legacy: number[] = [];
      for (let k = 0; k < lapSamples.length; k += 7 * 3 / 2) {
        const j = Math.floor(k / 7) * 7;
        legacy.push(lapSamples[j + 1], lapSamples[j + 2], lapSamples[j + 3], lapSamples[j + 4]);
      }
      const rec: BestLapRecord = { time: e.time, sectors, profile, ghost: legacy, teamId: useGame.getState().settings.teamId, date: new Date().toISOString() };
      this.best = rec;
      saveBestLap(this.track.data.id, rec);
      saveGhost(this.playerGhost(e.time, sectors, profile, lapSpeeds, lapSamples));
      this.say('msg.newBest', 'good', undefined, 3.2);
      awardPoints(25);
      this.say('msg.points', 'good', '+25', 3.2);
    } else {
      this.say('msg.lapComplete', e.valid ? 'info' : 'bad', String(t.completedLaps.length), 2.4);
      if (e.valid) { awardPoints(10); this.say('msg.points', 'good', '+10', 2.4); }
    }
    if (this.mode === 'timetrial' && this.ghost) {
      this.comparison = { time: e.time, sectors, profile, speeds: lapSpeeds, valid: e.valid, ghost: this.ghost.data };
    }
    this.resetRecording();
  }

  private resetRecording() { this.rec = []; this.recSpeeds = []; this.recLast = -1; }

  /** The player's lap as a shareable ghost. */
  playerGhost(time: number, sectors: number[], profile: number[], speeds: number[], samples: number[]): GhostData {
    return {
      format: GHOST_FORMAT, v: 2, kind: 'player', trackId: this.track.data.id, trackHash: this.trackHash,
      trackName: this.track.data.name, driver: this.build.livery.driver || 'O‘YINCHI', car: this.build.name,
      time, sectors, profile, speeds, samples, date: new Date().toISOString(), setup: { ...this.setup },
    };
  }

  /** Pit stop: fresh tyres of any compound. The car has to be (almost) stopped; races cost a short hold. */
  pitHold = 0;

  /* ------------------------------------------------------------------ pit lane, pit box, garage */

  /** the player's pit box / garage (null: the circuit has no pit lane) */
  pitBox: PitBox | null = null;
  /** 'track' = driving (also in the pit lane); 'garage' = in the garage (menu open); 'leaving' / 'returning' =
   *  scripted moves between garage and pit box; 'service' = race pit stop at the box */
  pitPhase: 'track' | 'garage' | 'leaving' | 'returning' | 'service' = 'track';
  private pitAnim = { t: 0, dist: 0, path: null as ReturnType<typeof posePath> | null, from: null as PoseYaw | null };
  /** a race stop at the box is done and the car hasn't left it yet */
  private boxServed = false;
  /** race pit stop: time left at the box, total, what is being done */
  pitService = { left: 0, total: 0, wing: false };
  /** P menu (races): tyres for the next stop */
  nextCompound: Compound = 'medium';
  /** ERS mode when leaving the garage (garage menu "Start ERS"; out-lap default OFF) */
  startErs: EnergyMode = 3;
  /** the pit limiter is working (HUD) */
  limiter = false;
  /** free practice clock (s left; keeps running in the garage) */
  sessionLeft = 60 * 60;
  /** practice summary: the fastest speed and the distance driven (m/s, m) */
  topSpeed = 0;
  summaryShown = false;
  distance = 0;
  /** tyre allocation (setting "Shina ajratmasi"): the sets and the one fitted */
  tyreSets: TyreSet[] | null = null;
  fittedSet: number | null = null;
  /** time the car left the garage (out-lap row before the first crossing of the line) */
  private outLapFrom: number | null = null;
  private dmgRand = mulberry32(7);

  /** the camera shows the garage (car in it, pushed in, or still rolling out of it) */
  get garageView() { return this.pitPhase === 'garage' || this.pitPhase === 'returning' || (this.pitPhase === 'leaving' && this.pitAnim.t < 3.4); }

  /** index of the player's garage in the garage row (for the interior's mechanics), −1 = none */
  private get garageIndex() {
    if (!this.pitBox) return -1;
    return garageRooms(this.track).findIndex((r) => Math.abs(r.s - this.pitBox!.s) < 1);
  }
  /** a garage room exists (procedural pits); model circuits use the pit box as the "garage" */
  private get hasGarage() { return this.garageIndex >= 0; }

  /** Put the car into its garage: on stands, blankets on, no physics; the garage menu opens. */
  enterGarage() {
    const box = this.pitBox;
    if (!box) return;
    const c = this.car, pose = this.hasGarage ? garagePose(this.track, box) : boxPose(this.track, box);
    this.world?.removeCar(c);
    this.player.scripted = true;
    c.x = pose.x; c.z = pose.z; c.yaw = pose.yaw; c.u = 0; c.v = 0; c.r = 0; c.trackIdx = -1;
    settleCar(c, this.track, 0);
    Object.assign(this.prev, { x: c.x, y: c.y, z: c.z, yaw: c.yaw });
    this.player.lift = 0.11; this.player.blankets = true;
    this.pitPhase = 'garage';
    garageScene.carIn = this.garageIndex;
    // the player's bay (bay 0) in the room's own x (the room's x runs against the lap on the left side)
    garageScene.carX = -box.side * bayOffset(0);
    // repairs, fresh tyre temperatures (blankets), the fitted set's wear back into the allocation
    garageRepair(this.player.damage);
    if (this.tyreSets) { returnSet(this.tyreSets, this.fittedSet, this.player.tyres); saveAllocation(this.track.data.id, this.tyreSets); }
    this.player.tyres.temp = 80; this.player.tyres.tempW = [80, 80, 80, 80];
    this.limiter = false;
    useGame.getState().setGarageOpen(true);
  }

  /** Garage menu: fit a compound (practice / qualifying: tyres are changed only here). */
  fitTyres(c: Compound, setId?: number) {
    if (this.pitPhase !== 'garage') return false;
    if (this.tyreSets) {
      const set = setId !== undefined ? this.tyreSets.find((x) => x.id === setId) : bestSet(this.tyreSets, c, null);
      if (!set) { this.say('msg.noSets', 'warn'); return false; }
      returnSet(this.tyreSets, this.fittedSet, this.player.tyres);
      this.player.tyres = fitSet(set); this.fittedSet = set.id; set.used = true;
      saveAllocation(this.track.data.id, this.tyreSets);
    } else this.player.tyres = freshTyres(c);
    this.player.tyres.temp = 80; this.player.tyres.tempW = [80, 80, 80, 80];
    useGame.getState().setTyreChoice(c);
    return true;
  }
  /** Garage menu: fuel load for the run (kg). */
  setFuel(kg: number) { this.player.fuel = Math.max(0, Math.min(110, kg)); this.player.mods.extraMass = this.player.fuel; }

  /** "Trassaga chiqish": blankets off, the car is lowered, a mechanic waves it out, it drives into the lane. */
  leaveGarage() {
    if (this.pitPhase !== 'garage' || !this.pitBox) return;
    useGame.getState().setGarageOpen(false);
    const box = this.pitBox, t = this.track;
    const from = this.hasGarage ? garagePose(t, box) : boxPose(t, box);
    const lane = pointAt(t, box.s + 20, box.side * (t.pit!.center[box.i] - 1.4));
    const to: PoseYaw = { x: lane.x, z: lane.z, yaw: lane.yaw };
    this.pitAnim = { t: 0, dist: 0, path: posePath(from, to, this.hasGarage ? 7 : 5), from };
    this.pitPhase = 'leaving';
    this.player.blankets = true;
  }

  /** Scripted pit moves, every tick. */
  private pitTick() {
    const rc = this.player, c = this.car, a = this.pitAnim;
    if (this.pitPhase === 'leaving' && a.path) {
      a.t += DT;
      // 0–1.2 s blankets off, the car comes down; 1.2–2.0 s the mechanic waves it out; then it rolls out
      if (a.t > 0.3) rc.blankets = false;
      rc.lift = Math.max(0, 0.11 * (1 - a.t / 1.2));
      if (a.t < 2.0) { c.u = 0; return; }
      const v = Math.min(9, 1.5 + (a.t - 2.0) * 3.2);
      a.dist += v * DT;
      const p = a.path.at(a.dist / a.path.length);
      c.x = p.x; c.z = p.z; c.yaw = p.yaw; c.u = v; c.v = 0; c.r = 0; c.rpm = 6500; c.gear = 1; c.time += DT;
      settleCar(c, this.track, DT);
      if (a.dist >= a.path.length) {
        // into the lane: physics on, the limiter holds 80 km/h, ERS in the garage's start mode
        rc.scripted = false;
        this.world?.addCar(c, rc.spec);
        this.pitPhase = 'track';
        garageScene.carIn = -1;
        c.energyMode = this.startErs;
        this.timer.resetToLine(c.s);
        this.outLapFrom = c.time;
        this.say('msg.outLap', 'info', undefined, 3);
      }
      return;
    }
    if (this.pitPhase === 'returning' && a.path && a.from) {
      a.t += DT;
      // first stop in the box (0.6 s), then the mechanics push the car back into the garage
      if (a.t < 0.6) {
        const k = a.t / 0.6, b = a.path.at(1);
        c.x = a.from.x + (b.x - a.from.x) * k; c.z = a.from.z + (b.z - a.from.z) * k;
        c.u = 0;
        settleCar(c, this.track, DT);
        return;
      }
      a.dist += 1.6 * DT;
      const p = a.path.at(1 - a.dist / a.path.length);
      c.x = p.x; c.z = p.z; c.yaw = p.yaw; c.u = -1.6; c.v = 0; c.r = 0; c.rpm = 0;
      settleCar(c, this.track, DT);
      if (a.dist >= a.path.length) this.enterGarage();
      return;
    }
    if (this.pitPhase === 'service') {
      const sv = this.pitService;
      c.u = 0; c.v = 0; c.r = 0;
      const done = !rc.svc || this.serviceTick(rc);
      sv.left = rc.svc ? Math.max(0, sv.total - rc.svc.t) : 0;
      if (done) {
        this.pitPhase = 'track'; rc.lift = 0; rc.wheelsOff = 0; this.boxServed = true;
        this.logPit('release', `stationary ${sv.total.toFixed(1)} s, ${this.player.tyres.compound} ${(this.player.tyres.wear * 100).toFixed(0)} % wear`);
        this.say('msg.pitDone', 'good', `${sv.total.toFixed(1)} s`, 2.6);
      }
    }
  }

  /**
   * AI race strategy: one more stop when the tyres won't reach the flag (worn past ~85 % by the end, or past 78 %
   * now) and at least two laps are left; a new compound for the rest of the race. At the box the tyres are changed
   * (≈ 2.4 s on the jacks) and the car drives out of the lane.
   */
  private aiPits(race: Race) {
    const t = this.track;
    if (!t.pit) return;
    for (const rc of this.cars) {
      const ai = rc.ai;
      if (!ai || rc.finished || rc.damage.retired) continue;
      if (ai.pit) {
        if (ai.pit.phase === 'in' && atBox(t, rc.car, ai.pit.box)) {
          const left = race.setup.laps - rc.timer.completedLaps.length;
          const wingT = pitRepair(rc.damage);
          // the new set goes on at "new wheels on" (the crew's timeline), not on arrival
          // (v59: a Grand Prix distance in the dry — the first stop always changes the compound: the two-compound rule)
          let nextC = compoundFor(this.wet, left, rc.id * 13 + 5, Math.max(0.01, this.raceWear));
          const gp = race.setup.length === 'p50' || race.setup.length === 'p100';
          if (gp && !this.wet && (rc.pitStops ?? 0) === 0 && nextC === rc.tyres.compound) nextC = nextC === 'hard' ? 'medium' : 'hard';
          this.startService(rc, freshTyres(nextC), wingT);
          rc.stintFrom = rc.timer.completedLaps.length;
          rc.pitStops = (rc.pitStops ?? 0) + 1;
          ai.pit.phase = 'stop';
          const p = boxPose(t, ai.pit.box);
          rc.car.x = p.x; rc.car.z = p.z; rc.car.yaw = p.yaw; rc.car.u = 0; rc.car.v = 0; rc.car.r = 0;
        }
        continue;
      }
      const done = rc.timer.completedLaps.length, left = race.setup.laps - done;
      if (left < 2 || this.raceWear <= 0) continue;
      const stint = Math.max(0.5, done - (rc.stintFrom ?? 0) + (rc.timer.progress / t.length - done));
      const perLap = rc.tyres.wear / stint;
      const atFlag = rc.tyres.wear + perLap * left;
      // a little spread between drivers (not the whole field on the same lap), and never both team cars at once
      const spread = ((rc.id * 7919) % 100) / 100;
      const mateIn = this.cars.some((o) => o !== rc && o.teamId === rc.teamId && (o.ai?.pit || (o === this.player && this.pitPhase === 'service')));
      // v58: a stop under VSC / Safety car costs ~40 % less time — worn tyres (and a stop that will be needed anyway)
      // come in now (a few laps into the stint, not in the last 3 laps)
      const cheap = !!this.rc && (this.rc.state === 'vsc' || this.rc.state === 'sc') && left >= 3 && stint > 2 && (rc.tyres.wear > 0.3 + 0.15 * spread || atFlag > 0.8);
      // v58 long races (50 % / 100 % — a Grand Prix distance): every car plans at least one stop (two compounds, as
      // in a real Grand Prix), in a window around 35–60 % of the distance; the tyres go on to the cliff (80 %) at most
      const long = race.setup.length === 'p50' || race.setup.length === 'p100';
      const planned = long && !this.wet && (rc.pitStops ?? 0) === 0 && done >= race.setup.laps * (0.35 + 0.25 * spread) && left >= 4;
      if (!mateIn && (cheap || planned || rc.tyres.wear > 0.76 + 0.06 * spread || (atFlag > 0.9 && rc.tyres.wear > 0.35 + 0.2 * spread))) {
        const box = this.aiBoxFor(rc);
        // (v59: not called in the last 250 m before the entry — too late to cross to the lane side; it stopped there
        // short of the entry, on the far side of the track: next lap)
        const toEntry = t.pit ? dsAlong(t, rc.car.s, t.pit.entryS) : 1e9;
        if (box && (toEntry > 250 || inPitLane(t, rc.car))) ai.pit = { box, phase: 'in' };
      }
    }
  }

  /** An AI car's pit box: its team's garage; the team's second car (the player counts first) uses the second box. */
  aiBoxFor(rc: RaceCar) {
    const bay = this.cars.some((o) => o !== rc && o.teamId === rc.teamId && (o === this.player || o.id < rc.id)) ? 1 : 0;
    return teamBox(this.track, Math.max(0, TEAMS.findIndex((tm) => tm.id === rc.teamId)), bay);
  }

  /** The pit log's track-side steps for the player (lane, limiter, the box ahead). */
  private watchPit() {
    const t = this.track, c = this.car, box = this.pitBox, w = this.pitWatch;
    if (!t.pit || !box) return;
    const lane = inPitLane(t, c), lim = inLimiterZone(t, c);
    const ahead = dsAlong(t, c.s, box.s);
    const near = lane && ahead > -BOX_LOG && ahead < 40;
    if (lane && !w.lane) w.served = false;
    if (this.pitPhase === 'service') w.served = true;
    if (lane !== w.lane) this.logPit(lane ? 'pit entry' : 'pit lane exit', `s ${c.s.toFixed(0)} m, ${(c.u * 3.6).toFixed(0)} km/h`);
    if (lim !== w.lim) this.logPit(lim ? 'limiter on' : 'limiter off', `${(c.u * 3.6).toFixed(0)} km/h`);
    if (near && !w.near) this.logPit('box ahead', `${ahead.toFixed(1)} m to the box, ${(c.u * 3.6).toFixed(0)} km/h, lateral ${(c.d - box.boxD).toFixed(2)} m off the box`);
    if (!near && w.near && this.pitPhase === 'track' && !w.served) this.logPit('passed the box without stopping', `${(c.u * 3.6).toFixed(0)} km/h, ${ahead.toFixed(1)} m`);
    w.lane = lane; w.lim = lim; w.near = near;
  }

  /** A pit stop begins: tyres-only work 2.3–3.0 s (+ the front wing change). */
  private startService(rc: RaceCar, tyres: ReturnType<typeof freshTyres>, wingT: number) {
    const k = (rc.id * 37 + (rc.pitStops ?? 0) * 11 + Math.floor(this.wallTime * 7)) % 71;
    rc.svc = { t: 0, tyreT: 2.3 + k / 100, wingT, tyres, step: '' };
    rc.wheelsOff = 0;
  }

  /** One tick of the crew's work (jacks, wheel guns, wheels, wing, release); true when the car is released. */
  private serviceTick(rc: RaceCar): boolean {
    const sv = rc.svc!;
    sv.t += DT;
    const st = serviceAt(sv.t, sv.tyreT, sv.wingT);
    rc.lift = st.lift * 0.06;
    rc.wheelsOff = st.off;
    if (st.fitted && rc.tyres !== sv.tyres) rc.tyres = sv.tyres;
    const who = rc === this.player ? '' : `${rc.short}: `;
    if (st.step !== sv.step) {
      sv.step = st.step;
      const info = st.step === 'new wheels on' ? `${sv.tyres.compound}, wear ${(sv.tyres.wear * 100).toFixed(0)} %`
        : st.step === 'release' ? 'lollipop up / light green' : st.step === 'front wing' ? `+${sv.wingT.toFixed(1)} s` : undefined;
      this.logPit(who + st.step, info);
    }
    if (!st.done) return false;
    rc.svc = null; rc.lift = 0; rc.wheelsOff = 0;
    if (who) this.logPit(who + 'leaves the box', `stationary ${(sv.tyreT + sv.wingT).toFixed(1)} s, ${rc.tyres.compound} ${(rc.tyres.wear * 100).toFixed(0)} % wear`);
    return true;
  }

  /**
   * Pit stop assist (race): in the lane with the box ahead, the car is steered onto the box line and braked so that it
   * stops on the box marker; the player only has to drive in (and away after the stop).
   */
  private assistLogged = false;
  private pitAssist(inp: CarInput) {
    const t = this.track, c = this.car, box = this.pitBox;
    if (!box || !t.pit || this.pitPhase !== 'track' || this.boxServed || this.retire || !inPitLane(t, c)) { this.assistLogged = false; return; }
    const ahead = dsAlong(t, c.s, box.s);
    if (ahead < -1.5 || ahead > 45) return;
    if (!this.assistLogged) { this.assistLogged = true; this.logPit('auto-stop assist', `${ahead.toFixed(1)} m, ${(c.u * 3.6).toFixed(0)} km/h`); }
    const vt = ahead <= 0.25 ? 0 : Math.min(PIT_LIMIT, Math.sqrt(2 * 5 * (ahead - 0.25)));
    const err = c.u - vt;
    if (err > 0.2 || vt === 0) { inp.throttle = 0; inp.brake = Math.min(1, 0.25 + err * 0.4); }
    else { inp.brake = 0; inp.throttle = Math.max(0, Math.min(0.5, -err * 0.3)); }
    // the fast lane until the last 14 m (other teams' cars may stand in their boxes on the way), then onto the box
    // line (pure pursuit, 7 m ahead)
    const k = (c.trackIdx + Math.round(7 / t.spacing)) % t.n;
    const dWant = ahead > 14 ? t.pit.side * t.pit.center[k] : box.boxD;
    const tx = t.px[k] + t.nx[k] * dWant, tz = t.pz[k] + t.nz[k] * dWant;
    const sy = Math.sin(c.yaw), cy = Math.cos(c.yaw), dx = tx - c.x, dz = tz - c.z;
    const alpha = Math.atan2(dx * cy - dz * sy, Math.max(dx * sy + dz * cy, 1));
    const curv = (2 * Math.sin(alpha)) / Math.max(1, Math.hypot(dx, dz));
    const spec = this.player.spec;
    inp.steer = Math.max(-1, Math.min(1, Math.atan(curv * spec.wheelbase) / maxSteerAt(spec, Math.max(1, c.u))));
  }

  /** Arrival in the own pit box: practice → back into the garage; race → the pit stop. */
  private checkBox() {
    const box = this.pitBox;
    if (!box || this.pitPhase !== 'track') return;
    // just served: the car has to leave the box before it can stop there again
    if (this.boxServed) { if (Math.abs(dsAlong(this.track, box.s, this.car.s)) > 12) this.boxServed = false; return; }
    if (!atBox(this.track, this.car, box)) return;
    const c = this.car, t = this.track;
    if (this.race) {
      if (!this.race.started) return;
      // tyres (P menu choice) and a new front wing if it is damaged
      const wingTime = pitRepair(this.player.damage);
      // a new set: wear starts again at 0 % (with "Shina ajratmasi" a set from the allocation is booked, but the car
      // always gets a new one in a race stop)
      const tyres = freshTyres(this.nextCompound);
      if (this.tyreSets) {
        const set = bestSet(this.tyreSets, this.nextCompound, this.fittedSet);
        if (set) { returnSet(this.tyreSets, this.fittedSet, this.player.tyres); this.fittedSet = set.id; set.used = true; saveAllocation(t.data.id, this.tyreSets); }
      }
      this.startService(this.player, tyres, wingTime);
      this.player.stintFrom = this.player.timer.completedLaps.length;
      this.player.pitStops = (this.player.pitStops ?? 0) + 1;
      const total = this.player.svc!.tyreT + wingTime;
      this.pitService = { left: total, total, wing: wingTime > 0 };
      const p = boxPose(t, box);
      c.x = p.x; c.z = p.z; c.yaw = p.yaw; c.u = 0; c.v = 0; c.r = 0;
      this.pitPhase = 'service';
      this.logPit('car stopped in the box', `service ${total.toFixed(1)} s, new ${this.nextCompound}`);
      this.say('msg.pitStopIn', 'info', wingTime ? '+ ' + 'FW' : undefined, total);
      return;
    }
    // practice / qualifying: the in-lap ends at the box if the line was not crossed yet
    if (this.timer.lap > 0) this.timer.endAtBox(c.time, c.s);
    this.world?.removeCar(c);
    this.player.scripted = true;
    const from: PoseYaw = { x: c.x, z: c.z, yaw: c.yaw };
    const g = this.hasGarage ? garagePose(t, box) : boxPose(t, box);
    this.pitAnim = { t: 0, dist: 0, path: posePath(g, boxPose(t, box), this.hasGarage ? 7 : 1), from };
    if (!this.hasGarage) this.pitAnim.dist = this.pitAnim.path!.length;   // no garage room: stay at the box
    this.pitPhase = 'returning';
    c.u = 0; c.v = 0; c.r = 0;
  }

  /**
   * The player's race ends with heavy damage (a wheel off, a broken suspension corner, the power unit) — with
   * damage "Full" — or after being stuck for 10 s within 30 s of a crash (any damage setting).
   */
  private checkRetire() {
    if (this.retire || this.spectator || this.player.finished || this.pitPhase !== 'track') return;
    const d = this.player.damage, c = this.car;
    const CORNER_UZ = ['Old chap', 'Old o‘ng', 'Orqa chap', 'Orqa o‘ng'], CORNER_EN = ['Front left', 'Front right', 'Rear left', 'Rear right'];
    let uz = '', en = '';
    if (d.retired && dmgPhysics(useGame.getState().settings.damage)) {
      const w = d.wheelOff.findIndex(Boolean), su = d.susp.findIndex((v) => v >= 1);
      if (w >= 0) { uz = `${CORNER_UZ[w]} g‘ildirak chiqib ketdi`; en = `${CORNER_EN[w]} wheel torn off`; }
      else if (su >= 0) { uz = `${CORNER_UZ[su]} osma singan`; en = `${CORNER_EN[su]} suspension broken`; }
      else { uz = 'Kuch agregati ishdan chiqdi'; en = 'Power unit failure'; }
    } else {
      const crashed = d.last !== null && this.wallTime - d.last.at < 30;
      this.stuckFor = crashed && Math.abs(c.u) < 1 && this.pitHold <= 0 ? this.stuckFor + DT : 0;
      if (this.stuckFor > 10) { uz = 'Avariyadan keyin mashina joyidan qo‘zg‘ala olmadi'; en = 'Stuck after the crash'; }
    }
    if (!uz) return;
    this.retire = { reason: uz, reasonEn: en, at: this.wallTime };
    d.retired = true;
  }

  /** Damage from this tick's impacts, and its effects on the car (all local cars). */
  private damageTick(rc: RaceCar) {
    const set = useGame.getState().settings.damage;
    const c = rc.car, im = c.impact;
    if (set !== 'off' && im && im.seq === c.hitEvent && rc.lastImpactSeq !== im.seq) {
      rc.lastImpactSeq = im.seq;
      const kind = applyImpact(rc.damage, im, this.wallTime, this.dmgRand, set);
      if (kind && rc === this.player) this.onPlayerImpact(kind);
      if (rc.damage.retired && rc.ai) rc.ai.retired = true;
    }
    damageMods(rc.damage, rc.mods, set);
  }
  /** last player impact for the HUD ("ZARBA 23 G") and the camera shake */
  impactFx = { g: 0, kind: 'scrape' as ImpactKind, at: -10, seq: 0 };
  private onPlayerImpact(kind: ImpactKind) {
    const d = this.player.damage.last!;
    this.impactFx = { g: d.g, kind, at: this.wallTime, seq: this.impactFx.seq + 1 };
    if (kind !== 'scrape') this.say('msg.damage', kind === 'heavy' ? 'bad' : 'warn', `${Math.round(d.g)} G`, 3);
    if (this.player.damage.retired && dmgPhysics(useGame.getState().settings.damage)) this.say('msg.retired', 'bad', undefined, 6);
  }

  /** A new Car Setup from the setup screen (practice / time trial pause menu). */
  applySetup(setup: CarSetup) {
    this.setup = setup;
    this.spec = specWithSetup(summarize(this.build.parts).spec, setup, this.track);
    this.player.spec = this.spec;
    this.assistProfile = getProfile(this.track, this.spec, 0.86);
    this.player.setup = setup;
    this.setupVersion++;
    this.analyzer.reset();
    this.telemetry?.reset();
    this.say('msg.setupApplied', 'good', undefined, 2.4);
  }

  /**
   * Out-of-world safety net: a car that ends up outside the barriers (or anywhere invalid) goes back to the last
   * position where it was safely inside, standing still. Safe poses are remembered every half second.
   */
  private keepInWorld(rc: RaceCar) {
    if (rc.scripted) return;
    const c = rc.car, t = this.track;
    const side: 1 | -1 = c.d >= 0 ? 1 : -1;
    const lim = drivableLimit(t, c.trackIdx, side);
    const bad = !Number.isFinite(c.x) || !Number.isFinite(c.z) || !Number.isFinite(c.yaw) || Math.abs(c.d) > lim + (t.data.closedBarriers ? 0.8 : 4) || Math.abs(c.y - t.py[c.trackIdx]) > 25;
    if (!bad) {
      if (Math.abs(c.d) < lim - 1.2 && (!rc.safe || c.time - rc.safe.at > 0.5)) rc.safe = { x: c.x, z: c.z, yaw: c.yaw, at: c.time };
      return;
    }
    if (rc.safe) { c.x = rc.safe.x; c.z = rc.safe.z; c.yaw = rc.safe.yaw; }
    else { resetToTrack(c, t); }
    c.u = 0; c.v = 0; c.r = 0;
    c.trackIdx = -1;
    settleCar(c, t, 0);
    Object.assign(rc.prev, { x: c.x, y: c.y, z: c.z, yaw: c.yaw });
    rc.timer.invalidate();
    if (rc === this.player) { this.controls = { throttle: 0, brake: 0, steer: 0, hybrid: false }; this.say('msg.reset', 'warn'); }
  }

  resetCar() {
    if (this.pitPhase !== 'track') return;
    resetToTrack(this.car, this.track);
    if (this.race) {
      // rejoin at the edge of the track, away from the racing line
      const i = this.car.trackIdx, side = -Math.sign(this.track.racing.offset[i] || 1);
      const d = side * Math.max(0, this.track.hw[i] - 1.6);
      this.car.x += this.track.nx[i] * d; this.car.z += this.track.nz[i] * d; this.car.d = d;
    }
    this.prev = Object.assign(this.prev, { x: this.car.x, y: this.car.y, z: this.car.z, yaw: this.car.yaw });
    this.controls = { throttle: 0, brake: 0, steer: 0, hybrid: false };
    this.timer.invalidate();
    this.say('msg.reset', 'warn');
  }

  /** Interpolated render pose between the last two physics ticks (all cars). */
  /** v60: the last render interpolation factor (the Safety car is drawn with it too) */
  renderAlpha = 1;
  updateRender(alpha: number) {
    this.renderAlpha = alpha;
    for (const rc of this.cars) {
      if (rc.kind === 'remote') continue; // the network layer sets remote render poses
      const c = rc.car, p = rc.prev, r = rc.render;
      r.x = p.x + (c.x - p.x) * alpha;
      r.y = p.y + (c.y - p.y) * alpha;
      r.z = p.z + (c.z - p.z) * alpha;
      let dy = c.yaw - p.yaw;
      if (dy > Math.PI) dy -= Math.PI * 2;
      if (dy < -Math.PI) dy += Math.PI * 2;
      r.yaw = p.yaw + dy * alpha;
      r.steer = c.steerAngle;
    }
  }

  /** Ghost pose at the current lap time (null when unavailable). */
  ghostPose(out: Pose): Pose | null {
    if (this.timer.lap === 0) return null;
    const lt = this.timer.current(this.car.time);
    if (this.ghost) return this.ghost.pose(lt, out);
    // practice: the saved best lap (legacy 20 Hz samples)
    const g = this.best?.ghost;
    if (!g || g.length < 8) return null;
    const k = Math.floor(lt * 20), count = g.length / 4;
    if (k + 1 >= count) return null;
    const f = lt * 20 - k, a = k * 4, b = a + 4;
    out.x = g[a] + (g[b] - g[a]) * f;
    out.y = g[a + 1] + (g[b + 1] - g[a + 1]) * f;
    out.z = g[a + 2] + (g[b + 2] - g[a + 2]) * f;
    let dy = g[b + 3] - g[a + 3];
    if (dy > Math.PI) dy -= Math.PI * 2;
    if (dy < -Math.PI) dy += Math.PI * 2;
    out.yaw = g[a + 3] + dy * f;
    return out;
  }

  /** Live delta: to the ghost in Time Trial, else to the saved best lap. */
  liveDelta(): number | null {
    const tm = this.timer;
    if (!tm.valid || tm.lap === 0) return null;
    if (this.ghost) {
      const dist = tm.progress - (tm.lap - 1) * this.track.length;
      const ref = this.ghost.timeAt(dist);
      return ref === null ? null : tm.current(this.car.time) - ref;
    }
    return tm.delta(this.car.time);
  }
}

const AI_ASSISTS = { steering: true, braking: true, traction: 2, autoGear: true };

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export interface DailyEntry { time: number; at: string; teamId: string }
export const loadDailyBoard = (date: string) => load<DailyEntry[]>('daily-lb:' + date, []);

let current: Session | null = null;
export const getSession = () => current;
export function createSession(trackId: string, mode: GameMode, opts: SessionOptions = {}) {
  current = new Session(trackId, mode, opts);
  return current;
}
export function endSession() { current?.world?.free(); current = null; }
export { createCarState };
