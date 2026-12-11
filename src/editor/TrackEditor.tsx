/**
 * In-game track editor: top-down canvas where points are placed and dragged,
 * per-point width / elevation / banking / kerbs / run-off / braking flag,
 * loop closing, auto-smoothing, start line, pit side, Wing Boost zones,
 * live validation, test drive, save, JSON export/import and share codes.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useGame } from '../game/store';
import { useT } from '../i18n/useT';
import type { ControlPoint, RunoffKind, TrackData, TrackTheme } from '../tracks/types';
import { buildTrack, validateTrack, type BuiltTrack, type TrackIssue } from '../tracks/buildTrack';
import { TRACKS } from '../data/tracks';
import { load, save } from '../save/storage';
import { loadCustomTracks, saveCustomTrack, deleteCustomTrack, setScratchTrack, trackToJson, trackFromJson, trackToShareCode, trackFromShareCode } from '../tracks/registry';
import { invalidateBuiltTrack } from '../game/session';
import { GEN_ENVS } from '../tracks/generator';
import { formatTime } from '../game/lapTimer';
import { getAudioContext } from '../audio/engineAudio';
import type { StringKey } from '../i18n/strings';

interface Draft {
  id: string;
  name: string;
  theme: TrackTheme;
  width: number;
  closed: boolean;
  pitSide: 'auto' | 'left' | 'right';
  wing: [number, number][];      // control-point indices
  points: ControlPoint[];
}

const THEMES: TrackTheme[] = ['circuit', 'harbour', 'mountain', 'night', 'desert', 'forest', 'city'];
// (the environment of a custom track comes from a built-in track of that look; desert: the generator's desert sky)
const THEME_SOURCE: Record<string, string> = { circuit: 'shamolgoh', harbour: 'lazurit', city: 'lazurit', mountain: 'chimgan', night: 'neonbay', forest: 'greenwood', chorsu: 'chorsu' };
const RUNOFFS: RunoffKind[] = ['grass', 'gravel', 'sand', 'asphalt', 'wall'];

function sampleDraft(): Draft {
  // a friendly starting shape (closed oval with a hairpin)
  const pts: ControlPoint[] = [
    { x: 0, z: 0 }, { x: 300, z: 0 }, { x: 600, z: 0 }, { x: 760, z: -60 }, { x: 800, z: -220 }, { x: 700, z: -360 },
    { x: 500, z: -380 }, { x: 380, z: -300, runoff: 'gravel' }, { x: 220, z: -420 }, { x: 0, z: -430 }, { x: -200, z: -330 }, { x: -230, z: -150 }, { x: -150, z: -20 },
  ];
  return { id: `custom:${Date.now().toString(36)}`, name: 'Mening trassam', theme: 'circuit', width: 13, closed: true, pitSide: 'auto', wing: [[0, 2]], points: pts };
}

export function draftToTrack(d: Draft): TrackData {
  const src = TRACKS.find((t) => t.id === THEME_SOURCE[d.theme]) ?? TRACKS[0];
  const street = d.theme === 'harbour' || d.theme === 'city' || d.theme === 'night';
  return {
    id: d.id, name: d.name, nameEn: d.name, country: 'Custom', theme: d.theme,
    description: { uz: 'O‘zingiz yaratgan trassa.', en: 'A circuit you built yourself.' },
    points: d.points, width: d.width, kerbWidth: 1.1, kerbStyle: 'red-white',
    wallStyle: street ? 'concrete' : 'tecpro',
    defaultRunoff: street ? { type: 'paved', width: 2 } : { type: 'grass', width: 12 },
    pit: { side: d.pitSide },
    wingBoostAt: d.wing.length ? d.wing.map(([a, b]) => [a, b] as [number, number]) : undefined,
    wingBoostCount: 1,
    env: d.theme === 'desert' ? GEN_ENVS.desert.env : src.timesOfDay?.[0]?.env ?? src.env,
    gameplay: { expertLapTarget: 0, recommendedSetup: 'balanced', tyreWear: 'medium', brakeWear: 'medium', safetyCarProbability: 0.3, rainChance: src.gameplay?.rainChance ?? 0.2 },
  };
}

function trackToDraft(t: TrackData): Draft {
  return {
    id: t.id.startsWith('custom:') ? t.id : `custom:${Date.now().toString(36)}`, name: t.name, theme: t.theme, width: t.width, closed: true,
    pitSide: (t.pit?.side as Draft['pitSide']) ?? 'auto', wing: (t.wingBoostAt ?? []) as [number, number][],
    points: t.points.map((p) => (Array.isArray(p) ? { x: p[0], z: p[1], y: p[2] ?? 0 } : { ...p })),
  };
}

export function TrackEditor() {
  const t = useT();
  const lang = useGame((s) => s.settings.lang);
  const setScreen = useGame((s) => s.setScreen);
  const [draft, setDraftRaw] = useState<Draft>(() => load<Draft | null>('editor-draft', null) ?? sampleDraft());
  const [sel, setSel] = useState<number>(-1);
  const [wingPick, setWingPick] = useState<number[] | null>(null);
  const [built, setBuilt] = useState<BuiltTrack | null>(null);
  const [issues, setIssues] = useState<TrackIssue[]>([]);
  const [msg, setMsg] = useState('');
  const [codeIn, setCodeIn] = useState('');
  const [customs, setCustoms] = useState(loadCustomTracks());
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef({ cx: 300, cz: -200, scale: 0.6 }); // px per metre
  const drag = useRef<{ mode: 'none' | 'point' | 'pan'; idx: number; sx: number; sy: number; moved: boolean; vx: number; vz: number }>({ mode: 'none', idx: -1, sx: 0, sy: 0, moved: false, vx: 0, vz: 0 });
  const [, force] = useState(0);
  const redraw = () => force((v) => v + 1);

  const setDraft = useCallback((d: Draft) => { setDraftRaw(d); save('editor-draft', d); }, []);

  // rebuild + validate shortly after edits (closed loops only)
  useEffect(() => {
    if (!draft.closed || draft.points.length < 4) { setBuilt(null); setIssues([]); return; }
    const h = setTimeout(() => {
      try {
        const b = buildTrack(draftToTrack(draft));
        setBuilt(b);
        setIssues(validateTrack(b));
      } catch { setBuilt(null); }
    }, 250);
    return () => clearTimeout(h);
  }, [draft]);

  // preview spline
  const spline = useMemo(() => {
    if (draft.points.length < 2) return [] as THREE.Vector3[];
    const c = new THREE.CatmullRomCurve3(draft.points.map((p) => new THREE.Vector3(p.x, p.y ?? 0, p.z)), draft.closed && draft.points.length >= 3, 'centripetal');
    return c.getPoints(Math.max(60, draft.points.length * 24));
  }, [draft]);

  // ---------- drawing ----------
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#12151c'; g.fillRect(0, 0, w, h);
    const V = view.current;
    const toS = (x: number, z: number) => [w / 2 + (x - V.cx) * V.scale, h / 2 + (z - V.cz) * V.scale] as const;
    // grid every 100 m
    g.strokeStyle = 'rgba(255,255,255,0.05)'; g.lineWidth = 1;
    const step = V.scale < 0.15 ? 500 : 100;
    const x0 = V.cx - w / 2 / V.scale, x1 = V.cx + w / 2 / V.scale, z0 = V.cz - h / 2 / V.scale, z1 = V.cz + h / 2 / V.scale;
    for (let x = Math.floor(x0 / step) * step; x < x1; x += step) { const [sx] = toS(x, 0); g.beginPath(); g.moveTo(sx, 0); g.lineTo(sx, h); g.stroke(); }
    for (let z = Math.floor(z0 / step) * step; z < z1; z += step) { const [, sy] = toS(0, z); g.beginPath(); g.moveTo(0, sy); g.lineTo(w, sy); g.stroke(); }
    // track band
    if (built) {
      const band = (side: number, arr: Float32Array, color: string) => {
        g.strokeStyle = color; g.lineWidth = 1.2; g.beginPath();
        for (let i = 0; i <= built.n; i += 2) { const k = i % built.n; const [sx, sy] = toS(built.px[k] + built.nx[k] * arr[k] * side, built.pz[k] + built.nz[k] * arr[k] * side); if (i === 0) g.moveTo(sx, sy); else g.lineTo(sx, sy); }
        g.stroke();
      };
      g.strokeStyle = '#3a3f4a'; g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = Math.max(3, draft.width * V.scale);
      g.beginPath();
      for (let i = 0; i <= built.n; i += 2) { const k = i % built.n; const [sx, sy] = toS(built.px[k], built.pz[k]); if (i === 0) g.moveTo(sx, sy); else g.lineTo(sx, sy); }
      g.stroke();
      band(1, built.wallL, 'rgba(255,159,67,0.6)'); band(-1, built.wallR, 'rgba(255,159,67,0.6)');
      // racing line coloured by braking need
      const zc = ['#22e06b', '#ffd23f', '#ff3b2f'];
      g.lineWidth = 2;
      for (let i = 0; i < built.n; i += 2) {
        const k2 = (i + 2) % built.n;
        const [ax, ay] = toS(built.racing.x[i], built.racing.z[i]), [bx, by] = toS(built.racing.x[k2], built.racing.z[k2]);
        g.strokeStyle = zc[built.racing.zone[i]]; g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
      }
      // pit lane
      if (built.pit) {
        const p = built.pit;
        g.strokeStyle = '#2fd4ff'; g.lineWidth = 2; g.beginPath(); let first = true;
        for (let i = 0; i < built.n; i++) if (p.mode[i]) { const [sx, sy] = toS(built.px[i] + built.nx[i] * p.center[i] * p.side, built.pz[i] + built.nz[i] * p.center[i] * p.side); if (first) { g.moveTo(sx, sy); first = false; } else g.lineTo(sx, sy); }
        g.stroke();
      }
      // wing zones
      g.strokeStyle = 'rgba(34,224,107,0.9)'; g.lineWidth = 6;
      for (const [a, b] of built.wingZones) {
        g.beginPath();
        const ia = Math.floor(a / built.spacing), ib = Math.floor(b / built.spacing);
        for (let k = ia, c = 0; k !== ib && c < built.n; k = (k + 1) % built.n, c++) { const [sx, sy] = toS(built.px[k], built.pz[k]); if (c === 0) g.moveTo(sx, sy); else g.lineTo(sx, sy); }
        g.globalAlpha = 0.35; g.stroke(); g.globalAlpha = 1;
      }
      // issues
      for (const is of issues) if (is.s !== undefined) { const i = Math.floor(is.s / built.spacing) % built.n; const [sx, sy] = toS(built.px[i], built.pz[i]); g.strokeStyle = '#ff3b2f'; g.lineWidth = 3; g.beginPath(); g.arc(sx, sy, 18, 0, Math.PI * 2); g.stroke(); }
      // start line
      const [s0x, s0y] = toS(built.px[0] + built.nx[0] * built.hw[0], built.pz[0] + built.nz[0] * built.hw[0]);
      const [s1x, s1y] = toS(built.px[0] - built.nx[0] * built.hw[0], built.pz[0] - built.nz[0] * built.hw[0]);
      g.strokeStyle = '#ffffff'; g.lineWidth = 4; g.beginPath(); g.moveTo(s0x, s0y); g.lineTo(s1x, s1y); g.stroke();
    } else if (spline.length) {
      g.strokeStyle = '#6b7280'; g.lineWidth = 2; g.setLineDash([6, 6]); g.beginPath();
      spline.forEach((p, k) => { const [sx, sy] = toS(p.x, p.z); if (k === 0) g.moveTo(sx, sy); else g.lineTo(sx, sy); });
      g.stroke(); g.setLineDash([]);
    }
    // control points
    draft.points.forEach((p, k) => {
      const [sx, sy] = toS(p.x, p.z);
      g.fillStyle = k === sel ? '#ffd23f' : k === 0 ? '#22e06b' : p.brake ? '#ff3b2f' : '#e9edf2';
      g.beginPath(); g.arc(sx, sy, k === sel ? 8 : 6, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#9aa1ad'; g.font = '11px system-ui'; g.fillText(String(k), sx + 8, sy - 8);
      if ((p.y ?? 0) !== 0) { g.fillStyle = '#2fd4ff'; g.fillText(`${Math.round(p.y ?? 0)}m`, sx + 8, sy + 14); }
    });
  });

  // ---------- pointer interaction ----------
  const toWorld = (ex: number, ey: number) => {
    const cv = canvas.current!;
    const r = cv.getBoundingClientRect();
    const V = view.current;
    return { x: V.cx + (ex - r.left - r.width / 2) / V.scale, z: V.cz + (ey - r.top - r.height / 2) / V.scale };
  };
  const hit = (ex: number, ey: number) => {
    const V = view.current;
    const w = toWorld(ex, ey);
    let best = -1, bd = 14 / V.scale;
    draft.points.forEach((p, k) => { const d = Math.hypot(p.x - w.x, p.z - w.z); if (d < bd) { bd = d; best = k; } });
    return best;
  };
  const onDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const k = hit(e.clientX, e.clientY);
    drag.current = { mode: k >= 0 ? 'point' : 'pan', idx: k, sx: e.clientX, sy: e.clientY, moved: false, vx: view.current.cx, vz: view.current.cz };
    if (k >= 0) {
      if (wingPick) {
        const next = [...wingPick, k];
        if (next.length === 2) { setDraft({ ...draft, wing: [...draft.wing, [next[0], next[1]]] }); setWingPick(null); setMsg(''); }
        else setWingPick(next);
      }
      setSel(k);
    }
  };
  const onMove = (e: React.PointerEvent) => {
    const D = drag.current;
    if (D.mode === 'none') return;
    if (Math.hypot(e.clientX - D.sx, e.clientY - D.sy) > 4) D.moved = true;
    if (!D.moved) return;
    if (D.mode === 'point') {
      const w = toWorld(e.clientX, e.clientY);
      const pts = draft.points.slice();
      pts[D.idx] = { ...pts[D.idx], x: Math.round(w.x), z: Math.round(w.z) };
      setDraftRaw({ ...draft, points: pts });
    } else {
      view.current.cx = D.vx - (e.clientX - D.sx) / view.current.scale;
      view.current.cz = D.vz - (e.clientY - D.sy) / view.current.scale;
      redraw();
    }
  };
  const onUp = (e: React.PointerEvent) => {
    const D = drag.current;
    if (D.mode === 'point' && D.moved) save('editor-draft', draft);
    if (D.mode === 'pan' && !D.moved) {
      // add a point: insert into the nearest segment of a closed loop, otherwise append
      const w = toWorld(e.clientX, e.clientY);
      const p: ControlPoint = { x: Math.round(w.x), z: Math.round(w.z) };
      const pts = draft.points.slice();
      let at = pts.length;
      if (draft.closed && pts.length >= 3) {
        let bd = Infinity;
        for (let k = 0; k < pts.length; k++) {
          const a = pts[k], b = pts[(k + 1) % pts.length];
          const d = segDist(p, a, b);
          if (d < bd) { bd = d; at = k + 1; }
        }
      }
      pts.splice(at, 0, p);
      setDraft({ ...draft, points: pts });
      setSel(at);
    }
    drag.current.mode = 'none';
  };
  const onWheel = (e: React.WheelEvent) => {
    const V = view.current;
    const before = toWorld(e.clientX, e.clientY);
    V.scale = Math.max(0.05, Math.min(6, V.scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    const after = toWorld(e.clientX, e.clientY);
    V.cx += before.x - after.x; V.cz += before.z - after.z;
    redraw();
  };
  const fit = () => {
    const cv = canvas.current; if (!cv || !draft.points.length) return;
    const xs = draft.points.map((p) => p.x), zs = draft.points.map((p) => p.z);
    const V = view.current;
    V.cx = (Math.min(...xs) + Math.max(...xs)) / 2; V.cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    V.scale = Math.min(cv.clientWidth / (Math.max(...xs) - Math.min(...xs) + 300), cv.clientHeight / (Math.max(...zs) - Math.min(...zs) + 300));
    redraw();
  };
  useEffect(() => { fit(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  // ---------- actions ----------
  const point = sel >= 0 ? draft.points[sel] : null;
  const setPoint = (patch: Partial<ControlPoint>) => {
    if (sel < 0) return;
    const pts = draft.points.slice();
    const merged = { ...pts[sel], ...patch } as ControlPoint;
    for (const k of Object.keys(patch) as (keyof ControlPoint)[]) if (patch[k] === undefined) delete merged[k];
    pts[sel] = merged;
    setDraft({ ...draft, points: pts });
  };
  const smooth = () => {
    let pts = draft.points.map((p) => ({ ...p }));
    for (let it = 0; it < 3; it++) {
      pts = pts.map((p, k) => {
        if (k === 0) return p;
        const a = pts[(k - 1 + pts.length) % pts.length], b = pts[(k + 1) % pts.length];
        return { ...p, x: Math.round(p.x * 0.6 + (a.x + b.x) * 0.2), z: Math.round(p.z * 0.6 + (a.z + b.z) * 0.2), y: Math.round(((p.y ?? 0) * 0.6 + ((a.y ?? 0) + (b.y ?? 0)) * 0.2) * 10) / 10 };
      });
    }
    setDraft({ ...draft, points: pts });
  };
  const startHere = () => {
    if (sel <= 0) return;
    const n = draft.points.length;
    const pts = [...draft.points.slice(sel), ...draft.points.slice(0, sel)];
    const wing = draft.wing.map(([a, b]) => [(a - sel + n) % n, (b - sel + n) % n] as [number, number]);
    setDraft({ ...draft, points: pts, wing });
    setSel(0);
  };
  const del = () => {
    if (sel < 0) return;
    const pts = draft.points.filter((_, k) => k !== sel);
    setDraft({ ...draft, points: pts, wing: draft.wing.filter(([a, b]) => a !== sel && b !== sel).map(([a, b]) => [a > sel ? a - 1 : a, b > sel ? b - 1 : b] as [number, number]) });
    setSel(-1);
  };
  const ready = draft.closed && draft.points.length >= 4 && built && issues.length === 0;
  const testDrive = () => {
    if (!draft.closed || draft.points.length < 4) { setMsg(t('ed.minPoints')); return; }
    const data = draftToTrack(draft);
    setScratchTrack(data);
    invalidateBuiltTrack(data.id);
    getAudioContext();
    const st = useGame.getState();
    st.setTrack(data.id);
    st.setReturnTo('editor');
    st.startSession('practice', data.id);
  };
  const saveTrack = () => {
    const data = draftToTrack(draft);
    if (built) data.gameplay!.expertLapTarget = Math.round(built.racing.idealLapTime * 0.985 * 10) / 10;
    saveCustomTrack(data);
    setScratchTrack(data);
    invalidateBuiltTrack(data.id);
    setCustoms(loadCustomTracks());
    setMsg(t('ed.saved'));
  };
  const exportJson = () => {
    const blob = new Blob([trackToJson(draftToTrack(draft))], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${draft.name.replace(/[^\w-]+/g, '_') || 'track'}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const importJson = (file: File) => {
    file.text().then((txt) => { try { setDraft(trackToDraft(trackFromJson(txt))); setSel(-1); setTimeout(fit, 50); setMsg(''); } catch (e) { setMsg(String((e as Error).message)); } });
  };
  const share = async () => {
    const code = await trackToShareCode(draftToTrack(draft));
    setCodeIn(code);
    try { await navigator.clipboard.writeText(code); setMsg(t('gen.copied')); } catch { setMsg(''); }
  };
  const fromCode = async () => {
    try { const d = await trackFromShareCode(codeIn, draftToTrack(sampleDraft())); setDraft(trackToDraft(d)); setSel(-1); setTimeout(fit, 50); setMsg(''); } catch (e) { setMsg(String((e as Error).message)); }
  };

  const T = (k: string) => t(k as StringKey);
  return (
    <div className="editor">
      <div className="ed-canvas-wrap">
        <canvas ref={canvas} className="ed-canvas" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onWheel={onWheel} />
        <div className="ed-hint">{wingPick ? t('ed.wingHint') : t('ed.hint')}</div>
        <div className="ed-zoom">
          <button className="small-btn" onClick={() => { view.current.scale *= 1.25; redraw(); }}>+</button>
          <button className="small-btn" onClick={() => { view.current.scale /= 1.25; redraw(); }}>−</button>
          <button className="small-btn" onClick={fit}>⤢</button>
        </div>
      </div>
      <aside className="ed-side">
        <header className="ed-head"><h2>{t('ed.title')}</h2><button className="close-x" onClick={() => setScreen('menu')}>{t('ed.exit')}</button></header>
        <label className="field"><span>{t('ed.name')}</span><input id="ed-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value.slice(0, 40) })} /></label>
        <div className="ed-row">
          <label className="field"><span>{t('ed.theme')}</span>
            <select id="ed-theme" value={draft.theme} onChange={(e) => setDraft({ ...draft, theme: e.target.value as TrackTheme })}>{THEMES.map((th) => <option key={th} value={th}>{th}</option>)}</select>
          </label>
          <label className="field"><span>{t('ed.width')}</span><input id="ed-width" type="number" min={12} max={16} step={0.5} value={draft.width} onChange={(e) => setDraft({ ...draft, width: Math.max(10, Math.min(18, Number(e.target.value) || 13)) })} /></label>
        </div>
        <div className="ed-buttons">
          <button className="small-btn" aria-pressed={draft.closed} onClick={() => setDraft({ ...draft, closed: !draft.closed })}>{t('ed.close')}</button>
          <button className="small-btn" onClick={smooth}>{t('ed.smooth')}</button>
          <button className="small-btn" disabled={sel <= 0} onClick={startHere}>{t('ed.start')}</button>
          <button className="small-btn" onClick={() => { setWingPick([]); setMsg(t('ed.wingHint')); }}>{t('ed.wing')}</button>
          {draft.wing.length > 0 && <button className="small-btn" onClick={() => setDraft({ ...draft, wing: [] })}>Wing ✕</button>}
          <button className="small-btn" onClick={() => { setDraft({ ...draft, points: [], wing: [] }); setSel(-1); }}>{t('ed.clear')}</button>
        </div>
        <div className="field"><span>{t('ed.pit')}</span>
          <div className="seg">{(['auto', 'left', 'right'] as const).map((s) => <button key={s} aria-pressed={draft.pitSide === s} onClick={() => setDraft({ ...draft, pitSide: s })}>{s}</button>)}</div>
        </div>
        {point && (
          <div className="ed-props">
            <h3>#{sel}</h3>
            <div className="ed-row">
              <label className="field"><span>{t('ed.width')}</span><input id="pt-w" type="number" step={0.5} min={10} max={18} value={point.w ?? ''} placeholder={String(draft.width)} onChange={(e) => setPoint({ w: e.target.value === '' ? undefined : Math.max(10, Math.min(18, Number(e.target.value))) })} /></label>
              <label className="field"><span>{t('ed.elev')}</span><input id="pt-y" type="number" step={1} value={point.y ?? 0} onChange={(e) => setPoint({ y: Number(e.target.value) || 0 })} /></label>
              <label className="field"><span>{t('ed.bank')}</span><input id="pt-b" type="number" step={1} min={-12} max={12} value={point.bank ?? 0} onChange={(e) => setPoint({ bank: Number(e.target.value) || undefined })} /></label>
            </div>
            <div className="field"><span>{t('ed.runoff')}</span>
              <div className="seg wrap">
                <button aria-pressed={!point.runoff} onClick={() => setPoint({ runoff: undefined })}>—</button>
                {RUNOFFS.map((r) => <button key={r} aria-pressed={point.runoff === r} onClick={() => setPoint({ runoff: r })}>{T('run.' + r)}</button>)}
              </div>
            </div>
            <div className="ed-row">
              <div className="field"><span>{t('ed.kerbs')}</span>
                <div className="seg">{[['auto', undefined], ['on', true], ['off', false]].map(([lbl, v]) => <button key={String(lbl)} aria-pressed={point.kerb === v} onClick={() => setPoint({ kerb: v as boolean | undefined })}>{String(lbl)}</button>)}</div>
              </div>
              <div className="field"><span>{t('ed.brake')}</span>
                <div className="seg"><button aria-pressed={!!point.brake} onClick={() => setPoint({ brake: point.brake ? undefined : true })}>{point.brake ? t('on') : t('off')}</button></div>
              </div>
            </div>
            <button className="danger" onClick={del}>{t('ed.delete')}</button>
          </div>
        )}
        <div className="ed-status">
          <div>{draft.points.length} {t('ed.points')}{built && <> · {t('ed.length')} {(built.length / 1000).toFixed(2)} km · {built.corners.length} {t('info.corners').toLowerCase()} · {formatTime(built.racing.idealLapTime)}</>}</div>
          {!draft.closed || draft.points.length < 4 ? <div className="warn">{t('ed.minPoints')}</div>
            : issues.length ? issues.map((is, k) => <div key={k} className="warn">⚠ {is.message[lang]}</div>)
              : built && <div className="ok">✓ {t('ed.ok')}</div>}
          {msg && <div className="note">{msg}</div>}
        </div>
        <div className="stack">
          <button className="btn primary" onClick={testDrive}><span>{t('ed.test')}{!ready && draft.closed && draft.points.length >= 4 ? ' ⚠' : ''}</span></button>
          <div className="ed-buttons">
            <button className="small-btn" onClick={saveTrack}>{t('ed.save')}</button>
            <button className="small-btn" onClick={exportJson}>{t('ed.export')}</button>
            <label className="small-btn file-btn">{t('ed.import')}<input type="file" accept=".json,application/json" onChange={(e) => e.target.files?.[0] && importJson(e.target.files[0])} /></label>
            <button className="small-btn" onClick={share}>{t('ed.share')}</button>
          </div>
          <div className="inline"><input id="ed-code" className="code-in" value={codeIn} placeholder="VGT1.…" onChange={(e) => setCodeIn(e.target.value)} /><button className="small-btn" onClick={fromCode}>{t('ed.loadCode')}</button></div>
        </div>
        <div className="ed-customs">
          <h3>{t('ed.custom')}</h3>
          <button className="small-btn" onClick={() => { setDraft(sampleDraft()); setSel(-1); setTimeout(fit, 50); }}>{t('ed.new')}</button>
          {customs.map((c) => (
            <div key={c.id} className="ed-custom">
              <button className="link" onClick={() => { setDraft(trackToDraft(c)); setSel(-1); setTimeout(fit, 50); }}>{c.name}</button>
              <button className="small-btn" onClick={() => { deleteCustomTrack(c.id); setCustoms(loadCustomTracks()); }}>✕</button>
            </div>
          ))}
        </div>
      </aside>
    </div>
  );
}

function segDist(p: { x: number; z: number }, a: { x: number; z: number }, b: { x: number; z: number }) {
  const ex = b.x - a.x, ez = b.z - a.z; const l2 = ex * ex + ez * ez || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / l2));
  return Math.hypot(p.x - a.x - ex * t, p.z - a.z - ez * t);
}
