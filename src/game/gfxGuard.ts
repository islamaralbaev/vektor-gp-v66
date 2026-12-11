/**
 * v62: guards against a race that runs with a black screen (reported on a Vivo Y29: the race started and was heard,
 * the screen stayed black).
 *  - the WebGL context lost (the GPU driver reset or memory taken back): the race waits, the scene is rebuilt once the
 *    context is back; if it does not come back in 3 s, the scene is built again one quality step lower;
 *  - the picture never drawn (a frame callback failing every frame — the simulation runs before the drawing) or a
 *    completely black picture in the first seconds: the same — one quality step lower, then a message with the error;
 *  - every uncaught error is kept (last 10, also after a restart) so it can be shown and sent.
 */
import { create } from 'zustand';
import { useGame } from './store';

const KEY = 'vgp-errlog';
type Err = { at: string; msg: string };
const load = (): Err[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } };

export const useGfx = create<{ epoch: number; problem: string | null; errors: Err[] }>(() => ({ epoch: 0, problem: null, errors: load() }));

export function logError(msg: string) {
  const e = { at: new Date().toISOString().slice(0, 19).replace('T', ' '), msg: msg.slice(0, 400) };
  const errors = [...useGfx.getState().errors, e].slice(-10);
  useGfx.setState({ errors });
  try { localStorage.setItem(KEY, JSON.stringify(errors)); } catch { /* full */ }
}
export function clearErrors() { useGfx.setState({ errors: [] }); try { localStorage.removeItem(KEY); } catch { /* */ } }

let installed = false;
export function installErrorLog() {
  if (installed) return;
  installed = true;
  window.addEventListener('error', (e) => logError(`${e.message} @ ${(e.filename ?? '').split('/').pop()}:${e.lineno}`));
  window.addEventListener('unhandledrejection', (e) => logError(`promise: ${String((e.reason as Error)?.message ?? e.reason)}`));
}

/** one quality step lower (high → medium → low); false when already at Low */
export function stepDown(why: string) {
  const g = useGame.getState();
  const q = g.settings.quality;
  logError(`grafika: ${why} (${q})`);
  if (q === 'low') { useGfx.setState({ problem: why }); return false; }
  g.updateSettings({ quality: q === 'high' ? 'medium' : 'low', qualityAuto: false });
  useGfx.setState((s) => ({ epoch: s.epoch + 1 }));
  return true;
}

/** the drawing side reports here every frame it drew (and, the first seconds, whether the picture is all black) */
const health = { lastDraw: 0, readyAt: 0, blackRuns: 0, checks: 0, lastCheck: 0, lost: false, lostAt: 0, failed: false, prevTick: 0, dry: 0 };
export function resetHealth() { Object.assign(health, { lastDraw: 0, readyAt: 0, blackRuns: 0, checks: 0, lastCheck: 0, lost: false, lostAt: 0, failed: false, prevTick: 0, dry: 0 }); }

export function drawn(gl: WebGLRenderingContext | WebGL2RenderingContext) {
  const now = performance.now();
  health.lastDraw = now;
  if (!health.readyAt) health.readyAt = now;
  // the first 30 s: every 2 s, 9 pixels of the picture — all of them pure black three times running = nothing drawn
  if (health.checks >= 15 || now - health.lastCheck < 2000 || now - health.readyAt < 1500 || health.failed) return;
  health.lastCheck = now; health.checks++;
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(4);
  let lit = 0;
  for (const fx of [0.2, 0.5, 0.8]) for (const fy of [0.25, 0.5, 0.75]) {
    gl.readPixels(Math.floor(w * fx), Math.floor(h * fy), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    if (px[0] + px[1] + px[2] > 6) lit++;
  }
  health.blackRuns = lit === 0 ? health.blackRuns + 1 : 0;
  if (health.blackRuns >= 3) { health.failed = true; stepDown('ekran qora (rasm chizilmayapti)'); }
}

/** called first thing every frame by the simulation loop (it runs before any drawing) */
export function watchdog(ready: boolean) {
  const now = performance.now();
  if (health.lost) {
    if (!health.failed && now - health.lostAt > 3000) { health.failed = true; stepDown('WebGL konteksti yo‘qoldi'); }
    return;
  }
  if (!ready || health.failed) return;
  if (!health.readyAt) { health.readyAt = now; health.prevTick = now; return; }
  // frames go by (the simulation runs) but none of them is drawn: 60 such frames in a row and at least 3 s
  // (a slow first frame — shaders compiling — is one frame, not a failure)
  health.dry = health.lastDraw >= health.prevTick ? 0 : health.dry + 1;
  health.prevTick = now;
  if (health.dry >= 60 && now - Math.max(health.lastDraw, health.readyAt) > 3000) { health.failed = true; stepDown('kadr chizilmayapti'); }
}

/** the canvas the race draws on now; a lost-context event from any other canvas is ignored — when the graphics are
 *  rebuilt (a quality change, the automatic quality, a restore) three.js throws the OLD canvas's context away on
 *  purpose, and v62 took that for a real loss: pause → 3 s → one quality lower → rebuilt → the old one thrown away
 *  again… down to "Rasm chizilmayapti" on phones that were fine */
let liveCanvas: HTMLCanvasElement | null = null;
export function bindCanvas(c: HTMLCanvasElement) {
  liveCanvas = c;
  c.addEventListener('webglcontextlost', (e) => { if (c === liveCanvas && c.isConnected) contextLost(); else e.preventDefault(); });
  c.addEventListener('webglcontextrestored', () => { if (c === liveCanvas && c.isConnected) contextRestored(); });
}

function contextLost() { health.lost = true; health.lostAt = performance.now(); logError('WebGL kontekst yo‘qoldi'); useGame.getState().setPaused(true); }
function contextRestored() {
  health.lost = false;
  logError('WebGL kontekst qaytdi — sahna qayta quriladi');
  if (!health.failed) useGfx.setState((s) => ({ epoch: s.epoch + 1 }));
}
