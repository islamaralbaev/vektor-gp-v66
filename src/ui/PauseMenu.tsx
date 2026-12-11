import { net, useNet } from '../net/client';
import { useEffect, useState } from 'react';
import { PracticeSummary } from './PracticeSummary';
import { useGame } from '../game/store';
import { useT } from '../i18n/useT';
import { getSession } from '../game/session';
import { LapList } from './GarageMenu';
import { downloadLap } from '../game/lapTelemetry';
import { formatTime } from '../game/lapTimer';
import { clearActions, pushAction } from '../input/keyboard';

export function PauseMenu({ onExit }: { onExit: () => void }) {
  const t = useT();
  const setPaused = useGame((s) => s.setPaused);
  const restart = useGame((s) => s.restart);
  const setSettingsOpen = useGame((s) => s.setSettingsOpen);
  const mode = useGame((s) => s.mode);
  const racingLine = useGame((s) => s.settings.assists.racingLine);
  const session = getSession();
  const laps = session?.timer.completedLaps ?? [];
  const room = useNet((s) => s.room);
  const myId = useNet((s) => s.myId);
  const lang = useGame((s) => s.settings.lang);
  const [summary, setSummary] = useState(false);
  const [saved, setSaved] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' && !useGame.getState().settingsOpen && !useGame.getState().setupScreen) { clearActions(); setPaused(false); }
    };
    // delay so the Esc that opened the menu does not close it
    const id = setTimeout(() => window.addEventListener('keydown', onKey), 50);
    return () => { clearTimeout(id); window.removeEventListener('keydown', onKey); };
  }, [setPaused]);

  // v54: practice ends with the session summary (time up, or leaving the session)
  const timeUp = mode === 'practice' && !!session && session.sessionLeft <= 0;
  if (session && mode === 'practice' && (summary || timeUp)) return <PracticeSummary session={session} onExit={onExit} onBack={timeUp ? undefined : () => setSummary(false)} />;
  const exit = () => { if (mode === 'practice' && session && laps.length > 0) setSummary(true); else onExit(); };
  return (
    <div className="overlay">
      <div className="pause">
        {mode === 'practice' && session && <p className="mp-hint num">{lang === 'en' ? 'Session time left' : 'Sessiya vaqti qoldi'}: {Math.floor(session.sessionLeft / 60)}:{String(Math.floor(session.sessionLeft % 60)).padStart(2, '0')}</p>}
        <h2>{t('pause.title')}</h2>
        <div className="stack">
          <button className="btn primary" autoFocus onClick={() => { clearActions(); setPaused(false); }}><span>{t('pause.resume')}</span></button>
          <button className="btn" onClick={() => { clearActions(); setPaused(false); pushAction('reset'); }}><span>{t('pause.reset')} <small className="muted">R</small></span></button>
          <button className="btn" aria-pressed={racingLine} onClick={() => useGame.getState().updateSettings({ assists: { ...useGame.getState().settings.assists, racingLine: !racingLine } })}>
            <span>{t('pause.line')} <small className="muted">L · {racingLine ? '✓' : '—'}</small></span></button>
          {mode !== 'mp' ? <button className="btn" onClick={() => restart()}><span>{t('pause.restart')}</span></button>
            : room?.hostId === myId && <button className="btn" onClick={() => { net.send({ type: 'abort' }); setPaused(false); }}><span>{lang === 'en' ? 'End race for everyone' : 'Poygani hamma uchun tugatish'}</span></button>}
          {/* v59: watch the race — the rest of it after the car is out, or leave the race now and watch */}
          {mode === 'race' && session?.race && session.race.phase !== 'done' && (
            <button className="btn" onClick={() => { if (!session.retire && !session.player.finished) session.retireToWatch(); else { session.watching = true; session.resultsNow = false; if (session.focus === session.player) session.watchNext(0, 'leader'); } clearActions(); setPaused(false); }}>
              <span>{session.retire || session.player.finished ? (lang === 'en' ? 'Watch the race' : 'Poygani kuzatish') : (lang === 'en' ? 'Leave the race and watch' : 'Poygadan chiqib kuzatish')}</span></button>
          )}
          <button className="btn" onClick={() => setSettingsOpen(true)}><span>{t('pause.settings')}</span></button>
          <button className="btn" onClick={exit}><span>{t('pause.exit')}</span></button>
        </div>
        {/* lap list (never deleted by pitting); setup and tyres only in the garage / pit box */}
        {session && laps.length > 0 && <div className="session-laps"><LapList session={session} /></div>}
        {/* v61 TEST: free practice — every completed lap's telemetry as a JSON file (to be removed in a later version) */}
        {mode === 'practice' && session && session.telemetry.laps.length > 0 && (
          <div className="telem-export">
            <h3><span className="test-tag">TEST</span> {lang === 'en' ? 'Telemetry' : 'Telemetriya'}</h3>
            {session.telemetry.laps.slice().reverse().map((l) => (
              <button key={l.lapNumber + ':' + l.recordedAt} className="btn small" onClick={() => { const w = downloadLap(l); setSaved(w); }}>
                <span>{lang === 'en' ? 'TEST: download this lap’s JSON' : 'TEST: shu aylana JSON ini yuklab olish'} — {lang === 'en' ? 'lap' : 'aylana'} {l.lapNumber} · <b className="num">{formatTime(l.time)}</b>{l.valid ? '' : ' ✗'}</span>
              </button>
            ))}
            {saved && <p className="mp-hint">{lang === 'en' ? 'Saved' : 'Saqlandi'}: {saved}</p>}
          </div>
        )}
        {session && <p className="mp-hint">{t('msg.tyresOnlyPit')}</p>}
      </div>
    </div>
  );
}
