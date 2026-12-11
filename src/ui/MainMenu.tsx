import { SceneActivity } from './SceneActivity';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import { useGame } from '../game/store';
import { useT } from '../i18n/useT';
import { TEAMS, getTeam, teamName } from '../data/teams';
import { CarModel, preloadCar } from '../cars/CarView';
import { loadGeoCache } from '../game/geoCache';
import { playerBuild, loadCars, loadActiveCarId, saveActiveCarId } from '../cars/garageSave';
import type { CarBuild } from '../cars/build';
import { getTrackData, listTracks } from '../tracks/registry';
import { getBuiltTrack } from '../game/session';
import { loadBestLap } from '../save/storage';
import { formatTime } from '../game/lapTimer';
import { trackPath } from './HUD';
import { getAudioContext, uiClick } from '../audio/engineAudio';

function GarageCar({ build, low }: { build: CarBuild; low: boolean }) {
  const g = useRef<THREE.Group>(null!);
  useFrame((_, dt) => { g.current.rotation.y += dt * 0.32; });
  return <group ref={g}><Suspense fallback={null}><CarModel build={build} lod={low ? 1 : 0} physical={!low} /></Suspense></group>;
}

function Garage({ teamId, build, low }: { teamId: string; build: CarBuild; low: boolean }) {
  const team = getTeam(teamId);
  const covered = useGame((s) => s.settingsOpen || !!s.setupScreen || s.panel !== 'none' || s.exitAsk);
  return (
    <Canvas className="menu-bg" shadows dpr={[1, 1.5]} camera={{ fov: 32, position: [-5.8, 2.3, 7.2] }} onCreated={({ camera, gl }) => { camera.lookAt(0.9, 0.35, -0.4); gl.debug.checkShaderErrors = import.meta.env.DEV; }}>
      <SceneActivity covered={covered} />
      <color attach="background" args={['#101218']} />
      <fog attach="fog" args={['#101218', 14, 32]} />
      <ambientLight intensity={0.25} />
      <Environment resolution={low ? 64 : 128} frames={1}>
        <Lightformer form="rect" intensity={2.5} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[8, 3, 1]} />
        <Lightformer form="rect" intensity={1.2} position={[-6, 2, 0]} rotation-y={Math.PI / 2} scale={[8, 1.2, 1]} />
        <Lightformer form="rect" intensity={1.2} color={team.primary} position={[6, 2, 0]} rotation-y={-Math.PI / 2} scale={[8, 1.2, 1]} />
      </Environment>
      <spotLight position={[0, 9, 2]} angle={0.5} penumbra={0.6} intensity={180} castShadow shadow-mapSize={[1024, 1024]} />
      <spotLight position={[-6, 3, -4]} angle={0.6} penumbra={1} intensity={60} color={team.primary} />
      <pointLight position={[5, 2, 4]} intensity={18} color="#9fc4ff" />
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[30, 48]} />
        <meshStandardMaterial color="#1a1d24" roughness={0.35} metalness={0.4} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={0.005} receiveShadow>
        <ringGeometry args={[3.6, 3.75, 64]} />
        <meshBasicMaterial color={team.primary} />
      </mesh>
      {Array.from({ length: 9 }, (_, i) => (
        <mesh key={i} position={[-12 + i * 3, 3.5, -9]}>
          <boxGeometry args={[2.8, 7, 0.2]} />
          <meshStandardMaterial color={i % 2 ? '#1c2029' : '#181b22'} />
        </mesh>
      ))}
      <mesh position={[0, 6.5, -8.8]}>
        <boxGeometry args={[26, 0.12, 0.1]} />
        <meshBasicMaterial color={team.primary} />
      </mesh>
      <GarageCar build={build} low={low} />
    </Canvas>
  );
}

export function MainMenu() {
  const t = useT();
  // v56: while the menu is idle, the loading work that does not depend on the choice is done ahead: the persistent
  // geometry / racing-line cache is read into memory, the car model is fetched, the last circuit is built
  useEffect(() => {
    const idle = (fn: () => void) => ((window as unknown as { requestIdleCallback?: (f: () => void, o?: object) => number }).requestIdleCallback ?? ((f: () => void) => setTimeout(f, 400)))(fn, { timeout: 3000 });
    idle(() => { void loadGeoCache().then(() => idle(() => { try { getBuiltTrack(useGame.getState().trackId); } catch { /* */ } })); preloadCar(undefined, ['v2']); });
  }, []);
  const settings = useGame((s) => s.settings);
  const update = useGame((s) => s.updateSettings);
  const setSettingsOpen = useGame((s) => s.setSettingsOpen);
  const setPanel = useGame((s) => s.setPanel);
  const setScreen = useGame((s) => s.setScreen);
  const trackId = useGame((s) => s.trackId);
  const setTrack = useGame((s) => s.setTrack);
  const team = getTeam(settings.teamId);
  const [activeCar, setActiveCar] = useState(() => loadActiveCarId());
  const cars = useMemo(() => loadCars(), []);
  const build = useMemo(() => playerBuild(settings.teamId), [settings.teamId, activeCar]);
  const track = getTrackData(trackId);
  const built = getBuiltTrack(trackId);
  const map = useMemo(() => trackPath(built, 200), [built]);
  const best = loadBestLap(trackId);
  const list = useMemo(() => { const l = listTracks(); return l.some((x) => x.id === trackId) ? l : [...l, track]; }, [trackId, track]);
  const idx = list.findIndex((x) => x.id === trackId);
  const cycle = (dir: number) => setTrack(list[(idx + dir + list.length) % list.length].id);
  const gp = track.gameplay;
  const tods = track.timesOfDay;
  const menuRef = useRef<HTMLDivElement>(null);
  // v63: on a phone every column fits the screen — what is still too tall after the compact layout is scaled down to fit
  useEffect(() => {
    const el = menuRef.current;
    if (!el || !window.matchMedia('(pointer: coarse)').matches) return;
    const fit = () => {
      for (const col of el.querySelectorAll<HTMLElement>('.menu-left, .menu-right')) {
        col.style.zoom = '1';
        const over = col.scrollHeight / Math.max(1, col.clientHeight);
        col.style.zoom = over > 1.01 ? String(Math.max(0.55, 1 / over)) : '1';
      }
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    const t = window.setTimeout(fit, 400);
    return () => { ro.disconnect(); window.clearTimeout(t); };
  }, [trackId, settings.lang, settings.teamId]);

  return (
    <>
      <Garage teamId={settings.teamId} build={build} low={settings.quality === 'low'} />
      <div className="menu" ref={menuRef}>
        <div className="menu-left">
          <h1 className="brand">VEKTOR<span>GP</span></h1>
          <p className="brand-sub">{t('app.subtitle')}</p>
          <div className="mode-list">
            <button className="mode" onClick={() => { getAudioContext(); uiClick(settings.volume.menus * settings.volume.master); useGame.getState().openSetup(trackId, 'practice'); }} autoFocus>
              <span className="mode-title">{t('menu.practice')}</span>
              <span className="mode-desc">{t('menu.practice.desc')}</span>
            </button>
            <button className="mode" onClick={() => setPanel('tt')}>
              <span className="mode-title">{t('menu.timetrial')}</span>
              <span className="mode-desc">{t('menu.timetrial.desc')}</span>
            </button>
            <button className="mode" onClick={() => setPanel('daily')}>
              <span className="mode-title">{t('menu.daily')}</span>
              <span className="mode-desc">{t('menu.daily.desc')}</span>
            </button>
            <button className="mode" onClick={() => { getAudioContext(); useGame.getState().openSetup(trackId, null); }}>
              <span className="mode-title">{t('menu.setup')}</span>
              <span className="mode-desc">{t('menu.setup.desc')}</span>
            </button>
            <button className="mode mode-builder" onClick={() => { getAudioContext(); uiClick(settings.volume.menus * settings.volume.master); setScreen('garage'); }}>
              <span className="mode-title">{t('menu.builder')}</span>
              <span className="mode-desc">{t('menu.builder.desc')}</span>
            </button>
            <div className="mode-pair">
              <button className="mode" onClick={() => setPanel('generator')}>
                <span className="mode-title">{t('menu.generator')}</span>
              </button>
              <button className="mode" onClick={() => setScreen('editor')}>
                <span className="mode-title">{t('menu.editor')}</span>
              </button>
            </div>

            <button className="mode" onClick={() => setPanel('race')}>
              <span className="mode-title">{t('menu.quickrace')}</span>
              <span className="mode-desc">{t('menu.quickrace.desc')}</span>
            </button>
            <button className="mode" onClick={() => { getAudioContext(); uiClick(settings.volume.menus * settings.volume.master); setScreen('lobby'); }}>
              <span className="mode-title">{t('menu.multiplayer')}</span>
              <span className="mode-desc">{t('menu.multiplayer.desc')}</span>
            </button>
            <button className="mode" onClick={() => { getAudioContext(); uiClick(settings.volume.menus * settings.volume.master); setScreen('training'); }}>
              <span className="mode-title">{t('menu.training')}</span>
              <span className="mode-desc">{t('menu.training.desc')}</span>
            </button>
            {(['menu.championship', 'menu.career'] as const).map((k) => (
              <button className="mode mode-soon" key={k} disabled>
                <span className="mode-title">{t(k)}</span>
                <span className="badge">{t('menu.soon')}</span>
              </button>
            ))}
            <div className="mode-pair mode-small">
              <button className="mode" onClick={() => setSettingsOpen(true)}>
                <span className="mode-title">{t('menu.settings')}</span>
              </button>
              <button className="mode" onClick={() => setScreen('credits')}>
                <span className="mode-title">{t('menu.credits')}</span>
              </button>
            </div>
          </div>
        </div>
        <div className="menu-mid" />
        <div className="menu-right">
          <div className="card">
            <h3>{t('menu.team')}</h3>
            <div className="car-pick">
              <span>{t('menu.car')}</span>
              <select value={activeCar ?? ''} onChange={(e) => { const v = e.target.value || null; saveActiveCarId(v); setActiveCar(v); }}>
                <option value="">{t('menu.teamCar')}</option>
                {cars.map((c) => <option key={c.id} value={c.id}>{c.build.name}</option>)}
              </select>
            </div>
            <div className="team-row">
              <div className="flag" title={team.country}>{team.flag.map((c, i) => <i key={i} style={{ background: c }} />)}</div>
              <div>
                <div className="team-name">{teamName(team, settings.lang)}</div>
                <div className="team-meta">{team.country} · {[settings.playerName, team.drivers[1]].join(', ')}</div>
              </div>
            </div>
            <div className="swatches">
              {TEAMS.map((tm) => (
                <button key={tm.id} className="swatch" aria-label={teamName(tm, settings.lang)} title={teamName(tm, settings.lang)} aria-pressed={tm.id === team.id}
                  style={{ background: `linear-gradient(135deg, ${tm.primary} 60%, ${tm.accent} 60%)` }}
                  onClick={() => update({ teamId: tm.id })} />
              ))}
            </div>
          </div>
          <div className="card">
            <div className="track-head">
              <h3>{t('menu.track')} {idx + 1}/{list.length}</h3>
              <div className="arrows">
                <button aria-label={t('menu.prevTrack')} onClick={() => cycle(-1)}>‹</button>
                <button aria-label={t('menu.nextTrack')} onClick={() => cycle(1)}>›</button>
              </div>
            </div>
            <div className="track-name">{settings.lang === 'en' ? track.nameEn : track.name}</div>
            <div className="track-desc">{track.description[settings.lang]}</div>
            <svg className="track-svg" viewBox="0 0 200 200" aria-hidden="true">
              <path d={map.d} fill="none" stroke="#e9edf2" strokeWidth="4" strokeLinejoin="round" />
              {map.aero.map((d, i) => <path key={i} d={d} fill="none" stroke="#51e6a1" strokeWidth="3" />)}
            </svg>
            {track.id === 'chorsu_v2' && <a className="map-attribution" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>}
            <div className="facts">
              <span>{(built.length / 1000).toFixed(2)} km</span>
              <span>{t('info.corners')}: {built.corners.length}</span>
              {track.profile?.avgWidth && <span>{t('info.width')}: {track.profile.avgWidth.toFixed(1)} m</span>}
              {built.maxY - built.minY > 1 && <span>{t('info.elev')}: {Math.round(built.maxY - built.minY)} m</span>}
              {gp && <span>{t('info.setup')}: {t(`setup.${gp.recommendedSetup}`)}</span>}
              {gp && gp.expertLapTarget > 0 && <span>Expert AI: {formatTime(gp.expertLapTarget)}</span>}
              {gp && <span>{t('info.rain')}: {Math.round(gp.rainChance * 100)}%</span>}
            </div>
            {tods && (
              <div className="tod">
                <span>{t('menu.timeOfDay')}</span>
                <div className="seg">
                  {tods.map((o) => (
                    <button key={o.id} aria-pressed={(tods.some((x) => x.id === settings.timeOfDay) ? settings.timeOfDay : tods[0].id) === o.id} onClick={() => update({ timeOfDay: o.id })}>{o.label[settings.lang]}</button>
                  ))}
                </div>
              </div>
            )}
            <div className="tod">
              <span>{t('menu.weather')}</span>
              <div className="seg">
                {(['dry', 'wet'] as const).map((w) => <button key={w} aria-pressed={settings.weather === w} onClick={() => update({ weather: w })}>{t(`weather.${w}`)}</button>)}
              </div>
            </div>
            <div className="best"><span>{t('menu.best')}</span><span className="num">{best ? formatTime(best.time) : t('menu.none')}</span></div>
          </div>
        </div>
      </div>
    </>
  );
}
