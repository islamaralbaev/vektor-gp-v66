import { net, useNet } from '../net/client';
import { useEffect, useMemo, useState } from 'react';
import { useGame } from '../game/store';
import { useT } from '../i18n/useT';
import { TIPS } from '../i18n/strings';
import { getTrackData } from '../tracks/registry';
import { getBuiltTrack } from '../game/session';
import { getTerrain } from '../tracks/terrain';
import { preloadCar } from '../cars/CarView';
import { prepareSession } from '../game/prepare';
import { trackModelProgress } from '../tracks/model/trackModel';
import { loadGeoCache } from '../game/geoCache';
import { loadBegin, loadPhase, useLoadProgress, LOAD_PHASE_NAME } from '../game/loadProgress';

/** Shows a driving tip while the circuit is built (spline sampling + racing line). */
export function LoadingScreen({ onReady }: { onReady: () => void }) {
  const t = useT();
  const lang = useGame((s) => s.settings.lang);
  const trackId = useGame((s) => s.trackId);
  const tip = useMemo(() => TIPS[lang][Math.floor(Math.random() * TIPS[lang].length)], [lang]);
  const data = getTrackData(trackId);

  const quality = useGame((s) => s.settings.quality);
  const mode = useGame((s) => s.mode);
  const ttGhost = useGame((s) => s.ttGhost);
  useEffect(() => { preloadCar(undefined, ['v2']); }, [quality]);
  useEffect(() => {
    const start = performance.now();
    loadBegin();
    let alive = true;
    const controller = new AbortController();
    let finishTimer: ReturnType<typeof setTimeout> | undefined;
    // let the screen paint first, then do the heavy work
    // (v56: the persistent cache first — the circuit's racing line and the cars' geometry come from it)
    const id = setTimeout(() => loadGeoCache().then(() => {
      if (!alive) return;
      const bt = getBuiltTrack(trackId);
      loadPhase('terrain');
      getTerrain(bt);
      loadPhase('ai');
      return prepareSession(trackId, mode, controller.signal).then(() => {
        if (!alive) return;
        // (v53: the tip stays at least 0.6 s — was 1.4 s)
        const wait = Math.max(0, 600 - (performance.now() - start));
        finishTimer = setTimeout(() => alive && onReady(), wait);
      });
    }).catch(() => { if (alive && mode === 'mp') net.send({ type: 'loadFailed' }); }), 60);
    return () => { alive = false; controller.abort(); clearTimeout(id); clearTimeout(finishTimer); };
  }, [trackId, mode, onReady]);
  // real progress while a circuit model downloads
  const [pct, setPct] = useState<number | null>(null);
  useEffect(() => {
    const url = (data.model ?? data.landmarksModel)?.url;
    if (!url) return;
    const id = setInterval(() => setPct(trackModelProgress(url)), 120);
    return () => clearInterval(id);
  }, [data]);
  const prog = useLoadProgress();
  const note = mode === 'race' ? t('race.preparing') : mode === 'timetrial' && ttGhost === 'claude' ? t('tt.computing') : null;

  return (
    <div className="loading">
      <div className="loading-inner">
        <h2>{lang === 'en' ? data.nameEn : data.name}</h2>
        <div style={{ color: 'var(--muted)' }}>{note ?? t('loading.title') + '…'}</div>
        <LoadBar pct={prog.pct} label={prog.phase ? LOAD_PHASE_NAME[lang === 'en' ? 'en' : 'uz'][prog.phase] : ''} />
        {pct !== null && <div className="num" style={{ color: 'var(--muted)', fontSize: 13 }}>{t('loading.model')} {Math.round(pct * 100)}%</div>}
        {mode === 'mp' && <button className="btn" onClick={() => {
          const state = useNet.getState();
          net.send({ type: state.room?.hostId === state.myId ? 'cancelLoading' : 'leave' });
        }}><span>{lang === 'en' ? 'Cancel loading / leave' : 'Yuklanishni bekor qilish / chiqish'}</span></button>}
        <div className="tip"><b>{t('loading.tip')}</b>{tip}</div>
      </div>
    </div>
  );
}

/** v56: the real loading progress — the phase being done and the share of the whole start-up */
export function LoadBar({ pct, label }: { pct: number; label: string }) {
  return (
    <>
      <div className="bar determinate" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></div>
      <div className="num load-phase" style={{ color: 'var(--muted)', fontSize: 13 }}>{label} · {pct}%</div>
    </>
  );
}
