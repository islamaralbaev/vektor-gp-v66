/**
 * "Ishlash ko'rsatkichlari" (F3 / settings): FPS, a frame-time graph of the last 5 s, draw calls, triangles,
 * textures, geometries, shader programs, JS heap and the last logged spikes with their causes.
 * Drawn on a 2D canvas at 10 Hz straight from the perf monitor (no React state while driving).
 */
import { useEffect, useRef } from 'react';
import { perf, perfReport } from '../game/perf';

const W = 330, H = 232;

export function PerfOverlay() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = W * dpr; cv.height = H * dpr;
    const g = cv.getContext('2d')!;
    g.scale(dpr, dpr);
    const draw = () => {
      g.clearRect(0, 0, W, H);
      g.fillStyle = 'rgba(8,10,14,0.78)'; g.fillRect(0, 0, W, H);
      g.font = '700 13px Saira, Arial, sans-serif'; g.textBaseline = 'top';
      const fps = perf.fps;
      g.fillStyle = fps >= 55 ? '#3be37a' : fps >= 40 ? '#ffd23f' : '#ff5a4f';
      g.fillText(`${fps.toFixed(0)} FPS`, 8, 6);
      g.fillStyle = '#cfd6e2'; g.font = '500 11px Saira, Arial, sans-serif';
      const last = perf.frames[(perf.head + perf.frames.length - 1) % perf.frames.length];
      g.fillText(`${last.toFixed(1)} ms   o‘lcham ×${perf.scale.toFixed(2)}`, 76, 8);
      // frame-time graph: the last 5 s (newest on the right), 0 … 50 ms, lines at 16.7 / 25 / 33 ms
      const gx = 8, gy = 26, gw = W - 16, gh = 70;
      g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(gx, gy, gw, gh);
      for (const [ms, col] of [[16.7, 'rgba(59,227,122,0.5)'], [25, 'rgba(255,210,63,0.6)'], [33, 'rgba(255,90,79,0.6)']] as const) {
        const y = gy + gh - (ms / 50) * gh;
        g.fillStyle = col; g.fillRect(gx, y, gw, 1);
      }
      let t = 0, k = 0;
      const n = perf.frames.length;
      while (k < perf.count && t < 5000) {
        const ms = perf.frames[(perf.head + n - 1 - k) % n];
        const x0 = gx + gw - ((t + ms) / 5000) * gw, x1 = gx + gw - (t / 5000) * gw;
        const h = Math.min(gh, (ms / 50) * gh);
        g.fillStyle = ms > 33 ? '#ff5a4f' : ms > 25 ? '#ffd23f' : '#58b7ff';
        g.fillRect(Math.max(gx, x0), gy + gh - h, Math.max(1, x1 - Math.max(gx, x0)), h);
        t += ms; k++;
      }
      g.fillStyle = '#cfd6e2';
      const rows = [
        `Chizish chaqiruvlari  ${perf.calls}`, `Uchburchaklar  ${(perf.triangles / 1000).toFixed(0)} k`,
        `Teksturalar  ${perf.textures}`, `Geometriyalar  ${perf.geometries}`,
        `Shaderlar  ${perf.programsTotal}`, `JS xotira  ${perf.heapMB ? perf.heapMB.toFixed(0) + ' MB' : '—'}`,
      ];
      rows.forEach((r, i) => g.fillText(r, 8 + (i % 2) * 162, 102 + Math.floor(i / 2) * 15));
      const rep = perf.spikes;
      let d25 = 0, d33 = 0;
      for (const s of rep) if (s.driving) { d25++; if (s.ms > 33) d33++; }
      g.fillStyle = d33 ? '#ff5a4f' : d25 ? '#ffd23f' : '#3be37a';
      g.fillText(`Tiqilishlar (haydashda): > 25 ms: ${d25}   > 33 ms: ${d33}`, 8, 152);
      g.fillStyle = '#aab3c2'; g.font = '500 10px Saira, Arial, sans-serif';
      for (let i = 0; i < 4; i++) {
        const s = rep[rep.length - 1 - i];
        if (!s) break;
        g.fillText(`${s.ms.toFixed(0)} ms  ${s.s} m  S${s.sector + 1}  ${s.cause}`.slice(0, 62), 8, 170 + i * 14);
      }
    };
    const id = setInterval(draw, 100);
    (window as unknown as Record<string, unknown>).vgpSpikes = () => { const r = perfReport(); console.table(r.list.map((s) => ({ t: s.t, lap: s.lap, m: s.s, sektor: s.sector + 1, ms: s.ms, sabab: s.cause }))); return r; };
    return () => clearInterval(id);
  }, []);
  return <canvas ref={ref} className="perf-overlay" style={{ position: 'absolute', left: 8, top: 8, width: W, height: H, zIndex: 60, pointerEvents: 'none', borderRadius: 6 }} />;
}
