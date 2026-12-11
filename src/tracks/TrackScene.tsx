import { AfterStart } from './scenery/AfterStart';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { Sky } from '@react-three/drei';
import type { BuiltTrack } from './buildTrack';
import type { TrackEnvironment, WallStyle } from './types';
import { buildTrackGeometry, buildGridMarks, crossStrip } from './trackGeometry';
import {
  asphaltTex, grassTex, gravelTex, sandTex, kerbTex, barrierTex, checkerTex,
  pavingTex, concreteWallTex, fenceTex, paxsaTex, arcadeTex, tyreWallTex, wallUpright,
} from './textures';
import { getTerrain } from './terrain';
import { createRoadMaterial } from './wetRoad';
import type { Quality } from '../game/store';
import { ChorsuScenery } from './scenery/ChorsuScenery';
import { GarageInteriors } from './scenery/Garage';
import { Trackside } from './scenery/Trackside';
import { ThemeScenery, Trees } from './scenery/Themes';
import { RollingHills } from './scenery/Hills';
import { NightSky, Fireworks, SandParticles, HeatHaze, Mist } from './scenery/FX';
import { SkidMarks } from './scenery/SkidMarks';
import { useTrackModel } from './model/trackModel';
import { ModelTrackScene } from './model/ModelTrackScene';
import { CollisionDebug } from './CollisionDebug';
import { useGame } from '../game/store';

interface Props { track: BuiltTrack; env: TrackEnvironment; quality: Quality; showLine: boolean }

const polyOffset = { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 };

export function sunDirection(env: TrackEnvironment) {
  const el = THREE.MathUtils.degToRad(env.sunElevation), az = THREE.MathUtils.degToRad(env.sunAzimuth);
  return new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
}

export function TrackScene(props: Props) {
  // circuits whose look is a 3D model: draw the model as it is instead of the procedural road and scenery
  return props.track.data.model ? <ModelTrackScene {...props} /> : <ProceduralTrackScene {...props} />;
}

function TrackLandmarks({ url, y }: { url: string; y: number }) {
  const model = useTrackModel(url);
  return <group position-y={y}><primitive object={model.root} /></group>;
}

function ProceduralTrackScene({ track, env, quality, showLine }: Props) {
  const geo = useMemo(() => buildTrackGeometry(track), [track]);
  const collisionDebug = useGame((st) => st.settings.collisionDebug);
  const mats = useMemo(() => {
    const wallMat = (map: THREE.Texture, rough = 0.7) => new THREE.MeshStandardMaterial({ map, roughness: rough, side: THREE.DoubleSide });
    const walls: Record<WallStyle, THREE.Material> = {
      tecpro: wallMat(barrierTex(), 0.6),
      concrete: wallMat(concreteWallTex(), 0.8),
      // drawn with x along the wall: turned upright for the wall ribbons (arcade: two tiles per ribbon unit)
      paxsa: wallMat(wallUpright(paxsaTex()), 0.95),
      arcade: wallMat((() => { const m = wallUpright(arcadeTex()).clone(); m.needsUpdate = true; m.repeat.set(1, 2); return m; })(), 0.9),
      tyres: wallMat(tyreWallTex(), 0.95),
    };
    return {
      road: createRoadMaterial(asphaltTex()),
      shoulder: new THREE.MeshStandardMaterial({ map: asphaltTex(), roughness: 0.92 }),
      line: new THREE.MeshStandardMaterial({ color: '#f2f2f2', roughness: 0.7, ...polyOffset }),
      kerb: new THREE.MeshStandardMaterial({ map: kerbTex(...track.kerbColors, !!track.data.roadUpgrade?.kerbs), roughness: 0.7, ...polyOffset }),
      gravel: new THREE.MeshStandardMaterial({ map: gravelTex(), roughness: 1 }),
      sand: new THREE.MeshStandardMaterial({ map: sandTex(), roughness: 1 }),
      grassRun: new THREE.MeshStandardMaterial({ map: grassTex(env.groundColor2, env.groundColor), roughness: 1 }),
      // street circuits: the run-off and the strips up to the barriers are asphalt (lighter, older than the racing
      // surface) — never anything that reads as sand; permanent circuits keep their concrete paving
      paved: STREET.has(track.data.theme)
        ? new THREE.MeshStandardMaterial({ map: asphaltTex(), color: '#c4c6ca', roughness: 0.95 })
        : new THREE.MeshStandardMaterial({ map: pavingTex('#bfb7a8', '#a9a194'), roughness: 0.95 }),
      walls,
      wallTop: new THREE.MeshStandardMaterial({ color: '#c9ccd2', roughness: 0.6, side: THREE.DoubleSide }),
      fence: new THREE.MeshStandardMaterial({ map: fenceTex(), transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.4 }),
      roof: new THREE.MeshStandardMaterial({ color: track.data.theme === 'chorsu' ? '#8c6b49' : '#6b7079', roughness: 0.9, side: THREE.DoubleSide }),
      ariq: new THREE.MeshStandardMaterial({ color: '#4c7f8f', roughness: 0.08, metalness: 0.6, ...polyOffset }),
      racing: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false, ...polyOffset }),
      grid: new THREE.MeshStandardMaterial({ color: '#f4f4f4', roughness: 0.7, ...polyOffset }),
      checker: new THREE.MeshStandardMaterial({ map: checkerTex(), roughness: 0.7, ...polyOffset }),
      pitLane: new THREE.MeshStandardMaterial({ map: asphaltTex(), color: '#c9c9c9', roughness: 0.9 }),
    };
  }, [env, track]);
  const gridMarks = useMemo(() => buildGridMarks(track), [track]);
  const startLine = useMemo(() => crossStrip(track, 0, 1.2), [track]);
  // active aero zones: a painted start line and end line each
  const wingLines = useMemo(() => track.wingZones.flatMap(([a, b]) => [a, b].map((x) => crossStrip(track, Math.floor(x / track.spacing) % track.n, 0.5))), [track]);
  const sun = useMemo(() => sunDirection(env), [env]);

  const shadows = quality === 'high';
  const theme = track.data.theme;
  const wallTop = (style: WallStyle) => (style === 'tecpro' ? mats.wallTop : mats.walls[style]);
  return (
    <group>
      {env.night ? <NightSky quality={quality} /> : <Sky distance={4500} sunPosition={sun.toArray()} turbidity={env.skyTurbidity} rayleigh={env.skyRayleigh} mieCoefficient={0.004} mieDirectionalG={0.85} />}
      <fog attach="fog" args={[env.fogColor, env.fogNear, env.fogFar]} />
      <EnvLighting env={env} />
      <Ground track={track} env={env} />
      {track.data.landmarksModel && <TrackLandmarks url={track.data.landmarksModel.url} y={track.data.landmarksModel.yOffset ?? 0} />}
      <mesh geometry={geo.road} material={mats.road} receiveShadow={shadows} />
      <mesh geometry={geo.shoulderL} material={mats.shoulder} receiveShadow={shadows} />
      <mesh geometry={geo.shoulderR} material={mats.shoulder} receiveShadow={shadows} />
      <mesh geometry={geo.linesL} material={mats.line} />
      <mesh geometry={geo.linesR} material={mats.line} />
      <mesh geometry={geo.kerbL} material={mats.kerb} receiveShadow={shadows} />
      <mesh geometry={geo.kerbR} material={mats.kerb} receiveShadow={shadows} />
      {geo.sausage && <mesh geometry={geo.sausage} receiveShadow={shadows}><meshStandardMaterial color="#e7a945" roughness={0.82} /></mesh>}
      {geo.runoff.gravel.map((g, i) => <mesh key={'g' + i} geometry={g} material={mats.gravel} receiveShadow={shadows} />)}
      {geo.runoff.sand.map((g, i) => <mesh key={'s' + i} geometry={g} material={mats.sand} receiveShadow={shadows} />)}
      {geo.runoff.grass.map((g, i) => <mesh key={'r' + i} geometry={g} material={mats.grassRun} receiveShadow={shadows} />)}
      {geo.runoff.paved.map((g, i) => <mesh key={'p' + i} geometry={g} material={mats.paved} receiveShadow={shadows} />)}
      {(Object.keys(geo.walls) as WallStyle[]).map((style) => geo.walls[style]!.map((g, i) => (
        <mesh key={style + i} geometry={g} material={i >= 4 ? wallTop(style) : mats.walls[style]} receiveShadow={shadows} castShadow={shadows && (style === 'paxsa' || style === 'arcade')} />
      )))}
      {geo.skirtL && <mesh geometry={geo.skirtL} material={mats.paved} receiveShadow={shadows} />}
      {geo.skirtR && <mesh geometry={geo.skirtR} material={mats.paved} receiveShadow={shadows} />}
      <mesh geometry={geo.fenceL} material={mats.fence} />
      <mesh geometry={geo.fenceR} material={mats.fence} />
      <mesh geometry={geo.roof} material={mats.roof} castShadow={shadows} receiveShadow={shadows} />
      <mesh geometry={geo.roofTop} material={mats.roof} />
      <mesh geometry={geo.ariqL} material={mats.ariq} />
      <mesh geometry={geo.ariqR} material={mats.ariq} />
      {geo.pit && (
        <group>
          <mesh geometry={geo.pit.lane} material={mats.pitLane} receiveShadow={shadows} />
          <mesh geometry={geo.pit.lineA} material={mats.line} />
          <mesh geometry={geo.pit.lineB} material={mats.line} />
          <mesh geometry={geo.pit.marks} material={mats.grid} />
          <mesh geometry={geo.pit.outerWall} material={mats.walls.concrete} />
          {geo.pit.cushions && <mesh geometry={geo.pit.cushions} castShadow={shadows}><meshStandardMaterial vertexColors roughness={0.55} /></mesh>}
          {geo.pit.garages && <mesh geometry={geo.pit.garages} castShadow={shadows} receiveShadow={shadows}><meshStandardMaterial vertexColors roughness={0.7} /></mesh>}
          <GarageInteriors track={track} quality={quality} />
        </group>
      )}
      <mesh geometry={gridMarks} material={mats.grid} />
      <mesh geometry={startLine} material={mats.checker} />
      {wingLines.map((g, i) => <mesh key={i} geometry={g} material={mats.grid} />)}
      <mesh geometry={geo.racing} material={mats.racing} visible={showLine} renderOrder={2} />
      <SkidMarks track={track} />
      {collisionDebug && <CollisionDebug track={track} />}
      <Trackside track={track} env={env} quality={quality} />
      {theme === 'chorsu' ? <ChorsuScenery track={track} quality={quality} env={env} /> : !track.data.landmarksModel && <ThemeScenery track={track} env={env} quality={quality} />}
      <AfterStart><Trees track={track} env={env} quality={quality} /></AfterStart>
      {/* countryside circuits: rolling forested hills; the others keep their far mountains */}
      {(theme === 'circuit' || theme === 'mountain' || theme === 'forest') && <RollingHills track={track} env={env} quality={quality} />}
      {theme !== 'night' && theme !== 'mountain' && theme !== 'forest' && theme !== 'circuit' && <Mountains track={track} env={env} />}
      {theme === 'night' && <Fireworks track={track} quality={quality} />}
      {theme === 'desert' && <SandParticles quality={quality} />}
      {theme === 'desert' && <HeatHaze track={track} />}
      {(env.mist ?? 0) > 0 && <Mist track={track} env={env} quality={quality} />}
    </group>
  );
}

/** Image-based light from a sky gradient so glossy and wet surfaces reflect the sky. */
export function EnvLighting({ env }: { env: TrackEnvironment }) {
  const { gl, scene } = useThree();
  useEffect(() => {
    const s = new THREE.Scene();
    const geo = new THREE.SphereGeometry(10, 32, 16);
    const pos = geo.attributes.position;
    const col = new Float32Array(pos.count * 3);
    const top = new THREE.Color(env.night ? '#0b1020' : env.skyLight ?? '#cfe0ff');
    const hor = new THREE.Color(env.fogColor), bot = new THREE.Color(env.groundColor).multiplyScalar(0.6);
    for (let k = 0; k < pos.count; k++) {
      const y = pos.getY(k) / 10;
      const c = y > 0 ? hor.clone().lerp(top, Math.min(1, y * 1.6)) : hor.clone().lerp(bot, Math.min(1, -y * 3));
      col.set([c.r, c.g, c.b], k * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    s.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
    if (env.night) for (let k = 0; k < 8; k++) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.6, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffffff' })); m.position.set(Math.cos(k) * 9, 3, Math.sin(k) * 9); s.add(m); }
    const pm = new THREE.PMREMGenerator(gl);
    const rt = pm.fromScene(s, 0.02);
    scene.environment = rt.texture;
    (scene as unknown as { environmentIntensity: number }).environmentIntensity = 0.45;
    pm.dispose();
    return () => { scene.environment = null; rt.dispose(); };
  }, [env, gl, scene]);
  return null;
}

function Ground({ track, env }: { track: BuiltTrack; env: TrackEnvironment }) {
  const terrain = getTerrain(track);
  const tex = useMemo(() => {
    const base = track.data.theme === 'desert' ? sandTex() : env.groundTexture === 'paving' ? pavingTex(env.groundColor, env.groundColor2) : grassTex(env.groundColor, env.groundColor2);
    const t = base.clone();
    t.needsUpdate = true;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }, [env, track]);
  const geom = useMemo(() => {
    const g = terrain.geometry.clone();
    const pos = g.attributes.position;
    const uv = new Float32Array(pos.count * 2);
    for (let k = 0; k < pos.count; k++) { uv[k * 2] = pos.getX(k) / 40; uv[k * 2 + 1] = pos.getZ(k) / 40; }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return g;
  }, [terrain]);
  const outerTex = useMemo(() => { const t = tex.clone(); t.needsUpdate = true; t.repeat.set(terrain.outer.w / 40, terrain.outer.h / 40); return t; }, [tex, terrain]);
  return (
    <group>
      <mesh geometry={geom} receiveShadow>
        <meshStandardMaterial map={tex} roughness={1} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[terrain.outer.cx, terrain.outer.y - (terrain.flat ? 0.05 : 0), terrain.outer.cz]}>
        <planeGeometry args={[terrain.outer.w, terrain.outer.h]} />
        <meshStandardMaterial map={outerTex} roughness={1} />
      </mesh>
    </group>
  );
}

const STREET = new Set(['harbour', 'night', 'city', 'chorsu']);

function rngM(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function Mountains({ track, env }: { track: BuiltTrack; env: TrackEnvironment }) {
  const { minX, maxX, minZ, maxZ } = track.bounds;
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
  const R = Math.max(maxX - minX, maxZ - minZ) / 2 + 1900;
  // v55: two continuous ranges of soft ridges (instead of separate cones) — the farther one paler, both fading
  // into the haze at their foot, so the horizon reads as one calm silhouette in the same palette as the sky
  const geo = useMemo(() => {
    const r = rngM(7);
    const base = new THREE.Color(env.mountainColor ?? '#8fa6b8'), haze = new THREE.Color(env.fogColor);
    const ph = Array.from({ length: 6 }, () => r() * Math.PI * 2);
    const ridge = (a: number, k: number) => {
      // a few octaves of smooth bumps → rounded peaks and saddles
      const v = 0.55 * Math.sin(a * 3 + ph[0 + k]) + 0.3 * Math.sin(a * 7 + ph[1 + k]) + 0.18 * Math.sin(a * 13 + ph[2 + k]) + 0.09 * Math.sin(a * 29 + ph[3]);
      return 0.5 + 0.5 * v;
    };
    const layers = [{ rad: R * 1.18, h0: 260, h1: 560, mix: 0.55, k: 1 }, { rad: R, h0: 120, h1: 380, mix: 0.22, k: 0 }];
    const pos: number[] = [], col: number[] = [];
    const N = 240;
    const c = new THREE.Color();
    for (const L of layers) {
      const top = new THREE.Color().copy(base).lerp(haze, L.mix);
      const foot = new THREE.Color().copy(base).lerp(haze, Math.min(1, L.mix + 0.45));
      for (let i = 0; i < N; i++) {
        const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
        const h0 = L.h0 + (L.h1 - L.h0) * ridge(a0, L.k), h1 = L.h0 + (L.h1 - L.h0) * ridge(a1, L.k);
        const x0 = cx + Math.cos(a0) * L.rad, z0 = cz + Math.sin(a0) * L.rad, x1 = cx + Math.cos(a1) * L.rad, z1 = cz + Math.sin(a1) * L.rad;
        const quad = [[x0, -8, z0, 0], [x1, -8, z1, 0], [x1, h1, z1, 1], [x0, -8, z0, 0], [x1, h1, z1, 1], [x0, h0, z0, 1]];
        for (const [x, y, z, up] of quad) { pos.push(x, y, z); c.copy(foot).lerp(top, up); col.push(c.r, c.g, c.b); }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeBoundingSphere();
    return g;
  }, [cx, cz, R, env.mountainColor, env.fogColor]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <mesh geometry={geo} frustumCulled={false}>
      <meshBasicMaterial vertexColors side={THREE.DoubleSide} fog={false} />
    </mesh>
  );
}
