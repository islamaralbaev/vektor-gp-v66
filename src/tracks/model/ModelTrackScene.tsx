/**
 * Scene for a circuit whose look is a GLB drawn exactly as it is (no built-in circuit uses it since v65; kept for model circuits). Physics, AI, racing line, sectors,
 * pit lane and ghosts use the BuiltTrack from the data file like every other circuit. On top of the model this
 * only draws what lives in track space: the start line and grid boxes, Wing Boost lines, the racing-line assist,
 * flat red/white kerbs (auto-placed from the curvature) and skid marks.
 * Night changes only the sky (moon and stars) and the light (moonlight + ambient) — never the model.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Sky } from '@react-three/drei';
import * as THREE from 'three';
import type { BuiltTrack } from '../buildTrack';
import type { TrackEnvironment } from '../types';
import type { Quality } from '../../game/store';
import { buildGridMarks, crossStrip, ribbon, racingOverlayGeometry } from '../trackGeometry';
import { checkerTex, kerbTex } from '../textures';
import { NightLamps, WingSigns } from '../scenery/Trackside';
import { SkidMarks } from '../scenery/SkidMarks';
import { useTrackModel, shiftWallsAndFences } from './trackModel';
import { EnvLighting, sunDirection } from '../TrackScene';
import { CollisionDebug } from '../CollisionDebug';
import { useGame } from '../../game/store';

const polyOffset = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 };

export function ModelTrackScene({ track, env, quality, showLine }: { track: BuiltTrack; env: TrackEnvironment; quality: Quality; showLine: boolean }) {
  const cfg = track.data.model!;
  const model = useTrackModel(cfg.url);
  useMemo(() => {
    const moved = shiftWallsAndFences(model, track);
    if (import.meta.env.DEV && moved) { console.info(`[track model] ${moved} wall/fence vertices moved outward`); (window as unknown as Record<string, unknown>).__wallShift = moved; }
  }, [model, track]);
  const shadows = quality === 'high';
  const collisionDebug = useGame((st) => st.settings.collisionDebug);
  useEffect(() => {
    model.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const cat = (m.userData as { category?: string }).category ?? '';
      m.receiveShadow = shadows && cat.startsWith('drivable');
      m.castShadow = false;
    });
  }, [model, shadows]);

  const overlays = useMemo(() => {
    const kw = track.kerbWidth;
    const flat = (y: number) => () => y;
    // flat kerbs: flush with the asphalt (3.5 cm decal, drawn over the model's paint), never wider than the room before the wall; 1 m blocks
    const wL = (i: number) => Math.max(0, Math.min(kw, track.wallL[i] - track.hw[i] - 0.05));
    const wR = (i: number) => Math.max(0, Math.min(kw, track.wallR[i] - track.hw[i] - 0.05));
    const kerbL = ribbon(track, (i) => track.hw[i], (i) => track.hw[i] + wL(i), flat(0.035), flat(0.035), (i) => track.kerbL[i] === 1, 2);
    const kerbR = ribbon(track, (i) => -track.hw[i], (i) => -track.hw[i] - wR(i), flat(0.035), flat(0.035), (i) => track.kerbR[i] === 1, 2);
    return {
      racing: racingOverlayGeometry(track),
      grid: buildGridMarks(track),
      start: crossStrip(track, 0, 1.2, 0.03),
      // active aero zones: a painted start line and end line each
      wing: track.wingZones.flatMap(([a, b]) => [a, b].map((x) => crossStrip(track, Math.floor(x / track.spacing) % track.n, 0.5, 0.03))),
      kerbL, kerbR,
      kerbMat: new THREE.MeshStandardMaterial({ map: kerbTex('#d6262b', '#f2f2f2'), roughness: 0.75, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }),
      white: new THREE.MeshStandardMaterial({ color: '#f4f4f4', roughness: 0.7, ...polyOffset }),
      checker: new THREE.MeshStandardMaterial({ map: checkerTex(), roughness: 0.7, ...polyOffset }),
      line: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false, ...polyOffset }),
    };
  }, [track]);
  useEffect(() => () => {
    for (const g of [overlays.racing, overlays.grid, overlays.start, overlays.kerbL, overlays.kerbR, ...overlays.wing]) g.dispose();
    for (const m of [overlays.kerbMat, overlays.white, overlays.checker, overlays.line]) m.dispose();
  }, [overlays]);

  const sun = useMemo(() => sunDirection(env), [env]);
  return (
    <group>
      {env.night ? <MoonSky quality={quality} moon={sun} /> : <Sky distance={4500} sunPosition={sun.toArray()} turbidity={env.skyTurbidity} rayleigh={env.skyRayleigh} mieCoefficient={0.004} mieDirectionalG={0.85} />}
      <fog attach="fog" args={[env.fogColor, env.fogNear, env.fogFar]} />
      <EnvLighting env={env} />
      <group position-y={cfg.yOffset ?? 0}><primitive object={model.root} /></group>
      <mesh geometry={overlays.kerbL} material={overlays.kerbMat} receiveShadow={shadows} renderOrder={1} />
      <mesh geometry={overlays.kerbR} material={overlays.kerbMat} receiveShadow={shadows} renderOrder={1} />
      <mesh geometry={overlays.grid} material={overlays.white} renderOrder={1} />
      <mesh geometry={overlays.start} material={overlays.checker} renderOrder={1} />
      {overlays.wing.map((g, i) => <mesh key={i} geometry={g} material={overlays.white} renderOrder={1} />)}
      <WingSigns track={track} flatY />
      {env.night && <NightLamps track={track} />}
      <mesh geometry={overlays.racing} material={overlays.line} visible={showLine} renderOrder={2} />
      <SkidMarks track={track} />
      {collisionDebug && <CollisionDebug track={track} model={model.root} modelY={cfg.yOffset ?? 0} />}
    </group>
  );
}

/** Dark night sky with stars and the moon (follows the camera). */
function MoonSky({ quality, moon }: { quality: Quality; moon: THREE.Vector3 }) {
  const { dome, stars } = useMemo(() => {
    const g = new THREE.SphereGeometry(3800, 32, 16);
    const pos = g.attributes.position;
    const col = new Float32Array(pos.count * 3);
    const zen = new THREE.Color('#040917'), hor = new THREE.Color('#1b2a4d');
    const c = new THREE.Color();
    for (let k = 0; k < pos.count; k++) {
      const y = Math.max(0, pos.getY(k) / 3800);
      c.copy(hor).lerp(zen, Math.min(1, y / 0.6));
      col.set([c.r, c.g, c.b], k * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const dome = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    dome.renderOrder = -10;
    dome.frustumCulled = false;
    let s = 8;
    const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    const n = { low: 500, medium: 1000, high: 1800 }[quality];
    const sp = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) {
      const a = r() * Math.PI * 2, e = Math.asin(0.15 + r() * 0.85);
      sp.set([Math.cos(a) * Math.cos(e) * 3600, Math.sin(e) * 3600, Math.sin(a) * Math.cos(e) * 3600], k * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    const stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: '#dfe8ff', size: 1.8, sizeAttenuation: false, fog: false }));
    stars.frustumCulled = false;
    return { dome, stars };
  }, [quality]);
  const group = useRef<THREE.Group>(null);
  useFrame(({ camera }) => group.current?.position.copy(camera.position));
  return (
    <group ref={group}>
      <color attach="background" args={['#040917']} />
      <primitive object={dome} />
      <primitive object={stars} />
      {/* the moon sits where the moonlight (env sun direction) comes from */}
      <mesh position={moon.clone().multiplyScalar(3000).toArray()}><sphereGeometry args={[80, 24, 12]} /><meshBasicMaterial color="#f4f1e4" fog={false} /></mesh>
    </group>
  );
}
