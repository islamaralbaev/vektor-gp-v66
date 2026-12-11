/**
 * Tyre UI: compound icon, compound picker (garage / race setup / pit menu), the in-race tyre widget
 * (wear % and temperature) and the "Kamera kalibrlash" debug panel.
 */
import { useState } from 'react';
import { useGame } from '../game/store';
import { useT } from '../i18n/useT';
import { getSession, type Session } from '../game/session';
import { COMPOUNDS, TYRES, compoundWearRate, type Compound } from '../data/tyres';
import { useTicker } from './RaceOverlays';
import { COCKPIT, TCAM } from '../camera/cameras';

export function TyreIcon({ c, size = 22 }: { c: Compound; size?: number }) {
  const spec = TYRES[c];
  return (
    <svg className="tyre-icon" width={size} height={size} viewBox="0 0 24 24" aria-label={spec.nameUz}>
      <circle cx="12" cy="12" r="11" fill="#141518" />
      <circle cx="12" cy="12" r="8.2" fill="none" stroke={spec.color} strokeWidth="2.2" />
      <text x="12" y="12.5" textAnchor="middle" dominantBaseline="middle" fontSize="9" fontWeight="900" fill="#fff" fontFamily="Arial, sans-serif">{spec.short}</text>
    </svg>
  );
}

/** Five compounds with their trade-offs. */
export function CompoundPicker({ value, onChange }: { value: Compound; onChange: (c: Compound) => void }) {
  const lang = useGame((s) => s.settings.lang);
  const t = useT();
  return (
    <div className="compound-picker" role="radiogroup" aria-label={t('tyre.title')}>
      {COMPOUNDS.map((c) => {
        const s = TYRES[c];
        return (
          <button key={c} role="radio" aria-checked={c === value} className="compound" onClick={() => onChange(c)} style={{ ['--cc' as string]: s.color }}>
            <TyreIcon c={c} size={30} />
            <b>{lang === 'en' ? s.nameEn : s.nameUz}</b>
            <small>{t('tyre.dry')} {Math.round(s.dryGrip * 100)} · {t('tyre.wet')} {Math.round(s.wetGrip * 100)}</small>
            <small>{t('tyre.life')} {'●'.repeat(Math.max(1, Math.round(4 / compoundWearRate(s.id))))}</small>
          </button>
        );
      })}
    </div>
  );
}

/** In-race tyre widget: compound, then each tyre (FL FR / RL RR) with its wear % and temperature. */
export function TyreHud({ session }: { session: Session }) {
  useTicker(250);
  const t = useT();
  const ty = session.player.tyres;
  const s = TYRES[ty.compound];
  const [lo, hi] = s.optTemp;
  const tc = (temp: number) => (temp < lo - 8 ? 'cold' : temp > hi + 8 ? 'hot' : 'ok');
  const wear = ty.wearW ?? [ty.wear, ty.wear, ty.wear, ty.wear];
  const temp = ty.tempW ?? [ty.temp, ty.temp, ty.temp, ty.temp];
  return (
    <div className="tyre-hud" title={t('tyre.title')}>
      <TyreIcon c={ty.compound} size={30} />
      <div className="tyre-grid" aria-label={t('tyre.wearEach')}>
        {[0, 1, 2, 3].map((w) => {
          const pct = Math.round(wear[w] * 100);
          // wear state: grip fades past 60 %, the cliff after 80 %
          const state = wear[w] >= 0.8 ? 'cliff' : wear[w] >= 0.6 ? 'worn' : 'ok';
          return (
            <span key={w} className={'tw w-' + state}>
              <b className="num">{pct}%</b>
              <small className={'num t-' + tc(temp[w])}>{Math.round(temp[w])}°</small>
              <i className="wear-bar"><i style={{ width: `${100 - pct}%`, background: s.color }} /></i>
            </span>
          );
        })}
      </div>
    </div>
  );
}

/**
 * P: races — the tyres for the next pit stop (they are fitted only when the car stops in its pit box);
 * practice — tyres are changed in the garage, P only says so. No tyre change anywhere else during a session.
 */
export function PitMenu() {
  const open = useGame((s) => s.pitMenu);
  const setOpen = useGame((s) => s.setPitMenu);
  const t = useT();
  const s = getSession();
  const [, force] = useState(0);
  if (!open || !s || s.spectator) return null;
  if (!s.race) {
    return (
      <div className="pit-menu" role="dialog" aria-label={t('tyre.pit')}>
        <p className="mp-hint">{t('msg.tyresOnlyPit')}</p>
        <button className="chip" onClick={() => setOpen(false)}>OK</button>
      </div>
    );
  }
  return (
    <div className="pit-menu" role="dialog" aria-label={t('tyre.pit')}>
      <h3>{t('tyre.pit')}</h3>
      <CompoundPicker value={s.nextCompound} onChange={(c) => { s.nextCompound = c; force((x) => x + 1); }} />
      <p className="mp-hint">{t('tyre.pitHint')}</p>
    </div>
  );
}

/** Live sliders for the onboard camera offsets; "print" logs the values to paste into cameras.ts. */
export function CameraCalib() {
  const on = useGame((s) => s.settings.camCalib);
  const t = useT();
  const [, force] = useState(0);
  const [out, setOut] = useState('');
  if (!on) return null;
  const set = (o: number[], i: number, v: number) => { o[i] = v; force((x) => x + 1); };
  const slider = (label: string, o: number[], i: number, min = -0.3, max = 0.3, step = 0.005) => (
    <label key={label}><span>{label} <b className="num">{o[i].toFixed(3)}</b></span>
      <input type="range" min={min} max={max} step={step} value={o[i]} onChange={(e) => set(o, i, +e.target.value)} />
    </label>
  );
  const pitch = (obj: { pitchDeg: number }, label: string) => (
    <label><span>{label} <b className="num">{obj.pitchDeg.toFixed(1)}</b></span>
      <input type="range" min={-15} max={5} step={0.5} value={obj.pitchDeg} onChange={(e) => { obj.pitchDeg = +e.target.value; force((x) => x + 1); }} />
    </label>
  );
  const print = () => {
    const txt = `COCKPIT.offset = [${COCKPIT.offset.map((v) => v.toFixed(3)).join(', ')}]; COCKPIT.pitchDeg = ${COCKPIT.pitchDeg};\nTCAM.offset = [${TCAM.offset.map((v) => v.toFixed(3)).join(', ')}]; TCAM.pitchDeg = ${TCAM.pitchDeg};`;
    console.log('[camera calibration]\n' + txt);
    setOut(txt);
  };
  return (
    <div className="calib-panel">
      <h4>{t('calib.title')}</h4>
      <div className="calib-group"><em>{t('calib.eye')}</em>
        {slider('x', COCKPIT.offset, 0)}{slider('y', COCKPIT.offset, 1)}{slider('z', COCKPIT.offset, 2)}{pitch(COCKPIT, t('calib.pitch'))}
      </div>
      <div className="calib-group"><em>{t('calib.tcam')}</em>
        {slider('x', TCAM.offset, 0)}{slider('y', TCAM.offset, 1)}{slider('z', TCAM.offset, 2)}{pitch(TCAM, t('calib.pitch'))}
      </div>
      <div className="calib-btns">
        <button className="chip" onClick={print}>{t('calib.print')}</button>
        <button className="chip" onClick={() => { COCKPIT.offset.fill(0); TCAM.offset.fill(0); COCKPIT.pitchDeg = -2; TCAM.pitchDeg = -7; force((x) => x + 1); }}>{t('calib.reset')}</button>
      </div>
      {out && <pre title={t('calib.hint')}>{out}</pre>}
    </div>
  );
}
