import type React from 'react';

/**
 * v54: the end-of-practice summary — on phones the lap list no longer covers the track while driving; the whole
 * session is shown here instead: laps, best lap and its sectors, the ideal lap (best sectors), average and
 * consistency of the clean laps, top speed, distance, and the full lap list.
 */
import type { Session } from '../game/session';
import { formatTime } from '../game/lapTimer';
import { LapList } from './GarageMenu';
import { useGame } from '../game/store';
import { TyreIcon } from './TyreUI';
import type { Compound } from '../data/tyres';

export function PracticeSummary({ session, onExit, onBack }: { session: Session; onExit: () => void; onBack?: () => void }) {
  const en = useGame((s) => s.settings.lang) === 'en';
  const laps = session.timer.completedLaps;
  const clean = laps.filter((l) => l.valid && l.kind !== 'out' && l.kind !== 'in' && !l.toBox);
  const best = clean.reduce<typeof clean[number] | null>((b, l) => (!b || l.time < b.time ? l : b), null);
  const bestSec = [0, 1, 2].map((i) => clean.reduce((b, l) => (l.sectors[i] !== undefined && l.sectors[i] < b ? l.sectors[i] : b), Infinity));
  const ideal = bestSec.every(Number.isFinite) ? bestSec.reduce((a, b) => a + b, 0) : null;
  const avg = clean.length ? clean.reduce((a, l) => a + l.time, 0) / clean.length : null;
  const sd = clean.length > 1 && avg !== null ? Math.sqrt(clean.reduce((a, l) => a + (l.time - avg) ** 2, 0) / (clean.length - 1)) : null;
  const used = [...new Set(laps.map((l) => l.tyre).filter(Boolean))];
  const L = (uz: string, e: string) => (en ? e : uz);
  const stats: [string, React.ReactNode][] = [
    [L('Aylanalar', 'Laps'), `${laps.length} (${L('toza', 'clean')}: ${clean.length})`],
    [L('Eng yaxshi aylana', 'Best lap'), best ? formatTime(best.time) : '—'],
    [L('Ideal aylana (eng yaxshi sektorlar)', 'Ideal lap (best sectors)'), ideal !== null ? formatTime(ideal) : '—'],
    [L('O‘rtacha (toza aylanalar)', 'Average (clean laps)'), avg !== null ? formatTime(avg) : '—'],
    [L('Barqarorlik (±)', 'Consistency (±)'), sd !== null ? `${sd.toFixed(3)} s` : '—'],
    [L('Maksimal tezlik', 'Top speed'), `${Math.round(session.topSpeed * 3.6)} km/s`],
    [L('Bosib o‘tilgan masofa', 'Distance'), `${(session.distance / 1000).toFixed(1)} km`],
    [L('Shinalar', 'Tyres'), used.length ? <span className="ps-tyres">{used.map((c) => <TyreIcon key={c} c={c as Compound} size={18} />)}</span> : '—'],
  ];
  return (
    <div className="overlay">
      <div className="pause practice-summary">
        <h2>{L('Mashg‘ulot yakuni', 'Practice summary')}</h2>
        <div className="ps-stats">
          {stats.map(([k, v]) => <div key={k}><span>{k}</span><b className="num">{v}</b></div>)}
        </div>
        {best && <div className="ps-sectors">{[0, 1, 2].map((i) => (
          <div key={i}><small>S{i + 1}</small><b className="num">{best.sectors[i]?.toFixed(3) ?? '—'}</b><small className="muted">{L('eng yaxshi', 'best')} {Number.isFinite(bestSec[i]) ? bestSec[i].toFixed(3) : '—'}</small></div>
        ))}</div>}
        {laps.length > 0 && <div className="session-laps"><LapList session={session} /></div>}
        <div className="stack">
          {onBack && <button className="btn" onClick={onBack}><span>{L('Orqaga', 'Back')}</span></button>}
          <button className="btn primary" onClick={onExit}><span>{L('Menyuga chiqish', 'Exit to menu')}</span></button>
        </div>
      </div>
    </div>
  );
}
