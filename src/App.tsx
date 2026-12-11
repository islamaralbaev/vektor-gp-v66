import { clearRace } from './game/raceSave';
import { useGfx } from './game/gfxGuard';
import { loadBegin, loadPhase, loadProgress, useLoadProgress, LOAD_PHASE_NAME } from './game/loadProgress';
import { useCallback, useEffect, useState } from 'react';
import { useGame } from './game/store';
import { SetupScreen } from './ui/SetupScreen';
import { createSession, endSession, type Session } from './game/session';
import { preparedOptions } from './game/prepare';
import { DriveScene } from './game/DriveScene';
import { attachKeyboard, detachKeyboard, clearActions } from './input/keyboard';
import { MainMenu } from './ui/MainMenu';
import { LoadingScreen, LoadBar } from './ui/LoadingScreen';
import { HUD } from './ui/HUD';
import { PauseMenu } from './ui/PauseMenu';
import { RetireScreen, RaceResults, LapCompare, useTicker } from './ui/RaceOverlays';
import { Spectator } from './ui/Spectator';
import { SettingsPanel } from './ui/SettingsPanel';
import { GeneratorPanel, DailyPanel } from './ui/TrackPanels';
import { RacePanel, TimeTrialPanel } from './ui/ModePanels';
import { TrackEditor } from './editor/TrackEditor';
import { CarBuilder } from './ui/CarBuilder';
import { Credits } from './ui/Credits';
import { TrainingScreen } from './ui/TrainingScreen';
import { MultiplayerScreen, MpResults, ProjectorBoard, NetHud, MpLoading } from './ui/Multiplayer';
import { net, useNet } from './net/client';
import { hashTrack } from './game/ghost';
import { attachNet, roomTrackId } from './net/mpSession';
import { PitMenu, CameraCalib } from './ui/TyreUI';
import { GarageMenu } from './ui/GarageMenu';
import { TouchControls } from './ui/TouchControls';
import { TouchLayoutEditor } from './ui/TouchLayoutEditor';
import { exitApp } from './native/platform';
import { useT } from './i18n/useT';
import { PerfOverlay } from './ui/PerfOverlay';
import './ui/styles.css';

/** Android back button on the main menu. */
function ExitConfirm() {
  const t = useT();
  const no = () => useGame.getState().setExitAsk(false);
  return (
    <div className="overlay" onClick={no}>
      <div className="pause exit-ask" onClick={(e) => e.stopPropagation()} role="alertdialog" aria-label={t('exit.ask')}>
        <h2>{t('exit.ask')}</h2>
        <div className="stack">
          <button className="btn primary" autoFocus onClick={no}><span>{t('exit.no')}</span></button>
          <button className="btn" onClick={exitApp}><span>{t('exit.yes')}</span></button>
        </div>
      </div>
    </div>
  );
}

function Drive() {
  const trackId = useGame((s) => s.trackId);
  const mode = useGame((s) => s.mode);
  const sessionId = useGame((s) => s.sessionId);
  const paused = useGame((s) => s.paused);
  const setScreen = useGame((s) => s.setScreen);
  const perfOn = useGame((s) => !!s.settings.perfOverlay);
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    clearActions();
    // (v57: a restart does not pass the loading screen — the progress starts over here, and the curtain below is
    // remounted with the new session, so it covers the scene until that session is pre-warmed: no black screen)
    if (loadProgress().phase === 'done' || loadProgress().phase === null) loadBegin('session');
    loadPhase('session');
    const s = createSession(trackId, mode, preparedOptions(trackId, mode));
    // (v62: no "continue the race" — a race left is gone; an old save from earlier versions is removed)
    clearRace();
    if (useGame.getState().pendingResume) useGame.setState({ pendingResume: null });
    loadPhase('scene');
    setSession(s);
    // multiplayer: hook the session to the server and report that this client is ready for the lights
    const detach = mode === 'mp' ? attachNet(s) : null;
    // The server waits for the actual scene, including spectators' models and textures.
    let poll = 0;
    if (mode === 'mp') {
      poll = window.setInterval(() => {
        if (!s.ready || !net.connected || useNet.getState().status !== 'online') return;
        const state = useNet.getState();
        const room = state.room;
        if (room?.phase === 'loading' && !room.members.find((m) => m.id === state.myId)?.loaded) {
          const data = { ...s.track.data, id: room.settings.trackId };
          net.send({ type: 'loaded', trackHash: hashTrack(data) });
        }
        if (room && room.phase !== 'loading') clearInterval(poll);
      }, 250);
    }
    return () => {
      clearInterval(poll); detach?.(); endSession(); };
  }, [trackId, mode, sessionId]);

  useEffect(() => {
    attachKeyboard();
    // Ctrl is the downshift key: guard against an accidental Ctrl+W closing the tab mid-lap
    const guard = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', guard);
    const onHidden = () => { if (document.hidden) useGame.getState().setPaused(true); };
    // F3: performance overlay
    const onF3 = (e: KeyboardEvent) => { if (e.code === 'F3') { e.preventDefault(); const g = useGame.getState(); g.updateSettings({ perfOverlay: !g.settings.perfOverlay }); } };
    window.addEventListener('keydown', onF3);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      detachKeyboard();
      window.removeEventListener('beforeunload', guard);
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('keydown', onF3);
    };
  }, []);

  if (!session) return null;
  return (
    <div className="drive">
      <Curtain session={session} key={'c' + sessionId} />
      <DriveScene session={session} key={sessionId} />
      {session.spectator ? <ProjectorBoard session={session} /> : <HUD session={session} />}
      {!session.spectator && <TouchControls session={session} />}
      {mode === 'mp' && <NetHud />}
      <PitMenu />
      <GarageMenu />
      <CameraCalib />
      <DriveOverlays session={session} />
      {session.race && <Spectator session={session} />}
      {perfOn && <PerfOverlay />}
      <GfxProblem />
      {paused && !session.comparison && <PauseMenu onExit={() => { if (mode === 'mp') net.send({ type: 'leave' }); if (mode === 'race') clearRace(); setScreen(useGame.getState().returnTo); }} />}
    </div>
  );
}

/**
 * The loading screen stays up over the 3D view until the scene is pre-warmed (every shader compiled, every texture
 * and buffer uploaded), so the first frames of driving do nothing for the first time.
 */
function Curtain({ session }: { session: Session }) {
  const t = useT();
  const prog = useLoadProgress();
  const [up, setUp] = useState(!session.ready);
  useEffect(() => {
    if (session.ready) { setUp(false); return; }
    setUp(true);   // (v57: a new session — restart — brings the curtain back)
    const t0 = performance.now();
    const id = setInterval(() => {
      // (never stuck behind it: 60 s at most — the pre-warm itself gives up waiting for models after 900 frames)
      if (!session.ready && performance.now() - t0 > 60000) {
        if (session.mode === 'mp') {
          net.send({ type: 'loadFailed' });
          clearInterval(id);
          return;
        }
        session.ready = true;
      }
      if (session.ready) { setUp(false); clearInterval(id); }
    }, 50);
    return () => clearInterval(id);
  }, [session]);
  if (!up) return null;
  return (
    <div className="loading">
      <div className="loading-inner">
        <h2>{session.track.data.name}</h2>
        <div style={{ color: 'var(--muted)' }}>{t('loading.warm')}…</div>
        <LoadBar pct={prog.pct} label={prog.phase ? LOAD_PHASE_NAME[useGame.getState().settings.lang === 'en' ? 'en' : 'uz'][prog.phase] : ''} />
        {session.mode === 'mp' && <button className="btn" onClick={() => {
          const state = useNet.getState();
          net.send({ type: state.room?.hostId === state.myId ? 'cancelLoading' : 'leave' });
        }}><span>{useGame.getState().settings.lang === 'en' ? 'Cancel loading / leave' : 'Yuklanishni bekor qilish / chiqish'}</span></button>}
      </div>
    </div>
  );
}

/** v62: the picture could not be drawn even at Low — say so, show the error, offer the way out */
function GfxProblem() {
  const problem = useGfx((g) => g.problem);
  const errors = useGfx((g) => g.errors);
  const en = useGame((s) => s.settings.lang) === 'en';
  if (!problem) return null;
  return (
    <div className="overlay">
      <div className="pause gfx-problem" role="alertdialog">
        <h2>{en ? 'The picture cannot be drawn' : 'Rasm chizilmayapti'}</h2>
        <p className="muted">{en ? 'The race was stopped. Please send a screenshot of this window.' : 'Poyga to‘xtatildi. Iltimos, shu oynaning skrinshotini yuboring.'}</p>
        <pre className="err-log">{errors.slice(-6).map((e) => `${e.at}  ${e.msg}`).join('\n')}</pre>
        <div className="stack">
          <button className="btn primary" onClick={() => { useGfx.setState((g) => ({ problem: null, epoch: g.epoch + 1 })); }}><span>{en ? 'Try again' : 'Qayta urinish'}</span></button>
          <button className="btn" onClick={() => { useGfx.setState({ problem: null }); useGame.getState().setScreen('menu'); }}><span>{en ? 'Menu' : 'Menyu'}</span></button>
        </div>
      </div>
    </div>
  );
}

/** Results after a race, lap comparison after a Time Trial lap. */
function DriveOverlays({ session }: { session: Session }) {
  useTicker(300);
  const st = useGame.getState();
  const race = session.race;
  const cmp = session.comparison;
  const room = useNet((s) => s.room);
  useEffect(() => { if (cmp && !useGame.getState().paused) useGame.getState().setPaused(true); }, [cmp]);
  if (session.mode === 'mp') return room?.phase === 'results' ? <MpResults room={room} /> : <MpLoading />;
  if (session.comparison) {
    return <LapCompare session={session} cmp={session.comparison} onContinue={() => { session.comparison = null; st.setPaused(false); }} />;
  }
  // (v62: the race is over — "Natijalarga o'tish", the flag, the end of the race — the results are final)
  if (race && (session.ended || session.resultsNow)) return <RaceResults session={session} onAgain={() => st.restart()} onMenu={() => st.setScreen(st.returnTo)} />;
  if (race && race.playerFinishedAt !== null && session.wallTime - race.playerFinishedAt > 3 && !(session.watching && race.phase !== 'done')) {
    return <RaceResults session={session} onAgain={() => st.restart()} onMenu={() => st.setScreen(st.returnTo)} />;
  }
  // the player's car is out: the retirement screen (or, watching the rest of the race, the results at its end)
  if (race && session.retire) {
    if (!session.watching) return session.wallTime - session.retire.at > 1.2 ? <RetireScreen session={session} onRestart={() => st.restart()} onMenu={() => st.setScreen(st.returnTo)} /> : null;
    if (race.phase === 'done') return <RaceResults session={session} onAgain={() => st.restart()} onMenu={() => st.setScreen(st.returnTo)} />;
  }
  return null;
}

/** Lobby → loading → race → results → lobby, driven by the server's room phase. */
function useMultiplayerFlow() {
  const room = useNet((s) => s.room);
  const phase = room?.phase;
  useEffect(() => {
    const st = useGame.getState();
    const inMpRace = (st.screen === 'drive' || st.screen === 'loading') && st.mode === 'mp';
    if (room && (phase === 'loading' || phase === 'racing') && st.screen === 'lobby') {
      st.setReturnTo('lobby');
      st.startSession('mp', roomTrackId(room));
    } else if (inMpRace && (!room || phase === 'lobby')) {
      st.setScreen('lobby');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, room?.code, !!room]);
}

export default function App() {
  const screen = useGame((s) => s.screen);
  const settingsOpen = useGame((s) => s.settingsOpen);
  const setupScreen = useGame((s) => s.setupScreen);
  const setScreen = useGame((s) => s.setScreen);
  const setSettingsOpen = useGame((s) => s.setSettingsOpen);
  const panel = useGame((s) => s.panel);
  const layoutEditor = useGame((s) => s.layoutEditor);
  const exitAsk = useGame((s) => s.exitAsk);
  const lang = useGame((s) => s.settings.lang);
  const onReady = useCallback(() => setScreen('drive'), [setScreen]);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  useMultiplayerFlow();

  return (
    <>
      {screen === 'menu' && <MainMenu />}
      {screen === 'loading' && <LoadingScreen onReady={onReady} />}
      {screen === 'drive' && <Drive />}
      {screen === 'editor' && <TrackEditor />}
      {screen === 'garage' && <CarBuilder />}
      {screen === 'credits' && <Credits />}
      {screen === 'training' && <TrainingScreen />}
      {screen === 'lobby' && <MultiplayerScreen />}
      {screen === 'menu' && panel === 'generator' && <GeneratorPanel />}
      {screen === 'menu' && panel === 'daily' && <DailyPanel />}
      {screen === 'menu' && panel === 'race' && <RacePanel />}
      {screen === 'menu' && panel === 'tt' && <TimeTrialPanel />}
      {setupScreen && <SetupScreen />}
      {settingsOpen && <SettingsPanel onClose={() => setSettingsOpen(false)} />}
      {layoutEditor && <TouchLayoutEditor />}
      {exitAsk && <ExitConfirm />}
    </>
  );
}
