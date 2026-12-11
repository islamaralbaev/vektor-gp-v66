/** Wire format shared with server/index.mjs (keep both in sync). */
export { PROTOCOL_VERSION, MAX_PLAYERS, MAX_CARS, validRoomCode } from '../../shared/rooms.mjs';
import type { CarBuild } from '../cars/build';

/** Car state tuple sent at 20 Hz, client → server → clients. */
export const S = { x: 0, y: 1, z: 2, yaw: 3, u: 4, steer: 5, s: 6, d: 7, progress: 8, gear: 9, rpm: 10, brake: 11, bits: 12, raceTime: 13 } as const;
export const STATE_LEN = 14;
export type CarTuple = number[];
/** bits field */
export const BIT_WING = 1, BIT_HYBRID = 2, BIT_OFF = 4;

export interface Member { id: string; name: string; color: string; ready: boolean; loaded: boolean; spectator: boolean; connected: boolean; build: CarBuild | null }
export interface Entry { netId: string; owner: string; kind: 'player' | 'ai'; slot: number; name: string; color: string }
export interface RoomSettings { trackId: string; trackName: string; trackLength: number; trackHash: string; gridSize: number; times: string[]; timeOfDay: string; aiRequested: number; laps: number; aiFill: number; difficulty: 'easy' | 'medium' | 'hard' | 'expert'; physicsLevel?: 'arcade' | 'mid' | 'sim' | 'v2'; classroom: boolean }
export interface ResultRow { pos: number; netId: string; owner: string; kind: 'player' | 'ai'; name: string; color: string; time: number | null; gap: number | null; laps: number; best: number | null; dnf: boolean; flags: number }
export interface RoomView {
  code: string; hostId: string; phase: 'lobby' | 'loading' | 'racing' | 'results';
  settings: RoomSettings; hasTrackData: boolean;
  members: Member[]; entries: Entry[];
  lightsStart: number; lightsOut: number; seed: number;
  results: ResultRow[] | null;
}
export interface RoomInfo { code: string; host: string; players: number; max: number; phase: RoomView['phase']; track: string; laps: number }

export type ServerMsg =
  | { type: 'welcome'; id: string; token: string; s: number; chat: string[] }
  | { type: 'pong'; t: number; s: number }
  | { type: 'rooms'; rooms: RoomInfo[] }
  | { type: 'room'; room: RoomView | null; trackData?: unknown }
  | { type: 'error'; code: string }
  | { type: 'left'; id: string; netIds: string[] }
  | { type: 'states'; t: number; cars: (string | number)[][] }
  | { type: 'standings'; order: [string, number, number, number][] }
  | { type: 'lap'; netId: string; laps: number; lap: number; best: number | null; finished: boolean; time: number | null }
  | { type: 'chat'; from: string; color?: string; text: string; preset?: number }
  | { type: 'rc'; rc: unknown };

export const NET_PORT = 3000;
