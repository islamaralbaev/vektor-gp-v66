/// <reference lib="webworker" />
/**
 * Web Worker: builds the track and runs the offline lap simulations (Expert AI pace
 * calibration + ideal lap for the "Claude'ga qarshi" ghost) without freezing the game.
 */
import { runTrackSim, type SimRequest } from './trackSimCore';

self.onmessage = async (e: MessageEvent<SimRequest>) => {
  try {
    const res = await runTrackSim(e.data);
    (self as unknown as Worker).postMessage({ ok: true, res });
  } catch (err) {
    (self as unknown as Worker).postMessage({ ok: false, error: String(err) });
  }
};
