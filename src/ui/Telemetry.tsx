/**
 * Telemetry overlay (T key / Settings → Debug): speed, gear, rpm, g-forces, per-wheel load, slip angle and slip
 * ratio, tyre temperature, downforce, ride height, aero mode and battery — straight from the physics state.
 */
import { useEffect, useRef } from 'react';
import { getSession } from '../game/session';
import { useGame } from '../game/store';
import { translate } from '../i18n/useT';
import { SURFACE_IDS } from '../tracks/buildTrack';

const G = 9.81;
const W = ['FL', 'FR', 'RL', 'RR'];

export function Telemetry() {
  const pre = useRef<HTMLPreElement>(null);
  const bars = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0, last = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < 66) return; // ≈ 15 Hz
      last = now;
      const s = getSession();
      if (!s || !pre.current) return;
      const c = s.focus.car, tyres = s.focus.tyres;
      const lang = useGame.getState().settings.lang;
      const tr = (k: Parameters<typeof translate>[1]) => translate(lang, k);
      const p = (v: number, n = 5, d = 0) => v.toFixed(d).padStart(n);
      const lines = [
        `${tr('tel.speed').padEnd(14)}${p(Math.hypot(c.u, c.v) * 3.6, 6)} km/h   ${tr('tel.gear')} ${c.gear < 0 ? 'R' : c.gear}   ${p(c.rpm, 6)} rpm`,
        `${tr('tel.gLong').padEnd(14)}${p(c.ax / G, 6, 2)} g     ${tr('tel.gLat')} ${p(c.ay / G, 6, 2)} g`,
        `${tr('tel.downforce').padEnd(14)}${p(c.downforce / 1000, 6, 1)} kN    ${tr('tel.ride')} ${p(c.rideMm, 4, 1)} mm${c.bottoming ? ' !' : ''}`,
        `${tr('tel.yawRate').padEnd(14)}${p(c.r, 6, 2)} rad/s  β ${p((Math.atan2(c.v, Math.max(1, Math.abs(c.u))) * 180) / Math.PI, 4)}°   ${tr('tel.flat')} ${p((tyres.flat ?? 0) * 100, 3)} %`,
        `${tr('tel.aero').padEnd(14)}${c.wingOpen ? tr('hud.aeroStraight') : tr('hud.aeroCorner')}`,
        `${tr('tel.battery').padEnd(14)}${p(c.battery * 100, 6)} %   ${c.hybridActive ? 'BOOST' : ''}`,
        `${tr('tel.tyre').padEnd(14)}${p(tyres.temp, 6)} °C   ${tr('tel.wear')} ${p(tyres.wear * 100, 3)} %`,
        '',
        `${''.padEnd(14)}${W.map((w) => w.padStart(8)).join('')}`,
        `${tr('tel.load').padEnd(14)}${c.wheelLoad.map((v) => p(v / 1000, 8, 2)).join('')}  kN`,
        `${tr('tel.slipAngle').padEnd(14)}${c.wheelSlip.map((v) => p((v * 180) / Math.PI, 8, 1)).join('')}  °`,
        `${tr('tel.fy').padEnd(14)}${c.wheelFy.map((v) => p(v / 1000, 8, 2)).join('')}  kN`,
        `${tr('tel.slipRatio').padEnd(14)}${c.wheelRatio.map((v) => p(v * 100, 8, 0)).join('')}  %`,
        `${tr('tel.tyre').padEnd(14)}${(tyres.tempW ?? [tyres.temp, tyres.temp, tyres.temp, tyres.temp]).map((v) => p(v, 8, 0)).join('')}  °C`,
        `${tr('tel.wear').padEnd(14)}${(tyres.wearW ?? [tyres.wear, tyres.wear, tyres.wear, tyres.wear]).map((v) => p(v * 100, 8, 1)).join('')}  %`,
        `${'kg'.padEnd(14)}${c.wheelLoad.map((v) => p(v / 9.81, 8, 0)).join('')}  kg`,
        `${tr('tel.surface').padEnd(14)}${c.surface.map((v) => SURFACE_IDS[v].slice(0, 7).padStart(8)).join('')}`,
        `${'TC / ABS'.padEnd(14)}${c.tcActive ? '   TC' : '     '}${c.absActive ? '  ABS' : ''}`,
      ];
      pre.current.textContent = lines.join('\n');
      if (bars.current) {
        // g-g dot
        const dot = bars.current.firstElementChild as HTMLElement;
        const R = 46;
        dot.style.transform = `translate(${(-c.ay / G / 5) * R}px, ${(-c.ax / G / 5) * R}px)`;
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div className="telemetry" aria-live="off">
      <pre ref={pre} className="num" />
      <div className="gg" ref={bars} title="g-g"><i /></div>
    </div>
  );
}
