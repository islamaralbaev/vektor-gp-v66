/**
 * v59 "Kuzatish": after the player's car is out (a crash, a failure, left the race from the pause menu) or after the
 * flag, the rest of the race can be watched — any driver (◀ ▶ in the running order, the leader, the car behind the
 * Safety car), one "change camera" button, and the results whenever wanted (v62: that ends the race).
 * The panel shows the watched driver: name, position, speed, gear, tyres, the gaps around him.
 */
import { useGame, type CameraMode } from '../game/store';
import type { Session } from '../game/session';
import { useT } from '../i18n/useT';
import { useTicker } from './RaceOverlays';
import { TYRES } from '../data/tyres';

// v61: every camera works while watching — on any driver and on the Safety car (in-car / roof / bumper views)
const CAMS: { id: CameraMode; uz: string; en: string; scUz?: string; scEn?: string }[] = [
  { id: 'tv', uz: 'TV', en: 'TV' },
  { id: 'chase', uz: 'Ortdan', en: 'Chase' },
  { id: 'chaseFar', uz: 'Ortdan (uzoq)', en: 'Chase (far)' },
  { id: 'tcam', uz: 'T-kamera', en: 'T-cam', scUz: 'Tomdan', scEn: 'Roof' },
  { id: 'cockpit', uz: 'Kokpit', en: 'Cockpit', scUz: 'Ichidan', scEn: 'In-car' },
  { id: 'nose', uz: 'Burun', en: 'Nose', scUz: 'Bamperdan', scEn: 'Bumper' },
];

export function Spectator({ session }: { session: Session }) {
  useTicker(250);
  const t = useT();
  const lang = useGame((s) => s.settings.lang);
  const cam = useGame((s) => s.camera);
  const race = session.race;
  if (!race || !session.watching || session.resultsNow) return null;
  const en = lang === 'en';
  const f = session.focus;
  const c = f.car;
  const order = race.order;
  const i = order.indexOf(f);
  const ahead = i > 0 ? order[i - 1] : null, behind = i >= 0 && i < order.length - 1 ? order[i + 1] : null;
  const fmt = (x: number) => (x >= 60 ? `${Math.floor(x / 60)}:${(x % 60).toFixed(1).padStart(4, '0')}` : x.toFixed(1));
  const tyre = TYRES[f.tyres.compound];
  const scOut = !!session.rc?.sc && session.rc.sc.phase !== 'gone';
  // (the camera in use AND the saved choice: only the setting changed before, the view stayed)
  const setCam = (id: CameraMode) => { const g = useGame.getState(); useGame.setState({ camera: id, settings: { ...g.settings, camera: id } }); };
  const sc = session.watchSc && scOut;
  const pick = (fn: () => void) => { session.watchSc = false; fn(); };
  const k = Math.max(0, CAMS.findIndex((m) => m.id === cam));
  const camName = (m: (typeof CAMS)[number]) => (sc && m.scUz ? (en ? m.scEn : m.scUz) : en ? m.en : m.uz);
  const nextCam = () => setCam(CAMS[(k + 1) % CAMS.length].id);
  // v62: Monoposto-like — the order on the left (HUD tower), a small name strip at the bottom, a few small buttons
  return (
    <div className="spectator" role="region" aria-label={en ? 'Watching the race' : 'Poygani kuzatish'}>
      <div className="spec-strip">
        {sc && <div className="spec-sc"><b>SAFETY CAR</b><span className="num">{Math.round(session.rc!.sc!.v * 3.6)} {t('hud.kmh')}</span></div>}
        <div className="spec-who">
          <i className="bar" style={{ background: f.color }} />
          <span className="spec-pos num">P{f.position}</span>
          <span className="spec-name">{f.name}</span>
          <small className="spec-team">{f.team}</small>
        </div>
        <div className="spec-data num">
          <span>{Math.round(Math.hypot(c.u, c.v) * 3.6)} {t('hud.kmh')}</span>
          <span>{c.gear === -1 ? 'R' : c.gear === 0 ? 'N' : c.gear}</span>
          <span style={{ color: tyre.color }}>{tyre.short} {Math.round((1 - f.tyres.wear) * 100)}%</span>
          {ahead && <span>▲ {ahead.short} {fmt(Math.max(0, f.gap - ahead.gap))}</span>}
          {behind && !behind.damage.retired && <span>▼ {behind.short} {fmt(Math.max(0, behind.gap - f.gap))}</span>}
        </div>
      </div>
      <div className="spec-bar">
        <button className="spec-btn" aria-label={en ? 'Previous driver' : 'Oldingi haydovchi'} onClick={() => pick(() => session.watchNext(-1))}>◀</button>
        <button className="spec-btn" aria-label={en ? 'Next driver' : 'Keyingi haydovchi'} onClick={() => pick(() => session.watchNext(1))}>▶</button>
        <button className="spec-btn" onClick={() => pick(() => session.watchNext(0, 'leader'))}>{en ? 'Leader' : 'Yetakchi'}</button>
        {scOut && <button className={'spec-btn' + (sc ? ' on' : '')} onClick={() => { session.watchNext(0, 'sc'); session.watchSc = true; }}>SC</button>}
        <button className="spec-btn cam" onClick={nextCam} title={en ? 'Change camera' : 'Kamerani almashtirish'}>🎥 {camName(CAMS[k])}</button>
        <button className="spec-btn primary" onClick={() => session.endRace()}>{en ? 'Results' : 'Natijalar'}</button>
      </div>
    </div>
  );
}
