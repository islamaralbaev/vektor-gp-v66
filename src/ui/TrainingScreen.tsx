/**
 * "AI mashg'ulot": 100 ghost bots learn a track (genetic algorithm, see ai/training/). Shows the track from above
 * with every bot (semi-transparent ghost cars or coloured dots, ~10 Hz), the generation, best lap and sectors, a
 * best / average chart per generation, and the saved result (export / import .json).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useGame } from '../game/store';
import { trainer, workerCount, type TrainState } from '../ai/training/trainer';
import { loadTrained, saveTrained, clearTrained, parseTrained, trainedProblem, ownTrained, bundledTrained, type TrainedResult } from '../ai/trainedGenome';
import { raceCalib } from '../ai/racePace';
import { getBuiltTrack } from '../game/session';
import { getTrackData, listTracks } from '../tracks/registry';
import { formatTime } from '../game/lapTimer';
import { hashTrack } from '../game/ghost';
import { genomeLayout } from '../ai/genome';
import { getPhysicsLevel } from '../physics/physicsLevel';
import type { BuiltTrack } from '../tracks/buildTrack';

const SPEEDS = [1, 4, 10, 0] as const;
const PHYS_UZ: Record<string, string> = { arcade: 'Arkada', mid: 'O‘rta realistik', sim: 'Simulyator', v2: 'v2 (yangi)' };
const ft = (x: number) => (Number.isFinite(x) && x > 0 ? formatTime(x) : '—');
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function useTrainer() {
  const [s, set] = useState<TrainState>(trainer.state);
  useEffect(() => trainer.subscribe(set), []);
  return s;
}

/** top-down track + bots */
function TrackView({ track, state, dots }: { track: BuiltTrack; state: TrainState; dots: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const bg = useRef<HTMLCanvasElement | null>(null);
  const geo = useMemo(() => {
    const { minX, maxX, minZ, maxZ } = track.bounds;
    return { minX, minZ, w: maxX - minX, h: maxZ - minZ };
  }, [track]);
  // draw (track background cached per size)
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; bg.current = null; }
    const pad = 14 * dpr;
    const sc = Math.min((W - 2 * pad) / geo.w, (H - 2 * pad) / geo.h);
    const ox = (W - geo.w * sc) / 2, oy = (H - geo.h * sc) / 2;
    const X = (x: number) => ox + (x - geo.minX) * sc, Y = (z: number) => oy + (z - geo.minZ) * sc;
    if (!bg.current) {
      const b = document.createElement('canvas'); b.width = W; b.height = H;
      const g = b.getContext('2d')!;
      const t = track;
      const sectorCol = ['#2fd4ff', '#ffd84a', '#ff5ad1'];
      g.lineCap = 'round'; g.lineJoin = 'round';
      // asphalt
      g.strokeStyle = '#3a3f4b'; g.lineWidth = Math.max(3, 12 * sc);
      g.beginPath();
      for (let i = 0; i <= t.n; i += 2) { const q = i % t.n; if (i === 0) g.moveTo(X(t.px[q]), Y(t.pz[q])); else g.lineTo(X(t.px[q]), Y(t.pz[q])); }
      g.closePath(); g.stroke();
      // sectors (thin centre line)
      g.lineWidth = Math.max(1, 1.2 * dpr);
      for (let s = 0; s < 3; s++) {
        const a = s === 0 ? 0 : t.sectorS[s - 1], e = s === 2 ? t.length : t.sectorS[s];
        g.strokeStyle = sectorCol[s]; g.globalAlpha = 0.55; g.beginPath();
        for (let d = a; d <= e; d += t.spacing * 2) { const q = Math.floor(d / t.spacing) % t.n; if (d === a) g.moveTo(X(t.px[q]), Y(t.pz[q])); else g.lineTo(X(t.px[q]), Y(t.pz[q])); }
        g.stroke();
      }
      g.globalAlpha = 1;
      // start line
      const q0 = 0, nx = t.nx[q0] * t.hw[q0], nz = t.nz[q0] * t.hw[q0];
      g.strokeStyle = '#fff'; g.lineWidth = 2 * dpr; g.beginPath();
      g.moveTo(X(t.px[q0] - nx), Y(t.pz[q0] - nz)); g.lineTo(X(t.px[q0] + nx), Y(t.pz[q0] + nz)); g.stroke();
      bg.current = b;
    }
    const g = cv.getContext('2d')!;
    g.clearRect(0, 0, W, H);
    g.drawImage(bg.current, 0, 0);
    const p = state.pos, n = p.length / 4;
    const len = Math.max(10 * dpr, 5.4 * sc), wid = Math.max(4.5 * dpr, 2 * sc);
    for (let k = n - 1; k >= 0; k--) {
      const st = p[k * 4 + 3];
      if (st === 1) continue;           // finished: off the screen
      const x = X(p[k * 4]), y = Y(p[k * 4 + 1]), yaw = p[k * 4 + 2];
      // bot 0 = the best genome so far (gold); others: hue by index; red = off track / spinning / DNF
      const col = k === 0 ? '#ffd84a' : st >= 2 ? '#ff4d4d' : `hsl(${(k * 137.5) % 360} 85% 62%)`;
      g.fillStyle = col;
      if (dots) {
        g.globalAlpha = k === 0 ? 1 : 0.8;
        g.beginPath(); g.arc(x, y, (k === 0 ? 3.2 : 2.2) * dpr, 0, Math.PI * 2); g.fill();
      } else {
        g.globalAlpha = k === 0 ? 0.95 : 0.4;
        g.save(); g.translate(x, y);
        // world yaw: heading (sin yaw, cos yaw) in (x, z) → canvas angle
        g.rotate(Math.atan2(Math.cos(yaw), Math.sin(yaw)));
        g.fillRect(-len / 2, -wid / 2, len, wid);
        g.restore();
      }
    }
    g.globalAlpha = 1;
  }, [state, dots, geo, track]);
  return <canvas ref={ref} className="tr-canvas" />;
}

function Chart({ h, target, oldExpert }: { h: TrainedResult['history']; target: number; oldExpert: number }) {
  const W = 520, H = 200, pl = 52, pr = 10, pt = 10, pb = 26;
  const pts = h.filter((r) => Number.isFinite(r.best) && r.best > 0);
  if (pts.length < 1) return <svg className="tr-chart" viewBox={`0 0 ${W} ${H}`}><text x={W / 2} y={H / 2} fill="#9aa1ad" textAnchor="middle" fontSize="13">Grafik 1-avloddan keyin chiqadi</text></svg>;
  const vals = pts.flatMap((r) => [r.best, Number.isFinite(r.avg) && r.avg > 0 ? r.avg : r.best]);
  if (oldExpert > 0) vals.push(oldExpert);
  // the average can be far off early on (penalties): clip the scale at best + 3 s
  let lo = Math.min(...vals), hi = Math.max(...vals);
  hi = Math.min(hi, lo + 3); lo -= 0.05; hi += 0.05;
  const gx = (g: number) => pl + ((W - pl - pr) * (g - pts[0].gen)) / Math.max(1, pts[pts.length - 1].gen - pts[0].gen);
  const gy = (v: number) => pt + ((H - pt - pb) * (hi - Math.min(hi, Math.max(lo, v)))) / (hi - lo);
  const line = (f: (r: TrainedResult['history'][number]) => number) => pts.map((r, i) => `${i ? 'L' : 'M'}${gx(r.gen).toFixed(1)} ${gy(f(r)).toFixed(1)}`).join('');
  const ticks = 4;
  return (
    <svg className="tr-chart" viewBox={`0 0 ${W} ${H}`}>
      {Array.from({ length: ticks + 1 }, (_, i) => {
        const v = lo + ((hi - lo) * i) / ticks;
        return <g key={i}><line x1={pl} x2={W - pr} y1={gy(v)} y2={gy(v)} stroke="rgba(255,255,255,0.08)" /><text x={pl - 6} y={gy(v) + 4} fill="#9aa1ad" fontSize="11" textAnchor="end">{v.toFixed(2)}</text></g>;
      })}
      {oldExpert > 0 && <><line x1={pl} x2={W - pr} y1={gy(oldExpert)} y2={gy(oldExpert)} stroke="#ff8a3d" strokeDasharray="4 4" /><text x={W - pr} y={gy(oldExpert) - 4} fill="#ff8a3d" fontSize="11" textAnchor="end">eski Expert</text></>}
      <path d={line((r) => (Number.isFinite(r.avg) && r.avg > 0 ? r.avg : r.best))} fill="none" stroke="#9aa1ad" strokeWidth="2" />
      <path d={line((r) => r.best)} fill="none" stroke="#51e6a1" strokeWidth="2.5" />
      <text x={pl} y={H - 6} fill="#9aa1ad" fontSize="11">avlod {pts[0].gen}</text>
      <text x={W - pr} y={H - 6} fill="#9aa1ad" fontSize="11" textAnchor="end">avlod {pts[pts.length - 1].gen}</text>
      <g fontSize="11"><rect x={pl + 8} y={pt + 4} width="10" height="3" fill="#51e6a1" /><text x={pl + 22} y={pt + 9} fill="#e9edf2">eng yaxshi (s)</text>
        <rect x={pl + 110} y={pt + 4} width="10" height="3" fill="#9aa1ad" /><text x={pl + 124} y={pt + 9} fill="#e9edf2">o‘rtacha</text></g>
      {target > 0 && <text x={pl + 190} y={pt + 9} fill="#9aa1ad" fontSize="11">maqsad {target.toFixed(2)}</text>}
    </svg>
  );
}

export function TrainingScreen() {
  const setScreen = useGame((s) => s.setScreen);
  const s = useTrainer();
  const tracks = useMemo(() => listTracks().filter((t) => !t.id.includes(':')), []);
  const [trackId, setTrackId] = useState(() => (trainer.active ? trainer.state.trackId : tracks.find((t) => t.id === 'lazurit')?.id ?? tracks[0].id));
  const [minutes, setMinutes] = useState(30);
  const [seed, setSeed] = useState(1);
  const [bots, setBots] = useState(100);
  const [dots, setDots] = useState(false);
  const [cont, setCont] = useState(false);
  const [savedTick, setSavedTick] = useState(0);
  const [note, setNote] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const busy = s.status === 'running' || s.status === 'paused' || s.status === 'preparing';
  const shownTrack = busy || s.status === 'done' ? s.trackId : trackId;
  const track = getBuiltTrack(shownTrack);
  const saved = useMemo(() => loadTrained(shownTrack), [shownTrack, savedTick, s.saved, s.status]);
  const savedProblem = saved ? trainedProblem(saved, getTrackData(shownTrack)) || (saved.signature !== genomeLayout(track).signature ? 'trek o‘zgargan' : '') : '';
  const savedFits = !!saved && !savedProblem;
  const own = useMemo(() => ownTrained(shownTrack), [shownTrack, savedTick, s.saved, s.status]);

  // leaving the screen pauses the training (no stutter in a race)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setScreen('menu'); };
    window.addEventListener('keydown', onKey);
    if (trainer.state.status === 'paused' && trainer.state.message.startsWith('Ekrandan')) trainer.pause(false, '');
    return () => { window.removeEventListener('keydown', onKey); if (trainer.state.status === 'running') trainer.pause(true, 'Ekrandan chiqildi — pauza'); };
  }, [setScreen]);

  const start = () => { setNote(''); void trainer.start({ trackId, minutes, bots, seed, speed: s.speed, continueSaved: cont }); };
  const exportJson = () => {
    if (!saved) return;
    const blob = new Blob([JSON.stringify(saved, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `vektor-ai-${saved.trackId}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const importJson = async (f: File) => {
    const r = parseTrained(await f.text());
    if (typeof r === 'string') { setNote(r); return; }
    const data = getTrackData(r.trackId);
    if (!data || r.trackHash !== hashTrack(data)) { setNote('Bu fayl boshqa trek (yoki trekning boshqa versiyasi) uchun'); return; }
    saveTrained(r); setSavedTick((x) => x + 1);
    setNote(`Yuklandi: ${r.trackName}, eng yaxshi aylana ${ft(r.bestLap)}`);
  };

  const progress = s.minutes > 0 ? Math.min(1, s.elapsed / (s.minutes * 60)) : 0;
  const last = s.history[s.history.length - 1];
  return (
    <div className="training">
      <div className="tr-top">
        <button className="g-back" onClick={() => setScreen('menu')}>‹ Menyu</button>
        <h1>AI mashg‘ulot</h1>
        <span className="tr-sub">{s.bots || bots} ta arvoh bot trekni o‘rganadi · fizika: {PHYS_UZ[getPhysicsLevel()]}</span>
      </div>
      <div className="tr-main">
        <div className="tr-view">
          <TrackView track={track} state={s} dots={dots} />
          <div className="tr-overlay">
            <b>Avlod {s.gen}</b> · {s.running} ta yo‘lda · {s.genTime.toFixed(0)} s
            {s.realSpeed > 0 && <> · haqiqiy tezlik ×{s.realSpeed.toFixed(1)}</>}
          </div>
          <div className="seg tr-viewmode">
            <button aria-pressed={!dots} onClick={() => setDots(false)}>Arvoh mashinalar</button>
            <button aria-pressed={dots} onClick={() => setDots(true)}>Rangli nuqtalar</button>
          </div>
        </div>
        <div className="tr-side">
          <div className="card">
            <div className="tr-row">
              <span>Trek</span>
              <select value={shownTrack} disabled={busy} onChange={(e) => setTrackId(e.target.value)}>
                {tracks.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
            <div className="tr-row">
              <span>Davomiylik, daq</span>
              <input type="number" min={1} max={600} value={busy ? s.minutes : minutes} onChange={(e) => { const v = Math.max(1, Math.min(600, +e.target.value || 30)); setMinutes(v); if (busy) trainer.setMinutes(v); }} />
            </div>
            <div className="tr-row">
              <span>Botlar</span>
              <input type="number" min={10} max={200} step={10} disabled={busy} value={busy ? s.bots : bots} onChange={(e) => setBots(Math.max(10, Math.min(200, Math.round(+e.target.value || 100))))} />
            </div>
            <div className="tr-row">
              <span>Seed (takrorlash uchun)</span>
              <input type="number" min={1} disabled={busy} value={busy ? s.seed : seed} onChange={(e) => setSeed(Math.max(1, Math.round(+e.target.value || 1)))} />
            </div>
            <label className="tr-row tr-check"><input type="checkbox" disabled={busy || !savedFits} checked={cont && !!savedFits} onChange={(e) => setCont(e.target.checked)} /> Saqlangan natijadan davom ettirish</label>
            <div className="tr-row">
              <span>Tezlik</span>
              <div className="seg">
                {SPEEDS.map((v) => <button key={v} aria-pressed={s.speed === v} onClick={() => trainer.setSpeed(v)}>{v ? `×${v}` : 'Maks'}</button>)}
              </div>
            </div>
            <div className="tr-buttons">
              {!busy && <button className="btn primary" onClick={start}>Boshlash</button>}
              {busy && s.status !== 'preparing' && <button className="btn" onClick={() => trainer.pause(s.status === 'running')}>{s.status === 'paused' ? 'Davom etish' : 'Pauza'}</button>}
              {busy && <button className="btn danger" onClick={() => trainer.stop()}>To‘xtatish</button>}
            </div>
            <div className="tr-progress"><i style={{ width: `${progress * 100}%` }} /></div>
            <div className="tr-muted">{mmss(s.elapsed)} / {mmss(s.minutes * 60)} · {s.workers || workerCount()} oqim{s.message ? ' · ' + s.message : ''}</div>
          </div>
          <div className="card tr-stats">
            <div><span>Eng yaxshi toza aylana</span><b>{ft(s.bestLap)}</b>{s.bestGen >= 0 && <small> ({s.bestGen}-avlod)</small>}</div>
            <div><span>Eng yaxshi sektorlar</span><b>{s.bestSectors.map((x) => (Number.isFinite(x) ? x.toFixed(3) : '—')).join(' · ')}</b></div>
            <div><span>Eski Expert / maqsad</span><b>{ft(s.oldExpertLap)} / {ft(s.targetLap)}</b></div>
            {last && <div><span>Oxirgi avlod</span><b>{ft(last.best)} · o‘rt. {ft(last.avg)}</b></div>}
          </div>
          <Chart h={s.history} target={s.targetLap} oldExpert={s.oldExpertLap} />
          <div className="card">
            <h3>Saqlangan natija</h3>
            {saved ? (
              <>
                {/* v59: which genome the race AI drives with now, and at what pace */}
                <div className={'tr-active ' + (savedFits ? 'on' : 'off')}>
                  <b>{savedFits ? 'Poygada faol: ' : 'Poygada ishlatilmaydi: '}</b>
                  {own ? 'sizning trenirovkangiz' : 'o‘yin bilan kelgan genom'}
                  {!savedFits && <> — {savedProblem}</>}
                  {savedFits && own && <> · Expert tezligi ×{raceCalib(shownTrack, 'expert')?.toFixed(3)} (trenirovkadagi)</>}
                </div>
                <p className="tr-muted">
                  Trenirovka qilingan: {saved.date ? new Date(saved.date).toLocaleString() : '—'} · {saved.generations} avlod · {saved.minutes} daq ·
                  eng yaxshi aylana {ft(saved.bestLap)} (eski Expert {ft(saved.oldExpertLap)}) · fizika {PHYS_UZ[saved.physicsLevel] ?? saved.physicsLevel}
                </p>
              </>
            ) : <p className="tr-muted">Yo‘q — AI odatdagidek haydaydi.</p>}
            <div className="tr-buttons">
              <button className="btn" disabled={!saved} onClick={exportJson}>Eksport .json</button>
              <button className="btn" onClick={() => fileRef.current?.click()}>Import .json</button>
              <button className="btn danger" disabled={!own || busy} onClick={() => { clearTrained(shownTrack); setSavedTick((x) => x + 1); }}>{bundledTrained(shownTrack) ? 'Asl holatga qaytarish' : 'O‘chirish'}</button>
              <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importJson(f); e.target.value = ''; }} />
            </div>
            {note && <p className="tr-note">{note}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
