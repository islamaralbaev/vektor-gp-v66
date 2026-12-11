/**
 * "Mashina sozlamalari" — Car Setup screen. Opened from the garage, before Practice / Time Trial / Race (menu)
 * and from the pause menu in Practice and Time Trial. Every slider changes real numbers of the vehicle model
 * (physics/setup.ts → applySetup); saved per track and per car.
 */
import { useMemo, useState } from 'react';
import { useGame, type GameMode } from '../game/store';
import { useT } from '../i18n/useT';
import type { StringKey } from '../i18n/strings';
import { getTrackData, listTracks } from '../tracks/registry';
import { getBuiltTrack, getSession } from '../game/session';
import { playerBuild } from '../cars/garageSave';
import { summarize } from '../cars/parts';
import { formatTime } from '../game/lapTimer';
import { setupCarKey, specWithSetup } from '../game/setups';
import {
  DEFAULT_SETUP, MAX_NAMED, PRESET_IDS, SETUP_RANGES, SUMMARY_IDS, fuelLaps, loadTrackSetups, normalizeSetup, presetSetup,
  recommendedSetup, saveTrackSetups, setupSummary, setupTopSpeeds, tracksWithSetups, type CarSetup, type PresetId, type TrackSetups,
} from '../physics/setup';

type NumKey = keyof typeof SETUP_RANGES;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

function fmt(k: NumKey, v: number) {
  switch (k) {
    case 'camberF': case 'camberR': return `${v.toFixed(1)}°`;
    case 'toeF': case 'toeR': return `${v.toFixed(2)}°`;
    case 'ackermann': return `${Math.round(v)} %`;
    case 'diffOn': case 'diffOff': case 'brakePressure': return `${Math.round(v)}%`;
    case 'brakeBias': return `${v.toFixed(1)}%`;
    case 'tyreF': case 'tyreR': return `${v.toFixed(1)} psi`;
    case 'fuelKg': return `${Math.round(v)} kg`;
    case 'gearing': return `${Math.round(v * 100)}`;
    default: return String(Math.round(v));
  }
}

function Slider(props: { label: string; tip: string; value: number; min: number; max: number; step: number; text: string; onChange: (v: number) => void; left?: string; right?: string; disabled?: boolean }) {
  return (
    <div className={'setup-slider' + (props.disabled ? ' disabled' : '')}>
      <div className="setup-slider-head"><span>{props.label}</span><b className="num">{props.text}</b></div>
      <input type="range" min={props.min} max={props.max} step={props.step} value={props.value} disabled={props.disabled}
        aria-label={props.label} onChange={(e) => props.onChange(Number(e.target.value))} />
      {(props.left || props.right) && <div className="setup-ends"><span>{props.left}</span><span>{props.right}</span></div>}
      <p className="setup-tip">{props.tip}</p>
    </div>
  );
}

export function SetupScreen() {
  const t = useT();
  const target = useGame((s) => s.setupScreen)!;
  const close = useGame((s) => s.closeSetup);
  const start = useGame((s) => s.startSession);
  const teamId = useGame((s) => s.settings.teamId);
  const lang = useGame((s) => s.settings.lang);
  const trackId = target.trackId;
  const data = getTrackData(trackId);
  const built = getBuiltTrack(trackId);
  const carKey = setupCarKey();
  const build = useMemo(() => playerBuild(teamId), [teamId]);
  const partsSpec = useMemo(() => summarize(build.parts).spec, [build]);
  const session = target.then === 'session' ? getSession() : null;
  const racing = !!session?.race;
  const showFuel = target.then === 'race' || racing;

  const [store, setStore] = useState<TrackSetups>(() => loadTrackSetups(trackId, carKey, data));
  const [setup, setSetup] = useState<CarSetup>(() => session ? { ...session.setup } : store.current);
  const [view, setView] = useState<'simple' | 'advanced'>('simple');
  const [name, setName] = useState('');
  const [copyOpen, setCopyOpen] = useState(false);

  const spec = useMemo(() => specWithSetup(partsSpec, setup, built), [partsSpec, setup, built]);
  const baseSpec = useMemo(() => specWithSetup(partsSpec, { ...DEFAULT_SETUP, autoGearing: setup.autoGearing, deploy: setup.deploy, fuelKg: setup.fuelKg }, built), [partsSpec, setup.autoGearing, setup.deploy, setup.fuelKg, built]);
  const summary = useMemo(() => setupSummary(spec, baseSpec), [spec, baseSpec]);
  const tops = useMemo(() => setupTopSpeeds(spec), [spec]);
  const others = useMemo(() => tracksWithSetups(carKey).filter((id) => id !== trackId), [carKey, trackId]);
  const lapKm = built.length / 1000;

  const persist = (next: TrackSetups) => { setStore(next); saveTrackSetups(trackId, carKey, next); };
  const set = (patch: Partial<CarSetup>) => setSetup((s) => normalizeSetup({ ...s, ...patch }));
  const num = (k: NumKey, extra?: { left?: string; right?: string; disabled?: boolean }) => {
    const [min, max, step] = SETUP_RANGES[k];
    return (
      <Slider key={k} label={t(`setup.${k}` as StringKey)} tip={t(`setup.${k}.tip` as StringKey)} value={setup[k]} min={min} max={max} step={step}
        text={fmt(k, setup[k])} onChange={(v) => set({ [k]: v } as Partial<CarSetup>)} {...extra} />
    );
  };

  // simple view: four combined controls written into the full setup
  const D = (setup.frontWing + setup.rearWing) / 2;
  const B = (setup.frontWing - setup.rearWing) / 1.2;
  const K = (setup.springF + setup.springR) / 2;
  const setSimple = (d: number, b: number) => set({
    frontWing: Math.round(clamp(d + b * 0.6, 0, 50)), rearWing: Math.round(clamp(d - b * 0.6, 0, 50)),
    arbF: Math.round(clamp(DEFAULT_SETUP.arbF - b * 0.4, 1, 21)), arbR: Math.round(clamp(DEFAULT_SETUP.arbR + b * 0.4, 1, 21)),
  });

  const applyAndGo = () => {
    persist({ ...store, current: setup });
    if (target.then === 'session') { session?.applySetup(setup); close(); return; }
    close();
    if (target.then) {
      const st = useGame.getState();
      st.setPanel('none');
      st.setReturnTo('menu');
      start(target.then as GameMode, trackId);
    }
  };

  // before / after: last lap of the previous setup version vs the last lap of the current one
  const laps = session?.lapStats ?? [];
  const after = [...laps].reverse().find((l) => l.version === session?.setupVersion) ?? null;
  const before = [...laps].reverse().find((l) => session && l.version < session.setupVersion) ?? null;
  const lastLap = laps[laps.length - 1] ?? null;

  const preset = (id: PresetId | 'recommended') => setSetup(id === 'recommended' ? recommendedSetup(data) : { ...presetSetup(id), fuelKg: setup.fuelKg, deploy: setup.deploy });
  const trackName = (id: string) => { try { const d = getTrackData(id); return lang === 'en' ? d.nameEn : d.name; } catch { return id; } };

  return (
    <div className="overlay setup-overlay">
      <div className="settings panel setup-panel" role="dialog" aria-label={t('setup.title')}>
        <header>
          <div>
            <h2>{t('setup.title')}</h2>
            <p className="setup-sub">{t('setup.forTrack')}: <b>{trackName(trackId)}</b> · {t('setup.forCar')}: <b>{build.name}</b></p>
          </div>
          <button className="close-x" onClick={close}>{t('common.close')}</button>
        </header>
        {racing && <p className="setup-locked">{t('setup.raceLocked')}</p>}

        <div className="setup-toolbar">
          <div className="seg">
            <button aria-pressed={view === 'simple'} onClick={() => setView('simple')}>{t('setup.simple')}</button>
            <button aria-pressed={view === 'advanced'} onClick={() => setView('advanced')}>{t('setup.advanced')}</button>
          </div>
          <div className="setup-presets">
            <span>{t('setup.presets')}:</span>
            <button className="small-btn rec" onClick={() => preset('recommended')}>{t('preset.recommended')} · {t(`preset.${data.gameplay?.recommendedSetup ?? 'balanced'}` as StringKey)}</button>
            {PRESET_IDS.map((id) => <button key={id} className="small-btn" onClick={() => preset(id)}>{t(`preset.${id}` as StringKey)}</button>)}
          </div>
        </div>

        <div className="setup-body">
          <div className="setup-controls">
            {view === 'simple' ? (
              <>
                <Slider label={t('simple.downforce')} tip={t('simple.downforce.tip')} value={D} min={0} max={50} step={1} text={String(Math.round(D))} onChange={(v) => setSimple(v, B)} />
                <Slider label={t('simple.balance')} tip={t('simple.balance.tip')} value={B} min={-20} max={20} step={1} text={(B > 0 ? '+' : '') + Math.round(B)}
                  left={t('simple.understeer')} right={t('simple.oversteer')} onChange={(v) => setSimple(D, v)} />
                <Slider label={t('simple.stiffness')} tip={t('simple.stiffness.tip')} value={K} min={1} max={41} step={1} text={String(Math.round(K))}
                  onChange={(v) => set({ springF: v, springR: v })} />
                {num('brakeBias')}
                {showFuel && (
                  <>
                    {num('fuelKg')}
                    <p className="setup-fuel num">≈ {fuelLaps(setup, lapKm).toFixed(1)} {t('setup.fuelLaps')}</p>
                  </>
                )}
              </>
            ) : (
              <>
                <h3>{t('setup.sec.aero')}</h3>
                {num('frontWing')}{num('rearWing')}
                <h3>{t('setup.sec.trans')}</h3>
                {num('diffOn')}{num('diffOff')}
                {num('gearing', { left: t('setup.gearShort'), right: t('setup.gearLong'), disabled: setup.autoGearing })}
                <label className="setup-check"><input type="checkbox" checked={setup.autoGearing} onChange={(e) => set({ autoGearing: e.target.checked })} /> {t('setup.autoGear')}</label>
                <h3>{t('setup.sec.geom')}</h3>
                {num('camberF')}{num('camberR')}{num('toeF')}{num('toeR')}{num('ackermann')}
                <h3>{t('setup.sec.susp')}</h3>
                {num('springF')}{num('springR')}{num('arbF')}{num('arbR')}{num('rideF')}{num('rideR')}
                <h3>{t('setup.sec.brakes')}</h3>
                {num('brakePressure')}{num('brakeBias')}
                <h3>{t('setup.sec.tyres')}</h3>
                {num('tyreF')}{num('tyreR')}
                <h3>{t('setup.sec.fuel')} {!showFuel && <small className="muted">· {t('setup.raceOnly')}</small>}</h3>
                {num('fuelKg', { disabled: !showFuel })}
                {showFuel && <p className="setup-fuel num">≈ {fuelLaps(setup, lapKm).toFixed(1)} {t('setup.fuelLaps')}</p>}
                <div className="setup-slider">
                  <div className="setup-slider-head"><span>{t('setup.deploy')}</span></div>
                  <div className="seg">
                    {([3, 0, 1, 2] as const).map((d) => <button key={d} aria-pressed={setup.deploy === d} onClick={() => set({ deploy: d })}>{t(`deploy.${d}` as StringKey)}</button>)}
                  </div>
                  <p className="setup-tip">{t('setup.deploy.tip')}</p>
                </div>
              </>
            )}
          </div>

          <aside className="setup-side">
            <div className="setup-summary">
              <p className="setup-topspeed num">{t('setup.estTop')}: <b>{Math.round(tops.corner)}</b> km/soat · {t('hud.aeroStraight')}: <b>{Math.round(tops.straight)}</b></p>
              {SUMMARY_IDS.map((k) => (
                <div className="stat" key={k}><span>{t(`sum.${k}` as StringKey)}</span><div className="stat-bar"><i style={{ width: `${summary[k].bar}%` }} /></div><b className="num">{summary[k].pct}%</b></div>
              ))}
            </div>

            <div className="setup-actions">
              <button className="small-btn" onClick={() => setSetup({ ...DEFAULT_SETUP })}>{t('setup.reset')}</button>
              <button className="small-btn" onClick={() => setCopyOpen((o) => !o)}>{t('setup.copyFrom')}</button>
            </div>
            {copyOpen && (
              <div className="setup-copy">
                {others.length === 0 ? <p className="muted">{t('setup.noOther')}</p> : others.map((id) => (
                  <button key={id} className="small-btn" onClick={() => { setSetup(loadTrackSetups(id, carKey).current); setCopyOpen(false); }}>{trackName(id)}</button>
                ))}
                {listTracks().length === 0 && null}
              </div>
            )}

            <h3>{t('setup.saved')}</h3>
            <div className="setup-save">
              <input value={name} maxLength={24} placeholder={t('setup.namePh')} onChange={(e) => setName(e.target.value)} aria-label={t('setup.namePh')} />
              <button className="small-btn" disabled={!name.trim() || store.saved.length >= MAX_NAMED}
                onClick={() => { persist({ ...store, saved: [...store.saved, { name: name.trim(), setup, date: new Date().toISOString() }] }); setName(''); }}>{t('setup.saveAs')}</button>
            </div>
            {store.saved.length >= MAX_NAMED && <p className="muted small">{t('setup.full')}</p>}
            <ul className="setup-list">
              {store.saved.map((n, k) => (
                <li key={k}>
                  <span>{n.name}</span>
                  <button className="small-btn" onClick={() => setSetup(normalizeSetup(n.setup))}>{t('setup.load')}</button>
                  <button className="small-btn danger" onClick={() => persist({ ...store, saved: store.saved.filter((_, j) => j !== k) })}>{t('setup.delete')}</button>
                </li>
              ))}
            </ul>

            {session && !racing && (
              <>
                <h3>{t('setup.lastLap')}</h3>
                {lastLap ? <ul className="setup-hints">{lastLap.hints.map((h) => <li key={h}>{t(h)}</li>)}</ul> : <p className="muted small">{t('setup.noCompare')}</p>}
                <h3>{t('setup.compare')}</h3>
                {before && after ? (
                  <table className="setup-compare num">
                    <thead><tr><th /><th>{t('setup.before')}</th><th>{t('setup.after')}</th><th>{t('setup.diff')}</th></tr></thead>
                    <tbody>
                      <Row label={t('setup.lapTime')} a={before.time} b={after.time} fmt={formatTime} lowerBetter />
                      {before.sectors.map((s, k) => <Row key={k} label={`S${k + 1}`} a={s} b={after.sectors[k] ?? NaN} fmt={(v) => v.toFixed(3)} lowerBetter />)}
                      <Row label={t('setup.topSpeed')} a={before.topSpeed} b={after.topSpeed} fmt={(v) => v.toFixed(0)} />
                      <Row label={t('setup.minCorner')} a={before.minCorner} b={after.minCorner} fmt={(v) => v.toFixed(0)} />
                    </tbody>
                  </table>
                ) : <p className="muted small">{t('setup.noCompare')}</p>}
              </>
            )}
          </aside>
        </div>

        <footer className="setup-footer">
          <button className="btn primary" onClick={applyAndGo} disabled={racing}>
            <span>{target.then === 'session' ? t('setup.apply') : target.then ? t('setup.start') : t('setup.done')}</span>
          </button>
        </footer>
      </div>
    </div>
  );
}

function Row({ label, a, b, fmt, lowerBetter }: { label: string; a: number; b: number; fmt: (v: number) => string; lowerBetter?: boolean }) {
  const d = b - a;
  const good = lowerBetter ? d < 0 : d > 0;
  return (
    <tr>
      <td>{label}</td><td>{Number.isFinite(a) ? fmt(a) : '—'}</td><td>{Number.isFinite(b) ? fmt(b) : '—'}</td>
      <td className={Number.isFinite(d) && Math.abs(d) > 1e-4 ? (good ? 'good' : 'bad') : ''}>{Number.isFinite(d) ? (d > 0 ? '+' : '') + (Math.abs(d) < 10 ? d.toFixed(3) : d.toFixed(0)) : '—'}</td>
    </tr>
  );
}
