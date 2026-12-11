/**
 * Vektor GP — LAN multiplayer server (2–8 players per room).
 *
 *   npm run build     # once, builds the game into dist/
 *   npm run server    # serves the game and the rooms on http://<this-PC-IP>:3000
 *
 * Authority split:
 *   server  — rooms, lobby, loading, start-light timing, lap counting via sector checkpoints,
 *             finish order, results, chat, disconnect handling
 *   clients — physics of their own car (and the host's client also drives the AI fill);
 *             the server sanity-checks every state (top speed, teleports, checkpoint order)
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { openGameBrowser } from './open-browser.mjs';
import { WebSocketServer } from 'ws';
import { PROTOCOL_VERSION, MAX_PLAYERS, MAX_CARS, validRoomCode, validTimeId } from '../shared/rooms.mjs';

const catalog = JSON.parse(fs.readFileSync(new URL('./tracks.json', import.meta.url), 'utf8'));
const tracks = new Map(catalog.map((track) => [track.data.id, track]));

const PORT = Number(process.env.PORT) || 3000;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const SEND_HZ = 20;
const RECONNECT_MS = 10_000;
const MAX_SPEED = 105;          // m/s (378 km/h) — no car in the game is faster
const TELEPORT_SLACK = 25;      // m allowed on top of speed × time (resets to the track edge)
const FINISH_TIMEOUT_MS = 90_000;
const CHAT = ['Omad!', 'Zo‘r poyga!', 'Rahmat!', 'Kechirasiz!', 'Yana bir bor?', 'GG'];

/* ------------------------------------------------------------------ static files */
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg', '.woff2': 'font/woff2', '.txt': 'text/plain',
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://x');
  if (url.pathname === '/api/info') {
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    res.end(JSON.stringify({ name: 'vektor-gp', protocol: PROTOCOL_VERSION, rooms: rooms.size, addresses: lanAddresses(), port: PORT }));
    return;
  }
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { res.writeHead(400); res.end(); return; }
  let file = path.resolve(ROOT, '.' + pathname);
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) { res.writeHead(403); res.end(); return; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) {
    if (!fs.existsSync(path.join(ROOT, 'index.html'))) {
      res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('O‘yin hali yig‘ilmagan. Avval "npm run build" buyrug‘ini bajaring.\nThe game is not built yet: run "npm run build" first.');
      return;
    }
    if (path.extname(file)) { res.writeHead(404); res.end('Not found'); return; }
    file = path.join(ROOT, 'index.html');
  }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-cache' });
  if (path.extname(file) === '.html') {
    // The client should use this origin even when PORT differs from 3000.
    res.end(fs.readFileSync(file, 'utf8').replace('<head>', '<head><meta name="vgp-lan-server" content="1">'));
    return;
  }
  const stream = fs.createReadStream(file);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
});

function lanAddresses() {
  const out = [];
  let interfaces;
  try { interfaces = os.networkInterfaces(); } catch {
    // Interface discovery can be blocked while HTTP/WebSocket listening still works.
    return out;
  }
  for (const list of Object.values(interfaces)) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  }
  return out;
}

/* ------------------------------------------------------------------ rooms */
/** @type {Map<string, Room>} */
const rooms = new Map();
/** @type {Map<string, Player>} by player id */
const players = new Map();
let nextId = 1;

const now = () => Date.now();
function clampStr(v, n) { return typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n) : ''; }
function isColor(v) { return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v); }

function driverCount(room) {
  return room.members.filter((id) => { const p = players.get(id); return p && !p.spectator; }).length;
}

function constrainAi(room) {
  const available = Math.max(0, room.settings.gridSize - driverCount(room));
  room.settings.aiFill = Math.min(room.settings.aiRequested, available);
}

/** Validate before changing any room state, including on creation. */
function raceSettings(previous, message) {
  const next = { ...previous };
  if (message.trackId !== undefined) {
    if (typeof message.trackId !== 'string' || !message.trackId.length || message.trackId.length > 80) return null;
    const known = tracks.get(message.trackId);
    if (known) {
      Object.assign(next, { trackId: known.data.id, trackName: known.data.name,
        trackData: null, trackLength: known.length, trackHash: known.hash,
        gridSize: Math.min(MAX_CARS, known.gridSize), times: known.times });
    } else {
      const data = message.trackData;
      if (!data || typeof data !== 'object' || !Array.isArray(data.points) || data.points.length < 4 ||
          data.points.length > 10000 || !Number.isFinite(data.width) || data.width < 4 || data.width > 80 ||
          !Number.isFinite(message.trackLength) || message.trackLength < 100 || message.trackLength > 100000 ||
          JSON.stringify(data).length > 400000 || typeof message.trackHash !== 'string' ||
          !/^[a-z0-9]{1,16}$/.test(message.trackHash)) return null;
      if (data.id !== message.trackId || !data.points.every((point) => {
        const x = Array.isArray(point) ? point[0] : point?.x;
        const z = Array.isArray(point) ? point[1] : point?.z;
        return Number.isFinite(x) && Number.isFinite(z) && Math.abs(x) <= 1e6 && Math.abs(z) <= 1e6;
      }) || (data.timesOfDay !== undefined && !Array.isArray(data.timesOfDay))) return null;
      const times = data.timesOfDay?.map((time) => time?.id) ?? ['default'];
      if (!Array.isArray(times) || !times.length || !times.every(validTimeId)) return null;
      Object.assign(next, { trackId: message.trackId, trackName: clampStr(message.trackName, 100) || message.trackId,
        trackData: data, trackLength: message.trackLength, trackHash: message.trackHash, gridSize: MAX_CARS, times });
    }
    if (!next.times.includes(next.timeOfDay)) next.timeOfDay = next.times[0];
  }
  if (message.timeOfDay !== undefined) {
    if (!next.times.includes(message.timeOfDay)) return null;
    next.timeOfDay = message.timeOfDay;
  }
  if (message.laps !== undefined) {
    if (!Number.isInteger(message.laps) || message.laps < 1 || message.laps > 99) return null;
    next.laps = message.laps;
  }
  if (message.aiFill !== undefined) {
    if (!Number.isInteger(message.aiFill) || message.aiFill < 0 || message.aiFill > MAX_CARS) return null;
    next.aiRequested = message.aiFill;
  }
  if (message.difficulty !== undefined) {
    if (!['easy', 'medium', 'hard', 'expert'].includes(message.difficulty)) return null;
    next.difficulty = message.difficulty;
  }
  // "Fizika darajasi": the host's; every car in the room drives with it
  if (message.physicsLevel !== undefined) {
    if (!['arcade', 'mid', 'sim', 'v2'].includes(message.physicsLevel)) return null;
    next.physicsLevel = message.physicsLevel;
  }
  return next;
}

function resetReady(room) {
  for (const id of room.members) {
    const member = players.get(id);
    if (member) { member.ready = false; member.loaded = false; }
  }
}

function cancelLoading(room, code) {
  room.phase = 'lobby'; room.entries = []; room.lightsStart = 0; room.lightsOut = 0;
  resetReady(room);
  sendRoom(room);
  if (code) broadcast(room, { type: 'error', code });
}

/**
 * @typedef {{ id: string, token: string, name: string, color: string, build: unknown, ready: boolean, spectator: boolean,
 *   ws: import('ws').WebSocket | null, room: Room | null, connectedAt: number, droppedAt: number | null, lastChat: number, loaded: boolean }} Player
 * @typedef {{ netId: string, owner: string, kind: 'player'|'ai', slot: number, name: string, color: string,
 *   last: number[] | null, lastAt: number, cp: number, progress: number, laps: number, finished: boolean, finishTime: number | null,
 *   best: number | null, flags: number, gone: boolean, lapTimes: number[] }} Entry
 * @typedef {{ code: string, hostId: string, phase: 'lobby'|'loading'|'racing'|'results', created: number,
 *   settings: { trackId: string, trackName: string, trackData: unknown, trackLength: number, laps: number, aiFill: number, difficulty: string, classroom: boolean },
 *   members: string[], entries: Entry[], lightsStart: number, lightsOut: number, seed: number, loadingSince: number,
 *   firstFinish: number | null, results: unknown[] | null, chat: { from: string, text: string, at: number }[] }} Room
 */

function send(p, msg) {
  if (p?.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify(msg));
}
function broadcast(room, msg, except) {
  const s = JSON.stringify(msg);
  for (const id of room.members) {
    const p = players.get(id);
    if (p && p !== except && p.ws && p.ws.readyState === 1) p.ws.send(s);
  }
}

function roomView(room) {
  return {
    code: room.code, hostId: room.hostId, phase: room.phase,
    settings: { ...room.settings, trackData: undefined },
    hasTrackData: !!room.settings.trackData,
    members: room.members.map((id) => players.get(id)).filter(Boolean).map((p) => ({
      id: p.id, name: p.name, color: p.color, ready: p.ready, loaded: p.loaded, spectator: p.spectator, connected: !!p.ws, build: p.build,
    })),
    entries: room.phase === 'lobby' ? [] : room.entries.filter((e) => !e.gone).map((e) => ({ netId: e.netId, owner: e.owner, kind: e.kind, slot: e.slot, name: e.name, color: e.color })),
    lightsStart: room.lightsStart, lightsOut: room.lightsOut, seed: room.seed,
    results: room.results,
  };
}
function sendRoom(room) {
  const v = roomView(room);
  for (const id of room.members) {
    const p = players.get(id);
    // the track itself only goes to clients that still need it
    send(p, { type: 'room', room: v, trackData: room.settings.trackData && p && !p.hasTrack ? room.settings.trackData : undefined });
    if (p && room.settings.trackData) p.hasTrack = true;
  }
}
function listRooms() {
  return [...rooms.values()].map((r) => ({
    code: r.code, host: players.get(r.hostId)?.name ?? '?', players: driverCount(r), max: Math.min(MAX_PLAYERS, r.settings.gridSize),
    phase: r.phase, track: r.settings.trackName, laps: r.settings.laps,
  }));
}

function leaveRoom(p) {
  const room = p.room;
  if (!room) return;
  p.room = null;
  room.members = room.members.filter((id) => id !== p.id);
  for (const e of room.entries) if (e.owner === p.id && room.phase !== 'lobby') { e.gone = true; }
  broadcast(room, { type: 'left', id: p.id, netIds: room.entries.filter((e) => e.owner === p.id).map((e) => e.netId) });
  if (room.members.length === 0) { rooms.delete(room.code); return; }
  if (room.hostId === p.id) {
    // host migration: the next connected member takes over (AI cars cannot move to another client mid-race)
    const next = room.members.map((id) => players.get(id)).find((m) => m && m.ws) || players.get(room.members[0]);
    room.hostId = next.id;
    if (room.phase !== 'lobby') {
      const aiIds = room.entries.filter((e) => e.kind === 'ai').map((e) => { e.gone = true; return e.netId; });
      if (aiIds.length) broadcast(room, { type: 'left', id: p.id, netIds: aiIds });
    }
    broadcast(room, { type: 'chat', from: '', text: `${next.name} — yangi xona egasi` });
  }
  constrainAi(room);
  if (room.phase === 'loading') cancelLoading(room, 'loadcancelled');
  else { checkFinished(room); sendRoom(room); }
}

function makeEntry(netId, owner, kind, slot, name, color) {
  return { netId, owner, kind, slot, name, color, last: null, lastAt: 0, cp: 0, progress: 0, laps: 0, finished: false, finishTime: null, best: null, flags: 0, gone: false, lapTimes: [] };
}

function startLoading(room) {
  const drivers = room.members.map((id) => players.get(id)).filter((p) => p && !p.spectator);
  // grid: random order for the humans, AI fill behind them
  const order = drivers.slice().sort(() => Math.random() - 0.5);
  room.entries = order.map((p, i) => makeEntry('p' + p.id, p.id, 'player', i, p.name, p.color));
  const ai = Math.max(0, Math.min(room.settings.aiFill, MAX_CARS - room.entries.length));
  for (let k = 0; k < ai; k++) room.entries.push(makeEntry('ai' + (k + 1), room.hostId, 'ai', room.entries.length, '', '#888888'));
  room.phase = 'loading';
  room.loadingSince = now();
  room.seed = crypto.randomInt(1e9);
  room.lightsStart = 0; room.lightsOut = 0;
  room.firstFinish = null; room.results = null;
  for (const id of room.members) { const p = players.get(id); if (p) p.loaded = false; }
  sendRoom(room);
}

/** Start only after every room member has loaded the same configuration. */
function checkLoading(room) {
  if (room.phase !== 'loading') return;
  if (now() - room.loadingSince > 300000) { cancelLoading(room, 'loadtimeout'); return; }
  const waiting = room.members.some((id) => { const p = players.get(id); return !p?.ws || !p.loaded; });
  if (waiting) return;
  room.phase = 'racing';
  room.lightsStart = now() + 2500;
  room.lightsOut = room.lightsStart + 4000 + 500 + crypto.randomInt(2000);
  sendRoom(room);
}

function checkFinished(room) {
  if (room.phase !== 'racing') return;
  const live = room.entries.filter((e) => !e.gone);
  const allDone = live.length > 0 && live.every((e) => e.finished);
  const timeout = room.firstFinish !== null && now() - room.firstFinish > FINISH_TIMEOUT_MS;
  if (!allDone && !timeout && live.length > 0) return;
  room.phase = 'results';
  const rows = classify(room).map((e, i, arr) => ({
    pos: i + 1, netId: e.netId, owner: e.owner, kind: e.kind, name: e.name, color: e.color,
    time: e.finished ? e.finishTime : null,
    gap: e.finished && arr[0].finished && i > 0 ? e.finishTime - arr[0].finishTime : null,
    laps: e.laps, best: e.best, dnf: !e.finished, flags: e.flags,
  }));
  room.results = rows;
  sendRoom(room);
}

/** Finish order first, then laps/progress for the rest. */
function classify(room) {
  return room.entries.slice().sort((a, b) => {
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    if (a.finished) return a.finishTime - b.finishTime;
    if (a.gone !== b.gone) return a.gone ? 1 : -1;
    return b.progress - a.progress;
  });
}

/* ------------------------------------------------------------------ car states */
// state tuple (client → server, server → clients):
// [x, y, z, yaw, u, steer, s, d, progress, gear, rpm, brake, flags, raceTime]
const S = { x: 0, y: 1, z: 2, yaw: 3, u: 4, steer: 5, s: 6, d: 7, progress: 8, gear: 9, rpm: 10, brake: 11, bits: 12, raceTime: 13 };

function onState(p, room, netId, st) {
  if (room.phase !== 'racing' || !Array.isArray(st) || st.length < 14 || !st.every((v) => typeof v === 'number' && Number.isFinite(v))) return;
  const e = room.entries.find((x) => x.netId === netId);
  if (!e || e.owner !== p.id || e.gone || e.finished) return;
  const t = now();
  const L = room.settings.trackLength || 5000;
  // sanity: top speed
  if (Math.abs(st[S.u]) > MAX_SPEED) { e.flags |= 1; st[S.u] = Math.sign(st[S.u]) * MAX_SPEED; }
  // sanity: teleports (position jump bigger than the speed allows)
  if (e.last && t > room.lightsOut) {
    const dt = Math.min(2, (t - e.lastAt) / 1000);
    const jump = Math.hypot(st[S.x] - e.last[S.x], st[S.z] - e.last[S.z]);
    if (jump > MAX_SPEED * dt + TELEPORT_SLACK) { e.flags |= 2; st[S.progress] = e.progress; }
  }
  // progress may not run ahead of what the car could cover
  if (e.last) {
    const dt = Math.min(2, (t - e.lastAt) / 1000);
    // track distance can only grow at the top speed (resets keep the distance, so no slack is needed here)
    const maxGain = MAX_SPEED * 1.05 * Math.max(dt, 0.05) + 0.5;
    if (st[S.progress] - e.progress > maxGain) { e.flags |= 4; st[S.progress] = e.progress + maxGain; }
  }
  e.last = st; e.lastAt = t;
  if (t < room.lightsOut) return;
  e.progress = Math.max(e.progress, st[S.progress]);
  // sector checkpoints in order: three per lap
  const sector = L / 3;
  while (!e.finished && e.progress >= (e.cp + 1) * sector) {
    e.cp++;
    if (e.cp % 3 === 0) onLap(room, e, st[S.raceTime], t);
  }
}

function onLap(room, e, clientRaceTime, t) {
  e.laps = e.cp / 3;
  const serverRaceTime = (t - room.lightsOut) / 1000;
  // prefer the client's precise timing when it agrees with the server clock
  const raceTime = Math.abs(clientRaceTime - serverRaceTime) < 1.5 ? clientRaceTime : serverRaceTime;
  const prevTotal = e.lapTimes.reduce((a, b) => a + b, 0);
  const lap = raceTime - prevTotal;
  e.lapTimes.push(lap);
  if (lap > 5 && (e.best === null || lap < e.best)) e.best = lap;
  const leaderDone = room.entries.some((x) => x.finished);
  if (e.laps >= room.settings.laps || leaderDone) {
    e.finished = true;
    e.finishTime = raceTime;
    if (room.firstFinish === null) room.firstFinish = t;
  }
  broadcast(room, { type: 'lap', netId: e.netId, laps: e.laps, lap, best: e.best, finished: e.finished, time: e.finishTime });
  checkFinished(room);
}

// 20 Hz relay of every car's latest state to every member
setInterval(() => {
  const t = now();
  for (const room of rooms.values()) {
    if (room.phase !== 'racing') continue;
    const cars = [];
    for (const e of room.entries) if (e.last && !e.gone) cars.push([e.netId, ...e.last]);
    if (cars.length) broadcast(room, { type: 'states', t, cars });
    if (room.lightsOut && t > room.lightsOut + 10_000 && room.entries.every((e) => e.gone || e.finished || !e.last)) checkFinished(room);
  }
}, 1000 / SEND_HZ);

// standings once a second (authoritative order for towers / projector)
setInterval(() => {
  for (const room of rooms.values()) {
    if (room.phase !== 'racing' || now() < room.lightsOut) continue;
    broadcast(room, { type: 'standings', order: classify(room).map((e) => [e.netId, e.laps, Math.round(e.progress), e.finished ? 1 : 0]) });
    checkFinished(room);
  }
}, 1000);

// dropped players: keep the seat for 10 s, then remove
setInterval(() => {
  const t = now();
  for (const p of players.values()) {
    // Native WebView may answer control pongs while its JS/AI simulation is suspended.
    if (p.ws && t - p.lastSeen > 20000) { p.ws.terminate(); continue; }
    if (!p.ws && p.droppedAt !== null && t - p.droppedAt > RECONNECT_MS) {
      leaveRoom(p);
      players.delete(p.id);
    }
  }
  for (const room of rooms.values()) checkLoading(room);
}, 1000);

/* ------------------------------------------------------------------ messages */
function onMessage(p, msg) {
  const room = p.room;
  const isHost = room && room.hostId === p.id;
  switch (msg.type) {
    case 'ping': send(p, { type: 'pong', t: msg.t, s: now() }); break;
    case 'list': send(p, { type: 'rooms', rooms: listRooms() }); break;
    case 'profile': {
      if (msg.name) p.name = clampStr(msg.name, 18) || p.name;
      if (isColor(msg.color)) p.color = msg.color;
      if (msg.build && JSON.stringify(msg.build).length < 20_000) p.build = msg.build;
      if (room) sendRoom(room);
      break;
    }
    case 'create': {
      const code = msg.code;
      if (!validRoomCode(code)) { send(p, { type: 'error', code: 'badcode' }); break; }
      if (rooms.has(code)) {
        if (room === rooms.get(code) && room.hostId === p.id) sendRoom(room);
        else send(p, { type: 'error', code: 'codeused' });
        break;
      }
      const initial = { trackId: '', trackLength: 0, laps: 3, aiFill: 0, aiRequested: 0,
        difficulty: 'medium', physicsLevel: 'v2', classroom: !!msg.spectator, timeOfDay: 'default', times: ['default'], gridSize: MAX_CARS };
      const settings = raceSettings(initial, { ...msg, trackId: msg.trackId ?? 'lazurit' });
      if (!settings) { send(p, { type: 'error', code: 'badsettings' }); break; }
      if (room) leaveRoom(p);
      const r = { code, hostId: p.id, phase: 'lobby', created: now(), settings,
        members: [p.id], entries: [], lightsStart: 0, lightsOut: 0, seed: 0, loadingSince: 0,
        firstFinish: null, results: null, chat: [] };
      p.spectator = !!msg.spectator;
      p.ready = false; p.loaded = false; p.room = r; p.hasTrack = false;
      constrainAi(r);
      rooms.set(code, r);
      sendRoom(r);
      break;
    }
    case 'join': {
      if (!validRoomCode(msg.code)) { send(p, { type: 'error', code: 'badcode' }); break; }
      const r = rooms.get(msg.code);
      if (!r) { send(p, { type: 'error', code: 'notfound' }); break; }
      if (room === r) { sendRoom(r); break; }
      if (r.phase !== 'lobby') { send(p, { type: 'error', code: 'started' }); break; }
      if (driverCount(r) >= Math.min(MAX_PLAYERS, r.settings.gridSize)) { send(p, { type: 'error', code: 'full' }); break; }
      if (room) leaveRoom(p);
      r.members.push(p.id);
      p.room = r; p.ready = false; p.spectator = false; p.hasTrack = false; p.loaded = false;
      constrainAi(r);
      sendRoom(r);
      break;
    }
    case 'leave': leaveRoom(p); send(p, { type: 'room', room: null }); break;
    case 'ready': if (room && room.phase === 'lobby') { p.ready = !!msg.ready; sendRoom(room); } break;
    case 'settings': {
      if (!isHost || room.phase !== 'lobby') break;
      const settings = raceSettings(room.settings, msg);
      if (!settings) { send(p, { type: 'error', code: 'badsettings' }); break; }
      if (settings.gridSize < driverCount(room)) { send(p, { type: 'error', code: 'full' }); break; }
      const changedTrack = room.settings.trackHash !== settings.trackHash;
      room.settings = settings;
      if (changedTrack) for (const id of room.members) { const m = players.get(id); if (m) m.hasTrack = false; }
      constrainAi(room);
      resetReady(room);
      sendRoom(room);
      break;
    }
    case 'start': {
      if (!isHost || room.phase !== 'lobby') break;
      const members = room.members.map((id) => players.get(id)).filter(Boolean);
      const drivers = members.filter((m) => !m.spectator);
      if (drivers.length === 0) { send(p, { type: 'error', code: 'nodrivers' }); break; }
      if (members.some((m) => !m.ws) || drivers.some((m) => m.id !== p.id && !m.ready)) { send(p, { type: 'error', code: 'notready' }); break; }
      if (!room.settings.trackLength) { send(p, { type: 'error', code: 'notrack' }); break; }
      startLoading(room);
      break;
    }
    case 'loaded':
      if (room && room.phase === 'loading') {
        if (msg.trackHash !== room.settings.trackHash) { cancelLoading(room, 'trackmismatch'); break; }
        p.loaded = true;
        checkLoading(room);
        if (room.phase === 'loading') sendRoom(room);
      }
      break;
    case 'loadFailed':
      if (room && room.phase === 'loading') cancelLoading(room, 'loadfailed');
      break;
    case 'cancelLoading':
      if (isHost && room.phase === 'loading') cancelLoading(room, 'loadcancelled');
      break;
    case 'state': if (room && Array.isArray(msg.cars)) for (const [netId, ...st] of msg.cars) onState(p, room, String(netId), st); break;
    case 'aiNames': {
      // the host names its AI drivers (team seats) once loaded
      if (!isHost || !Array.isArray(msg.names)) break;
      for (const [netId, name, color] of msg.names) {
        const e = room.entries.find((x) => x.netId === netId && x.kind === 'ai');
        if (e) { e.name = clampStr(name, 24); if (isColor(color)) e.color = color; }
      }
      break;
    }
    // v58: race control state from the host (yellow flags / VSC / Safety car) → the other players
    case 'rc': {
      if (!room || room.hostId !== p.id || room.phase !== 'racing' || !msg.rc || typeof msg.rc !== 'object') break;
      const s = JSON.stringify(msg.rc);
      if (s.length > 4000) break;
      broadcast(room, { type: 'rc', rc: msg.rc }, p);
      break;
    }
    case 'chat': {
      if (!room || now() - p.lastChat < 1000) break;
      const text = CHAT[msg.preset];
      if (!text) break;
      p.lastChat = now();
      broadcast(room, { type: 'chat', from: p.name, color: p.color, text, preset: msg.preset });
      break;
    }
    case 'again': {
      if (!isHost || room.phase !== 'results') break;
      room.phase = 'lobby'; room.entries = []; room.results = null;
      for (const id of room.members) { const m = players.get(id); if (m) { m.ready = m.id === room.hostId; m.loaded = false; } }
      sendRoom(room);
      break;
    }
    case 'abort': {
      // host stops the race (classroom): straight to the results
      if (!isHost || room.phase !== 'racing') break;
      room.firstFinish = now() - FINISH_TIMEOUT_MS - 1;
      for (const e of room.entries) if (!e.finished && !e.last) e.gone = true;
      checkFinished(room);
      break;
    }
  }
}

/* ------------------------------------------------------------------ sockets */
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 512 * 1024 });
wss.on('connection', (ws) => {
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  const helloTimer = setTimeout(() => { if (!p) ws.terminate(); }, 8000);
  ws.once('close', () => clearTimeout(helloTimer));
  let p = null;
  ws.on('message', (data) => {
    let msg;
    try { msg = JSON.parse(String(data)); } catch { return; }
    if (!msg || typeof msg.type !== 'string') return;
    if (!p) {
      if (msg.type !== 'hello') return;
      if (msg.protocol !== PROTOCOL_VERSION) { ws.send(JSON.stringify({ type: 'error', code: 'version' })); ws.close(); return; }
      // reconnect within 10 s keeps the seat and the car
      const old = msg.token ? [...players.values()].find((x) => x.token === msg.token) : null;
      if (old) {
        p = old;
        if (p.ws && p.ws !== ws) try { p.ws.close(); } catch { /* already closed */ }
        p.ws = ws; p.droppedAt = null; p.hasTrack = false;
      } else {
        p = {
          id: String(nextId++), token: crypto.randomBytes(12).toString('hex'), name: clampStr(msg.name, 18) || 'Haydovchi',
          color: isColor(msg.color) ? msg.color : '#2fd4ff', build: msg.build ?? null, ready: false, spectator: false,
          ws, room: null, connectedAt: now(), droppedAt: null, lastChat: 0, loaded: false, hasTrack: false,
        };
        players.set(p.id, p);
      }
      clearTimeout(helloTimer);
      send(p, { type: 'welcome', id: p.id, token: p.token, s: now(), chat: CHAT });
      p.lastSeen = now();
      if (p.room) sendRoom(p.room);
      else send(p, { type: 'room', room: null });
      return;
    }
    p.lastSeen = now();
    try { onMessage(p, msg); } catch (err) { console.error('message error', err); }
  });
  ws.on('close', () => {
    if (!p || p.ws !== ws) return;
    p.ws = null;
    p.droppedAt = now();
    if (p.room) sendRoom(p.room);
  });
  ws.on('error', () => { /* handled by close */ });
});

setInterval(() => {
  for (const socket of wss.clients) {
    if (!socket.alive) { socket.terminate(); continue; }
    socket.alive = false;
    socket.ping();
  }
}, 5000);

server.on('error', (err) => {
  console.error(err.code === 'EADDRINUSE'
    ? `Port ${PORT} band. Oldingi Vektor GP serverini yoping yoki PORT ni o'zgartiring.`
    : `Server xatosi: ${err.message}`);
  process.exit(1);
});
server.listen(PORT, '0.0.0.0', () => {
  const ips = lanAddresses();
  const line = '─'.repeat(56);
  console.log(line);
  console.log(' Vektor GP — LAN server ishga tushdi / server is running');
  console.log(line);
  for (const ip of ips) console.log(`  O‘quvchilar shu manzilni ochadi:  http://${ip}:${PORT}`);
  if (!ips.length) console.log(`  http://localhost:${PORT}  (tarmoq topilmadi / no network found)`);
  console.log(`  Shu kompyuterda:                  http://localhost:${PORT}`);
  if (!fs.existsSync(path.join(ROOT, 'index.html'))) console.log('\n  ⚠ dist/ topilmadi — avval "npm run build" bajaring.');
  console.log(line);
  if (process.argv.includes('--open')) openGameBrowser(`http://localhost:${PORT}`);
});
