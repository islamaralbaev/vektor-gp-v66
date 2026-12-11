/**
 * First-launch graphics level ("Past / O'rta / Yuqori") from what the browser tells about the device:
 * the GPU name (WebGL), memory, CPU cores and the screen. Phones and tablets start at Low or Medium; desktops at
 * Medium (High stays a manual choice: it turns on shadows and 2× resolution).
 */
import type { Quality } from './store';

export interface DeviceInfo { gpu: string; memory: number; cores: number; touch: boolean; pixels: number }

let cached: { info: DeviceInfo; q: Quality } | null = null;

export function deviceInfo(): DeviceInfo {
  let gpu = '';
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      gpu = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch { /* no WebGL info */ }
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    gpu,
    memory: nav.deviceMemory ?? 4,
    cores: nav.hardwareConcurrency ?? 4,
    touch: typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches,
    pixels: typeof screen === 'undefined' ? 0 : screen.width * screen.height * (devicePixelRatio || 1) ** 2,
  };
}

/** Low / Medium / High from the device info (pure, so it can be tested). */
export function qualityFor(d: DeviceInfo): Quality {
  const g = d.gpu.toLowerCase();
  if (!d.touch) return /swiftshader|llvmpipe|software|microsoft basic/.test(g) ? 'low' : 'medium';
  // phones / tablets
  const adreno = /adreno[^\d]*(\d{3})/.exec(g);
  const mali = /mali-g(\d+)/.exec(g);
  let gpuTier = 1; // 0 weak, 1 mid, 2 strong
  if (adreno) { const n = +adreno[1]; gpuTier = n >= 730 || (n >= 640 && n < 700) ? 2 : n >= 610 ? 1 : 0; }
  else if (mali) { const n = +mali[1]; gpuTier = n >= 710 || (n >= 77 && n < 100) ? 2 : n >= 57 ? 1 : 0; }
  else if (/immortalis|xclipse|apple gpu|apple/.test(g)) gpuTier = 2;
  else if (/powervr|mali-t|mali-4|adreno.*[34]\d\d/.test(g)) gpuTier = 0;
  if (d.memory <= 3 || d.cores <= 4) gpuTier = Math.min(gpuTier, 0);
  return gpuTier >= 1 && d.memory >= 4 ? 'medium' : 'low';
}

export function detectQuality(): Quality {
  if (typeof window === 'undefined') return 'medium';
  if (!cached) {
    try { const info = deviceInfo(); cached = { info, q: qualityFor(info) }; } catch { return 'medium'; }
  }
  return cached.q;
}
