/**
 * "To'qnashuv debug": every collider of the circuit as red wireframe (1.5 m high), the visible barrier meshes
 * (category wall / fence) as blue outlines, and the track edges (white lines) — so collision and visuals can be
 * compared at a glance. Procedural circuits: their walls are the colliders.
 */
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { BuiltTrack } from './buildTrack';

export function CollisionDebug({ track, model, modelY = 0 }: { track: BuiltTrack; model?: THREE.Object3D | null; modelY?: number }) {
  const objs = useMemo(() => {
    const red: number[] = [];
    const H = track.colliders?.height ?? 1.5;
    const yAt = (x: number, z: number) => {
      let best = 0, bd = Infinity;
      for (let i = 0; i < track.n; i += 4) { const d = (track.px[i] - x) ** 2 + (track.pz[i] - z) ** 2; if (d < bd) { bd = d; best = i; } }
      return track.py[best];
    };
    const quad = (x1: number, z1: number, x2: number, z2: number, y: number) => {
      red.push(x1, y, z1, x2, y, z2, x1, y + H, z1, x2, y + H, z2, x1, y, z1, x1, y + H, z1, x2, y, z2, x2, y + H, z2);
    };
    const c = track.colliders;
    if (c) for (let s = 0; s < c.count; s++) quad(c.ax[s], c.az[s], c.bx[s], c.bz[s], yAt(c.ax[s], c.az[s]));
    else for (const side of [1, -1]) for (let i = 0; i < track.n; i++) {
      const j = (i + 1) % track.n, wi = side > 0 ? track.wallL[i] : track.wallR[i], wj = side > 0 ? track.wallL[j] : track.wallR[j];
      quad(track.px[i] + track.nx[i] * wi * side, track.pz[i] + track.nz[i] * wi * side, track.px[j] + track.nx[j] * wj * side, track.pz[j] + track.nz[j] * wj * side, track.py[i]);
    }
    const white: number[] = [];
    for (const side of [1, -1]) for (let i = 0; i < track.n; i++) {
      const j = (i + 1) % track.n;
      white.push(track.px[i] + track.nx[i] * track.hw[i] * side, track.py[i] + 0.06, track.pz[i] + track.nz[i] * track.hw[i] * side,
        track.px[j] + track.nx[j] * track.hw[j] * side, track.py[j] + 0.06, track.pz[j] + track.nz[j] * track.hw[j] * side);
    }
    const lines = (arr: number[], color: string) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true }));
      l.renderOrder = 20; l.frustumCulled = false;
      return l;
    };
    const blue: THREE.LineSegments[] = [];
    if (model) {
      model.updateMatrixWorld(true);
      const rootInv = model.matrixWorld.clone().invert();   // matrices relative to the model root (placed at modelY)
      model.traverse((o) => {
        const m = o as THREE.Mesh;
        const cat = (m.userData as { category?: string }).category;
        if (!m.isMesh || (cat !== 'wall' && cat !== 'fence')) return;
        const e = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 35), new THREE.LineBasicMaterial({ color: '#3b8cff', depthTest: false, transparent: true, opacity: 0.8 }));
        e.matrixAutoUpdate = false;
        e.matrix.multiplyMatrices(rootInv, m.matrixWorld);
        e.renderOrder = 19; e.frustumCulled = false;
        blue.push(e);
      });
    }
    return { red: lines(red, '#ff2020'), white: lines(white, '#ffffff'), blue };
  }, [track, model]);
  useEffect(() => () => {
    for (const o of [objs.red, objs.white, ...objs.blue]) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); }
  }, [objs]);
  return (
    <group>
      <primitive object={objs.red} />
      <primitive object={objs.white} />
      <group position-y={modelY}>{objs.blue.map((b) => <primitive key={b.uuid} object={b} />)}</group>
    </group>
  );
}
