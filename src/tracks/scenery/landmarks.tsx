/** Hand-built landmark buildings of the stylised Chorsu district. */
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { Landmark } from '../types';
import type { Terrain } from '../terrain';
import { majolicaTex, majolicaHiTex, brickHiTex, portalTex, arcadeTex, nicheTex, textTex, normalFrom } from '../textures';

const cloneTex = (t: THREE.Texture, rx: number, ry: number) => { const c = t.clone(); c.needsUpdate = true; c.wrapS = c.wrapT = THREE.RepeatWrapping; c.repeat.set(rx, ry); return c; };

/** Glazed tile / brick with its normal map, repeated rx × ry. */
function texturedMat(src: THREE.Texture, rx: number, ry: number, opts: { normal: number; invert?: boolean; rough: number; metal?: number; clearcoat?: number; emissive?: THREE.ColorRepresentation; emissiveI?: number }) {
  const map = cloneTex(src, rx, ry);
  const normalMap = cloneTex(normalFrom(src, opts.normal, opts.invert), rx, ry);
  const common = { map, normalMap, roughness: opts.rough, metalness: opts.metal ?? 0 };
  const m = opts.clearcoat
    ? new THREE.MeshPhysicalMaterial({ ...common, clearcoat: opts.clearcoat, clearcoatRoughness: 0.18 })
    : new THREE.MeshStandardMaterial(common);
  m.normalScale.set(0.8, 0.8);
  if (opts.emissive) { m.emissive = new THREE.Color(opts.emissive); m.emissiveMap = map; m.emissiveIntensity = opts.emissiveI ?? 0.4; }
  return m;
}

function useMats(lightsOn: boolean) {
  const mats = useMemo(() => {
    const materials = new Map<string, THREE.Material>();
    const ownedTextures = new Set<THREE.Texture>();
    const get = <T extends THREE.Material>(key: string, create: () => T, ownsTextures = false): T => {
      const cached = materials.get(key);
      if (cached) return cached as T;
      const material = create();
      if (ownsTextures && (material instanceof THREE.MeshStandardMaterial)) {
        if (material.map) ownedTextures.add(material.map);
        if (material.normalMap) ownedTextures.add(material.normalMap);
      }
      materials.set(key, material);
      return material;
    };
    const tile = (rx: number, ry: number, base?: string, line?: string) => get(`tile:${rx}:${ry}:${base}:${line}`,
      () => texturedMat(majolicaHiTex(base, line), rx, ry, {
        normal: 3, invert: true, rough: 0.3, metal: 0.05, clearcoat: 0.55,
        emissive: lightsOn ? '#2bc4d6' : undefined, emissiveI: 0.45,
      }), true);
    return {
      tile,
      tileFlat: (rx: number, ry: number, base?: string, line?: string) => get(`trim:${rx}:${ry}:${base}:${line}`,
        () => new THREE.MeshStandardMaterial({ map: cloneTex(majolicaTex(base, line), rx, ry), roughness: 0.3, metalness: 0.1 }), true),
      brick: (rx: number, ry: number, base?: string) => get(`brick:${rx}:${ry}:${base}`,
        () => texturedMat(brickHiTex(base), rx, ry, { normal: 2.5, invert: true, rough: 0.92 }), true),
      niches: (rx: number, ry: number) => get(`niches:${rx}:${ry}`,
        () => texturedMat(nicheTex(), rx, ry, { normal: 2, invert: true, rough: 0.85 }), true),
      arcade: (rx: number) => get(`arcade:${rx}`,
        () => new THREE.MeshStandardMaterial({ map: cloneTex(arcadeTex(), rx, 1), roughness: 0.88 }), true),
      plaster: get('plaster', () => new THREE.MeshStandardMaterial({ color: '#efe9dc', roughness: 0.9 })),
      silver: get('silver', () => new THREE.MeshStandardMaterial({ color: '#d4dae2', metalness: 0.95, roughness: 0.16, emissive: lightsOn ? '#556' : '#000' })),
      portal: get('portal', () => { const map = portalTex(); const m = new THREE.MeshStandardMaterial({ map, normalMap: normalFrom(map, 2.2), roughness: 0.55, emissive: lightsOn ? '#ffe2b0' : '#000', emissiveMap: map, emissiveIntensity: lightsOn ? 0.35 : 0 }); m.normalScale.set(0.7, 0.7); return m; }),
      dark: get('dark', () => new THREE.MeshStandardMaterial({ color: '#1d2433', roughness: 0.3, metalness: 0.5 })),
      circusGlass: get('circus', () => new THREE.MeshStandardMaterial({ color: '#283b49', emissive: lightsOn ? '#c88b43' : '#000000', emissiveIntensity: 0.65 })),
      white: get('white', () => new THREE.MeshStandardMaterial({ color: '#e9e6df', roughness: 0.7, flatShading: true })),
      roofWhite: get('roof', () => new THREE.MeshStandardMaterial({ color: '#d9dbd8', roughness: 0.5, metalness: 0.35, flatShading: true })),
      dispose() {
        materials.forEach((material) => material.dispose());
        ownedTextures.forEach((texture) => texture.dispose());
      },
    };
  }, [lightsOn]);
  useEffect(() => () => mats.dispose(), [mats]);
  return mats;
}

type Mats = ReturnType<typeof useMats>;

function Dome({ r, y, mats, squash = 0.68, drum = 8, base }: { r: number; y: number; mats: Mats; squash?: number; drum?: number; base?: THREE.Material }) {
  // smooth: segment count follows the size (big domes 72 × 28), tiles keep ~2 m on the surface
  const seg = Math.min(72, Math.max(32, Math.round(r * 1.6)));
  const domeMat = useMemo(() => mats.tile(Math.max(4, Math.round((Math.PI * r) / 4.5)), Math.max(2, Math.round((r * squash * 1.6) / 4.5))), [mats, r, squash]);
  const drumMat = useMemo(() => base ?? mats.arcade(Math.max(3, Math.round((2 * Math.PI * r) / 10))), [base, r, mats]);
  const trim = useMemo(() => mats.tileFlat(Math.max(6, Math.round(r)), 1, '#163f9a', '#f2b63c'), [mats, r]);
  return (
    <group position-y={y}>
      <mesh position-y={drum / 2} castShadow receiveShadow material={drumMat}>
        <cylinderGeometry args={[r, r, drum, seg]} />
      </mesh>
      <mesh position-y={drum - 0.4} material={trim}>
        <cylinderGeometry args={[r * 1.025, r * 1.025, 1.0, seg, 1, true]} />
      </mesh>
      <mesh position-y={drum + 0.15} rotation-x={Math.PI / 2} material={trim}>
        <torusGeometry args={[r * 1.0, 0.18, 6, seg]} />
      </mesh>
      <mesh position-y={drum} scale={[1, squash, 1]} castShadow material={domeMat}>
        <sphereGeometry args={[r, seg, Math.round(seg / 2.6), 0, Math.PI * 2, 0, Math.PI / 2]} />
      </mesh>
      <mesh position-y={drum + r * squash + 0.8} material={trim}>
        <cylinderGeometry args={[r * 0.08, r * 0.1, 1.6, 16]} />
      </mesh>
      <mesh position-y={drum + r * squash + 2.0} material={mats.silver}>
        <sphereGeometry args={[Math.max(0.35, r * 0.035), 12, 8]} />
      </mesh>
    </group>
  );
}

function Minaret({ h, mats, r = 3.4 }: { h: number; mats: Mats; r?: number }) {
  const brick = useMemo(() => mats.brick(3, Math.round(h / 4)), [mats, h]);
  const tile = useMemo(() => mats.tileFlat(3, 1), [mats]);
  const k = r / 3.4;
  return (
    <group>
      <mesh position-y={h * 0.45} material={brick} castShadow><cylinderGeometry args={[2.3 * k, r, h * 0.9, 20]} /></mesh>
      {[0.42, 0.68].map((f) => <mesh key={f} position-y={h * f} material={tile}><cylinderGeometry args={[(2.9 - f) * k, (3.0 - f) * k, 1.4, 20]} /></mesh>)}
      <mesh position-y={h * 0.86} material={brick}><cylinderGeometry args={[3.6 * k, 2.6 * k, 1.6, 20]} /></mesh>
      <mesh position-y={h * 0.92} material={tile}><cylinderGeometry args={[2.1 * k, 2.2 * k, 3, 16]} /></mesh>
      <mesh position-y={h * 0.96} material={tile}><sphereGeometry args={[2.2 * k, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
    </group>
  );
}

export function Landmarks({ items, terrain, lightsOn }: { items: Landmark[]; terrain: Terrain; lightsOn: boolean }) {
  const mats = useMats(lightsOn);
  return (
    <group>
      {items.map((l, k) => {
        const y = terrain.heightAt(l.x, l.z);
        const pos: [number, number, number] = [l.x, y, l.z];
        const rot = l.rot ?? 0;
        const r = (l.radius as number) ?? 10;
        switch (l.kind) {
          case 'mainDome':
            return <group key={k} position={pos}><Dome r={r} y={0} mats={mats} drum={12} squash={(l.squash as number) ?? 0.7} /></group>;
          case 'smallDome':
            return <group key={k} position={pos}><Dome r={r} y={0} mats={mats} drum={5} squash={0.78} /></group>;
          case 'madrasah':
            return <Madrasah key={k} pos={pos} rot={rot} mats={mats} />;
          case 'silverMosque':
            return <SilverMosque key={k} pos={pos} rot={rot} mats={mats} />;
          case 'circus':
            return <Circus key={k} pos={pos} r={r} mats={mats} />;
          case 'imamComplex':
            return <ImamComplex key={k} pos={pos} rot={rot} mats={mats} />;
          case 'metro':
            return <Metro key={k} pos={pos} rot={rot} mats={mats} lightsOn={lightsOn} station={typeof l.station === 'string' ? l.station : undefined} />;
          default:
            return null;
        }
      })}
    </group>
  );
}

function Madrasah({ pos, rot, mats }: { pos: [number, number, number]; rot: number; mats: Mats }) {
  const brick = useMemo(() => mats.brick(18, 3), [mats]);
  const brickTall = useMemo(() => mats.brick(5, 8), [mats]);
  const band = useMemo(() => mats.tile(24, 1), [mats]);
  const nichesFront = useMemo(() => mats.niches(3, 1), [mats]);
  const nichesSide = useMemo(() => mats.niches(6, 1), [mats]);
  const frame = useMemo(() => mats.tileFlat(8, 1, '#163f9a', '#1fa3b4'), [mats]);
  return (
    <group position={pos} rotation-y={rot}>
      {/* plinth and the main block */}
      <mesh position={[0, 0, 0]} receiveShadow material={brick}><boxGeometry args={[78, 4, 54]} /></mesh>
      <mesh position={[0, 7, 0]} castShadow receiveShadow material={brick}><boxGeometry args={[70, 11, 46]} /></mesh>
      <mesh position={[0, 12.8, 0]} material={band}><boxGeometry args={[70.4, 1.2, 46.4]} /></mesh>
      {/* two tiers of arched, tile-framed niches on the front wings and both sides (3 cm proud of the brick) */}
      {[-1, 1].map((sx) => <mesh key={'f' + sx} position={[sx * 24.5, 7, 23.03]} material={nichesFront}><planeGeometry args={[21, 11]} /></mesh>)}
      {[-1, 1].map((sx) => <mesh key={'s' + sx} position={[sx * 35.03, 7, 0]} rotation-y={sx * Math.PI / 2} material={nichesSide}><planeGeometry args={[44, 11]} /></mesh>)}
      {/* pishtaq: 20 m portal, tile frame around a deep mosaic arch */}
      <mesh position={[0, 11, 25]} castShadow material={brickTall}><boxGeometry args={[27, 22, 5]} /></mesh>
      <mesh position={[0, 21.4, 25]} material={band}><boxGeometry args={[27.4, 1.2, 5.4]} /></mesh>
      <mesh position={[0, 11, 27.53]} material={frame}><planeGeometry args={[25, 20]} /></mesh>
      <mesh position={[0, 10.4, 27.56]} material={mats.portal}><planeGeometry args={[21.5, 18.6]} /></mesh>
      {/* guldasta corner towers with tile caps */}
      {[-1, 1].map((sx) => (
        <group key={sx} position={[sx * 34, 1.5, 22]}>
          <mesh position-y={8} material={brickTall} castShadow><cylinderGeometry args={[2.2, 2.6, 16, 20]} /></mesh>
          <mesh position-y={12} material={band}><cylinderGeometry args={[2.32, 2.36, 1, 20]} /></mesh>
          <mesh position-y={16.2} material={band}><sphereGeometry args={[2.4, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
        </group>
      ))}
      {[-14, 14].map((x) => <group key={x} position={[x, 12.5, -6]}><Dome r={6} y={0} mats={mats} drum={3} squash={0.85} base={brick} /></group>)}
    </group>
  );
}

function SilverMosque({ pos, rot, mats }: { pos: [number, number, number]; rot: number; mats: Mats }) {
  const brick = useMemo(() => mats.brick(8, 2, '#d9c7a6'), [mats]);
  const arcade = useMemo(() => mats.arcade(4), [mats]);
  return (
    <group position={pos} rotation-y={rot}>
      <mesh position={[0, 4.5, 0]} castShadow receiveShadow material={mats.plaster}><boxGeometry args={[34, 9, 34]} /></mesh>
      <mesh position={[0, 9.4, 0]} material={brick}><boxGeometry args={[35, 0.8, 35]} /></mesh>
      {/* arcaded portico in front */}
      <mesh position={[0, 3.4, 19]} material={mats.plaster} castShadow><boxGeometry args={[30, 6.8, 4]} /></mesh>
      <mesh position={[0, 3.2, 21.03]} material={arcade}><planeGeometry args={[28, 5.6]} /></mesh>
      <mesh position={[0, 7, 21.2]} material={brick}><boxGeometry args={[30.4, 0.6, 0.6]} /></mesh>
      <mesh position={[0, 8, 17.03]} material={mats.portal}><planeGeometry args={[11, 9]} /></mesh>
      {/* drum + smooth silver dome with a crescent-free finial */}
      <mesh position={[0, 12, 0]} material={mats.plaster}><cylinderGeometry args={[10, 10.4, 5, 64]} /></mesh>
      <mesh position={[0, 14.5, 0]} scale={[1, 0.85, 1]} material={mats.silver} castShadow><sphereGeometry args={[10, 64, 24, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
      <mesh position={[0, 23.6, 0]} material={mats.silver}><cylinderGeometry args={[0.12, 0.2, 2.4, 10]} /></mesh>
      <mesh position={[0, 25, 0]} material={mats.silver}><sphereGeometry args={[0.45, 12, 8]} /></mesh>
      {/* two minarets at the front corners */}
      {[-1, 1].map((sx) => <group key={sx} position={[sx * 19.5, 0, 19]}><Minaret h={38} mats={mats} r={2.6} /></group>)}
    </group>
  );
}

function Circus({ pos, r, mats }: { pos: [number, number, number]; r: number; mats: Mats }) {
  const fins = useMemo(() => {
    const g = new THREE.BoxGeometry(0.7, 14, 2.2);
    const m = new THREE.InstancedMesh(g, mats.white, 44);
    const mat = new THREE.Matrix4();
    for (let k = 0; k < 44; k++) {
      const a = (k / 44) * Math.PI * 2;
      mat.makeRotationY(-a).setPosition(Math.cos(a) * (r + 0.9), 7, Math.sin(a) * (r + 0.9));
      m.setMatrixAt(k, mat);
    }
    m.castShadow = true;
    return m;
  }, [mats, r]);
  useEffect(() => () => { fins.geometry.dispose(); fins.dispose(); }, [fins]);
  const R = r / Math.sin(Math.PI * 0.33);
  return (
    <group position={pos}>
      <mesh position-y={6.5} material={mats.white} castShadow receiveShadow><cylinderGeometry args={[r, r, 13, 44]} /></mesh>
      <mesh position-y={10} material={mats.circusGlass}><cylinderGeometry args={[r + 0.3, r + 0.3, 3, 44, 1, true]} /></mesh>
      <primitive object={fins} />
      <mesh position-y={13 - R * Math.cos(Math.PI * 0.33)} material={mats.roofWhite} castShadow><sphereGeometry args={[R, 36, 6, 0, Math.PI * 2, 0, Math.PI * 0.33]} /></mesh>
    </group>
  );
}

function ImamComplex({ pos, rot, mats }: { pos: [number, number, number]; rot: number; mats: Mats }) {
  const brick = useMemo(() => mats.brick(22, 3, '#cfae80'), [mats]);
  const band = useMemo(() => mats.tile(30, 1), [mats]);
  return (
    <group position={pos} rotation-y={rot}>
      <mesh position={[0, 6.5, 0]} castShadow receiveShadow material={brick}><boxGeometry args={[92, 13, 36]} /></mesh>
      <mesh position={[0, 13.4, 0]} material={band}><boxGeometry args={[92.4, 1.2, 36.4]} /></mesh>
      <mesh position={[0, 12, 19.5]} material={brick} castShadow><boxGeometry args={[26, 24, 4]} /></mesh>
      <mesh position={[0, 12, 21.55]} material={mats.portal}><planeGeometry args={[26, 24]} /></mesh>
      {[-24, 24].map((x) => <group key={x} position={[x, 13.6, -4]}><Dome r={11} y={0} mats={mats} drum={6} squash={0.8} base={brick} /></group>)}
      {[-42, 42].map((x) => <group key={x} position={[x, 0, 16]}><Minaret h={54} mats={mats} /></group>)}
    </group>
  );
}

function Metro({ pos, rot, mats, lightsOn, station }: { pos: [number, number, number]; rot: number; mats: Mats; lightsOn: boolean; station?: string }) {
  const band = useMemo(() => mats.tileFlat(8, 1, '#1b3f9e', '#1fa3b4'), [mats]);
  const sign = useMemo(() => textTex('M', '#1b3f9e', '#ffffff', '#1fa3b4'), []);
  const name = useMemo(() => station ? textTex(station, '#134651', '#ffffff', '#1fa3b4') : undefined, [station]);
  return (
    <group position={pos} rotation-y={rot}>
      <mesh position={[0, 2.4, 0]} material={mats.plaster} castShadow receiveShadow><boxGeometry args={[20, 4.8, 10]} /></mesh>
      <mesh position={[0, 5.0, 0]} material={band}><boxGeometry args={[21, 0.9, 11]} /></mesh>
      <mesh position={[0, 5.6, 0]} material={mats.plaster}><boxGeometry args={[22, 0.3, 12]} /></mesh>
      <mesh position={[0, 2.4, 5.02]} material={mats.portal}><planeGeometry args={[7, 4.6]} /></mesh>
      {name && <mesh position={[0, 5.02, 5.52]}><planeGeometry args={[12, 0.72]} /><meshBasicMaterial map={name} /></mesh>}
      <group position={[12.5, 0, 4]}>
        <mesh position-y={2.6} material={mats.dark}><boxGeometry args={[0.2, 5.2, 0.2]} /></mesh>
        <mesh position-y={5.6}><boxGeometry args={[1.6, 1.6, 0.2]} /><meshBasicMaterial map={sign} color={lightsOn ? '#ffffff' : '#d8d8d8'} /></mesh>
      </group>
    </group>
  );
}
