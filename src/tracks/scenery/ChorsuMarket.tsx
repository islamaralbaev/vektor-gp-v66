import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { Terrain } from '../terrain';
import type { BuiltTrack } from '../buildTrack';
import type { Quality } from '../../game/store';
import { buildChunks, distanceCull, M, merge, part, tintMaterial, TINT, type Item } from './helpers';
import { districtPavilions, districtMarket } from './chorsuDistrict';
import { standBlocked } from './stands/plan';
import { pavilionShell } from './pavilion';
import { chinorFarGeometry, stallGeometry } from './props';

const cloths = ['#5c9a91', '#b66b4b', '#ddc497', '#45909b', '#987153'];

function awningGeometry() {
  const parts = [
    part(new THREE.BoxGeometry(1, 0.032, 1), TINT, M(0, 0.86, 0, 0, 0, 0.035)),
    part(new THREE.BoxGeometry(1, 0.044, 0.08), '#d8caaa', M(0, 0.8, 0.46)),
    part(new THREE.BoxGeometry(0.90, 0.22, 0.65), '#987653', M(0, 0.11, 0)),
  ];
  for (const x of [-0.46, 0, 0.46]) for (const z of [-0.41, 0.41])
    parts.push(part(new THREE.BoxGeometry(0.016, 0.83, 0.023), '#685a48', M(x, 0.415, z)));
  return merge(parts);
}

export function ChorsuMarket({ track, terrain, quality }: { track: BuiltTrack; terrain: Terrain; quality: Quality }) {
  const { camera } = useThree();
  const scene = useMemo(() => {
    const group = new THREE.Group();
    group.name = 'Chorsu market and park';
    const mats = [
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.61 }),
      tintMaterial({ rough: 0.9 }),
      new THREE.MeshStandardMaterial({ color: '#bdb1a1', roughness: 1 }),
      new THREE.MeshStandardMaterial({ color: '#d3ba91', roughness: 0.88 }),
      new THREE.MeshStandardMaterial({ color: '#886848', roughness: 0.95 }),
    ];
    const dome = pavilionShell(quality === 'low' ? 48 : 72);
    const support = new THREE.CylinderGeometry(0.53, 0.79, 1, 8).translate(0, 0.5, 0);
    const capitals = new THREE.BoxGeometry(1.8, 0.55, 1.8);
    const slab = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const awning = awningGeometry(), stall = stallGeometry('fruit'), tree = chinorFarGeometry();
    const geometries = [dome, support, capitals, slab, awning, stall, tree];
    const supports: Item[] = [], drums: Item[] = [], crownItems: Item[] = [], paved: Item[] = [];
    const capItems: Item[] = [];
    for (const p of districtPavilions(track)) {
      const y = terrain.heightAt(p.x, p.z);
      crownItems.push({ x: p.x, y, z: p.z, yaw: 0, s: [p.radius, p.height, p.radius] });
      const take = p.radius >= 40 ? 28 : 20;
      for (let j = 0; j < take; j++) {
        const angle = 2 * Math.PI * j / take;
        const x = p.x + Math.cos(angle) * p.radius * 0.994;
        const z = p.z + Math.sin(angle) * p.radius * 0.994;
        const floor = terrain.heightAt(x, z) - 0.15;
        const h = y + 0.251 * p.height - floor;
        supports.push({ x, z, y: floor, yaw: angle, s: [1, Math.max(1.5, h), 1] });
        capItems.push({ x, z, y: y + 0.251 * p.height, yaw: angle });
      }
    }
    const lots = districtMarket(track).filter((l) => !standBlocked(track, l.x, l.z, Math.hypot(l.width, l.depth) / 2));
    const awnings: Item[] = [], stalls: Item[] = [], trees: Item[] = [], benches: Item[] = [];
    lots.forEach((p, i) => {
      const y = terrain.heightAt(p.x, p.z);
      const item: Item = { x: p.x, z: p.z, y, yaw: p.yaw };
      switch (p.kind) {
        case 'awning': awnings.push({ ...item, s: [p.width, i % 3 === 0 ? 4.6 : 3.7, p.depth], color: cloths[i % cloths.length] }); break;
        case 'stall': if (quality !== 'low' || i % 3 !== 0) stalls.push({ ...item, color: cloths[i % cloths.length] }); break;
        case 'service': drums.push({ ...item, s: [p.width, 3.2, p.depth] }); break;
        case 'tree': trees.push({ ...item, s: 0.66 + (i % 8) * 0.043 }); break;
        case 'bench': benches.push({ ...item, y: y + 0.14, s: [p.width, 0.35, p.depth] }); break;
        case 'walkway': paved.push({ ...item, y: y + 0.02, s: [p.width, 0.08, p.depth] }); break;
      }
    });
    const domes = buildChunks(dome, mats[0], crownItems, 1, quality === 'high');
    domes.name = 'Three market pavilions';
    const props = buildChunks(stall, mats[1], stalls, 12);
    group.add(domes, buildChunks(support, mats[3], supports, 28), buildChunks(capitals, mats[3], capItems, 28),
      buildChunks(awning, mats[1], awnings, 12), buildChunks(slab, mats[3], drums, 8), props,
      buildChunks(slab, mats[2], paved, 16), buildChunks(tree, mats[1], trees, 12), buildChunks(slab, mats[4], benches, 16));
    return { group, props, mats, geometries };
  }, [track, terrain, quality]);

  useEffect(() => () => {
    scene.group.traverse((object) => { if (object instanceof THREE.InstancedMesh) object.dispose(); });
    scene.geometries.forEach((geometry) => geometry.dispose());
    scene.mats.forEach((material) => material.dispose());
  }, [scene]);
  const frame = useRef(0);
  useFrame(() => {
    if (frame.current++ % 10 === 0) distanceCull(scene.props, camera.position, quality === 'low' ? 160 : 320);
  });
  return <primitive object={scene.group} />;
}
