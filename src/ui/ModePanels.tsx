/** Quick Race setup and Time Trial opponent (ghost) panels. */
import { RACE_LENGTHS, lapsFor, raceKm, lengthLabel, lengthFromLaps, type RaceLength } from '../game/raceLength';
import { useMemo, useRef, useState } from 'react';
import { useGame, type TTGhost } from '../game/store';
import { useT } from '../i18n/useT';
import type { StringKey } from '../i18n/strings';
import { getTrackData, listTracks } from '../tracks/registry';
import { getBuiltTrack } from '../game/session';
import { formatTime } from '../game/lapTimer';
import { DIFFICULTIES } from '../ai/driver';
import { playerBuild } from '../cars/garageSave';
import { getAudioContext } from '../audio/engineAudio';
import { MiniMap, Seg } from './TrackPanels';
import { hashTrack, loadGhosts, saveGhost, exportGhost, parseGhost } from '../game/ghost';
import { cachedTrackSim } from '../ai/trackSim';
import { summarize } from '../cars/parts';
import { CompoundPicker } from './TyreUI';

function TrackPicker() {
  const t = useT();
  const lang = useGame((s) => s.settings.lang);
  const trackId = useGame((s) => s.trackId);
  const setTrack = useGame((s) => s.setTrack);
  const list = useMemo(() => { const l = listTracks(); return l.some((x) => x.id === trackId) ? l : [...l, getTrackData(trackId)]; }, [trackId]);
  const track = getTrackData(trackId);
  const built = getBuiltTrack(trackId);
  return (
    <>
      <label className="field"><span>{t('rs.track')}</span>
        <select className="track-select" value={trackId} onChange={(e) => setTrack(e.target.value)}>
          {list.map((x) => <option key={x.id} value={x.id}>{lang === 'en' ? x.nameEn : x.name}</option>)}
        </select>
      </label>
      <MiniMap id={trackId} />
      <div className="facts">
        <span>{(built.length / 1000).toFixed(2)} km</span>
        <span>{t('info.corners')}: {built.corners.length}</span>
        {track.gameplay?.expertLapTarget ? <span>Expert AI: {formatTime(track.gameplay.expertLapTarget)}</span> : null}
      </div>
    </>
  );
}

export function RacePanel() {
  const t = useT();
  const setPanel = useGame((s) => s.setPanel);
  const start = useGame((s) => s.startSession);
  const setup = useGame((s) => s.raceSetup);
  const set = useGame((s) => s.setRaceSetup);
  const trackId = useGame((s) => s.trackId);
  const teamId = useGame((s) => s.settings.teamId);
  const car = useMemo(() => playerBuild(teamId), [teamId]);
  const tyre = useGame((s) => s.tyreChoice);
  const setTyre = useGame((s) => s.setTyreChoice);
  // v58 race length (laps from the circuit's length)
  const len: RaceLength = setup.length ?? lengthFromLaps(setup.laps);
  const lapM = useMemo(() => getBuiltTrack(trackId).length, [trackId]);
  const go = () => {
    getAudioContext();
    setPanel('none');
    useGame.getState().setReturnTo('menu');
    start('race', trackId);
  };
  return (
    <div className="overlay" onClick={() => setPanel('none')}>
      <div className="settings panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t('rs.title')}>
        <header><h2>{t('rs.title')}</h2><button className="close-x" onClick={() => setPanel('none')}>{t('common.close')}</button></header>
        <div className="panel-grid">
          <div className="panel-col"><TrackPicker /></div>
          <div className="panel-col">
            <label className="field"><span>{t('rs.ai')}: <b className="num">{setup.aiCount}</b></span>
              <input type="range" min={1} max={19} value={setup.aiCount} onChange={(e) => set({ aiCount: +e.target.value })} />
            </label>
            <div className="field"><span>{t('rs.length')}</span>
              <Seg value={len} options={RACE_LENGTHS} onChange={(v) => set({ length: v, laps: lapsFor(v, lapM) })} label={(v) => lengthLabel(v)} />
              <small className="muted num race-dist">{lapsFor(len, lapM)} {t('race.lapsWord')} · {raceKm(lapsFor(len, lapM), lapM).toFixed(1)} km{len !== 'l5' && len !== 'l10' ? ` (${t('rs.gpShare')})` : ''}</small>
            </div>
            <div className="field"><span>{t('rs.difficulty')}</span>
              <Seg value={setup.difficulty} options={DIFFICULTIES} onChange={(v) => set({ difficulty: v })} label={(v) => t(`diff.${v}` as StringKey)} />
            </div>
            <label className="field"><span>{t('rs.aggression')}: <b className="num">{Math.round(setup.aggression * 100)}%</b></span>
              <input type="range" min={0} max={100} value={Math.round(setup.aggression * 100)} onChange={(e) => set({ aggression: +e.target.value / 100 })} />
              <span className="range-ends"><small>{t('rs.calm')}</small><small>{t('rs.wild')}</small></span>
            </label>
            <div className="field"><span>{t('rs.start')}</span>
              <Seg value={setup.start} options={['pole', 'random', 'last']} onChange={(v) => set({ start: v })} label={(v) => t(`rs.start.${v}` as StringKey)} />
            </div>
            <div className="field"><span>{t('tyre.title')}</span><CompoundPicker value={tyre} onChange={setTyre} /></div>
            <div className="field"><span>{t('rs.car')}</span><b>{car.name} · #{car.livery.number}</b></div>
            <button className="btn" onClick={() => useGame.getState().openSetup(trackId, 'race')}><span>{t('setup.button')}</span></button>
            <button className="btn primary" onClick={go} autoFocus><span>{t('rs.go')}</span></button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function TimeTrialPanel() {
  const t = useT();
  const setPanel = useGame((s) => s.setPanel);
  const start = useGame((s) => s.startSession);
  const trackId = useGame((s) => s.trackId);
  const choice = useGame((s) => s.ttGhost);
  const setChoice = useGame((s) => s.setTTGhost);
  const teamId = useGame((s) => s.settings.teamId);
  const [note, setNote] = useState('');
  const [rev, setRev] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  const data = getTrackData(trackId);
  const hash = hashTrack(data);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ghosts = useMemo(() => loadGhosts(hash), [hash, rev]);
  const mine = ghosts.find((g) => g.kind === 'player');
  const imported = ghosts.filter((g) => g.kind === 'imported');
  const spec = useMemo(() => summarize(playerBuild(teamId).parts).spec, [teamId]);
  const claudeCached = cachedTrackSim(data, spec, true)?.ideal?.time ?? null;
  const go = () => { getAudioContext(); setPanel('none'); useGame.getState().setReturnTo('menu'); start('timetrial', trackId); };
  const options: { id: TTGhost; title: string; sub: string; disabled?: boolean }[] = [
    { id: 'claude', title: t('tt.claude'), sub: claudeCached ? formatTime(claudeCached) : t('tt.claude.desc') },
    { id: 'best', title: t('tt.best'), sub: mine ? formatTime(mine.time) : t('tt.noBest'), disabled: !mine },
    { id: 'none', title: t('tt.none'), sub: '' },
    ...imported.map((g, k) => ({ id: `imp:${k}` as TTGhost, title: g.driver, sub: `${formatTime(g.time)} · ${g.car}` })),
  ];
  const sel = options.some((o) => o.id === choice && !o.disabled) ? choice : 'claude';
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    const g = parseGhost(await f.text());
    if (!g || g.trackHash !== hash) { setNote(t('tt.badFile')); return; }
    saveGhost(g);
    setRev((n) => n + 1);
    const idx = loadGhosts(hash).filter((x) => x.kind === 'imported').findIndex((x) => x.driver === g.driver && x.time === g.time);
    if (idx >= 0) setChoice(`imp:${idx}`);
    setNote('');
  };
  return (
    <div className="overlay" onClick={() => setPanel('none')}>
      <div className="settings panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t('tt.title')}>
        <header><h2>{t('tt.title')}</h2><button className="close-x" onClick={() => setPanel('none')}>{t('common.close')}</button></header>
        <div className="panel-grid">
          <div className="panel-col"><TrackPicker /></div>
          <div className="panel-col">
            <div className="ghost-list" role="radiogroup">
              {options.map((o) => (
                <button key={o.id} role="radio" aria-checked={sel === o.id} disabled={o.disabled} className={'ghost-opt' + (o.id === 'claude' ? ' claude' : '')} onClick={() => setChoice(o.id)}>
                  <b>{o.title}</b><small>{o.sub}</small>
                </button>
              ))}
            </div>
            <div className="inline">
              <button className="small-btn" onClick={() => file.current?.click()}>{t('tt.import')}</button>
              {mine && <button className="small-btn" onClick={() => setNote(exportGhost(mine) ? t('tt.exported') : t('tt.blocked'))}>{t('tt.export')}</button>}
              <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
            </div>
            {note && <p className="note">{note}</p>}
            <button className="btn" onClick={() => { if (sel !== choice) setChoice(sel); useGame.getState().openSetup(trackId, 'timetrial'); }}><span>{t('setup.button')}</span></button>
            <button className="btn primary" onClick={() => { if (sel !== choice) setChoice(sel); go(); }} autoFocus><span>{t('tt.start')}</span></button>
          </div>
        </div>
      </div>
    </div>
  );
}
