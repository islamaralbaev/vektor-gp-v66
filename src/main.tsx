import { Profiler, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { initPhysics } from './physics/world';
import { initPlatform } from './native/platform';
import { installErrorLog } from './game/gfxGuard';
import { perfMark } from './game/perf';
import { loadGeoCache } from './game/geoCache';
import { useGame } from './game/store';
import { getPhysicsLevel, setPhysicsLevel } from './physics/physicsLevel';
// fonts are bundled (the app works offline): Saira for numbers / titles, Saira Semi Condensed for text
import '@fontsource/saira/latin-500.css';
import '@fontsource/saira/latin-700.css';
import '@fontsource/saira/latin-700-italic.css';
import '@fontsource/saira/latin-800-italic.css';
import '@fontsource/saira/latin-900-italic.css';
import '@fontsource/saira-semi-condensed/latin-400.css';
import '@fontsource/saira-semi-condensed/latin-600.css';
import '@fontsource/saira-semi-condensed/latin-700.css';
import '@fontsource/saira-semi-condensed/latin-800.css';

// v62: uncaught errors are kept (Settings → error log) — a black screen on a phone can be explained
installErrorLog();
// the Rapier collision engine (WASM) loads in the background; sessions wait for it on the loading screen
void initPhysics();
initPlatform();
// computed car geometry from earlier app starts (v53)
void loadGeoCache();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* (the Profiler reports only in development / profiling builds; it costs nothing in production) */}
    <Profiler id="app" onRender={(_id, _phase, actual) => perfMark.react(actual)}>
      <App />
    </Profiler>
  </StrictMode>,
);

// performance monitor: store updates (each can re-render React components) and camera switches
{
  let cam = useGame.getState().camera;
  useGame.subscribe((st) => { perfMark.store(); if (st.camera !== cam) { cam = st.camera; perfMark.camera(); } });
}
// "Fizika darajasi": follows the setting in the menus (a session sets its own: the host's in multiplayer)
{
  setPhysicsLevel(useGame.getState().settings.physicsLevel);
  useGame.subscribe((st) => { if (st.screen !== 'drive' && st.screen !== 'loading' && st.settings.physicsLevel !== getPhysicsLevel()) setPhysicsLevel(st.settings.physicsLevel); });
}

// test hook for automated checks in development builds only
if (import.meta.env.DEV || import.meta.env.VITE_TEST_HOOKS) {
  void Promise.all([import('./audio/engineAudio').then((m) => { (window as unknown as Record<string, unknown>).__vgpAudio = m; }), import('./game/session'), import('./ai/lineFollower'), import('./ai/driver'), import('./game/store'), import('./camera/playerRig'), import('three'), import('./camera/cameras'), import('./net/client'), import('./input/controls'), import('./game/deviceTier'), import('./tracks/registry'), import('./ai/trainedGenome')]).then(([, session, ai, driver, store, rig, THREE, cams, netc, controls, tier, registry, trained]) => {
    (window as unknown as Record<string, unknown>).__vgp = { session, ai, driver, store, rig, THREE, cams, netc, controls, tier, registry, trained };
  });
  // racing line debug picture of a corner (no 3D): window.__lineShot('moonlit_2026', 814, 520, 130)
  void import('./ui/LineDebug').then(({ drawLineDebug }) => import('./game/session').then(({ getBuiltTrack }) => {
    (window as unknown as Record<string, unknown>).__lineShot = (id: string, s: number, size = 520, range = 130) => {
      const t = getBuiltTrack(id), cv = document.createElement('canvas');
      cv.width = cv.height = size;
      drawLineDebug(cv.getContext('2d')!, t, Math.round(s / t.spacing) % t.n, size, size, range, { old: 'avvalgi elastik chiziq', neu: 'Quruq yo‘l · gaz / qisman gaz yoki gazsiz / tormoz', used: '▲ kirish  ● apeks  ■ chiqish  · kenglik %' });
      return cv.toDataURL('image/png');
    };
  }));
}
