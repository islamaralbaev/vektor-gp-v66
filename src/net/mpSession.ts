/**
 * Glue between a multiplayer Session and the LAN server:
 *  - builds the grid (MpSetup) from the room
 *  - sends my car (and, on the host, the AI fill) at 20 Hz
 *  - remote cars: 100 ms interpolation buffer, short extrapolation when packets are late
 *  - start lights at the server's times (clock-synced), so every screen goes green together
 *  - laps / finish flags from the server; cars of players who left disappear
 */
import { getBuiltTrack, type MpCar, type MpSetup, type Session } from '../game/session';
import { setScratchTrack, getTrackData } from '../tracks/registry';
import { invalidateBuiltTrack } from '../game/session';
import type { TrackData } from '../tracks/types';
import { teamBuild, normalizeBuild, type CarBuild } from '../cars/build';
import { playerBuild } from '../cars/garageSave';
import { aiLineup, type RaceCar } from '../game/race';
import { TEAMS } from '../data/teams';
import { useGame } from '../game/store';
import { hashTrack } from '../game/ghost';
import { COMPOUNDS } from '../data/tyres';
import { net, useNet } from './client';
import type { RCSnapshot } from '../game/raceControl';
import { S, STATE_LEN, BIT_WING, BIT_HYBRID, BIT_OFF, type RoomView, type ServerMsg } from './protocol';

export const INTERP_DELAY = 100;   // ms behind the newest packets
const EXTRAPOLATE_MAX = 250;       // ms of dead reckoning before a late car freezes
const SEND_EVERY = 3;              // ticks (60 Hz / 3 = 20 Hz)

/** Track id to use for the room (custom/generated tracks arrive as data from the host). */
const scratchIds = new WeakMap<TrackData, string>();
export function roomTrackId(room: RoomView): string {
  const data = net.trackData as TrackData | null;
  if (room.hasTrackData && data) {
    const existing = scratchIds.get(data);
    if (existing) return existing;
    const id = 'net:' + room.settings.trackId;
    setScratchTrack({ ...data, id });
    invalidateBuiltTrack(id);
    scratchIds.set(data, id);
    return id;
  }
  return room.settings.trackId;
}

/** Track data the host shares when choosing a track that others may not have. */
export function trackShare(trackId: string) {
  const data = getTrackData(trackId);
  const builtIn = !trackId.includes(':');
  return {
    trackId, trackName: data.name,
    trackData: builtIn ? null : data,
    trackLength: getBuiltTrack(trackId).length, trackHash: hashTrack(data),
  };
}

function validBuild(b: unknown): b is CarBuild {
  const x = b as CarBuild | null;
  return !!x && typeof x === 'object' && !!x.parts && !!x.livery && typeof x.livery.primary === 'string';
}

/** The race grid for this client. */
export function mpSetup(room: RoomView, myId: string): MpSetup {
  const st = useGame.getState();
  const isHost = room.hostId === myId;
  const aiEntries = room.entries.filter((e) => e.kind === 'ai');
  // AI drivers come from fixed team seats, so every client names them the same way
  const seats = aiLineup(aiEntries.length, '__none__');
  const cars: MpCar[] = room.entries.map((e) => {
    if (e.kind === 'ai') {
      const seat = seats[aiEntries.indexOf(e) % Math.max(1, seats.length)] ?? { team: TEAMS[0], idx: 0 as const };
      return { netId: e.netId, slot: e.slot, kind: 'ai', local: isHost, name: seat.team.drivers[seat.idx], color: seat.team.primary, build: teamBuild(seat.team, seat.idx) };
    }
    const m = room.members.find((x) => x.id === e.owner);
    const mineCar = e.owner === myId;
    const build = mineCar ? playerBuild(st.settings.teamId) : validBuild(m?.build) ? normalizeBuild(m!.build) : teamBuild(TEAMS[e.slot % TEAMS.length], 0);
    return { netId: e.netId, slot: e.slot, kind: 'player', local: mineCar, name: e.name, color: e.color, build };
  });
  const mine = room.entries.find((e) => e.owner === myId && e.kind === 'player');
  return { isHost, timeOfDay: room.settings.timeOfDay, physicsLevel: room.settings.physicsLevel ?? 'mid', cars, myNetId: mine?.netId ?? null, laps: room.settings.laps, difficulty: room.settings.difficulty, seed: room.seed };
}

interface Sample { t: number; st: number[] }

/** Hook a fresh multiplayer session to the network. Returns a detach function. */
export function attachNet(s: Session): () => void {
  const byNet = new Map<string, RaceCar>();
  for (const rc of s.cars) if (rc.netId) byNet.set(rc.netId, rc);
  const buffers = new Map<string, Sample[]>();
  const L = s.track.length;
  const local = s.cars.filter((rc) => rc.kind !== 'remote');

  const off = net.on((m: ServerMsg) => {
    switch (m.type) {
      case 'states':
        for (const row of m.cars) {
          const id = String(row[0]);
          const rc = byNet.get(id);
          if (!rc || rc.kind !== 'remote') continue;
          const st = row.slice(1) as number[];
          if (st.length < STATE_LEN) continue;
          let b = buffers.get(id);
          if (!b) { b = []; buffers.set(id, b); }
          if (b.length && m.t <= b[b.length - 1].t) continue;
          b.push({ t: m.t, st });
          if (b.length > 30) b.shift();
        }
        break;
      case 'lap': {
        const rc = byNet.get(m.netId);
        if (!rc || !s.race) break;
        rc.lastLap = m.lap;
        rc.bestLap = m.best;
        if (m.best !== null && (s.race.fastest === null || m.best < s.race.fastest.time)) {
          s.race.fastest = { id: rc.id, time: m.best };
          if (rc.kind === 'remote') s.say('msg.fastestLap', 'good', `${rc.short} ${m.best.toFixed(3)}`, 2.6);
        }
        if (m.finished && rc.kind === 'remote') { rc.finished = true; rc.finishTime = m.time; }
        break;
      }
      // v58: the host's race control (yellow flags, VSC, Safety car)
      case 'rc':
        if (s.rc && s.rc.mirror && m.rc) {
          const snap = m.rc as RCSnapshot & { clNet?: string[] };
          if (snap.clNet) snap.cl = snap.clNet.map((nid) => byNet.get(nid)?.id ?? -1).filter((x) => x >= 0);
          s.rc.applySnapshot(snap);
        }
        break;
      case 'left':
        for (const id of m.netIds) {
          const rc = byNet.get(id);
          if (!rc || rc.kind !== 'remote') continue;
          rc.gone = true;
          s.world?.removeCar(rc.car);
          buffers.delete(id);
          s.cars = s.cars.filter((c) => c !== rc);
          if (s.race) s.race.cars = s.race.cars.filter((c) => c !== rc);
          byNet.delete(id);
        }
        break;
    }
  });

  s.remoteUpdate = (sess) => {
    const room = useNet.getState().room;
    const race = sess.race;
    // start lights at the server's moments
    if (race && room && room.lightsOut) {
      const nowS = net.serverNow();
      race.lightsStart = sess.wallTime + (room.lightsStart - nowS) / 1000;
      race.lightsOut = sess.wallTime + (room.lightsOut - nowS) / 1000;
      // car clocks run in step with wallTime (both start at 0 and advance 1/60 per tick)
      if (race.updateLights(sess.wallTime, sess.wallTime)) sess.say('msg.go', 'good', undefined, 1.6);
    }
    // remote cars: interpolate 100 ms in the past
    const renderT = net.serverNow() - INTERP_DELAY;
    for (const [id, b] of buffers) {
      const rc = byNet.get(id);
      if (!rc || !b.length) continue;
      let st: number[];
      let k = b.length - 1;
      while (k > 0 && b[k - 1].t > renderT) k--;
      if (renderT >= b[b.length - 1].t) {
        // late: dead-reckon from the newest state for a moment, then hold
        const last = b[b.length - 1];
        const dt = Math.min(EXTRAPOLATE_MAX, renderT - last.t) / 1000;
        st = last.st.slice();
        st[S.x] += Math.sin(st[S.yaw]) * st[S.u] * dt;
        st[S.z] += Math.cos(st[S.yaw]) * st[S.u] * dt;
        st[S.s] = (st[S.s] + st[S.u] * dt) % L;
        st[S.progress] += st[S.u] * dt;
      } else if (k === 0 || renderT <= b[0].t) {
        st = b[0].st;
      } else {
        const a = b[k - 1], c = b[k];
        const f = (renderT - a.t) / Math.max(1, c.t - a.t);
        st = a.st.map((v, i) => v + (c.st[i] - v) * f);
        let dy = c.st[S.yaw] - a.st[S.yaw];
        if (dy > Math.PI) dy -= Math.PI * 2;
        if (dy < -Math.PI) dy += Math.PI * 2;
        st[S.yaw] = a.st[S.yaw] + dy * f;
        let ds = c.st[S.s] - a.st[S.s];
        if (ds < -L / 2) ds += L;
        if (ds > L / 2) ds -= L;
        st[S.s] = (a.st[S.s] + ds * f + L) % L;
        st[S.gear] = c.st[S.gear];
        st[S.bits] = c.st[S.bits];
      }
      applyRemote(sess, rc, st);
    }
  };

  s.onTick = (sess) => {
    if (sess.frame % SEND_EVERY !== 0) return;
    const race = sess.race;
    const cars = local.filter((rc) => !rc.gone).map((rc) => {
      const c = rc.car;
      // bits 0–2 flags, 3–5 tyre compound
      const bits = (c.wingOpen ? BIT_WING : 0) | (c.hybridActive ? BIT_HYBRID : 0) | (c.offTrack ? BIT_OFF : 0) | (COMPOUNDS.indexOf(rc.tyres.compound) << 3);
      return [rc.netId!, r3(c.x), r3(c.y), r3(c.z), r4(c.yaw), r2(c.u), r3(c.steerAngle), r2(c.s), r2(c.d), r2(rc.timer.progress), c.gear, Math.round(c.rpm), r2(c.brake), bits, race ? r3(race.raceTime(c)) : 0];
    }).filter((row) => row[0]);
    if (cars.length) net.send({ type: 'state', cars });
  };

  // v58: the host sends its race-control state (4 Hz, set in Session.step)
  if (s.rc && !s.rc.mirror) s.rcSend = (rc) => { const snap = rc.snapshot(); net.send({ type: 'rc', rc: { ...snap, clNet: s.cars.filter((c) => c.cleared && c.netId).map((c) => c.netId!) } }); };

  // the host names its AI drivers for the server's results table
  const myAi = local.filter((rc) => rc.kind === 'ai' && rc.netId);
  if (myAi.length) net.send({ type: 'aiNames', names: myAi.map((rc) => [rc.netId, rc.name, rc.color]) });

  return () => { off(); s.onTick = null; s.remoteUpdate = null; s.rcSend = undefined; };
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const r4 = (v: number) => Math.round(v * 10000) / 10000;

function applyRemote(s: Session, rc: RaceCar, st: number[]) {
  const c = rc.car, L = s.track.length;
  const ds = st[S.u] / 60;
  c.x = st[S.x]; c.y = st[S.y]; c.z = st[S.z]; c.yaw = st[S.yaw];
  c.u = st[S.u]; c.v = 0; c.r = 0;
  c.steerAngle = st[S.steer];
  c.s = ((st[S.s] % L) + L) % L;
  c.d = st[S.d];
  c.trackIdx = Math.floor(c.s / s.track.spacing) % s.track.n;
  c.gear = st[S.gear]; c.rpm = st[S.rpm]; c.brake = st[S.brake]; c.throttle = st[S.brake] > 0.1 ? 0 : 1;
  c.wingOpen = (st[S.bits] & BIT_WING) !== 0;
  c.hybridActive = (st[S.bits] & BIT_HYBRID) !== 0;
  c.offTrack = (st[S.bits] & BIT_OFF) !== 0;
  const comp = COMPOUNDS[(st[S.bits] >> 3) & 7];
  if (comp) rc.tyres.compound = comp;
  c.wheelRotF += ds / 0.363; c.wheelRotR += ds / 0.363;
  c.time = s.wallTime;
  rc.timer.progress = st[S.progress];
  rc.timer.lap = Math.max(0, Math.floor(st[S.progress] / L) + 1);
  Object.assign(rc.prev, { x: c.x, y: c.y, z: c.z, yaw: c.yaw });
  Object.assign(rc.render, { x: c.x, y: c.y, z: c.z, yaw: c.yaw, steer: c.steerAngle });
}
