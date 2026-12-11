/**
 * "Tugmalarni sozlash": drag every on-screen control to a new place, size 70–150 %, opacity 20–100 %,
 * the three ready layouts and "Standart" (back to the layout's default). Saved per layout.
 */
import { useRef, useState, type CSSProperties } from 'react';
import { useGame, type CtlPos, type TouchPreset } from '../game/store';
import { useT } from '../i18n/useT';
import { CTL_IDS, PRESETS, type CtlId } from '../input/touchLayout';
import { CtlFace, ctlStyle, posOf, visibleCtls, applyPreset } from './TouchControls';

const PRESET_KEYS: Record<TouchPreset, 'touch.preset.mono' | 'touch.preset.monoTilt' | 'touch.preset.classic' | 'touch.preset.tilt' | 'touch.preset.oneHand'> = {
  mono: 'touch.preset.mono', monoTilt: 'touch.preset.monoTilt', classic: 'touch.preset.classic', tilt: 'touch.preset.tilt', oneHand: 'touch.preset.oneHand',
};

export function TouchLayoutEditor() {
  const t = useT();
  const s = useGame((st) => st.settings);
  const update = useGame((st) => st.updateSettings);
  const close = () => useGame.getState().setLayoutEditor(false);
  const touch = s.touch;
  const [sel, setSel] = useState<CtlId | null>(null);
  const [drag, setDrag] = useState<{ id: CtlId; pos: CtlPos } | null>(null);
  const safe = useRef<HTMLDivElement>(null);
  const grab = useRef<{ dx: number; dy: number } | null>(null);
  const shown = new Set(visibleCtls(touch, s.assists.autoGear, !!s.assists.autoThrottle));
  const ids = CTL_IDS.filter((id) => shown.has(id));

  const save = (id: CtlId, pos: CtlPos) => {
    const cur = useGame.getState().settings.touch;
    update({ touch: { ...cur, layouts: { ...cur.layouts, [cur.preset]: { ...(cur.layouts[cur.preset] ?? {}), [id]: pos } } } });
  };
  const at = (id: CtlId) => (drag?.id === id ? drag.pos : posOf(touch, id));
  const selPos = sel ? at(sel) : null;

  return (
    <div className="layout-editor" onContextMenu={(e) => e.preventDefault()}>
      <div className={`touch-layer editing tl-${touch.preset.startsWith('mono') ? 'mono' : 'std'}`} style={{ '--tc-op': touch.opacity } as CSSProperties}>
        <div className="touch-safe" ref={safe}>
          {ids.map((id) => (
            <div key={id} data-ctl={id} className={`tc tc-${id} ${id === sel ? 'sel' : ''} ${id === 'throttle' || id === 'brake' ? 'tc-pedal' : id.startsWith('steer') ? 'tc-steer' : id === 'up' || id === 'down' ? 'tc-paddle' : 'tc-sys'}`}
              style={ctlStyle(at(id), id, touch.preset)}
              onPointerDown={(e) => {
                e.preventDefault();
                (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
                const r = safe.current!.getBoundingClientRect(), p = at(id);
                grab.current = { dx: e.clientX - (r.left + p.x * r.width), dy: e.clientY - (r.top + p.y * r.height) };
                setSel(id);
                setDrag({ id, pos: p });
              }}
              onPointerMove={(e) => {
                if (!drag || drag.id !== id || !grab.current) return;
                const r = safe.current!.getBoundingClientRect();
                const x = Math.min(0.98, Math.max(0.02, (e.clientX - grab.current.dx - r.left) / r.width));
                const y = Math.min(0.98, Math.max(0.02, (e.clientY - grab.current.dy - r.top) / r.height));
                setDrag({ id, pos: { ...drag.pos, x, y } });
              }}
              onPointerUp={() => { if (drag) save(drag.id, drag.pos); setDrag(null); grab.current = null; }}
              onPointerCancel={() => { setDrag(null); grab.current = null; }}
            >
              <CtlFace id={id} />
            </div>
          ))}
        </div>
      </div>
      <div className="le-bar">
        <div className="seg">
          {(Object.keys(PRESETS) as TouchPreset[]).map((p) => (
            <button key={p} aria-pressed={touch.preset === p} onClick={() => { applyPreset(p); setSel(null); }}>{t(PRESET_KEYS[p])}</button>
          ))}
        </div>
        <label className="le-slider">{t('touch.size')} <b className="num">{selPos ? Math.round(selPos.s * 100) : '—'}%</b>
          <input type="range" min={0.7} max={1.5} step={0.05} disabled={!sel} value={selPos?.s ?? 1}
            onChange={(e) => sel && save(sel, { ...at(sel), s: Number(e.target.value) })} aria-label={t('touch.size')} />
        </label>
        <label className="le-slider">{t('touch.opacity')} <b className="num">{Math.round(touch.opacity * 100)}%</b>
          <input type="range" min={0.2} max={1} step={0.05} value={touch.opacity}
            onChange={(e) => update({ touch: { ...touch, opacity: Number(e.target.value) } })} aria-label={t('touch.opacity')} />
        </label>
        <button className="btn-sm" onClick={() => { update({ touch: { ...touch, layouts: { ...touch.layouts, [touch.preset]: {} } } }); setSel(null); }}>{t('touch.reset')}</button>
        <button className="btn-sm primary" onClick={close}>{t('touch.done')}</button>
      </div>
      <p className="le-hint">{sel ? t('touch.hintSel') : t('touch.hint')}</p>
    </div>
  );
}
