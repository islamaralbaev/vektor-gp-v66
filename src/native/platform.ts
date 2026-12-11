/**
 * The Android/iOS apps (Capacitor) and the browser share one code base; this file holds everything that behaves
 * differently inside the app: the back button, pausing when the app goes to the background, keeping the screen on
 * during a session, the splash screen and vibration. In a browser every call is a harmless fallback.
 */
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { SplashScreen } from '@capacitor/splash-screen';
import { net } from '../net/client';
import { KeepAwake } from '@capacitor-community/keep-awake';
import { useGame } from '../game/store';
import { holdAudio, getAudioContext } from '../audio/engineAudio';

/** The light Android shell (android-shell/, a WebView without Capacitor) exposes this bridge. */
interface ShellBridge { vibrate(ms: number): void; keepAwake(on: boolean): void; exit(): void }
const shell = (typeof window !== 'undefined' ? (window as unknown as { VGPNative?: ShellBridge }).VGPNative : undefined) ?? null;
export const isShell = !!shell;
export const isNative = Capacitor.isNativePlatform() || isShell;
export const platform = isShell ? 'android' : Capacitor.getPlatform();

export type HapticKind = 'tap' | 'kerb' | 'shift' | 'impact' | 'crash';
const MS: Record<HapticKind, number> = { tap: 10, kerb: 8, shift: 14, impact: 35, crash: 90 };
const STYLE: Record<HapticKind, ImpactStyle> = { tap: ImpactStyle.Light, kerb: ImpactStyle.Light, shift: ImpactStyle.Medium, impact: ImpactStyle.Heavy, crash: ImpactStyle.Heavy };

/** Short vibration (setting "Tebranish"). */
export function haptic(kind: HapticKind) {
  if (!useGame.getState().settings.haptics) return;
  if (shell) { try { shell.vibrate(MS[kind]); } catch { /* */ } return; }
  if (isNative) {
    if (kind === 'crash') void Haptics.vibrate({ duration: MS.crash }).catch(() => {});
    else void Haptics.impact({ style: STYLE[kind] }).catch(() => {});
  } else if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try { navigator.vibrate(MS[kind]); } catch { /* not allowed (no user gesture yet) */ }
  }
}

/** Keep the screen on while driving (app: native flag; browser: Screen Wake Lock where supported). */
let lock: { release: () => Promise<void> } | null = null;
export async function keepAwake(on: boolean) {
  try {
    if (shell) { shell.keepAwake(on); return; }
    if (isNative) { await (on ? KeepAwake.keepAwake() : KeepAwake.allowSleep()); return; }
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock;
    if (on && wl && !lock) lock = await wl.request('screen');
    if (!on && lock) { await lock.release(); lock = null; }
  } catch { /* not supported / not allowed */ }
}

/** Android back button: close the open panel → pause / resume in a session → back in menus → "exit?" on the menu. */
export function backButton() {
  const st = useGame.getState();
  if (st.exitAsk) { st.setExitAsk(false); return; }
  if (st.layoutEditor) { st.setLayoutEditor(false); return; }
  if (st.settingsOpen) { st.setSettingsOpen(false); return; }
  if (st.setupScreen) { st.closeSetup(); return; }
  if (st.screen === 'drive') {
    if (st.pitMenu) { st.setPitMenu(false); return; }
    st.setPaused(!st.paused);
    return;
  }
  if (st.screen === 'menu') {
    if (st.panel !== 'none') { st.setPanel('none'); return; }
    st.setExitAsk(true);
    return;
  }
  if (st.screen === 'loading') return;
  if (st.screen === 'lobby') net.disconnect();
  st.setScreen('menu');
}

export function exitApp() {
  if (shell) shell.exit();
  else if (platform === 'android') void App.exitApp().catch(() => useGame.getState().setExitAsk(false));
  else useGame.getState().setExitAsk(false);
}

/** Wire the app events once at start-up. */
export function initPlatform() {
  document.documentElement.classList.toggle('native-app', isNative);
  // Mobile keyboards resize visualViewport even when the layout viewport stays fixed.
  const viewport = window.visualViewport;
  const fit = () => {
    document.documentElement.style.setProperty('--ui-height', `${Math.round(viewport?.height ?? window.innerHeight)}px`);
  };
  viewport?.addEventListener('resize', fit);
  window.addEventListener('resize', fit);
  const focus = (event: FocusEvent) => {
    const el = event.target;
    if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)
      requestAnimationFrame(() => el.scrollIntoView({ block: 'nearest' }));
  };
  document.addEventListener('focusin', focus);
  fit();
  // v62: a hidden page (another app in front, the screen off, the browser tab hidden) makes no sound
  document.addEventListener('visibilitychange', () => holdAudio(document.hidden));
  // keep the screen on in sessions only
  let wasDrive = false;
  useGame.subscribe((s) => {
    const d = s.screen === 'drive';
    if (d !== wasDrive) { wasDrive = d; void keepAwake(d); }
  });
  if (shell) {
    // the shell calls these from Java (back button, app to the background / back)
    const w = window as unknown as { __vgpBack?: () => void; __vgpActive?: (a: boolean) => void };
    w.__vgpBack = () => backButton();
    w.__vgpActive = (isActive: boolean) => {
      holdAudio(!isActive);
      const st = useGame.getState();
      if (!isActive && st.screen === 'drive') st.setPaused(true);
      if (isActive && st.screen === 'drive') void keepAwake(true);
    };
    return;
  }
  if (!isNative) return;
  if (platform === 'android') void App.addListener('backButton', () => backButton());
  if (platform === 'ios') document.addEventListener('pointerdown', () => { getAudioContext(); }, { passive: true });
  // to the background: pause the session; on return the pause menu is waiting
  void App.addListener('appStateChange', ({ isActive }) => {
    holdAudio(!isActive);
    const st = useGame.getState();
    if (!isActive && st.screen === 'drive') st.setPaused(true);
    if (isActive && st.screen === 'drive') void keepAwake(true);
  });
  void App.addListener('pause', () => { const st = useGame.getState(); if (st.screen === 'drive') st.setPaused(true); });
  void SplashScreen.hide({ fadeOutDuration: 300 }).catch(() => {});
}
