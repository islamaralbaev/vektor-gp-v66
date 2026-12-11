/**
 * Free practice garage menu (the car is in the garage on its stands): Setup, Tyres, Fuel, Start ERS mode and
 * "Trassaga chiqish"; the session clock keeps running. Also the lap list (practice / time trial): lap, time,
 * S1 / S2 / S3, tyre, valid / invalid (red, crossed out), in-lap / out-lap.
 */
import { useEffect, useState } from 'react';
import { useGame } from '../game/store';
import { useT } from '../i18n/useT';
import { getSession, type Session } from '../game/session';
import { formatTime } from '../game/lapTimer';
import { COMPOUNDS, TYRES, type Compound } from '../data/tyres';
import { TyreIcon } from './TyreUI';
import { newWeekend } from '../game/tyreSets';
import type { StringKey } from '../i18n/strings';
import type { EnergyMode } from '../physics/carPhysics';

const ERS: { m: EnergyMode; label: string }[] = [{ m: 3, label: 'O‘CHIQ' }, { m: 0, label: 'LOW' }, { m: 1, label: 'MID' }, { m: 2, label: 'QUALY' }];

export function clock(sec: number) {
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Lap list: every lap of the session, never deleted (invalid laps stay, red and crossed out). */
export function LapList({ session, compact = false }: { session: Session; compact?: boolean }) {
  const t = useT();
  const laps = session.timer.completedLaps;
  const best = laps.reduce<number | null>((b, l) => (l.valid && l.kind !== 'out' && !l.toBox && (b === null || l.time < b) ? l.time : b), null);
  const rows = compact ? laps.slice(-6) : laps;
  const first = laps.length - rows.length;
  if (!laps.length) return null;
  return (
    <table className={'lap-list' + (compact ? ' compact' : '')}>
      <thead>
        <tr><th>#</th><th>{t('hud.lap')}</th>{!compact && <><th>S1</th><th>S2</th><th>S3</th></>}<th>{t('garage.tyres')}</th><th /></tr>
      </thead>
      <tbody>
        {rows.map((l, k) => {
          const n = first + k + 1;
          const isBest = best !== null && l.time === best && l.valid;
          const tag = l.kind === 'in' ? t('laps.in') : l.kind === 'out' ? t('laps.out') : '';
          const timeless = l.kind === 'out' && !l.sectors.length;
          return (
            <tr key={n} className={(l.valid ? '' : 'invalid ') + (isBest ? 'lap-best' : '')}>
              <td className="num">{n}</td>
              <td className="num time">{timeless ? '—' : formatTime(l.time)}{l.toBox ? <small> ({t('laps.toBox')})</small> : null}</td>
              {!compact && [0, 1, 2].map((i) => <td key={i} className="num">{l.sectors[i] !== undefined ? l.sectors[i].toFixed(3) : '—'}</td>)}
              <td>{l.tyre ? <TyreIcon c={l.tyre as Compound} size={18} /> : null}</td>
              <td className="tag">{tag}{isBest ? ' ★' : ''}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function GarageMenu() {
  const open = useGame((s) => s.garageOpen);
  const alloc = useGame((s) => s.settings.tyreAllocation);
  const trackId = useGame((s) => s.trackId);
  const t = useT();
  const lang = useGame((s) => s.settings.lang);
  const [, tick] = useState(0);
  useEffect(() => { if (!open) return; const id = setInterval(() => tick((x) => x + 1), 500); return () => clearInterval(id); }, [open]);
  const s = getSession();
  if (!open || !s || s.pitPhase !== 'garage') return null;
  const fitted = s.player.tyres.compound;
  return (
    <div className="garage-menu" role="dialog" aria-label={t('garage.title')}>
      <header>
        <h2>{t('garage.title')}</h2>
        <span className="num clock">{t('garage.clock')} {clock(s.sessionLeft)}</span>
      </header>

      <section>
        <h4>{t('garage.tyres')}</h4>
        <div className="garage-tyres">
          {COMPOUNDS.map((c) => {
            const left = s.tyreSets ? s.tyreSets.filter((x) => x.compound === c) : null;
            const fresh = left ? left.filter((x) => !x.used).length : null;
            return (
              <button key={c} aria-pressed={fitted === c} onClick={() => { s.fitTyres(c); tick((x) => x + 1); }} disabled={!!left && !left.length}>
                <TyreIcon c={c} size={22} /> <span>{lang === 'uz' ? TYRES[c].nameUz : TYRES[c].nameEn}</span>
                {left && <small>{fresh} {t('garage.new')} · {left.length - (fresh ?? 0)} {t('garage.used')}</small>}
              </button>
            );
          })}
        </div>
        {alloc && s.tyreSets && (
          <div className="garage-sets">
            {s.tyreSets.filter((x) => x.compound === fitted).map((x) => (
              <button key={x.id} className="chip" aria-pressed={s.fittedSet === x.id} onClick={() => { s.fitTyres(x.compound, x.id); tick((k) => k + 1); }}>
                #{x.id} · {x.used ? `${Math.round(x.wear * 100)}%` : t('garage.new')}
              </button>
            ))}
            <button className="chip" onClick={() => { s.tyreSets = newWeekend(trackId); s.fittedSet = null; s.fitTyres(fitted); tick((k) => k + 1); }}>{t('garage.newWeekend')}</button>
          </div>
        )}
      </section>

      <section>
        <h4>{t('garage.fuel')} <span className="num">{Math.round(s.player.fuel)} kg</span></h4>
        <input type="range" min={5} max={110} step={1} value={Math.round(s.player.fuel)} onChange={(e) => { s.setFuel(+e.target.value); tick((x) => x + 1); }} aria-label={t('garage.fuel')} />
      </section>

      <section>
        <h4>{t('garage.ers')}</h4>
        <div className="seg">
          {ERS.map(({ m, label }) => <button key={m} aria-pressed={s.startErs === m} onClick={() => { s.startErs = m; tick((x) => x + 1); }}>{label}</button>)}
        </div>
      </section>

      <section className="garage-actions">
        <button className="btn" onClick={() => useGame.getState().openSetup(trackId, 'session')}><span>⚙ {t('garage.setup')}</span></button>
        <button className="btn primary" autoFocus onClick={() => s.leaveGarage()}><span>{t('garage.go')} ▸</span></button>
      </section>

      <section>
        <h4>{t('laps.title' as StringKey)}</h4>
        <LapList session={s} />
      </section>
    </div>
  );
}

/**
 * HUD extras: pit limiter, impact G flash, practice clock, the last laps (practice), damage diagram.
 */
export function HudPitDamage({ session }: { session: Session }) {
  const t = useT();
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => {
    tick((x) => x + 1);
    // v54: practice time up → pause with the session summary (once)
    if (session.mode === 'practice' && session.sessionLeft <= 0 && !session.summaryShown) { session.summaryShown = true; useGame.getState().setPaused(true); }
  }, 120); return () => clearInterval(id); }, [session]);
  const s = session, d = s.player.damage;
  const age = s.wallTime - s.impactFx.at;
  const dmgOn = useGame.getState().settings.damage !== 'off';
  const anyDamage = dmgOn && (d.fwL + d.fwR + d.rw + d.floor + d.susp.reduce((a, b) => a + b, 0) > 0.02 || d.puncture.some(Boolean) || d.wheelOff.some(Boolean));
  const col = (v: number) => (v >= 0.75 ? '#ff3b2f' : v >= 0.35 ? '#ff9f1c' : v > 0.02 ? '#ffe14d' : 'rgba(255,255,255,0.25)');
  return (
    <>
      {s.limiter && <div className="pit-limiter">{t('hud.limiter')}</div>}
      {s.mode === 'practice' && <div className="session-clock num">{clock(s.sessionLeft)}</div>}
      {age < 2.2 && s.impactFx.g >= 3 && (
        <div className={'impact-g ' + s.impactFx.kind} style={{ opacity: Math.min(1, 2.2 - age) }}>
          <small>{t('hud.impact')}</small><b className="num">{Math.round(s.impactFx.g)} G</b>
        </div>
      )}
      {anyDamage && (
        <svg className="dmg-car" viewBox="0 0 60 110" aria-label={t('dmg.title')}>
          {/* top view: front wing (L/R), wheels + suspension, floor, rear wing */}
          <rect x="4" y="4" width="25" height="7" fill={col(d.fwL)} />
          <rect x="31" y="4" width="25" height="7" fill={col(d.fwR)} />
          <rect x="22" y="14" width="16" height="78" rx="6" fill={col(d.floor)} />
          {[[6, 24], [44, 24], [6, 72], [44, 72]].map(([x, y], k) => (
            <rect key={k} x={x} y={y} width="10" height="18" rx="3"
              fill={d.wheelOff[k] ? 'none' : d.puncture[k] ? '#ff3b2f' : col(d.susp[k])} stroke={d.wheelOff[k] ? '#ff3b2f' : 'none'} strokeDasharray="3 2" />
          ))}
          <rect x="8" y="98" width="44" height="8" fill={col(d.rw)} />
        </svg>
      )}
      {s.mode === 'practice' && s.pitPhase === 'track' && <div className="hud-laps"><LapList session={s} compact /></div>}
    </>
  );
}
