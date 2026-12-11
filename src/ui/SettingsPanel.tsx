import { clearErrors, useGfx } from '../game/gfxGuard';
import { useState } from 'react';
import { useGame, CAMERAS, CAM_KEYS, isTouch, type Settings } from '../game/store';
import { COCKPIT, TCAM, NOSE, CHASE } from '../camera/cameras';
import { useT } from '../i18n/useT';
import { clearBestLaps } from '../save/storage';
import { listTracks } from '../tracks/registry';
import type { StringKey } from '../i18n/strings';
import { PhysicsTest } from './PhysicsTest';
import { applyPreset, useTilt, askMotionPermission } from './TouchControls';
import { touchInput, tiltSteer, padInput } from '../input/controls';
import type { TouchPreset, SteerType } from '../game/store';
import { useEffect } from 'react';

function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button className="toggle" role="switch" aria-checked={value} aria-label={label} onClick={() => onChange(!value)} />;
}

function Seg<T extends string>({ value, options, onChange }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {options.map((o) => <button key={o.v} aria-pressed={value === o.v} onClick={() => onChange(o.v)}>{o.label}</button>)}
    </div>
  );
}

type Tab = 'game' | 'controls' | 'race' | 'video' | 'camera' | 'audio' | 'advanced';
let lastTab: Tab = 'game';

export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const t = useT();
  const s = useGame((st) => st.settings);
  const update = useGame((st) => st.updateSettings);
  const [confirm, setConfirm] = useState(false);
  const [tab, setTab] = useState<Tab>(() => lastTab);
  useEffect(() => { lastTab = tab; }, [tab]);
  const setA = (k: Exclude<keyof Settings['assists'], 'traction'>, v: boolean) => update({ assists: { ...s.assists, [k]: v } });
  const setV = (k: keyof Settings['volume'], v: number) => update({ volume: { ...s.volume, [k]: v } });

  // v54: sections as tabs along the top (like the big racing games' option screens); the close button stays pinned
  const tabs: [Tab, StringKey][] = [['game', 'set.tab.game'], ['controls', 'set.tab.controls'], ['race', 'set.tab.race'], ['video', 'set.tab.video'], ['camera', 'set.tab.camera'], ['audio', 'set.tab.audio'], ['advanced', 'set.tab.advanced']];
  return (
    <div className="overlay" onClick={onClose}>
      <div className="settings tabbed" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t('set.title')}>
        <header className="set-head">
          <button className="set-back" onClick={onClose} aria-label={t('set.close')}>‹</button>
          <h2>{t('set.title')}</h2>
          <nav className="set-tabs" role="tablist">
            {tabs.map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{t(label)}</button>)}
          </nav>
          <button className="close-x" onClick={onClose}>{t('set.close')}</button>
        </header>
        <div className="set-body">
        {tab === 'game' && <>
        <div className="row"><span>{t('set.playerName')}</span>
          <input className="name-input" type="text" maxLength={24} value={s.playerName} aria-label={t('set.playerName')}
            onChange={(e) => update({ playerName: e.target.value })} onBlur={(e) => { if (!e.target.value.trim()) update({ playerName: 'O‘yinchi' }); }} />
        </div>
        <div className="row"><span>{t('set.language')}</span>
          <Seg value={s.lang} onChange={(v) => update({ lang: v })} options={[{ v: 'uz', label: 'O‘zbekcha' }, { v: 'en', label: 'English' }]} />
        </div>
        <div className="row"><span>{t('set.physicsLevel')}</span>
          <Seg value={s.physicsLevel} onChange={(v) => update({ physicsLevel: v })} options={[{ v: 'arcade', label: t('set.phys.arcade') }, { v: 'mid', label: t('set.phys.mid') }, { v: 'sim', label: t('set.phys.sim') }, { v: 'v2', label: t('set.phys.v2') }]} />
        </div>
        <div className="hint" style={{ marginTop: -4, marginBottom: 6, fontSize: 12, opacity: 0.75 }}>{t(`set.phys.${s.physicsLevel}.hint` as never)}</div>
        <h3>{t('set.assists')}</h3>
        <div className="row"><span>{t('set.steering')}</span><Toggle label={t('set.steering')} value={s.assists.steering} onChange={(v) => setA('steering', v)} /></div>
        <div className="row"><span>{t('set.braking')}</span><Toggle label={t('set.braking')} value={s.assists.braking} onChange={(v) => setA('braking', v)} /></div>
        <div className="row"><span>{t('set.traction')}</span>
          <Seg value={String(s.assists.traction) as '0' | '1' | '2'} onChange={(v) => update({ assists: { ...s.assists, traction: Number(v) as 0 | 1 | 2 } })}
            options={[{ v: '0', label: t('tc.off') }, { v: '1', label: t('tc.medium') }, { v: '2', label: t('tc.full') }]} />
        </div>
        <div className="row"><span>{t('set.spinAssist')} <small className="muted">· {t('set.spinAssist.tip')}</small></span><Toggle label={t('set.spinAssist')} value={!!s.assists.spinAssist} onChange={(v) => update({ assists: { ...s.assists, spinAssist: v } })} /></div>
        <div className="row"><span>{t('set.autoGear')}</span><Toggle label={t('set.autoGear')} value={s.assists.autoGear} onChange={(v) => setA('autoGear', v)} /></div>
        <div className="row"><span>{t('set.autoAero')} <small className="muted">· {t('set.autoAero.tip')}</small></span><Toggle label={t('set.autoAero')} value={s.assists.autoAero} onChange={(v) => setA('autoAero', v)} /></div>
        <div className="row"><span>{t('set.autoThrottle')} <small className="muted">· {t('set.autoThrottle.tip')}</small></span><Toggle label={t('set.autoThrottle')} value={!!s.assists.autoThrottle} onChange={(v) => setA('autoThrottle', v)} /></div>
        <div className="row"><span>{t('set.autoBrake')} <small className="muted">· {t('set.autoBrake.tip')}</small></span><Toggle label={t('set.autoBrake')} value={!!s.assists.autoBrake} onChange={(v) => setA('autoBrake', v)} /></div>
        <div className="row"><span>{t('set.racingLine')}</span><Toggle label={t('set.racingLine')} value={s.assists.racingLine} onChange={(v) => setA('racingLine', v)} /></div>
        <div className="row"><span>{t('set.ghost')}</span><Toggle label={t('set.ghost')} value={s.ghost} onChange={(v) => update({ ghost: v })} /></div>

        </>}
        {tab === 'controls' && <>
        <TouchSection />
        <h3>{t('set.controls')}</h3>
        <div className="controls-table">
          <span><kbd>↑</kbd> <kbd>W</kbd></span><span>{t('ctl.throttle')}</span>
          <span><kbd>↓</kbd> <kbd>S</kbd></span><span>{t('ctl.brake')}</span>
          <span><kbd>←</kbd><kbd>→</kbd> <kbd>A</kbd><kbd>D</kbd></span><span>{t('ctl.steer')}</span>
          <span><kbd>Shift</kbd>/<kbd>X</kbd> · <kbd>Ctrl</kbd>/<kbd>Z</kbd></span><span>{t('ctl.gears')}</span>
          <span><kbd>Space</kbd></span><span>{t('ctl.wing')}</span>
          <span><kbd>E</kbd></span><span>{t('ctl.hybrid')}</span>
          <span><kbd>Q</kbd></span><span>{t('ctl.energyMode')}</span>
          <span><kbd>C</kbd></span><span>{t('ctl.camera')}</span>
          <span><kbd>L</kbd></span><span>{t('ctl.line')}</span>
          <span><kbd>R</kbd></span><span>{t('ctl.reset')}</span>
          <span><kbd>G</kbd></span><span>{t('ctl.debug')}</span>
          <span><kbd>P</kbd></span><span>{t('ctl.pit')}</span>
          <span><kbd>Esc</kbd></span><span>{t('ctl.pause')}</span>
        </div>
        <p className="note">{t('ctl.warn')}</p>

        </>}
        {tab === 'race' && <>
        <div className="row"><span>{t('set.damage')}</span>
          <div className="seg" role="radiogroup" aria-label={t('set.damage')}>
            {(['off', 'visual', 'light', 'full'] as const).map((d) => <button key={d} aria-pressed={(s.damage ?? 'full') === d} onClick={() => update({ damage: d })}>{t(`damage.${d}`)}</button>)}
          </div>
        </div>
        <div className="row"><span>{t('set.tyreWear')} <small className="muted">· {t('set.tyreWear.tip')}</small></span>
          <div className="seg" role="radiogroup" aria-label={t('set.tyreWear')}>
            {(['off', 'real', 'x2', 'x3'] as const).map((w) => <button key={w} aria-pressed={s.tyreWear === w} onClick={() => update({ tyreWear: w })}>{t(`tyreWear.${w}`)}</button>)}
          </div>
        </div>
        <div className="row"><span title={t('set.safetyCar.hint')}>{t('set.safetyCar')} <small className="muted">· {t('set.safetyCar.hint')}</small></span>
          <div className="seg" role="radiogroup" aria-label={t('set.safetyCar')}>
            {(['off', 'real', 'many'] as const).map((v) => <button key={v} aria-pressed={(s.safetyCar ?? 'real') === v} onClick={() => update({ safetyCar: v })}>{t(`set.safetyCar.${v}`)}</button>)}
          </div>
        </div>
        <div className="row"><span title={t('set.tyreAlloc.tip')}>{t('set.tyreAlloc')}</span><Toggle label={t('set.tyreAlloc')} value={!!s.tyreAllocation} onChange={(v) => update({ tyreAllocation: v })} /></div>
        <div className="row"><span title={t('set.overtakeToggle.tip')}>{t('set.overtakeToggle')}</span><Toggle label={t('set.overtakeToggle')} value={!!s.overtakeToggle} onChange={(v) => update({ overtakeToggle: v })} /></div>
        </>}
        {tab === 'video' && <>
        <div className="row"><span>{t('set.graphics')}</span>
          <Seg value={s.quality} onChange={(v) => update({ quality: v, qualityAuto: false })} options={[{ v: 'low', label: t('set.low') }, { v: 'medium', label: t('set.medium') }, { v: 'high', label: t('set.high') }]} />
        </div>
        <div className="row"><span>HUD</span>
          <Seg value={s.hudMode ?? (isTouch ? 'compact' : 'full')} onChange={(v) => update({ hudMode: v })} options={[{ v: 'full', label: t('set.hud.full') }, { v: 'compact', label: t('set.hud.compact') }, { v: 'minimal', label: t('set.hud.minimal') }]} />
        </div>
        <div className="row"><span>{t('set.sharpness')}</span>
          <Seg value={s.sharpness ?? 'sharp'} onChange={(v) => update({ sharpness: v })} options={[{ v: 'auto', label: t('set.sharp.auto') }, { v: 'sharp', label: t('set.sharp.sharp') }, { v: 'max', label: t('set.sharp.max') }]} />
        </div>
        <div className="row"><span>{t('set.fps')}</span><Toggle label={t('set.fps')} value={s.showFps} onChange={(v) => update({ showFps: v })} /></div>
        <div className="row"><span>{t('set.pitCam')}</span>
          <div className="seg" role="radiogroup" aria-label={t('set.pitCam')}>
            {(['driver', 'cinematic'] as const).map((w) => <button key={w} aria-pressed={s.pitCam === w} onClick={() => update({ pitCam: w })}>{t(`pitCam.${w}`)}</button>)}
          </div>
        </div>
        <div className="row"><span>{t('set.mirrorReflect')} <small className="muted">· {t('set.mirrorReflect.tip')}</small></span>
          <div className="seg" role="radiogroup" aria-label={t('set.mirrorReflect')}>
            {([true, false] as const).map((w) => <button key={String(w)} aria-pressed={s.mirrorReflect === w} onClick={() => update({ mirrorReflect: w })}>{t(w ? 'on' : 'off')}</button>)}
          </div>
        </div>
        </>}
        {tab === 'camera' && <>
        <div className="row"><span>{t('set.camera')}</span>
          <Seg value={s.camera} onChange={(v) => update({ camera: v })} options={CAMERAS.map((c) => ({ v: c, label: t(CAM_KEYS[c]) }))} />
        </div>
        {([['chase', CHASE.fovMin, CHASE.fovMax], ['tcam', TCAM.fovMin, TCAM.fovMax], ['cockpit', COCKPIT.fovMin, COCKPIT.fovMax], ['nose', NOSE.fovMin, NOSE.fovMax]] as const).map(([k, lo, hi]) => (
          <div className="row" key={k}>
            <span>{t('set.fovFor')} · {t(CAM_KEYS[k])} <b className="num">{s.cam.fov[k]}°</b></span>
            <input type="range" min={lo} max={hi} step={1} value={s.cam.fov[k]} aria-label={`${t('set.fovFor')} ${t(CAM_KEYS[k])}`}
              onChange={(e) => update({ cam: { ...s.cam, fov: { ...s.cam.fov, [k]: Number(e.target.value) } } })} />
          </div>
        ))}
        <div className="row"><span>{t('set.seatY')} <b className="num">{Math.round(s.cam.seatY * 100)} cm</b></span>
          <input type="range" min={-COCKPIT.seatRange} max={COCKPIT.seatRange} step={0.005} value={s.cam.seatY} aria-label={t('set.seatY')} onChange={(e) => update({ cam: { ...s.cam, seatY: Number(e.target.value) } })} />
        </div>
        <div className="row"><span>{t('set.seatZ')} <b className="num">{Math.round(s.cam.seatZ * 100)} cm</b></span>
          <input type="range" min={-COCKPIT.seatRange} max={COCKPIT.seatRange} step={0.005} value={s.cam.seatZ} aria-label={t('set.seatZ')} onChange={(e) => update({ cam: { ...s.cam, seatZ: Number(e.target.value) } })} />
        </div>
        <div className="row"><span>{t('set.headMove')}</span><Toggle label={t('set.headMove')} value={s.cam.headMove} onChange={(v) => update({ cam: { ...s.cam, headMove: v } })} /></div>
        <div className="row"><span>{t('set.shake')} <b className="num">{Math.round(s.cam.shake * 100)}%</b></span>
          <input type="range" min={0} max={1} step={0.05} value={s.cam.shake} aria-label={t('set.shake')} onChange={(e) => update({ cam: { ...s.cam, shake: Number(e.target.value) } })} />
        </div>

        </>}
        {tab === 'audio' && <>
        <div className="row"><span>{t('set.engineSound')}</span>
          <Seg value={s.engineSound ?? 'v2026v2'} onChange={(v) => update({ engineSound: v })} options={[{ v: 'classic', label: t('set.engineSound.classic') }, { v: 'v2026', label: t('set.engineSound.v2026') }, { v: 'v2026v2', label: t('set.engineSound.v2026v2') }]} />
        </div>
        {(['master', 'engine', 'effects', 'music', 'menus'] as const).map((k) => (
          <div className="row" key={k}>
            <span>{t(`set.${k}` as StringKey)}</span>
            <input type="range" min={0} max={1} step={0.05} value={s.volume[k]} onChange={(e) => setV(k, Number(e.target.value))} aria-label={t(`set.${k}` as StringKey)} />
          </div>
        ))}

        </>}
        {tab === 'advanced' && <>
        <div className="row"><span>{t('set.perf')}</span><Toggle label={t('set.perf')} value={!!s.perfOverlay} onChange={(v) => update({ perfOverlay: v })} /></div>

        <div className="row"><span>{t('set.debug')}</span><Toggle label={t('set.debug')} value={s.debug} onChange={(v) => update({ debug: v })} /></div>
        <div className="row"><span>{t('set.camCalib')}</span><Toggle label={t('set.camCalib')} value={!!s.camCalib} onChange={(v) => update({ camCalib: v })} /></div>
        <div className="row"><span>{t('set.wheelDebug')}</span><Toggle label={t('set.wheelDebug')} value={!!s.wheelDebug} onChange={(v) => update({ wheelDebug: v })} /></div>
        <div className="row"><span>{t('set.collisionDebug')}</span><Toggle label={t('set.collisionDebug')} value={!!s.collisionDebug} onChange={(v) => update({ collisionDebug: v })} /></div>
        <div className="row"><span>{t('set.aeroDebug')}</span><Toggle label={t('set.aeroDebug')} value={!!s.aeroDebug} onChange={(v) => update({ aeroDebug: v })} /></div>
        <div className="row"><span>{t('set.tyreDebug')}</span><Toggle label={t('set.tyreDebug')} value={!!s.tyreDebug} onChange={(v) => update({ tyreDebug: v })} /></div>
        <div className="row"><span>{t('set.lineDebug')}</span><Toggle label={t('set.lineDebug')} value={!!s.lineDebug} onChange={(v) => update({ lineDebug: v })} /></div>
        <div className="row"><span>{t('set.telemetry')}</span><Toggle label={t('set.telemetry')} value={!!s.telemetry} onChange={(v) => update({ telemetry: v })} /></div>
        <PhysicsTest />
        <ErrorLog />
        <div className="row" style={{ marginTop: 14 }}>
          <span />
          <button className="danger" onClick={() => {
            if (!confirm) { setConfirm(true); return; }
            clearBestLaps(listTracks().map((tr) => tr.id));
            setConfirm(false);
          }}>{confirm ? t('set.resetConfirm') : t('set.resetData')}</button>
        </div>
        </>}
        </div>
      </div>
    </div>
  );
}

/** "Sensorli boshqaruv": on / off, ready layouts, steering type, tilt sliders + calibration, layout editor, vibration. */
function TouchSection() {
  const t = useT();
  const s = useGame((st) => st.settings);
  const update = useGame((st) => st.updateSettings);
  const touch = s.touch;
  const [motionDenied, setMotionDenied] = useState(false);
  const tilt = touch.enabled && touch.steer === 'tilt';
  useTilt(tilt);
  // live steering preview for the tilt sliders
  const [, tick] = useState(0);
  useEffect(() => { if (!tilt) return; const id = setInterval(() => tick((n) => n + 1), 100); return () => clearInterval(id); }, [tilt]);
  const setT = (p: Partial<typeof touch>) => update({ touch: { ...touch, ...p } });
  const steerNow = touchInput.tilt ? tiltSteer(touchInput.roll, touch) : 0;
  return (
    <>
      {padInput.connected && <p className="note">{t('set.gamepad')}</p>}
      <div className="row"><span>{t('set.touch')}</span><Toggle label={t('set.touch')} value={touch.enabled} onChange={(v) => setT({ enabled: v })} /></div>
      {touch.enabled && <>
        <div className="row"><span>{t('set.touchLayout')}</span>
          <Seg<TouchPreset> value={touch.preset} onChange={(v) => { void applyPreset(v).then((allowed) => { setMotionDenied(!allowed); if (!allowed) { const st = useGame.getState(); st.updateSettings({ touch: { ...st.settings.touch, steer: 'buttons' } }); } }); }}
            options={[{ v: 'mono', label: t('touch.preset.mono') }, { v: 'monoTilt', label: t('touch.preset.monoTilt') }, { v: 'classic', label: t('touch.preset.classic') }, { v: 'tilt', label: t('touch.preset.tilt') }, { v: 'oneHand', label: t('touch.preset.oneHand') }]} />
        </div>
        <div className="row"><span>{t('set.steerType')}</span>
          <Seg<SteerType> value={touch.steer} onChange={(v) => { void (async () => { const allowed = v !== 'tilt' || await askMotionPermission(); setMotionDenied(!allowed); const st = useGame.getState(); st.updateSettings({ touch: { ...st.settings.touch, steer: allowed ? v : 'buttons' } }); })(); }}
            options={[{ v: 'buttons', label: t('steer.buttons') }, { v: 'tilt', label: t('steer.tilt') }, { v: 'slider', label: t('steer.slider') }]} />
        </div>
        {motionDenied && <p className="note" role="status">{t('set.motionDenied')}</p>}
        {tilt && <>
          <div className="row"><span>{t('set.tiltSens')} <b className="num">{Math.round(touch.tiltSens * 100)}%</b></span>
            <input type="range" min={0.5} max={2} step={0.05} value={touch.tiltSens} aria-label={t('set.tiltSens')} onChange={(e) => setT({ tiltSens: Number(e.target.value) })} />
          </div>
          <div className="row"><span>{t('set.tiltDead')} <b className="num">{touch.tiltDead.toFixed(1)}°</b></span>
            <input type="range" min={0} max={10} step={0.5} value={touch.tiltDead} aria-label={t('set.tiltDead')} onChange={(e) => setT({ tiltDead: Number(e.target.value) })} />
          </div>
          <div className="row"><span>{t('set.tiltCalib')} <small className="muted">· {touchInput.tilt ? t('set.tiltCalib.tip') : t('set.tiltNone')}</small></span>
            <span className="tilt-preview"><i style={{ transform: `translateX(${(-steerNow * 50).toFixed(1)}%)` }} /></span>
            <button className="btn-sm" disabled={!touchInput.tilt} onClick={() => setT({ tiltCalib: touchInput.roll })}>{t('set.tiltCalib')}</button>
          </div>
        </>}
        <div className="row"><span>{t('set.editLayout')}</span>
          <button className="btn-sm" onClick={() => { useGame.getState().setSettingsOpen(false); useGame.getState().setLayoutEditor(true); }}>{t('set.editLayout')}</button>
        </div>
      </>}
      <div className="row"><span>{t('set.haptics')} <small className="muted">· {t('set.haptics.tip')}</small></span><Toggle label={t('set.haptics')} value={s.haptics} onChange={(v) => update({ haptics: v })} /></div>
    </>
  );
}

/** v62: the last uncaught errors (kept across restarts) — for a phone where something does not work */
function ErrorLog() {
  const errors = useGfx((g) => g.errors);
  const en = useGame((st) => st.settings.lang) === 'en';
  return (
    <div className="err-box">
      <div className="row"><span>{en ? 'Error log' : 'Xatolar jurnali'} <small className="muted">({errors.length})</small></span>
        {errors.length > 0 && <button className="danger" onClick={clearErrors}>{en ? 'Clear' : 'Tozalash'}</button>}</div>
      {errors.length > 0 && <pre className="err-log">{errors.map((e) => `${e.at}  ${e.msg}`).join('\n')}</pre>}
    </div>
  );
}
