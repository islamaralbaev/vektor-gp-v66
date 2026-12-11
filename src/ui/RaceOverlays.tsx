/**
 * Race results table and the Time Trial lap comparison (sectors, speed graph,
 * tips). Both poll the session a few times per second (no per-frame React).
 */
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../i18n/useT';
import type { StringKey } from '../i18n/strings';
import { formatTime, PROFILE_STEP } from '../game/lapTimer';
import type { Session, LapComparison } from '../game/session';
import { analyseLap, cornerName } from '../game/lapAnalysis';
import { exportGhost, loadGhosts } from '../game/ghost';
import { useGame } from '../game/store';

export function useTicker(ms: number) {
  const [, set] = useState(0);
  useEffect(() => { const id = setInterval(() => set((n) => n + 1), ms); return () => clearInterval(id); }, [ms]);
}

export function RaceResults({ session, onAgain, onMenu }: { session: Session; onAgain: () => void; onMenu: () => void }) {
  const t = useT();
  useTicker(500);
  const race = session.race!;
  const running = race.phase !== 'done';
  const fast = race.fastest;
  return (
    <div className="overlay results">
      <div className="results-card">
        <h2>{t('race.results')}</h2>
        <p className="results-sub">{session.track.data.name} · {race.setup.laps} {t('race.lapsWord')} · {((race.setup.laps * session.track.length) / 1000).toFixed(1)} km{running ? ' · ' + t('race.running') : ''}</p>
        <table>
          <thead>
            <tr><th>#</th><th>{t('race.driver')}</th><th className="hide-narrow">{t('race.team')}</th><th>{t('race.time')}</th><th>{t('race.best')}</th></tr>
          </thead>
          <tbody>
            {race.order.map((rc) => (
              <tr key={rc.id} className={(rc === session.player ? 'me ' : '') + (rc.finished ? '' : 'running')}>
                <td className="num">{rc.position}</td>
                <td><i className="dot" style={{ background: rc.color }} />{rc.name}{rc === session.player ? ` (${t('race.you')})` : ''}</td>
                <td className="hide-narrow muted">{rc.team}</td>
                <td className="num">{rc.damage.retired ? <span className="dnf">{t(rc.dsq ? 'race.dsq' : 'race.dnf')}</span> : rc.position === 1 && rc.finishTime !== null ? formatTime(rc.finishTime + race.penaltyOf(rc.id)) : rc.finished ? race.gapText(rc) : race.gapText(rc) || '…'}{race.penaltyOf(rc.id) > 0 && <small className="pen"> ({t('rc.penalties')} +{race.penaltyOf(rc.id)} s)</small>}</td>
                <td className={'num' + (fast?.id === rc.id ? ' purple' : '')}>{formatTime(rc.bestLap)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {fast && <p className="results-sub">⏱ {t('race.fastest')}: {session.cars.find((c) => c.id === fast.id)?.name} — {formatTime(fast.time)}</p>}
        <div className="results-btns">
          <button className="g-btn primary" onClick={onAgain} autoFocus>{t('race.again')}</button>
          <button className="g-btn" onClick={onMenu}>{t('race.menu')}</button>
          {/* v59: the race is still running — watch the rest of it */}
          {running && <button className="g-btn" onClick={() => { session.watching = true; session.resultsNow = false; if (session.focus === session.player || session.focus.finished) session.watchNext(0, 'battle'); }}>{t('ret.watch')}</button>}
        </div>
      </div>
    </div>
  );
}

function SpeedGraph({ me, ghost, track }: { me: number[]; ghost: number[]; track: Session['track'] }) {
  const W = 640, H = 170, pad = 22;
  const n = Math.max(me.length, ghost.length);
  const vmax = Math.max(...me, ...ghost, 1) * 3.6;
  const x = (k: number) => pad + (k / Math.max(1, n - 1)) * (W - pad * 2);
  const y = (v: number) => H - pad - (v * 3.6 / vmax) * (H - pad * 2);
  const path = (arr: number[]) => {
    let d = '';
    let pen = false;
    arr.forEach((v, k) => {
      if (!v) { pen = false; return; }
      d += (pen ? 'L' : 'M') + x(k).toFixed(1) + ' ' + y(v).toFixed(1);
      pen = true;
    });
    return d;
  };
  return (
    <svg className="speed-graph" viewBox={`0 0 ${W} ${H}`} role="img">
      {[100, 200, 300].filter((v) => v < vmax).map((v) => (
        <g key={v}>
          <line x1={pad} x2={W - pad} y1={y(v / 3.6)} y2={y(v / 3.6)} stroke="rgba(255,255,255,0.08)" />
          <text x={2} y={y(v / 3.6) + 4} fontSize="10" fill="#9aa1ad">{v}</text>
        </g>
      ))}
      {track.corners.map((c) => (
        <g key={c.label + c.s}>
          <line x1={x(c.s / PROFILE_STEP)} x2={x(c.s / PROFILE_STEP)} y1={pad} y2={H - pad} stroke="rgba(255,255,255,0.06)" />
          <text x={x(c.s / PROFILE_STEP)} y={H - 6} fontSize="10" fill="#9aa1ad" textAnchor="middle">{c.label}</text>
        </g>
      ))}
      <path d={path(ghost)} fill="none" stroke="#2fd4ff" strokeWidth="1.6" opacity="0.9" />
      <path d={path(me)} fill="none" stroke="#ff3b2f" strokeWidth="1.6" />
    </svg>
  );
}

export function LapCompare({ session, cmp, onContinue }: { session: Session; cmp: LapComparison; onContinue: () => void }) {
  const t = useT();
  const g = cmp.ghost;
  const tips = useMemo(() => analyseLap(session.track, cmp, g), [session.track, cmp, g]);
  const [note, setNote] = useState('');
  const tipText = (kind: string, corner: string, loss: number) => {
    const c = session.track.corners.find((x) => x.label === corner);
    const nm = cornerName(corner, c?.name);
    const label = nm.num !== null ? t('cmp.corner').replace('{n}', String(nm.num)) : nm.name;
    return t(`cmp.tip.${kind}` as StringKey).replace('{c}', label).replace('{t}', loss.toFixed(2));
  };
  const diff = cmp.time - g.time;
  return (
    <div className="overlay compare">
      <div className="results-card">
        <h2>{t('cmp.title')}</h2>
        {!cmp.valid && <p className="warn-line">{t('cmp.invalid')}</p>}
        <table className="cmp-table">
          <thead><tr><th /><th>{t('cmp.you')}</th><th>{t('cmp.ghost')} · {g.driver}</th><th>Δ</th></tr></thead>
          <tbody>
            {[0, 1, 2].map((k) => {
              const d = (cmp.sectors[k] ?? 0) - (g.sectors[k] ?? 0);
              return (
                <tr key={k}>
                  <td>{t('cmp.sector')} {k + 1}</td>
                  <td className="num">{formatTime(cmp.sectors[k])}</td>
                  <td className="num">{formatTime(g.sectors[k])}</td>
                  <td className={'num ' + (d < 0 ? 'green' : 'red')}>{formatTime(d, true)}</td>
                </tr>
              );
            })}
            <tr className="total">
              <td>{t('cmp.total')}</td>
              <td className="num">{formatTime(cmp.time)}</td>
              <td className="num">{formatTime(g.time)}</td>
              <td className={'num ' + (diff < 0 ? 'green' : 'red')}>{formatTime(diff, true)}</td>
            </tr>
          </tbody>
        </table>
        <h3>{t('cmp.speed')}</h3>
        <SpeedGraph me={cmp.speeds} ghost={g.speeds} track={session.track} />
        <div className="legend"><span className="me">■ {t('cmp.you')}</span><span className="gh">■ {t('cmp.ghost')}</span></div>
        <h3>{t('cmp.tips')}</h3>
        <ul className="tips">
          {tips.length ? tips.map((tp) => <li key={tp.corner}>{tipText(tp.kind, tp.corner, tp.loss)}</li>) : <li>{t('cmp.tip.good')}</li>}
        </ul>
        <div className="results-btns">
          <button className="g-btn primary" onClick={onContinue} autoFocus>{t('cmp.continue')}</button>
          {loadGhosts(session.trackHash).some((x) => x.kind === 'player') && (
            <button className="g-btn" onClick={() => {
              const best = loadGhosts(session.trackHash).find((x) => x.kind === 'player');
              const ok = !!best && exportGhost(best);
              setNote(ok ? t('tt.exported') : t('tt.blocked'));
            }}>{t('tt.export')}</button>
          )}
          {note && <span className="g-ok">{note}</span>}
        </div>
      </div>
    </div>
  );
}

/**
 * "Mashina jiddiy shikastlandi": the player's race is over (heavy damage or stuck after a crash). Position, laps
 * and best lap; restart the same race, back to the menu, or watch the rest of the race.
 */
export function RetireScreen({ session, onRestart, onMenu }: { session: Session; onRestart: () => void; onMenu: () => void }) {
  const t = useT();
  const lang = useGame((s) => s.settings.lang);
  const r = session.retire!, me = session.player;
  return (
    <div className="overlay retire" role="alertdialog" aria-label={t('ret.title')}>
      <div className="results-card retire-card">
        <div className="retire-icon" aria-hidden="true">!</div>
        <h2>{t('ret.title')}</h2>
        <p className="retire-text">{t('ret.text')}</p>
        <p className="retire-reason">{lang === 'en' ? r.reasonEn : r.reason}</p>
        <dl className="retire-stats">
          <div><dt>{t('ret.pos')}</dt><dd className="num">P{me.position}/{session.cars.length} · {t(me.dsq ? 'race.dsq' : 'race.dnf')}</dd></div>
          <div><dt>{t('ret.laps')}</dt><dd className="num">{me.timer.completedLaps.length}/{session.race?.setup.laps ?? 0}</dd></div>
          <div><dt>{t('ret.best')}</dt><dd className="num">{formatTime(me.bestLap)}</dd></div>
        </dl>
        <div className="results-btns">
          <button className="g-btn primary" autoFocus onClick={onRestart}>{t('ret.restart')}</button>
          <button className="g-btn" onClick={onMenu}>{t('ret.menu')}</button>
          <button className="g-btn" onClick={() => { session.watching = true; session.watchNext(0, 'leader'); void me; }}>{t('ret.watch')}</button>
        </div>
      </div>
    </div>
  );
}
