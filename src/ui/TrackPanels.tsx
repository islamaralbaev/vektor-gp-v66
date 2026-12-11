/** Track generator and Track of the Day panels (opened from the main menu). */
import { useEffect, useMemo, useState } from 'react';
import { useGame } from '../game/store';
import { useT } from '../i18n/useT';
import { DEFAULT_GEN, decodeGen, encodeGen, dailyCode, type GenOptions } from '../tracks/generator';
import { getTrackData, todaysTrackId } from '../tracks/registry';
import { getBuiltTrack, loadDailyBoard } from '../game/session';
import { formatTime } from '../game/lapTimer';
import { trackPath } from './HUD';
import { getTeam } from '../data/teams';
import { getAudioContext } from '../audio/engineAudio';
import type { StringKey } from '../i18n/strings';

export function MiniMap({ id }: { id: string }) {
  const built = getBuiltTrack(id);
  const map = useMemo(() => trackPath(built, 200), [built]);
  return (
    <svg className="panel-map" viewBox="0 0 200 200" aria-hidden="true">
      <path d={map.d} fill="none" stroke="#e9edf2" strokeWidth="4" strokeLinejoin="round" />
      {map.aero.map((d, i) => <path key={i} d={d} fill="none" stroke="#51e6a1" strokeWidth="3" />)}
      <circle cx={map.map(built.px[0], built.pz[0])[0]} cy={map.map(built.px[0], built.pz[0])[1]} r="5" fill="#ff3b2f" />
    </svg>
  );
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: T[]; onChange: (v: T) => void; label: (v: T) => string }) {
  return <div className="seg wrap">{options.map((o) => <button key={o} aria-pressed={o === value} onClick={() => onChange(o)}>{label(o)}</button>)}</div>;
}

async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export function GeneratorPanel() {
  const t = useT();
  const setPanel = useGame((s) => s.setPanel);
  const setTrack = useGame((s) => s.setTrack);
  const start = useGame((s) => s.startSession);
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 99999) + 1);
  const [opts, setOpts] = useState<GenOptions>(DEFAULT_GEN);
  const [id, setId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [paste, setPaste] = useState('');
  const [msg, setMsg] = useState('');
  const code = encodeGen(seed, opts);

  useEffect(() => {
    setBusy(true);
    const h = setTimeout(() => {
      const gid = 'gen:' + code;
      getTrackData(gid); getBuiltTrack(gid);
      setId(gid); setBusy(false);
    }, 40);
    return () => clearTimeout(h);
  }, [code]);

  const L = (k: string) => t(`gen.${k}` as StringKey);
  const play = (mode: 'practice' | 'timetrial') => {
    if (!id) return;
    getAudioContext();
    setTrack(id); setPanel('none');
    useGame.getState().setReturnTo('menu');
    start(mode, id);
  };
  const built = id ? getBuiltTrack(id) : null;
  return (
    <div className="overlay" onClick={() => setPanel('none')}>
      <div className="settings panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t('gen.title')}>
        <header><h2>{t('gen.title')}</h2><button className="close-x" onClick={() => setPanel('none')}>{t('common.close')}</button></header>
        <div className="panel-grid">
          <div className="panel-col">
            <label className="field"><span>{t('gen.seed')}</span>
              <div className="inline">
                <input id="gen-seed" type="number" min={1} max={9999999} value={seed} onChange={(e) => setSeed(Math.max(1, Math.min(9999999, Number(e.target.value) || 1)))} />
                <button className="small-btn" onClick={() => setSeed(Math.floor(Math.random() * 999999) + 1)}>{t('gen.random')}</button>
              </div>
            </label>
            <div className="field"><span>{t('gen.length')}</span><Seg value={opts.length} options={['short', 'medium', 'long']} onChange={(v) => setOpts({ ...opts, length: v })} label={L} /></div>
            <div className="field"><span>{t('gen.style')}</span><Seg value={opts.style} options={['fast', 'technical', 'street']} onChange={(v) => setOpts({ ...opts, style: v })} label={L} /></div>
            <div className="field"><span>{t('gen.elevation')}</span><Seg value={opts.elevation} options={['flat', 'hilly']} onChange={(v) => setOpts({ ...opts, elevation: v })} label={L} /></div>
            <div className="field"><span>{t('gen.theme')}</span><Seg value={opts.theme} options={['desert', 'forest', 'city', 'mountains', 'night']} onChange={(v) => setOpts({ ...opts, theme: v })} label={L} /></div>
            <label className="field"><span>{t('gen.paste')}</span>
              <div className="inline">
                <input id="gen-code" value={paste} placeholder="VGP-12345-MFFD" onChange={(e) => setPaste(e.target.value)} />
                <button className="small-btn" onClick={() => { const d = decodeGen(paste); if (!d) { setMsg(t('gen.badCode')); return; } setSeed(d.seed); setOpts(d.opts); setMsg(''); }}>{t('gen.load')}</button>
              </div>
            </label>
            {msg && <p className="note">{msg}</p>}
          </div>
          <div className="panel-col">
            {busy || !id ? <div className="gen-busy">{t('gen.generating')}</div> : (
              <>
                <div className="track-name">{getTrackData(id).name}</div>
                <MiniMap id={id} />
                {built && <div className="facts"><span>{(built.length / 1000).toFixed(2)} km</span><span>{t('info.corners')}: {built.corners.length}</span>{built.maxY - built.minY > 1 && <span>{t('info.elev')}: {Math.round(built.maxY - built.minY)} m</span>}</div>}
              </>
            )}
            <div className="field"><span>{t('gen.code')}</span>
              <div className="inline"><code className="code" id="gen-out">{code}</code><button className="small-btn" onClick={async () => setMsg((await copyText(code)) ? t('gen.copied') : code)}>{t('gen.copy')}</button></div>
            </div>
            <div className="stack">
              <button className="btn primary" disabled={busy} onClick={() => play('timetrial')}><span>{t('menu.timetrial')}</span></button>
              <button className="btn" disabled={busy} onClick={() => play('practice')}><span>{t('menu.practice')}</span></button>
              <button className="btn" disabled={busy} onClick={() => { if (id) { setTrack(id); setPanel('none'); } }}><span>{t('gen.use')}</span></button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function DailyPanel() {
  const t = useT();
  const setPanel = useGame((s) => s.setPanel);
  const setTrack = useGame((s) => s.setTrack);
  const start = useGame((s) => s.startSession);
  const lang = useGame((s) => s.settings.lang);
  const id = todaysTrackId();
  const { code, date } = dailyCode();
  const [ready, setReady] = useState(false);
  useEffect(() => { const h = setTimeout(() => { getBuiltTrack(id); setReady(true); }, 40); return () => clearTimeout(h); }, [id]);
  const board = loadDailyBoard(date);
  return (
    <div className="overlay" onClick={() => setPanel('none')}>
      <div className="settings panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t('daily.title')}>
        <header><h2>{t('daily.title')}</h2><button className="close-x" onClick={() => setPanel('none')}>{t('common.close')}</button></header>
        <div className="panel-grid">
          <div className="panel-col">
            {!ready ? <div className="gen-busy">{t('gen.generating')}</div> : (
              <>
                <div className="track-name">{getTrackData(id).name}</div>
                <div className="track-desc">{date} · <code className="code">{code}</code></div>
                <MiniMap id={id} />
              </>
            )}
            <button className="btn primary" disabled={!ready} onClick={() => { getAudioContext(); setTrack(id); setPanel('none'); useGame.getState().setReturnTo('menu'); start('timetrial', id); }}><span>{t('daily.play')}</span></button>
          </div>
          <div className="panel-col">
            <h3>{t('daily.board')}</h3>
            {board.length === 0 ? <p className="note">{t('daily.empty')}</p> : (
              <ol className="board">
                {board.map((e, k) => (
                  <li key={k}><span className="num">{k + 1}</span><span>{getTeam(e.teamId).name}</span><span className="num">{formatTime(e.time)}</span><span className="muted">{new Date(e.at).toLocaleTimeString(lang === 'en' ? 'en-GB' : 'uz-UZ', { hour: '2-digit', minute: '2-digit' })}</span></li>
                ))}
              </ol>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
