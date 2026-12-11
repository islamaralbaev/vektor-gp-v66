/**
 * Multiplayer screens: connect to the LAN server, create / join a room (4-digit code
 * or the room list), the lobby (players, cars, colours, ready, host settings, chat),
 * results after the race ("Yana bir poyga" keeps the room) and the classroom projector board.
 */
import { useEffect, useMemo, useState } from 'react';
import { useGame } from '../game/store';
import { listTracks, getTrackData, todaysTrackId } from '../tracks/registry';
import type { Session } from '../game/session';
import { playerBuild } from '../cars/garageSave';
import { formatTime } from '../game/lapTimer';
import { DIFFICULTIES } from '../ai/driver';
import { getAudioContext } from '../audio/engineAudio';
import { MiniMap, Seg } from './TrackPanels';
import { net, useNet, defaultServer } from '../net/client';
import { trackShare, roomTrackId } from '../net/mpSession';
import { MAX_PLAYERS, MAX_CARS, validRoomCode, type RoomView } from '../net/protocol';
import { useTicker } from './RaceOverlays';

/** Bilingual text for the network screens (Uzbek first). */
function useL() {
  const lang = useGame((s) => s.settings.lang);
  return (uz: string, en: string) => (lang === 'en' ? en : uz);
}

const COLORS = ['#ff3b2f', '#ff8a1f', '#ffd23f', '#22e06b', '#19c3a6', '#2fd4ff', '#3d7bff', '#8a5cff', '#ff4fb8', '#f2f4f7'];
const PHYS_UZ: Record<'arcade' | 'mid' | 'sim' | 'v2', [string, string]> = { arcade: ['Arkada', 'Arcade'], mid: ['O‘rta realistik', 'Mid-realistic'], sim: ['Simulyator', 'Simulator'], v2: ['v2 (yangi)', 'v2 (new)'] };
const DIFF_UZ: Record<string, [string, string]> = { easy: ['Oson', 'Easy'], medium: ['O‘rta', 'Medium'], hard: ['Qiyin', 'Hard'], expert: ['Ekspert', 'Expert'] };
const ERRORS: Record<string, [string, string]> = {
  notfound: ['Bunday kodli xona yo‘q', 'No room with that code'],
  started: ['Poyga allaqachon boshlangan', 'The race has already started'],
  full: ['Xona to‘la (8 o‘yinchi)', 'The room is full (8 players)'],
  notready: ['Hamma “Tayyor” bosishi kerak', 'Everyone has to press Ready'],
  nodrivers: ['Kamida bitta haydovchi kerak', 'At least one driver is needed'],
  notrack: ['Trassa hali tanlanmadi', 'No track chosen yet'],
  timeout: ['Server javob bermadi', 'The server did not answer'],
  unreachable: ['Serverga ulanib bo‘lmadi', 'Could not reach the server'],
  lost: ['Server bilan aloqa uzildi', 'Lost the connection to the server'],
  badAddress: ['Server manzili noto‘g‘ri. Masalan: 192.168.1.10:3000', 'Invalid server address. Example: 192.168.1.10:3000'],
  serverRequired: ['Server kompyuterining LAN IP manzilini kiriting. Telefonda localhost ishlamaydi.', 'Enter the server PC’s LAN IP. Localhost on a phone cannot reach the PC.'],
  badcode: ['Kod aynan 4 ta raqamdan iborat bo‘lsin (masalan, 0047).', 'Enter exactly four digits (for example, 0047).'],
  codeused: ['Bu kod band. Boshqa 4 raqamli kod tanlang.', 'This code is in use. Choose another four-digit code.'],
  badsettings: ['Poyga sozlamalari serverga mos emas. Trassa va kun vaqtini qayta tanlang.', 'Invalid race settings. Check the track and time of day.'],
  version: ['Server va ilova versiyalari mos emas. PC va Android’ni birga yangilang.', 'Server and app versions differ. Update PC and Android together.'],
  trackmismatch: ['Trassa geometriyasi mos kelmadi. Barcha qurilmalarda bir xil versiyani ishlating.', 'Track geometry differs. Use the same version on all devices.'],
  loadcancelled: ['Yuklanish bekor qilindi. Lobby’da qayta tayyor bo‘ling.', 'Loading cancelled. Ready up again in the lobby.'],
  loadfailed: ['Qurilmalardan biri trassani yuklay olmadi. Qayta urinib ko‘ring.', 'A device could not load the track. Please retry.'],
  loadtimeout: ['Trassa yuklanishini kutish vaqti tugadi. Poyga boshlanmadi.', 'Loading timed out. The race did not start.'],
};

/** Profile we show to other players: name, colour and the Car Builder car. */
function useProfile() {
  const teamId = useGame((s) => s.settings.teamId);
  const build = useMemo(() => playerBuild(teamId), [teamId]);
  const [name, setName] = useState(() => localStorage.getItem('vektor-gp:v1:net-name')?.replace(/"/g, '') || build.livery.driver || 'Haydovchi');
  const [color, setColor] = useState(() => localStorage.getItem('vektor-gp:v1:net-color')?.replace(/"/g, '') || build.livery.primary);
  const save = (n: string, c: string) => {
    try { localStorage.setItem('vektor-gp:v1:net-name', JSON.stringify(n)); localStorage.setItem('vektor-gp:v1:net-color', JSON.stringify(c)); } catch { /* private mode */ }
  };
  return { build, name, color, setName: (n: string) => { setName(n); save(n, color); }, setColor: (c: string) => { setColor(c); save(name, c); } };
}

export function MultiplayerScreen() {
  const L = useL();
  const status = useNet((s) => s.status);
  const room = useNet((s) => s.room);
  const error = useNet((s) => s.error);
  const setScreen = useGame((s) => s.setScreen);
  const back = () => { net.disconnect(); setScreen('menu'); };
  return (
    <div className="mp-screen">
      <div className="mp-card">
        <header className="mp-head">
          <h2>{L('Multiplayer', 'Multiplayer')} <small>LAN</small></h2>
          <button className="close-x" onClick={back}>{L('Menyu', 'Menu')}</button>
        </header>
        {error && <div className="mp-error" role="alert">{L(...(ERRORS[error] ?? [error, error]))}</div>}
        {status === 'reconnecting' && <p role="status" className="mp-error">{L('Aloqa uzildi. Qayta ulanmoqda…', 'Connection lost. Reconnecting…')}</p>}
        {status !== 'online' && status !== 'reconnecting' ? <Connect /> : room ? <Lobby room={room} /> : <RoomChooser />}
      </div>
    </div>
  );
}

function Connect() {
  const L = useL();
  const server = useNet((s) => s.server);
  const setServer = useNet((s) => s.setServer);
  const status = useNet((s) => s.status);
  const p = useProfile();
  const [addr, setAddr] = useState(server);
  const connect = () => {
    getAudioContext();
    setServer(addr.trim() || defaultServer());
    net.connect({ name: p.name, color: p.color, build: p.build }).catch(() => { /* error shown from the store */ });
  };
  return (
    <div className="mp-connect">
      <label className="field"><span>{L('Ismingiz', 'Your name')}</span>
        <input className="mp-input" value={p.name} maxLength={18} onChange={(e) => p.setName(e.target.value)} />
      </label>
      <div className="field"><span>{L('Rangingiz', 'Your colour')}</span><ColorRow value={p.color} onChange={p.setColor} /></div>
      <label className="field"><span>{L('Server kompyuterining IP manzili va porti', 'Server PC IP address and port')}</span>
        <input className="mp-input num" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="192.168.1.10:3000" onKeyDown={(e) => e.key === 'Enter' && connect()} />
      </label>
      <p className="mp-hint">{L('Bir xil Wi-Fi’da bo‘ling. PC’da LAN serverni yoqing va undagi IP:port’ni kiriting. Xona kodi server manzilini almashtirmaydi.', 'Use the same Wi-Fi. Start the LAN server on a PC and enter its IP:port. A room code does not replace the server address.')}</p>
      <button className="btn primary" onClick={connect} disabled={status === 'connecting'} autoFocus>
        <span>{status === 'connecting' ? L('Ulanmoqda…', 'Connecting…') : L('Ulanish', 'Connect')}</span>
      </button>
    </div>
  );
}

function ColorRow({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="mp-colors">
      {COLORS.map((c) => <button key={c} className="swatch" style={{ background: c }} aria-label={c} aria-pressed={c.toLowerCase() === value.toLowerCase()} onClick={() => onChange(c)} />)}
    </div>
  );
}

/** Both platforms read the same registry, including generated tracks. */
function useRoomTracks() {
  return useMemo(() => {
    const tracks = listTracks();
    const daily = getTrackData(todaysTrackId());
    return tracks.some((track) => track.id === daily.id) ? tracks : [...tracks, daily];
  }, []);
}

function RoomCode({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const L = useL();
  return <label className="field"><span>{L('Xona kodi — 4 raqam', 'Room code — 4 digits')}</span>
    <input className="mp-input mp-code num" type="text" inputMode="numeric" pattern="[0-9]{4}"
      autoComplete="off" aria-label={L('To‘rt raqamli xona kodi', 'Four-digit room code')} required maxLength={4}
      value={value} placeholder="0047" onChange={(e) => onChange(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))} />
  </label>;
}

function RaceFields({ trackId, timeOfDay, laps, ai, maxAi, onChange, disabled = false }: {
  trackId: string; timeOfDay: string; laps: number; ai: number; maxAi: number; disabled?: boolean;
  onChange: (value: { trackId?: string; timeOfDay?: string; laps?: number; aiFill?: number }) => void;
}) {
  const L = useL();
  const lang = useGame((s) => s.settings.lang);
  const tracks = useRoomTracks();
  const data = getTrackData(trackId);
  const times = data.timesOfDay ?? [{ id: 'default', label: { uz: 'Standart', en: 'Default' } }];
  return <fieldset className="mp-race-fields" disabled={disabled}>
    <label className="field"><span>{L('Trassa', 'Track')}</span>
      <select className="track-select" value={trackId} onChange={(e) => onChange({ trackId: e.target.value })}>
        {!tracks.some((t) => t.id === trackId) && <option value={trackId}>{data.name}</option>}
        {tracks.map((t) => <option key={t.id} value={t.id}>{lang === 'en' ? t.nameEn : t.name}</option>)}
      </select>
    </label>
    <label className="field"><span>{L('Kunning vaqti', 'Time of day')}</span>
      <select value={timeOfDay} onChange={(e) => onChange({ timeOfDay: e.target.value })}>
        {times.map((time) => <option key={time.id} value={time.id}>{time.label[lang === 'en' ? 'en' : 'uz']}</option>)}
      </select>
    </label>
    <label className="field"><span>{L('Aylana soni', 'Laps')}</span>
      <select value={laps} onChange={(e) => onChange({ laps: Number(e.target.value) })}>
        {Array.from({ length: 99 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
      </select>
    </label>
    <label className="field"><span>{L('AI bolidlar soni', 'AI cars')}</span>
      <select value={Math.min(ai, maxAi)} onChange={(e) => onChange({ aiFill: Number(e.target.value) })}>
        {Array.from({ length: maxAi + 1 }, (_, i) => <option key={i} value={i}>{i}</option>)}
      </select>
    </label>
  </fieldset>;
}

function RoomChooser() {
  const L = useL();
  const rooms = useNet((s) => s.rooms);
  const server = useNet((s) => s.server);
  const online = useNet((s) => s.status === 'online');
  const [tab, setTab] = useState<'create' | 'join'>('create');
  const [code, setCode] = useState('');
  const [classroom, setClassroom] = useState(false);
  const currentTrack = useGame.getState().trackId;
  const [race, setRace] = useState(() => ({ trackId: currentTrack,
    timeOfDay: getTrackData(currentTrack).timesOfDay?.[0]?.id ?? 'default', laps: 3, aiFill: 0 }));
  useEffect(() => {
    if (!online) return;
    net.send({ type: 'list' });
    const id = setInterval(() => { if (!document.hidden) net.send({ type: 'list' }); }, 2000);
    return () => clearInterval(id);
  }, [online]);
  const join = (c: string) => { if (!validRoomCode(c)) return; useNet.setState({ error: null }); net.send({ type: 'join', code: c }); };
  const create = () => {
    if (!validRoomCode(code)) return;
    useNet.setState({ error: null });
    net.send({ type: 'create', code, spectator: classroom, ...race, physicsLevel: useGame.getState().settings.physicsLevel, ...trackShare(race.trackId) });
  };
  return <>
    <p className="mp-hint mp-server">{L('Server', 'Server')}: <b>{server}</b> · <button className="link" onClick={() => net.disconnect()}>{L('Manzilni o‘zgartirish', 'Change address')}</button></p>
    <div className="mp-actions" role="group" aria-label={L('Xona amallari', 'Room actions')}>
      <button className={'btn ' + (tab === 'create' ? 'primary' : '')} aria-pressed={tab === 'create'} onClick={() => { setTab('create'); useNet.setState({ error: null }); }}><span>{L('Xona yaratish', 'Create room')}</span></button>
      <button className={'btn ' + (tab === 'join' ? 'primary' : '')} aria-pressed={tab === 'join'} onClick={() => { setTab('join'); useNet.setState({ error: null }); }}><span>{L('Ulanish', 'Join')}</span></button>
    </div>
    <div className="panel-grid">
      <form className="panel-col" onSubmit={(e) => { e.preventDefault(); if (online) tab === 'create' ? create() : join(code); }}>
        <RoomCode value={code} onChange={setCode} />
        {tab === 'create' && <>
          <RaceFields {...race} ai={race.aiFill} maxAi={MAX_CARS - (classroom ? 0 : 1)} onChange={(patch) => setRace((r) => ({ ...r, ...patch,
            ...(patch.trackId ? { timeOfDay: getTrackData(patch.trackId).timesOfDay?.[0]?.id ?? 'default' } : {}) }))} />
          <label className="mp-check"><input type="checkbox" checked={classroom} onChange={(e) => setClassroom(e.target.checked)} />
            <span>{L('Sinf rejimi: men tomoshabin (proyektor)', 'Classroom mode: I am a spectator (projector)')}</span>
          </label>
        </>}
        <button className="btn primary" type="submit" disabled={!online || !validRoomCode(code)}><span>{tab === 'create' ? L('Xonani yaratish', 'Create this room') : L('Kod bilan ulanish', 'Join by code')}</span></button>
        <p className="mp-hint">{L('0000 va boshida nol bor kodlar ham ishlaydi. Kod shu server ichida amal qiladi.', '0000 and leading-zero codes are valid. Codes apply to this server only.')}</p>
      </form>
      <div className="panel-col">
        <h3>{L('Ochiq xonalar', 'Open rooms')}</h3>
        {rooms.length === 0 && <p className="mp-hint">{L('Hozircha xona yo‘q.', 'No rooms yet.')}</p>}
        <ul className="mp-rooms">
          {rooms.map((r) => <li key={r.code}>
            <b className="num">{r.code}</b><span>{r.host} · {r.track} · {r.laps} {L('aylana', 'laps')}</span>
            <span className="num">{r.players}/{r.max}</span>
            <button className="btn small" disabled={!online || r.phase !== 'lobby' || r.players >= r.max} onClick={() => join(r.code)}><span>{r.phase === 'lobby' ? L('Kirish', 'Join') : L('Poygada', 'Racing')}</span></button>
          </li>)}
        </ul>
      </div>
    </div>
  </>;
}

function Lobby({ room }: { room: RoomView }) {
  const L = useL();
  const myId = useNet((s) => s.myId);
  const ping = useNet((s) => s.ping);
  const me = room.members.find((m) => m.id === myId);
  const isHost = room.hostId === myId;
  const s = room.settings;
  const tracks = useRoomTracks();
  const online = useNet((state) => state.status === 'online');
  const drivers = room.members.filter((m) => !m.spectator);
  const maxAi = Math.max(0, s.gridSize - drivers.length);
  const allReady = online && drivers.length > 0 && room.members.every((m) => m.connected) && drivers.every((m) => m.ready || m.id === room.hostId);
  const trackForMap = room.hasTrackData || tracks.some((x) => x.id === s.trackId) ? (room.hasTrackData ? roomTrackId(room) : s.trackId) : null;
  return (
    <div className="mp-lobby">
      <div className="mp-code-big" aria-label={L('Xona kodi', 'Room code')}>
        <small>{L('Xona kodi', 'Room code')}</small><b className="num">{room.code}</b>
        <span className="mp-ping num">{ping ?? '–'} ms</span>
      </div>
      <div className="panel-grid">
        <div className="panel-col">
          <h3>{L('O‘yinchilar', 'Players')} <span className="num">{drivers.length}/{MAX_PLAYERS}</span></h3>
          <ul className="mp-players">
            {room.members.map((m) => (
              <li key={m.id} className={m.connected ? '' : 'away'}>
                <i className="dot" style={{ background: m.color }} />
                <span className="mp-name">{m.name}{m.id === room.hostId && <em> · {L('egasi', 'host')}</em>}{m.id === myId && <em> · {L('siz', 'you')}</em>}</span>
                <span className="mp-car">{m.spectator ? L('tomoshabin', 'spectator') : m.build?.name ?? ''}</span>
                <span className={'mp-ready' + (m.ready || m.id === room.hostId ? ' on' : '')}>{!m.connected ? L('Qayta ulanmoqda…', 'Reconnecting…') : m.spectator ? '👁' : m.ready || m.id === room.hostId ? L('Tayyor', 'Ready') : L('Kutilmoqda', 'Waiting')}</span>
              </li>
            ))}
            {s.aiFill > 0 && <li className="ai"><i className="dot" style={{ background: '#888' }} /><span className="mp-name">+ {s.aiFill} AI</span><span className="mp-car">{L(DIFF_UZ[s.difficulty][0], DIFF_UZ[s.difficulty][1])}</span><span /></li>}
          </ul>
          {me && !me.spectator && (
            <div className="field"><span>{L('Rangingiz', 'Your colour')}</span><ColorRow value={me.color} onChange={(c) => { localStorage.setItem('vektor-gp:v1:net-color', JSON.stringify(c)); net.setProfile({ color: c }); }} /></div>
          )}
          <Chat />
        </div>
        <div className="panel-col">
          <h3>{L('Poyga', 'Race')}</h3>
          {s.aiFill !== s.aiRequested && <p className="mp-hint" role="status">{L('Grid sig‘imi sabab AI soni moslashtirildi', 'AI reduced to fit the grid')}: {s.aiRequested} → {s.aiFill} ({s.gridSize} {L('joy', 'slots')}).</p>}
          <p className="mp-hint">{L('Sozlama o‘zgarsa barcha haydovchilar qayta tayyor bo‘ladi.', 'Changing settings resets readiness for all drivers.')}</p>
          {isHost ? (
            <>
              <RaceFields trackId={trackForMap ?? s.trackId} timeOfDay={s.timeOfDay} laps={s.laps}
                ai={s.aiFill} maxAi={maxAi} disabled={!online || room.phase !== 'lobby'}
                onChange={(patch) => net.send({ type: 'settings', ...patch,
                  ...(patch.trackId ? trackShare(patch.trackId) : {}) })} />
              {trackForMap && <MiniMap id={trackForMap} />}
              <div className="field"><span>{L('Fizika darajasi', 'Physics level')}</span>
                <Seg value={s.physicsLevel ?? 'v2'} options={['arcade', 'mid', 'sim', 'v2'] as const} onChange={(v) => net.send({ type: 'settings', physicsLevel: v })} label={(v) => L(PHYS_UZ[v][0], PHYS_UZ[v][1])} />
              </div>
              {s.aiFill > 0 && (
                <div className="field"><span>{L('AI darajasi', 'AI level')}</span>
                  <Seg value={s.difficulty} options={DIFFICULTIES} onChange={(v) => net.send({ type: 'settings', difficulty: v })} label={(v) => L(DIFF_UZ[v][0], DIFF_UZ[v][1])} />
                </div>
              )}
              <button className="btn primary" disabled={!allReady || !s.trackLength} onClick={() => { getAudioContext(); useNet.setState({ error: null }); net.send({ type: 'start' }); }}>
                <span>{allReady ? L('Poygani boshlash', 'Start race') : L('Hamma tayyor bo‘lishini kuting', 'Waiting for everyone')}</span>
              </button>
            </>
          ) : (
            <>
              <div className="field"><span>{L('Trassa', 'Track')}</span><b>{s.trackName}</b></div>
              {trackForMap && <MiniMap id={trackForMap} />}
              <div className="field"><span>{L('Kunning vaqti', 'Time of day')}</span><b>{getTrackData(trackForMap ?? s.trackId).timesOfDay?.find((t) => t.id === s.timeOfDay)?.label[useGame.getState().settings.lang === 'en' ? 'en' : 'uz'] ?? s.timeOfDay}</b></div>
              <div className="field"><span>{L('Aylanalar', 'Laps')}</span><b className="num">{s.laps}</b></div>
              <div className="field"><span>{L('Fizika darajasi', 'Physics level')}</span><b>{L(PHYS_UZ[s.physicsLevel ?? 'v2'][0], PHYS_UZ[s.physicsLevel ?? 'v2'][1])}</b></div>
              <div className="field"><span>AI</span><b>{s.aiFill}</b></div>
              {s.aiFill > 0 && <div className="field"><span>AI</span><b>{s.aiFill} · {L(DIFF_UZ[s.difficulty][0], DIFF_UZ[s.difficulty][1])}</b></div>}
              {me && !me.spectator && (
                <button className={'btn ' + (me.ready ? '' : 'primary')} disabled={!online} onClick={() => { getAudioContext(); net.send({ type: 'ready', ready: !me.ready }); }}>
                  <span>{me.ready ? L('Tayyor emasman', 'Not ready') : L('Tayyorman!', 'Ready!')}</span>
                </button>
              )}
            </>
          )}
          <button className="btn ghost" onClick={() => net.send({ type: 'leave' })}><span>{L('Xonadan chiqish', 'Leave room')}</span></button>
        </div>
      </div>
    </div>
  );
}

export function Chat({ compact = false }: { compact?: boolean }) {
  const chat = useNet((s) => s.chat);
  const presets = useNet((s) => s.presets);
  return (
    <div className={'mp-chat' + (compact ? ' compact' : '')}>
      <ul aria-live="polite">
        {chat.slice(compact ? -3 : -6).map((c) => <li key={c.id}>{c.from && <b style={{ color: c.color }}>{c.from}: </b>}{c.text}</li>)}
      </ul>
      <div className="mp-presets">
        {presets.map((p, i) => <button key={i} className="chip" onClick={() => net.send({ type: 'chat', preset: i })}>{p}</button>)}
      </div>
    </div>
  );
}

/** Results from the server, shown over the race view. */
export function MpResults({ room }: { room: RoomView }) {
  const L = useL();
  const myId = useNet((s) => s.myId);
  const isHost = room.hostId === myId;
  const rows = room.results ?? [];
  const leave = () => { net.send({ type: 'leave' }); useGame.getState().setScreen('lobby'); };
  return (
    <div className="overlay results">
      <div className="results-card mp-results" role="dialog" aria-label={L('Natijalar', 'Results')}>
        <h2>{L('Natijalar', 'Results')}</h2>
        <p className="results-sub">{room.settings.trackName} · {room.settings.laps} {L('aylana', 'laps')} · {L('xona', 'room')} <b className="num">{room.code}</b></p>
        <table>
          <thead><tr><th>#</th><th>{L('Haydovchi', 'Driver')}</th><th>{L('Vaqt', 'Time')}</th><th>{L('Eng yaxshi', 'Best')}</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.netId} className={r.owner === myId && r.kind === 'player' ? 'me' : ''}>
                <td className="num">{r.pos}</td>
                <td><i className="dot" style={{ background: r.color }} />{r.name || 'AI'}{r.kind === 'ai' && <small> AI</small>}{r.flags ? <small title={L('Server tekshiruvi', 'Server check')}> ⚠</small> : null}</td>
                <td className="num">{r.dnf ? `DNF · ${r.laps} ${L('aylana', 'laps')}` : r.pos === 1 ? formatTime(r.time!) : '+' + (r.gap ?? 0).toFixed(3)}</td>
                <td className="num">{r.best ? formatTime(r.best) : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Chat compact />
        <div className="results-btns">
          {isHost
            ? <button className="g-btn primary" onClick={() => net.send({ type: 'again' })} autoFocus>{L('Yana bir poyga', 'Race again')}</button>
            : <p className="mp-hint">{L('Xona egasi yangi poygani boshlashini kuting…', 'Waiting for the host to start another race…')}</p>}
          <button className="g-btn" onClick={leave}>{L('Chiqish', 'Leave')}</button>
        </div>
      </div>
    </div>
  );
}

/** Classroom mode: the host's screen becomes a big leaderboard for the projector. */
export function ProjectorBoard({ session }: { session: Session }) {
  const L = useL();
  useTicker(250);
  const room = useNet((s) => s.room);
  const race = session.race;
  if (!race) return null;
  const order = race.order.filter((rc) => !rc.gone);
  const leaderLap = Math.min(race.setup.laps, Math.max(1, order[0]?.timer.lap ?? 1));
  return (
    <div className="projector">
      <header>
        <b className="num">{room?.code}</b>
        <span>{room?.settings.trackName}</span>
        <span className="num">{race.started ? `${L('Aylana', 'Lap')} ${leaderLap}/${race.setup.laps}` : race.phase === 'lights' ? '● ● ● ● ●' : L('Start kutilmoqda', 'Waiting for the start')}</span>
      </header>
      <ol>
        {order.map((rc) => (
          <li key={rc.id} className={session.focus === rc ? 'focus' : ''} onClick={() => { session.focus = rc; }}>
            <span className="pos num">{rc.position}</span>
            <i className="dot" style={{ background: rc.color }} />
            <span className="name">{rc.name}{rc.kind === 'ai' || (rc.kind === 'remote' && rc.netId?.startsWith('ai')) ? <small> AI</small> : null}</span>
            <span className="gap num">{rc.finished ? '🏁 ' : ''}{race.gapText(rc) || (race.started ? L('Lider', 'Leader') : '')}</span>
            <span className="best num">{rc.bestLap ? formatTime(rc.bestLap) : ''}</span>
          </li>
        ))}
      </ol>
      <footer>
        <span>{L('Kamera: C · Mashinani tanlash: ro‘yxatni bosing', 'Camera: C · Pick a car: click the list')}</span>
        {race.started && <button className="btn small" onClick={() => net.send({ type: 'abort' })}><span>{L('Poygani tugatish', 'End race')}</span></button>}
      </footer>
    </div>
  );
}

export function MpLoading() {
  const L = useL();
  const room = useNet((s) => s.room);
  const myId = useNet((s) => s.myId);
  if (!room || room.phase !== 'loading') return null;
  return <div className="overlay"><div className="pause mp-wait" role="status">
    <h2>{L('Qurilmalar yuklanmoqda', 'Waiting for devices')}</h2>
    <p>{room.members.filter((m) => m.loaded && m.connected).length}/{room.members.length} · {room.settings.trackName}</p>
    <ul>{room.members.map((m) => <li key={m.id}>{m.name}: {L(!m.connected ? 'Aloqa uzilgan' : m.loaded ? 'Tayyor' : 'Yuklanmoqda…', !m.connected ? 'Disconnected' : m.loaded ? 'Ready' : 'Loading…')}</li>)}</ul>
    <p className="mp-hint">{L('Barcha qurilmalar tayyor bo‘lgandan keyin umumiy start beriladi.', 'The shared start begins after every device is ready.')}</p>
    {room.hostId === myId && <button className="btn" onClick={() => net.send({ type: 'cancelLoading' })}><span>{L('Lobby’ga qaytish', 'Return to lobby')}</span></button>}
    <button className="btn ghost" onClick={() => net.send({ type: 'leave' })}><span>{L('Xonadan chiqish', 'Leave room')}</span></button>
  </div></div>;
}

/** Ping + incoming chat during a race. */
export function NetHud() {
  const ping = useNet((s) => s.ping);
  const status = useNet((s) => s.status);
  const chat = useNet((s) => s.chat);
  useTicker(500);
  const recent = chat.filter((c) => Date.now() - c.at < 6000).slice(-3);
  return (
    <div className="net-hud">
      <span className={'net-ping num' + (status !== 'online' ? ' bad' : ping && ping > 120 ? ' warn' : '')}>{status === 'online' ? `${ping ?? '–'} ms` : '…'}</span>
      {recent.map((c) => <div key={c.id} className="net-chat"><b style={{ color: c.color }}>{c.from}</b> {c.text}</div>)}
    </div>
  );
}

