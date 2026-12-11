/** Flock of pigeons that bursts into the air when a car passes the hairpin plaza. */
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { birdGeometry } from './props';
import { rng } from './helpers';
import { getSession } from '../../game/session';
import { playPigeons } from '../../audio/engineAudio';

export function Pigeons({ x, y, z, count }: { x: number; y: number; z: number; count: number }) {
  const { mesh, birds } = useMemo(() => {
    const r = rng(17);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9 });
    const mesh = new THREE.InstancedMesh(birdGeometry(), mat, count);
    const birds = Array.from({ length: count }, () => {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 16;
      return { hx: x + Math.cos(a) * d, hz: z + Math.sin(a) * d, yaw: r() * 6.28, ang: a, phase: r() * 6.28, delay: r() * 0.6, height: 14 + r() * 22, radius: 18 + r() * 20, speed: 0.35 + r() * 0.3 };
    });
    mesh.frustumCulled = false;
    return { mesh, birds };
  }, [x, z, count]);
  const st = useRef({ t: -1, dirty: true, cool: 0 });
  const m = useMemo(() => new THREE.Matrix4(), []);
  const q = useMemo(() => new THREE.Quaternion(), []);
  const p = useMemo(() => new THREE.Vector3(), []);
  const sc = useMemo(() => new THREE.Vector3(), []);
  const e = useMemo(() => new THREE.Euler(), []);
  const DUR = 11;
  useFrame((_, dt) => {
    const s = getSession();
    const S = st.current;
    if (s && S.t < 0 && S.cool <= 0) {
      const d = Math.hypot(s.render.x - x, s.render.z - z);
      if (d < 75 && Math.abs(s.car.u) > 6) { S.t = 0; S.cool = DUR + 6; playPigeons(); }
    }
    S.cool -= dt;
    if (S.t < 0 && !S.dirty) return;
    const flying = S.t >= 0;
    if (flying) S.t += dt;
    if (S.t > DUR) { S.t = -1; }
    birds.forEach((b, k) => {
      const tt = Math.max(0, S.t - b.delay);
      const f = flying ? Math.min(1, tt / (DUR - 1)) : 0;
      const lift = Math.sin(Math.PI * f);
      const ang = b.ang + tt * b.speed;
      const rad = (1 - lift) * Math.hypot(b.hx - x, b.hz - z) + lift * b.radius;
      const px = flying ? x + Math.cos(ang) * rad : b.hx;
      const pz = flying ? z + Math.sin(ang) * rad : b.hz;
      p.set(px, y + 0.12 + lift * b.height, pz);
      const yaw = flying ? -ang : b.yaw + Math.sin(performance.now() * 0.001 + b.phase) * 0.3;
      q.setFromEuler(e.set(0, yaw, 0));
      const flap = flying && lift > 0.02 ? 1 + 0.7 * Math.sin(tt * 26 + b.phase) : 0.25;
      sc.set(flap, 1, 1);
      m.compose(p, q, sc);
      mesh.setMatrixAt(k, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    S.dirty = flying;
  });
  return <primitive object={mesh} />;
}
