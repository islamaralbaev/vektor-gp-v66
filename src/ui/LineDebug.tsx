/**
 * "Poyga chizig'i debug" (Settings → Debug): the racing line around the focused car, top-down.
 *   track edges (white) and the usable width (dashed), the legacy line (grey), and the reference pedal advice in road-overlay colours, and for each corner the turn-in (▲), apex (●) and exit (■) points with the
 *   share of the usable width the line uses there.
 * `drawLineDebug` is pure canvas drawing (also used by the dev screenshot hook).
 */
import { useEffect, useRef } from 'react';
import { LINE_COLOURS, type BuiltTrack } from '../tracks/buildTrack';
import { legacyOffsets, lineCorners, usableLimits, type LineCorner, type LineLimits } from '../tracks/racingLine';
import { getSession } from '../game/session';
import { useT } from '../i18n/useT';

interface Extra { old: Float64Array; lim: LineLimits; corners: LineCorner[] }
const extras = new WeakMap<BuiltTrack, Extra>();
function extra(t: BuiltTrack): Extra {
  let e = extras.get(t);
  if (!e) {
    const lim = usableLimits(t);
    e = { old: legacyOffsets(t), lim, corners: lineCorners(t, t.racing.offset, t.racing.speed, lim) };
    extras.set(t, e);
  }
  return e;
}

const colours = LINE_COLOURS.map((rgb) => `rgb(${rgb.map((x) => Math.round(x * 255)).join(',')})`);
const pedalLabel = ['ld.full', 'ld.partial', 'ld.coast', 'ld.brake'] as const;

/**
 * Draw the line around sample `ci` into a W×H canvas, `range` metres from the centre to the edge, heading up.
 * `labels` = text for the legend (localised).
 */
export function drawLineDebug(ctx: CanvasRenderingContext2D, t: BuiltTrack, ci: number, W: number, H: number, range: number,
  labels: { old: string; neu: string; used: string; pedal?: string }) {
  const e = extra(t), n = t.n;
  const k = Math.min(W, H) / 2 / range;
  const hx = t.tx[ci], hz = t.tz[ci];          // heading: up on the screen
  const cx0 = t.px[ci], cz0 = t.pz[ci];
  // world (x, z) → screen: forward = up, the car's left = screen left
  const P = (x: number, z: number): [number, number] => {
    const dx = x - cx0, dz = z - cz0;
    const f = dx * hx + dz * hz, l = dx * t.nx[ci] + dz * t.nz[ci];
    return [W / 2 - l * k, H / 2 - f * k];
  };
  ctx.fillStyle = '#0d1520'; ctx.fillRect(0, 0, W, H);
  const span = Math.round((range * 1.6) / t.spacing);
  const at = (j: number) => ((ci + j) % n + n) % n;
  const path = (off: (i: number) => number, style: string, width: number, dash: number[] = []) => {
    ctx.beginPath();
    for (let j = -span; j <= span; j++) {
      const i = at(j), d = off(i);
      const [x, y] = P(t.px[i] + t.nx[i] * d, t.pz[i] + t.nz[i] * d);
      if (j === -span) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.setLineDash(dash); ctx.strokeStyle = style; ctx.lineWidth = width; ctx.stroke(); ctx.setLineDash([]);
  };
  // asphalt
  ctx.beginPath();
  for (let j = -span; j <= span; j++) { const i = at(j); const [x, y] = P(t.px[i] + t.nx[i] * t.hw[i], t.pz[i] + t.nz[i] * t.hw[i]); if (j === -span) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
  for (let j = span; j >= -span; j--) { const i = at(j); const [x, y] = P(t.px[i] - t.nx[i] * t.hw[i], t.pz[i] - t.nz[i] * t.hw[i]); ctx.lineTo(x, y); }
  ctx.closePath(); ctx.fillStyle = '#2a2f37'; ctx.fill();
  path((i) => t.hw[i], '#e8edf2', 1.5);
  path((i) => -t.hw[i], '#e8edf2', 1.5);
  path((i) => e.lim.left[i], 'rgba(160,190,220,0.55)', 1, [4, 4]);
  path((i) => -e.lim.right[i], 'rgba(160,190,220,0.55)', 1, [4, 4]);
  // old line
  path((i) => e.old[i], 'rgba(170,170,170,0.9)', 2, [6, 4]);
  // dry reference profile, coloured by pedal recommendation
  ctx.lineWidth = 3.2;
  for (let j = -span; j < span; j++) {
    const a = at(j), b = at(j + 1);
    const [x1, y1] = P(t.racing.x[a], t.racing.z[a]), [x2, y2] = P(t.racing.x[b], t.racing.z[b]);
    ctx.strokeStyle = colours[t.racing.colour[a]];
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  // corners: turn-in ▲, apex ●, exit ■ and the width used
  const inView = (i: number) => { const d = ((i - ci) % n + n) % n; return d <= span || d >= n - span; };
  ctx.font = '600 12px system-ui, sans-serif';
  for (const c of e.corners) {
    if (!inView(c.apex)) continue;
    const pt = (i: number) => P(t.racing.x[i], t.racing.z[i]);
    const mark = (i: number, shape: 'tri' | 'dot' | 'sq', col: string) => {
      if (!inView(i)) return;
      const [x, y] = pt(i);
      ctx.fillStyle = col; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.2; ctx.beginPath();
      if (shape === 'dot') ctx.arc(x, y, 6, 0, Math.PI * 2);
      else if (shape === 'sq') ctx.rect(x - 5.5, y - 5.5, 11, 11);
      else { ctx.moveTo(x, y - 7); ctx.lineTo(x + 6.5, y + 5); ctx.lineTo(x - 6.5, y + 5); ctx.closePath(); }
      ctx.fill(); ctx.stroke();
    };
    mark(c.turnIn, 'tri', '#5ad1ff'); mark(c.exit, 'sq', '#ff6bd6'); mark(c.apex, 'dot', '#ffe14d');
    const [ax, ay] = pt(c.apex);
    const txt = `${Math.round(Math.min(c.usedIn, 1) * 100)} / ${Math.round(Math.min(c.usedOut, 1) * 100)} %`;
    const tx = ax + (c.sign > 0 ? -14 : 14);
    ctx.textAlign = c.sign > 0 ? 'right' : 'left';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.strokeText(txt, tx, ay + 4);
    ctx.fillStyle = Math.min(c.usedIn, c.usedOut) >= 0.85 ? '#7dff9a' : '#ffd15c'; ctx.fillText(txt, tx, ay + 4);
  }
  // legend
  ctx.textAlign = 'left'; ctx.font = '600 11px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(0,0,0,0.68)'; ctx.fillRect(6, H - 74, Math.min(W - 12, 354), 68);
  ctx.setLineDash([6, 4]); ctx.strokeStyle = '#aaa'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(12, H - 62); ctx.lineTo(36, H - 62); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = '#e8edf2'; ctx.fillText(labels.old, 42, H - 58);
  for (let i = 0; i < colours.length; i++) {
    ctx.fillStyle = colours[i];
    ctx.fillRect(12 + i * 8, H - 49, 7, 4);
  }
  ctx.fillStyle = '#e8edf2';
  ctx.fillText(labels.neu, 42, H - 42);
  const speed = Math.round(t.racing.speed[ci] * 3.6);
  ctx.fillText(`${speed} km/h${labels.pedal ? ` · ${labels.pedal}` : ''}`, 12, H - 27);
  ctx.fillText(labels.used, 12, H - 12);
}

export function LineDebug() {
  const t = useT();
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0, last = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < 100) return;
      last = now;
      const s = getSession(), cv = ref.current;
      if (!s || !cv) return;
      const ctx = cv.getContext('2d');
      if (!ctx) return;
      drawLineDebug(ctx, s.track, s.focus.car.trackIdx, cv.width, cv.height, 140, { old: t('ld.old'), neu: t('ld.new'), used: t('ld.used'), pedal: t(pedalLabel[s.track.racing.pedal[s.focus.car.trackIdx]]) });
      // the car
      ctx.fillStyle = '#ffffff'; ctx.beginPath();
      const c = s.focus.car, tr = s.track, i = c.trackIdx;
      const kk = Math.min(cv.width, cv.height) / 2 / 140;
      const x = cv.width / 2 - (c.d) * kk, y = cv.height / 2 - ((c.x - tr.px[i]) * tr.tx[i] + (c.z - tr.pz[i]) * tr.tz[i]) * kk;
      ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill();
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [t]);
  return (
    <div className="line-debug" role="region" aria-label={t('set.lineDebug')}>
      <h4>{t('set.lineDebug')}</h4>
      <canvas ref={ref} width={380} height={380} />
    </div>
  );
}
