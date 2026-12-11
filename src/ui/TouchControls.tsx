/**
 * On-screen controls for phones and tablets ("Sensorli boshqaruv"): analogue pedals (press higher = more),
 * steering by ◀ ▶ buttons, tilt or a drag slider, gear paddles (manual gearbox only), AERO, OVERTAKE, ERS mode,
 * PIT, camera, look back and pause. Every control is its own pointer target, so several fingers work at once
 * (steering + throttle + AERO). Lit states and pedal fills are written from an animation-frame loop (no re-render).
 * Hidden while a gamepad is connected. The layout editor (TouchLayoutEditor) moves and sizes the same controls.
 */
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as RPE, type ReactNode } from 'react';
import { useGame, type CtlPos, type TouchPreset, type TouchSettings } from '../game/store';
import { useT } from '../i18n/useT';
import type { Session } from '../game/session';
import { touchInput, padInput, pollGamepad } from '../input/controls';
import { pushAction } from '../input/keyboard';
import { PRESETS, ctlPos, ctlSize, type CtlId } from '../input/touchLayout';
import { getAudioContext } from '../audio/engineAudio';
import { motionNeedsPermission, requestMotionAccess, useMotionAccess } from '../native/motion';
import { haptic } from '../native/platform';

const MODE_LABELS = ['LOW', 'MID', 'QUALY', 'O‘CHIQ'] as const;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Which controls the current settings show. */
export function visibleCtls(t: TouchSettings, autoGear: boolean, autoThrottle: boolean): CtlId[] {
  const out: CtlId[] = ['brake', 'aero', 'ot', 'ers', 'pit', 'cam', 'look', 'pause'];
  if (!autoThrottle) out.push('throttle');
  if (t.steer === 'buttons') out.push('steerL', 'steerR');
  if (!autoGear) out.push('up', 'down');
  return out;
}

/** Position with a fallback to the classic layout (e.g. ◀ ▶ chosen while the tilt layout is active). */
export function posOf(t: TouchSettings, id: CtlId): CtlPos {
  return ctlPos(t, id) ?? PRESETS.classic.pos[id] ?? PRESETS.mono.pos[id]!;
}

export function ctlStyle(p: CtlPos, id: CtlId, preset: TouchPreset, extra?: CSSProperties): CSSProperties {
  const [w, h] = ctlSize(preset, id);
  return { left: `${p.x * 100}%`, top: `${p.y * 100}%`, width: `calc(var(--u) * ${w * p.s})`, height: `calc(var(--u) * ${h * p.s})`, ...extra };
}

/** Label / icon of a control (also used by the editor). */
export function CtlFace({ id }: { id: CtlId }) {
  const t = useT();
  switch (id) {
    case 'steerL': return <span className="tc-ico">◀</span>;
    case 'steerR': return <span className="tc-ico">▶</span>;
    case 'throttle': return <><i className="tc-fill" /><i className="tc-ribs" /><b>{t('touch.gas')}</b><em className="num">0%</em></>;
    case 'brake': return <><i className="tc-fill" /><i className="tc-ribs" /><b>{t('touch.brake')}</b><em className="num">0%</em></>;
    case 'up': return <span className="tc-ico"><span className="tc-cl">▲</span><span className="tc-mo">+</span></span>;
    case 'down': return <span className="tc-ico"><span className="tc-cl">▼</span><span className="tc-mo">−</span></span>;
    case 'aero': return <b>AERO</b>;
    case 'ot': return <b><span className="tc-cl">OVER<br />TAKE</span><span className="tc-mo tc-bolt">⚡</span></b>;
    case 'ers': return <b className="tc-ers">MID</b>;
    case 'pit': return <b>PIT</b>;
    case 'cam': return <span className="tc-ico" aria-hidden="true">◉</span>;
    case 'look': return <b className="tc-look">{t('touch.look')}</b>;
    case 'pause': return <span className="tc-ico">❚❚</span>;
  }
}

const KIND: Record<CtlId, string> = {
  steerL: 'tc-steer', steerR: 'tc-steer', throttle: 'tc-pedal tc-gas', brake: 'tc-pedal tc-brake', up: 'tc-paddle', down: 'tc-paddle',
  aero: 'tc-sys tc-aero', ot: 'tc-sys tc-ot', ers: 'tc-sys', pit: 'tc-sys', cam: 'tc-sys tc-round', look: 'tc-sys tc-round', pause: 'tc-sys tc-round',
};

/** Tilt sensor: the landscape "steering wheel" angle from gravity, written into touchInput.roll. */
export function useTilt(active: boolean) {
  const access = useMotionAccess((s) => s.status);
  const permitted = !motionNeedsPermission() || access === 'granted';
  useEffect(() => {
    if (!active || !permitted) { touchInput.tilt = false; return; }
    const on = (e: DeviceMotionEvent) => {
      const g = e.accelerationIncludingGravity;
      if (!g || g.x === null || g.y === null) return;
      const ang = (screen.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 90) as number;
      // landscape: gravity lies along the device's x axis; turning the phone like a wheel moves it into y
      const roll = ang === 270 || ang === -90 ? Math.atan2(-(g.y as number), -(g.x as number)) : Math.atan2(g.y as number, g.x as number);
      touchInput.roll = roll;
      touchInput.tilt = true;
    };
    window.addEventListener('devicemotion', on);
    return () => { window.removeEventListener('devicemotion', on); touchInput.tilt = false; };
  }, [active, permitted]);
}

/** iOS asks before sending motion data; Android just sends it. */
export const askMotionPermission = requestMotionAccess;

/** Gamepad: poll every frame while driving, report "connected" changes to React. */
export function useGamepad() {
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    let raf = 0, last = false;
    const loop = () => {
      const c = pollGamepad(() => { const st = useGame.getState(); st.setPaused(!st.paused); });
      if (c !== last) { last = c; setConnected(c); }
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => { cancelAnimationFrame(raf); padInput.connected = false; };
  }, []);
  return connected;
}

export function TouchControls({ session }: { session: Session }) {
  const touch = useGame((s) => s.settings.touch);
  const autoGear = useGame((s) => s.settings.assists.autoGear);
  const autoThrottle = !!useGame((s) => s.settings.assists.autoThrottle);
  const paused = useGame((s) => s.paused);
  const motionAccess = useMotionAccess((s) => s.status);
  const t = useT();
  const pad = useGamepad();
  const show = touch.enabled && !pad;
  useTilt(show && touch.steer === 'tilt');
  const root = useRef<HTMLDivElement>(null);
  const slider = useRef<{ id: number; x0: number } | null>(null);
  const knob = useRef<HTMLDivElement>(null);
  const steerHeld = useRef({ l: false, r: false }).current;

  const mono = touch.preset.startsWith('mono');
  useEffect(() => {
    const el = document.documentElement;
    el.classList.toggle('touch-ui', show); el.classList.toggle('touch-mono', show && mono);
    return () => { el.classList.remove('touch-ui'); el.classList.remove('touch-mono'); };
  }, [show, mono]);
  // let go of everything when the controls hide or the game pauses (a finger may still be "down")
  useEffect(() => {
    if (show && !paused) return;
    touchInput.throttle = touchInput.brake = touchInput.steerButtons = 0; touchInput.steerSlider = null; touchInput.lookBack = false;
    session.overtakeButton(false);
  }, [show, paused, session]);

  // lit states, pedal fills, ERS mode label, vibration on kerbs / impacts / gear shifts
  useEffect(() => {
    let raf = 0;
    let gear = session.car.gear, hit = session.car.hitEvent, kerbT = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const c = session.car;
      const el = root.current;
      if (el) {
        const q = (id: string) => el.querySelector<HTMLElement>(`[data-ctl="${id}"]`);
        const set = (id: string, cls: string, on: boolean) => q(id)?.classList.toggle(cls, on);
        set('aero', 'avail', c.wingAvailable && !c.wingOpen); set('aero', 'on', c.wingOpen);
        set('ot', 'avail', c.battery > 0.05 && !c.overtakeOn); set('ot', 'on', c.overtakeOn);
        const ers = q('ers')?.querySelector('b');
        if (ers) { const lab = MODE_LABELS[c.energyMode] ?? 'MID'; if (ers.textContent !== lab) ers.textContent = lab; }
        for (const [id, v] of [['throttle', touchInput.throttle], ['brake', touchInput.brake]] as const) {
          const p = q(id);
          if (!p) continue;
          (p.firstElementChild as HTMLElement).style.transform = `scaleY(${v.toFixed(3)})`;
          const em = p.querySelector('em');
          if (em) em.textContent = `${Math.round(v * 100)}%`;
        }
      }
      // vibration
      if (c.gear !== gear) { if (gear !== 0) haptic('shift'); gear = c.gear; }
      if (c.hitEvent !== hit) { hit = c.hitEvent; if (c.hit > 3) haptic(c.hit > 12 ? 'crash' : 'impact'); }
      const now = performance.now();
      if (Math.abs(c.u) > 12 && c.surface.some((s) => s === 1) && now - kerbT > 110) { kerbT = now; haptic('kerb'); }
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [session]);

  if (!show) return null;

  const visible = visibleCtls(touch, autoGear, autoThrottle);
  const press = (e: RPE) => { getAudioContext(); e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); (e.currentTarget as HTMLElement).classList.add('down'); haptic('tap'); };
  const release = (e: RPE) => (e.currentTarget as HTMLElement).classList.remove('down');
  /** hold control: down / up callbacks, multi-touch safe (pointer capture keeps the finger on its button) */
  const hold = (down: () => void, up: () => void) => ({
    onPointerDown: (e: RPE) => { press(e); down(); },
    onPointerUp: (e: RPE) => { release(e); up(); },
    onPointerCancel: (e: RPE) => { release(e); up(); },
  });
  const tap = (fn: () => void) => hold(fn, () => {});
  const pedal = (key: 'throttle' | 'brake') => {
    const val = (e: RPE) => {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      // press higher on the pedal = more (bottom 6 % = nothing, top 16 % = full)
      touchInput[key] = clamp01(((r.bottom - e.clientY) / r.height - 0.06) / 0.78);
    };
    return {
      onPointerDown: (e: RPE) => { press(e); val(e); },
      onPointerMove: (e: RPE) => { if ((e.currentTarget as HTMLElement).hasPointerCapture?.(e.pointerId) || e.buttons) val(e); },
      onPointerUp: (e: RPE) => { release(e); touchInput[key] = 0; },
      onPointerCancel: (e: RPE) => { release(e); touchInput[key] = 0; },
    };
  };
  const steerUpd = () => { touchInput.steerButtons = (steerHeld.l ? 1 : 0) - (steerHeld.r ? 1 : 0); };
  const handlers: Record<CtlId, object> = {
    steerL: hold(() => { steerHeld.l = true; steerUpd(); }, () => { steerHeld.l = false; steerUpd(); }),
    steerR: hold(() => { steerHeld.r = true; steerUpd(); }, () => { steerHeld.r = false; steerUpd(); }),
    throttle: pedal('throttle'),
    brake: pedal('brake'),
    up: tap(() => pushAction('shiftUp')),
    down: tap(() => pushAction('shiftDown')),
    aero: tap(() => pushAction('wing')),
    ot: hold(() => session.overtakeButton(true), () => session.overtakeButton(false)),
    ers: tap(() => pushAction('energyMode')),
    pit: tap(() => pushAction('pit')),
    cam: tap(() => pushAction('camera')),
    look: hold(() => { touchInput.lookBack = true; }, () => { touchInput.lookBack = false; }),
    pause: tap(() => useGame.getState().setPaused(true)),
  };

  // drag slider: the left half of the screen (under the buttons); steering follows the finger from where it landed
  const sliderZone: ReactNode = touch.steer === 'slider' && (
    <div className="tc-slider-zone"
      onPointerDown={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); slider.current = { id: e.pointerId, x0: e.clientX }; touchInput.steerSlider = 0;
        if (knob.current) { knob.current.style.display = 'block'; knob.current.style.left = `${e.clientX}px`; knob.current.style.top = `${e.clientY}px`; knob.current.style.setProperty('--dx', '0px'); } }}
      onPointerMove={(e) => {
        const sl = slider.current; if (!sl || sl.id !== e.pointerId) return;
        const range = Math.max(60, window.innerWidth * 0.13);
        const v = Math.max(-1, Math.min(1, (e.clientX - sl.x0) / range));
        touchInput.steerSlider = -v;
        knob.current?.style.setProperty('--dx', `${v * range}px`);
      }}
      onPointerUp={() => { slider.current = null; touchInput.steerSlider = null; if (knob.current) knob.current.style.display = 'none'; }}
      onPointerCancel={() => { slider.current = null; touchInput.steerSlider = null; if (knob.current) knob.current.style.display = 'none'; }}
    >
      <div className="tc-knob" ref={knob}><i /></div>
    </div>
  );

  return (
    <div className={`touch-layer tl-${touch.preset.startsWith('mono') ? 'mono' : 'std'}`} ref={root} style={{ '--tc-op': touch.opacity } as CSSProperties} onContextMenu={(e) => e.preventDefault()}>
      {sliderZone}
      {show && !paused && touch.steer === 'tilt' && motionNeedsPermission() && motionAccess !== 'granted' && <div className="motion-request" role="status">
        <p>{t(motionAccess === 'denied' ? 'set.motionDenied' : 'set.motionAsk')}</p>
        <button onClick={() => { void requestMotionAccess(); }}>{t('set.motionAllow')}</button>
        <button onClick={() => { const st = useGame.getState(); st.updateSettings({ touch: { ...st.settings.touch, steer: 'buttons' } }); }}>{t('steer.buttons')}</button>
      </div>}
      <div className="touch-safe">
        {visible.map((id) => (
          <div key={id} data-ctl={id} className={`tc ${KIND[id]}`} style={ctlStyle(posOf(touch, id), id, touch.preset)} {...handlers[id]}>
            <CtlFace id={id} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Choose a ready layout: positions, steering type and "Avto gaz" come with it. */
export async function applyPreset(preset: TouchPreset): Promise<boolean> {
  if (PRESETS[preset].steer === 'tilt' && !(await requestMotionAccess())) return false;
  const st = useGame.getState();
  const s = st.settings;
  const p = PRESETS[preset];
  st.updateSettings({ touch: { ...s.touch, preset, steer: p.steer }, assists: { ...s.assists, autoThrottle: p.autoThrottle } });
  return true;
}
