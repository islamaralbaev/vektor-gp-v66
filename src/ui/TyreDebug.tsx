/**
 * "Balon fizikasi debug" (Settings → Debug): what the tyre model v2 is doing on the focused car, live.
 *
 *   1. Top-down: per wheel a white arrow (where the wheel points) and a red arrow (where its contact patch actually
 *      moves); the slip angle between them in degrees — green below the peak, yellow near it, red sliding.
 *      Ackermann: each front wheel's axis line and the rear axle line, meeting at the turning centre; δ_in / δ_out.
 *   2. Rear view: gravity, centrifugal force and their resultant in a circle (like the video), and each tyre's
 *      vertical load in kg as a bar.
 *   3. Friction circle per tyre: the circle is the tyre's grip now (μ·Fz), the dot its combined force (Fx, Fy).
 */
import { useEffect, useState } from 'react';
import { getSession } from '../game/session';
import { peakSlip, peakSlipRear } from '../physics/model';
import { useGame } from '../game/store';
import { useT } from '../i18n/useT';

const DEG = 180 / Math.PI, G = 9.81;
const NAMES = ['FL', 'FR', 'RL', 'RR'];

interface Snap {
  command: number[]; omega: number[]; ratio: number[];
  remote: boolean; yawRate: number; steerInput: number; brakeInput: number; frontBias: number; engBrake: number; rearKeep: number;
  steer: number[]; move: number[]; slip: number[]; load: number[]; fx: number[]; fy: number[]; cap: number[]; capL: number[];
  ay: number; ax: number; R: number; a: number; b: number; tF: number; tR: number; L: number; pk: number; pkR: number; kmh: number;
}

function snapshot(): Snap | null {
  const s = getSession();
  if (!s) return null;
  const c = s.focus.car, sp = s.focus.spec ?? s.spec;
  const b = sp.frontWeight * sp.wheelbase;
  return {
    command: [...c.wheelCommand], omega: [...c.wheelOmega], ratio: [...c.wheelRatio],
    remote: s.focus.kind === 'remote', yawRate: c.r, steerInput: s.focus.input.steer,
    brakeInput: s.focus.input.brake, frontBias: c.brakeBiasFront, engBrake: c.engBrakeN ?? 0, rearKeep: c.rearLatKeep ?? 1,
    steer: [...c.wheelSteer], move: [...c.wheelMove], slip: [...c.wheelSlip], load: [...c.wheelLoad], fx: [...c.wheelFx], fy: [...c.wheelFy], cap: [...c.wheelCap], capL: [...(c.wheelCapLong ?? c.wheelCap)],
    ay: c.ay, ax: c.ax, R: c.turnRadius, a: sp.wheelbase - b, b, tF: sp.trackFront, tR: sp.trackRear, L: sp.wheelbase,
    pk: peakSlip(sp), pkR: peakSlipRear(sp), kmh: c.u * 3.6,
  };
}

const slipColor = (r: number) => (r < 0.75 ? '#3ddc84' : r < 1.15 ? '#ffd23f' : '#ff4d4d');
/** Screen direction of a body-frame angle θ (+ = left of straight ahead), car pointing up. */
const dir = (t: number) => [-Math.sin(t), -Math.cos(t)];

function Arrow({ x, y, t, len, color, w = 2 }: { x: number; y: number; t: number; len: number; color: string; w?: number }) {
  const [dx, dy] = dir(t);
  const x2 = x + dx * len, y2 = y + dy * len;
  const hx = -dy, hy = dx;
  return (
    <g stroke={color} fill={color} strokeWidth={w} strokeLinecap="round">
      <line x1={x} y1={y} x2={x2} y2={y2} />
      <polygon stroke="none" points={`${x2 + dx * 6},${y2 + dy * 6} ${x2 + hx * 4},${y2 + hy * 4} ${x2 - hx * 4},${y2 - hy * 4}`} />
    </g>
  );
}

function TopDown({ d }: { d: Snap }) {
  const W = 230, H = 280, k = 28;   // px per metre (the car to scale; the turning centre is usually off the panel)
  const turnLeft = d.command[0] + d.command[1] > 0;
  const ox = W / 2, oy = 118;
  const pos = [[-d.tF / 2, -d.a], [d.tF / 2, -d.a], [-d.tR / 2, d.b], [d.tR / 2, d.b]].map(([x, y]) => [ox + x * k, oy + y * k]);
  const inner = turnLeft ? 0 : 1, outer = 1 - inner;
  const ry = oy + d.b * k;
  // each front wheel's axis meets the rear axle line here: that wheel's turning centre
  const centre = (w: number) => {
    const t = d.command[w];
    if (Math.abs(t) < 0.002) return null;
    const [px, py] = pos[w];
    const ax = -Math.cos(t), ay = Math.sin(t);   // the axis, pointing to the left of the heading
    const sc = (ry - py) / ay;
    return [px + ax * sc, ry];
  };
  const cIn = centre(inner), cOut = centre(outer);
  const edge = turnLeft ? 4 : W - 4;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="td-svg" aria-hidden>
      <defs><clipPath id="tdclip"><rect width={W} height={H - 40} /></clipPath></defs>
      <g clipPath="url(#tdclip)">
        {/* Ackermann: rear axle line and each front wheel's axis, towards the turning centre */}
        <line x1={0} y1={ry} x2={W} y2={ry} stroke="#d7e3ef" strokeDasharray="4 4" strokeWidth={1} />
        {[0, 1].map((w) => {
          const c = centre(w);
          const [px, py] = pos[w];
          if (!c) return <line key={w} x1={px - 30} y1={py} x2={px + 30} y2={py} stroke="#d7e3ef" strokeDasharray="4 4" strokeWidth={1} />;
          return <line key={w} x1={px} y1={py} x2={c[0]} y2={c[1]} stroke={w === inner ? '#7fd1ff' : '#e0b3ff'} strokeDasharray="5 3" strokeWidth={1.4} />;
        })}
        {[cIn, cOut].map((c, i) => c && c[0] > 0 && c[0] < W ? <circle key={i} cx={c[0]} cy={c[1]} r={4} fill={i === 0 ? '#7fd1ff' : '#e0b3ff'} /> : null)}
        {/* body */}
        <rect x={ox - 0.42 * k} y={oy - (d.a + 0.95) * k} width={0.84 * k} height={(d.L + 1.7) * k} rx={0.3 * k} fill="#1d2633" stroke="#8193a6" />
        <line x1={pos[0][0]} y1={pos[0][1]} x2={pos[1][0]} y2={pos[1][1]} stroke="#8193a6" />
        <line x1={pos[2][0]} y1={pos[2][1]} x2={pos[3][0]} y2={pos[3][1]} stroke="#8193a6" />
        {pos.map(([x, y], w) => {
          const tw = (w < 2 ? 0.275 : 0.375) * k, tl = 0.69 * k;
          const ratio = Math.abs(d.slip[w]) / (w < 2 ? d.pk : d.pkR);
          return (
            <g key={w}>
              <rect x={x - tw / 2} y={y - tl / 2} width={tw} height={tl} rx={2} fill="#0b0c0f" stroke="#e6edf3" strokeWidth={1}
                transform={`rotate(${-d.steer[w] * DEG} ${x} ${y})`} />
              <Arrow x={x} y={y} t={d.steer[w]} len={62} color="#ffffff" />
              {Math.abs(d.kmh) > 2 && <Arrow x={x} y={y} t={d.move[w]} len={58} color="#ff3b30" />}
              <text x={x + (w % 2 === 0 ? -14 : 14)} y={y + tl / 2 + 12} textAnchor={w % 2 === 0 ? 'end' : 'start'} style={{ fill: slipColor(ratio) }} className="td-num">
                {(Math.abs(d.slip[w]) * DEG).toFixed(1)}°
              </text>
            </g>
          );
        })}
      </g>
      {/* the turning centre is usually off the panel: an arrow to it on the rear axle line */}
      {cIn && (cIn[0] < 0 || cIn[0] > W) && <text x={edge} y={ry - 6} textAnchor={turnLeft ? 'start' : 'end'} className="td-small">{turnLeft ? '← ' : ''}markaz{turnLeft ? '' : ' →'}</text>}
      <line x1={0} y1={H - 40} x2={W} y2={H - 40} stroke="#4d7299" />
      <text x={6} y={H - 24} className="td-small">δ ichki {(Math.abs(d.command[inner]) * DEG).toFixed(2)}° · δ tashqi {(Math.abs(d.command[outer]) * DEG).toFixed(2)}°</text>
      <text x={6} y={H - 8} className="td-small">R {Number.isFinite(d.R) && d.R < 999 ? d.R.toFixed(1) + ' m' : '∞'} · {Math.round(Math.abs(d.kmh))} km/soat</text>
    </svg>
  );
}

function RearView({ d, t }: { d: Snap; t: ReturnType<typeof useT> }) {
  const W = 230, H = 280, cx = W / 2, cy = 62, r = 64, u = 13; // u px per g (the same scale both ways)
  const cf = d.ay / G; // centrifugal: away from the corner (seen from behind: left turn → to the right on screen)
  const gx = 0, gy = 1;
  const rx = cf + gx, ry = gy;
  const line = (x: number, y: number, col: string) => (
    <g>
      <line x1={cx} y1={cy} x2={cx + x * u} y2={cy + y * u} stroke={col} strokeWidth={2.5} strokeLinecap="round" />
      <circle cx={cx + x * u} cy={cy + y * u} r={3.5} fill={col} />
    </g>
  );
  const maxKg = 1100;
  const bar = (w: number, x: number) => {
    const kg = d.load[w] / G, h = Math.min(1, kg / maxKg) * 50;
    return (
      <g key={w}>
        <rect x={x} y={264 - h} width={18} height={h} fill={w < 2 ? '#7fd1ff' : '#ffb35c'} />
        <text x={x + 9} y={277} textAnchor="middle" className="td-small">{NAMES[w]}</text>
        <text x={x + 9} y={261 - h} textAnchor="middle" className="td-num">{Math.round(kg)}</text>
      </g>
    );
  };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="td-svg" aria-hidden>
      <circle cx={cx} cy={cy} r={r} fill="#2a4d72" stroke="#9ec3e6" strokeWidth={2} />
      <text x={cx} y={cy - r + 18} textAnchor="middle" className="td-title">{t('td.forces')}</text>
      {line(gx, gy, '#e6edf3')}
      {line(cf, 0, '#ff5a3c')}
      {line(rx, ry, '#ffd23f')}
      <text x={cx - 52} y={cy + 38} className="td-small" style={{ fill: '#e6edf3' }}>— {t('td.gravity')} 1.0 g</text>
      <text x={cx - 52} y={cy + 50} className="td-small" style={{ fill: '#ff8a70' }}>— {t('td.centrifugal')} {Math.abs(cf).toFixed(1)} g</text>
      <text x={cx - 52} y={cy + 62} className="td-small" style={{ fill: '#ffd23f' }}>— {t('td.actual')} {Math.hypot(cf, 1).toFixed(1)} g</text>
      {/* the car from behind: the outer side is lower (roll), the loads below */}
      <g transform={`rotate(${Math.max(-3, Math.min(3, (d.ay / G) * 0.3 * 2))} ${cx} 168)`}>
        <rect x={cx - 52} y={158} width={104} height={18} rx={5} fill="#1d2633" stroke="#cfd6de" />
        <rect x={cx - 70} y={154} width={22} height={30} rx={6} fill="#0b0c0f" stroke="#cfd6de" />
        <rect x={cx + 48} y={154} width={22} height={30} rx={6} fill="#0b0c0f" stroke="#cfd6de" />
      </g>
      {bar(0, 22)}{bar(1, 62)}{bar(2, 150)}{bar(3, 190)}
      <text x={W / 2} y={200} textAnchor="middle" className="td-small">{t('td.load')}</text>
    </svg>
  );
}

function Circles({ d }: { d: Snap }) {
  const W = 230, H = 172, r = 30;
  const at = [[60, 46], [170, 46], [60, 128], [170, 128]];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="td-svg" aria-hidden>
      {at.map(([x, y], w) => {
        // normalised by the tyre's lateral and longitudinal grip now: the edge of the circle = the limit
        let fx = -d.fy[w] / Math.max(1, d.cap[w]), fy = -d.fx[w] / Math.max(1, d.capL[w]);   // lateral → x, forward = up
        const m = Math.hypot(fx, fy);
        if (m > 1.15) { fx *= 1.15 / m; fy *= 1.15 / m; }
        const col = m < 0.75 ? '#3ddc84' : m < 0.98 ? '#ffd23f' : '#ff4d4d';
        return (
          <g key={w}>
            <circle cx={x} cy={y} r={r} fill="none" stroke="#9ec3e6" strokeWidth={1.5} />
            <line x1={x - r} y1={y} x2={x + r} y2={y} stroke="#334" />
            <line x1={x} y1={y - r} x2={x} y2={y + r} stroke="#334" />
            <line x1={x} y1={y} x2={x + fx * r} y2={y + fy * r} stroke={col} strokeWidth={2} />
            <circle cx={x + fx * r} cy={y + fy * r} r={4} fill={col} />
            <text x={x - r - 4} y={y - r + 8} textAnchor="end" className="td-small">{NAMES[w]}</text>
            <text x={x + r + 4} y={y + r} className="td-num">{Math.round(m * 100)}%</text>
          </g>
        );
      })}
    </svg>
  );
}

function Telemetry({ d, en }: { d: Snap; en: boolean }) {
  const angle = (v: number) => (v * DEG).toFixed(2);
  const front = Math.round(d.frontBias * 100);
  return (
    <div className="td-telemetry">
      <p>{Math.abs(d.kmh).toFixed(1)} km/h · Yaw {d.yawRate.toFixed(3)} rad/s · {en ? 'Steer' : 'Rul'} {(d.steerInput * 100).toFixed(0)}% · {en ? 'Brake' : 'Tormoz'} {(d.brakeInput * 100).toFixed(0)}% · {en ? 'Brake F/R (after ABS)' : 'Tormoz old/orqa (ABSdan keyin)'} {front}/{100 - front}% · {en ? 'Engine brake' : 'Motor tormozi'} {Math.round(d.engBrake)} N · {en ? 'Rear lateral grip left' : 'Orqa yon grip qoldi'} {Math.round(d.rearKeep * 100)}%</p>
      <table>
        <thead><tr>{['', en ? 'Steer °' : 'Rul °', 'Toe °', 'Slip °', 'ω rad/s', 'κ %', 'Fy N', 'Fx N'].map((label, i) => <th key={i} scope="col">{label}</th>)}</tr></thead>
        <tbody>{NAMES.map((name, w) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td>{angle(d.command[w])}</td><td>{angle(d.steer[w] - d.command[w])}</td>
            <td>{angle(d.slip[w])}</td><td>{d.omega[w].toFixed(1)}</td><td>{(d.ratio[w] * 100).toFixed(1)}</td>
            <td>{d.fy[w].toFixed(0)}</td><td>{d.fx[w].toFixed(0)}</td>
          </tr>
        ))}</tbody>
      </table>
      <p>{en ? 'White arrow: steer + toe. Red arrow: travel direction. ° by the tyre: slip. ω and κ are model estimates.' : 'Oq strelka: rul + toe. Qizil: harakat yo‘nalishi. Balon yonidagi °: sirpanish. ω va κ model hisobidan.'}</p>
    </div>
  );
}

export function TyreDebug() {
  const t = useT();
  const en = useGame(s => s.settings.lang) === 'en';
  const [d, setD] = useState<Snap | null>(null);
  useEffect(() => {
    let raf = 0, last = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < 66) return; // ≈ 15 Hz
      last = now;
      setD(snapshot());
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  if (!d) return null;
  if (d.remote) return (
    <div className="tyre-debug" role="region" aria-label={t('set.tyreDebug')}>
      {en ? 'Per-wheel telemetry is available for locally simulated cars.' : 'Balon telemetriyasi shu qurilmada simulyatsiya qilinadigan bolidlar uchun mavjud.'}
    </div>
  );
  return (
    <div className="tyre-debug" role="region" aria-label={t('set.tyreDebug')}>
      <h4>{t('set.tyreDebug')}</h4>
      <Telemetry d={d} en={en} />
      <div className="td-row">
        <TopDown d={d} />
        <RearView d={d} t={t} />
        <Circles d={d} />
      </div>
    </div>
  );
}
