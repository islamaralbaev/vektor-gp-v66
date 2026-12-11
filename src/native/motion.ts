import { create } from 'zustand';

export type MotionAccess = 'unknown' | 'granted' | 'denied' | 'unavailable';
export const useMotionAccess = create<{ status: MotionAccess }>(() => ({ status: 'unknown' }));

export function motionNeedsPermission() {
  return typeof window !== 'undefined' && typeof (window.DeviceMotionEvent as unknown as {
    requestPermission?: () => Promise<string>;
  } | undefined)?.requestPermission === 'function';
}

/** Call directly from a tap: WebKit requires user activation for the permission prompt. */
export async function requestMotionAccess(): Promise<boolean> {
  const motion = typeof window === 'undefined' ? undefined : window.DeviceMotionEvent as unknown as {
    requestPermission?: () => Promise<string>;
  } | undefined;
  if (!motion) { useMotionAccess.setState({ status: 'unavailable' }); return false; }
  if (!motion.requestPermission) { useMotionAccess.setState({ status: 'granted' }); return true; }
  try {
    const allowed = await motion.requestPermission() === 'granted';
    useMotionAccess.setState({ status: allowed ? 'granted' : 'denied' });
    return allowed;
  } catch {
    useMotionAccess.setState({ status: 'denied' });
    return false;
  }
}
