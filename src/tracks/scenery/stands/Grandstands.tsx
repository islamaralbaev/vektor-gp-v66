/**
 * v51 grandstands: planned (plan.ts) and built (geometry.ts) per circuit, full of spectators on every row, waving
 * flags and lighting coloured smoke flares; at night the projector banks on the roofs / masts are switched on and
 * light the road in front of the stands.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { BuiltTrack } from '../../buildTrack';
import { bankOffset } from '../../buildTrack';
import type { TrackEnvironment } from '../../types';
import type { Quality } from '../../../game/store';
import { planStands } from './plan';
import { buildStand } from './geometry';
import { standCrowdTex, seatTex, adStripTex, textTex, smokeTex } from '../../textures';
import { getLodScale, sceneryTime } from '../helpers';

const SPONSOR_STRIP = ['VEKTOR', 'TEZKOR OIL', 'ZIYO TELECOM', 'BARAKA MOTORS', 'OQ OLTIN', 'NOVA TECH', 'QUYOSH', 'KARVON'];

function waveMaterial(opts: THREE.MeshStandardMaterialParameters, amp: number, kind: 'crowd' | 'flag') {
  const m = new THREE.MeshStandardMaterial(opts);
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sceneryTime;
    shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      ${kind === 'crowd'
        ? `transformed.y += ${amp.toFixed(3)} * uv.y * max(0.0, sin(uTime * 4.2 + position.x * 0.37 + position.z * 0.29));`
        : `transformed += objectNormal * ${amp.toFixed(3)} * uv.x * sin(uTime * 7.0 + position.x * 1.3 + position.z * 0.9 + uv.x * 3.0);`}`);
  };
  m.customProgramCacheKey = () => 'stand-' + kind;
  return m;
}

/** v56: stands within this distance (m, along the lap) of the start are built with the scene, the rest after the start */
const NEAR_START = 450;
export function Grandstands({ track, env, quality, part = 'all' }: { track: BuiltTrack; env: TrackEnvironment; quality: Quality; part?: 'near' | 'far' | 'all' }) {
  const night = !!env.night;
  const built = useMemo(() => {
    const g0 = track.grid[0]?.s ?? 0, L = track.length;
    const nearStart = (i: number) => { const d = Math.abs(i * track.spacing - g0) % L; return Math.min(d, L - d) < NEAR_START; };
    const plans = planStands(track).filter((p) => part === 'all' || (part === 'near') === nearStart(p.i));
    const mats = {
      structure: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }),
      roof: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.25, side: THREE.DoubleSide }),
      seats: new THREE.MeshStandardMaterial({ map: seatTex(), vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.55 }),
      // (at night the crowd is lit a little by the stadium lights: a faint emissive copy of the texture)
      crowd: waveMaterial({ map: standCrowdTex(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9, emissive: night ? '#ffffff' : '#000000', emissiveMap: night ? standCrowdTex() : null, emissiveIntensity: night ? 0.15 : 0 }, 0.09, 'crowd'),
      ads: new THREE.MeshStandardMaterial({ map: adStripTex(SPONSOR_STRIP), roughness: 0.6, emissive: night ? '#ffffff' : '#000000', emissiveMap: night ? adStripTex(SPONSOR_STRIP) : null, emissiveIntensity: night ? 0.35 : 0 }),
      flags: waveMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 }, 0.18, 'flag'),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide }),
      beams: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: true }),
    };
    const group = new THREE.Group();
    const parts: { obj: THREE.Group; center: THREE.Vector3; radius: number }[] = [];
    const emitters: { x: number; y: number; z: number }[] = [];
    const pools: { x: number; z: number }[] = [];
    const shadow = quality === 'high';
    for (const p of plans) {
      const m = buildStand(p, { quality, night, trackY: track.py[p.i] });
      const g = new THREE.Group();
      g.name = 'grandstand:' + p.kind;
      const add = (geo: THREE.BufferGeometry | null, mat: THREE.Material, cast = false, order = 0) => {
        if (!geo || !geo.attributes.position.count) return;
        const mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = cast && shadow; mesh.receiveShadow = shadow && !cast ? false : shadow;
        mesh.renderOrder = order;
        g.add(mesh);
      };
      add(m.structure, mats.structure, true);
      add(m.roof, mats.roof, true);
      add(m.seats, mats.seats);
      add(m.crowd, mats.crowd);
      add(m.ads, mats.ads);
      add(m.flags, mats.flags);
      add(m.glow, mats.glow);
      for (const l of m.labels) {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(l.w, l.h), new THREE.MeshBasicMaterial({ map: textTex(l.text), toneMapped: !night }));
        mesh.position.set(l.x, l.y, l.z); mesh.rotation.y = l.yaw;
        g.add(mesh);
      }
      group.add(g);
      parts.push({ obj: g, center: m.center, radius: m.radius });
      emitters.push(...m.emitters);
      pools.push(...m.pools);
    }
    return { group, parts, emitters, pools, mats };
  }, [track, quality, night, part]);
  useEffect(() => () => {
    built.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
    Object.values(built.mats).forEach((m) => m.dispose());
  }, [built]);
  // distance culling of whole stands
  const frame = useRef(0);
  const maxDist = { low: 900, medium: 1300, high: 1800 }[quality];
  useFrame(({ camera }) => {
    if (frame.current++ % 12) return;
    const lim = maxDist * getLodScale();
    for (const p of built.parts) p.obj.visible = p.center.distanceTo(camera.position) - p.radius < lim;
  });
  return (
    <group>
      <primitive object={built.group} />
      {/* v55: flares only by day (at night they looked out of place); the projectors light the stands, not the road */}
      {!night && <FanSmoke emitters={built.emitters} quality={quality} night={night} />}
    </group>
  );
}

/* ------------------------------------------------------------------ coloured smoke flares */

const FLARE_COLORS = ['#ff6a00', '#ff2a2a', '#ffd400', '#2f7bff', '#2fd06a', '#b04bff', '#ff4fb4', '#f5f5f5', '#ff8c1a'];

export function FanSmoke({ emitters, quality, night }: { emitters: { x: number; y: number; z: number }[]; quality: Quality; night: boolean }) {
  const per = { low: 7, medium: 14, high: 24 }[quality];
  const { gl, camera } = useThree();
  const sys = useMemo(() => {
    const N = emitters.length * per;
    const origin = new Float32Array(N * 3), seed = new Float32Array(N), em = new Float32Array(N * 4);
    const fo = new Float32Array(emitters.length * 3), fe = new Float32Array(emitters.length * 4);
    const c = new THREE.Color();
    emitters.forEach((e, k) => {
      c.set(FLARE_COLORS[(k * 5 + 3) % FLARE_COLORS.length]);
      const phase = ((k * 0.6180339) % 1);
      fo.set([e.x, e.y, e.z], k * 3); fe.set([c.r, c.g, c.b, phase], k * 4);
      for (let q = 0; q < per; q++) {
        const i = k * per + q;
        origin.set([e.x, e.y, e.z], i * 3);
        seed[i] = (q + 0.5) / per;
        em.set([c.r, c.g, c.b, phase], i * 4);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(origin, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    g.setAttribute('aEm', new THREE.BufferAttribute(em, 4));
    const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uScale: { value: 600 }, uLight: { value: night ? 0.55 : 1 }, uMap: { value: smokeTex() }, uWind: { value: new THREE.Vector2(0.9, 0.55) },
    }]);
    uniforms.uMap.value = smokeTex();
    const schedule = `
      float P = 38.0 + aEm.w * 34.0;
      float ph = fract(birth / P + aEm.w * 7.13);
      float on = smoothstep(0.0, 0.02, ph) * (1.0 - smoothstep(0.34, 0.38, ph));`;
    const mat = new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, fog: true,
      vertexShader: `
        uniform float uTime; uniform float uScale; uniform vec2 uWind;
        attribute float aSeed; attribute vec4 aEm;
        varying float vAlpha; varying vec3 vColor;
        #include <fog_pars_vertex>
        void main() {
          float life = 7.5;
          float age = mod(uTime + aSeed * life, life);
          float birth = uTime - age;
          ${schedule}
          float k = age / life;
          float sw = fract(sin(aSeed * 91.7 + aEm.w * 13.1) * 4375.5) - 0.5;
          vec3 p = position + vec3(uWind.x * age * (0.35 + k) + sw * age * 0.5, 1.7 * age - 0.07 * age * age, uWind.y * age * (0.35 + k) - sw * age * 0.4);
          vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          float size = mix(1.0, 10.0, sqrt(k));
          gl_PointSize = on > 0.001 ? min(size * uScale / max(1.0, -mvPosition.z), 900.0) : 0.0;
          vAlpha = on * (1.0 - k) * smoothstep(0.0, 0.06, k) * 0.8;
          vColor = aEm.rgb;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        uniform sampler2D uMap; uniform float uLight;
        varying float vAlpha; varying vec3 vColor;
        #include <fog_pars_fragment>
        void main() {
          float a = texture2D(uMap, gl_PointCoord).a * 1.8 * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor * uLight, a);
          #include <fog_fragment>
        }`,
    });
    const pts = new THREE.Points(g, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 4;
    // the burning flare itself: a bright point while the emitter is on
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.BufferAttribute(fo, 3));
    fg.setAttribute('aEm', new THREE.BufferAttribute(fe, 4));
    const fmat = new THREE.ShaderMaterial({
      uniforms: { uTime: uniforms.uTime, uScale: uniforms.uScale, uMap: uniforms.uMap }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `
        uniform float uTime; uniform float uScale; attribute vec4 aEm; varying vec3 vColor; varying float vOn;
        void main() {
          float birth = uTime;
          ${schedule}
          vec4 mv = modelViewMatrix * vec4(position + vec3(0.0, -0.4, 0.0), 1.0);
          gl_Position = projectionMatrix * mv;
          float flick = 0.8 + 0.2 * sin(uTime * 31.0 + aEm.w * 50.0);
          gl_PointSize = on > 0.001 ? min(1.3 * flick * uScale / max(1.0, -mv.z), 200.0) : 0.0;
          vColor = mix(aEm.rgb, vec3(1.0), 0.55); vOn = on;
        }`,
      fragmentShader: `
        uniform sampler2D uMap; varying vec3 vColor; varying float vOn;
        void main() { float a = texture2D(uMap, gl_PointCoord).a * 2.2 * vOn; if (a < 0.01) discard; gl_FragColor = vec4(vColor * a, a); }`,
    });
    const flares = new THREE.Points(fg, fmat);
    flares.frustumCulled = false;
    flares.renderOrder = 4;
    const grp = new THREE.Group();
    grp.add(pts, flares);
    return { grp, uniforms, mat, fmat, g, fg };
  }, [emitters, per, night]);
  useEffect(() => () => { sys.g.dispose(); sys.fg.dispose(); sys.mat.dispose(); sys.fmat.dispose(); }, [sys]);
  const size = useMemo(() => new THREE.Vector2(), []);
  useFrame((_, dt) => {
    sys.uniforms.uTime.value += Math.min(dt, 0.1);
    gl.getDrawingBufferSize(size);
    const fov = (camera as THREE.PerspectiveCamera).fov ?? 60;
    sys.uniforms.uScale.value = size.y / (2 * Math.tan((fov * Math.PI) / 360));
  });
  if (!emitters.length) return null;
  return <primitive object={sys.grp} />;
}

/* ------------------------------------------------------------------ light on the road (night) */

/**
 * Soft additive pools of light on the asphalt under lamps and projectors: a small grid of the road surface around
 * each light, brightest under it. One draw call for the whole circuit; drawn only in night races.
 */
export function RoadLightPools({ track, pools, color = '#ffd9a0', strength = 0.32, radius = 13 }: { track: BuiltTrack; pools: { x: number; z: number }[]; color?: string; strength?: number; radius?: number }) {
  const mesh = useMemo(() => {
    const pos: number[] = [], col: number[] = [];
    const c = new THREE.Color(color);
    const along = Math.ceil(radius / track.spacing);
    for (const pl of pools) {
      let bi = 0, bd = Infinity;
      for (let i = 0; i < track.n; i++) { const d = (track.px[i] - pl.x) ** 2 + (track.pz[i] - pl.z) ** 2; if (d < bd) { bd = d; bi = i; } }
      if (bd > (radius + 25) ** 2) continue;
      const across = [-1, -0.6, -0.2, 0.2, 0.6, 1];
      const grid: number[][][] = [];
      for (let j = -along; j <= along; j++) {
        const i = ((bi + j) % track.n + track.n) % track.n;
        const lim = track.hw[i] + track.kerbWidth + 1;
        grid.push(across.map((f) => {
          const d = f * lim;
          const x = track.px[i] + track.nx[i] * d, z = track.pz[i] + track.nz[i] * d;
          const y = track.py[i] + bankOffset(track, i, d) + 0.04;
          const k = Math.max(0, 1 - Math.hypot(x - pl.x, z - pl.z) / radius);
          return [x, y, z, k * k * strength];
        }));
      }
      for (let a = 0; a < grid.length - 1; a++) for (let b = 0; b < across.length - 1; b++) {
        const q = [grid[a][b], grid[a + 1][b], grid[a + 1][b + 1], grid[a][b + 1]];
        if (q.every((v) => v[3] < 0.004)) continue;
        for (const idx of [0, 1, 2, 0, 2, 3]) { const v = q[idx]; pos.push(v[0], v[1], v[2]); col.push(c.r * v[3], c.g * v[3], c.b * v[3]); }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, fog: true }));
    m.renderOrder = 2;
    return m;
  }, [track, pools, color, strength, radius]);
  useEffect(() => () => { mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); }, [mesh]);
  return <primitive object={mesh} />;
}
