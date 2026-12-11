/**
 * v55 night lighting that actually lights things: a few real point lights are moved to the street lamps nearest the
 * camera (fading out of a lamp that falls behind and into the next one), so cars, barriers and the asphalt under each
 * lamp are lit and the stretches between lamps stay dim. Only for night races. Lights: Low 2, Medium 4, High 6
 * (constant count — no shader recompiles while driving).
 */
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { BuiltTrack } from '../buildTrack';
import type { Quality } from '../../game/store';
import { lampSpots } from './Trackside';

export function NightLights({ track, quality }: { track: BuiltTrack; quality: Quality }) {
  const count = { low: 2, medium: 4, high: 6 }[quality];
  const heads = useMemo(() => lampSpots(track, true).map(({ item }) => {
    // the lamp head sits 6.85 m up on a 1.3 m arm over the road side (the lamp's local +z, turned by its yaw)
    return new THREE.Vector3(item.x + Math.sin(item.yaw ?? 0) * 1.3, item.y + 6.7, item.z + Math.cos(item.yaw ?? 0) * 1.3);
  }), [track]);
  const lights = useMemo(() => Array.from({ length: count }, () => {
    const l = new THREE.PointLight('#ffd9a8', 0, 42, 1.6);
    l.userData.lamp = -1; l.userData.want = 0;
    return l;
  }), [count]);
  const group = useMemo(() => { const g = new THREE.Group(); lights.forEach((l) => g.add(l)); return g; }, [lights]);
  const near = useRef<number[]>([]);
  const t = useRef(0);
  useFrame(({ camera }, dt) => {
    t.current += dt;
    if (t.current > 0.2) {
      t.current = 0;
      // the nearest lamps to the camera (a little ahead counts more)
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      const scored: { k: number; d: number }[] = [];
      for (let k = 0; k < heads.length; k++) {
        const h = heads[k];
        const dx = h.x - camera.position.x, dz = h.z - camera.position.z;
        const d = Math.hypot(dx, dz) - 0.35 * (dx * fwd.x + dz * fwd.z);
        if (d < 160) scored.push({ k, d });
      }
      scored.sort((a, b) => a.d - b.d);
      near.current = scored.slice(0, count).map((x) => x.k);
      // lights keep their lamp if still wanted; free lights move to the lamps that have none
      const taken = new Set(lights.map((l) => l.userData.lamp as number));
      for (const l of lights) l.userData.want = near.current.includes(l.userData.lamp) ? 1 : 0;
      for (const k of near.current) {
        if (taken.has(k)) continue;
        const free = lights.find((l) => l.userData.want === 0 && l.intensity < 1);
        if (!free) break;
        free.userData.lamp = k; free.userData.want = 1; free.position.copy(heads[k]); taken.add(k);
      }
    }
    // fade (no popping)
    const target = 380;
    for (const l of lights) {
      const goal = l.userData.want ? target : 0;
      l.intensity += (goal - l.intensity) * Math.min(1, dt * 4);
    }
  });
  return <primitive object={group} />;
}
