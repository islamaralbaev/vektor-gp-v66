/**
 * React access to THE car: load the GLB (drei useGLTF + Draco), build a CarInstance, dispose it when it
 * is replaced. <CarModel> is the drop-in component for the garage, the Car Builder and replays; the race
 * view drives instances directly every frame (see DriveScene).
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import type * as THREE from 'three';
import { DRACO_PATH, carUrl, type CarLod, type CarModelId } from './carConfig';
import { createCar, animateCar, type CarInstance, type CarOptions } from './carModel';
import type { CarBuild } from './build';

/** The loaded GLB scene for one LOD (suspends while loading). */
export function useCarGltf(lod: CarLod, model: CarModelId = 'v2'): THREE.Object3D {
  return (useGLTF(carUrl(model, lod), DRACO_PATH) as unknown as { scene: THREE.Object3D }).scene;
}

/** All three LODs of one car version (the race view switches between them). */
export function useCarGltfs(model: CarModelId = 'v2'): [THREE.Object3D, THREE.Object3D, THREE.Object3D] {
  return [useCarGltf(0, model), useCarGltf(1, model), useCarGltf(2, model)];
}

export function preloadCar(lods: CarLod[] = [0, 1, 2], models: CarModelId[] = ['v2']) {
  for (const m of models) for (const l of lods) useGLTF.preload(carUrl(m, l), DRACO_PATH);
}

/** Build (and dispose on change) one car instance. `deps` decide when the geometry is rebuilt. */
export function useCarInstance(build: CarBuild, lod: CarLod, opts: Omit<CarOptions, 'lod'>, deps: unknown[] = []): CarInstance {
  const scene = useCarGltf(lod, build.model);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const inst = useMemo(() => createCar(scene, build, { ...opts, lod }), [scene, lod, ...deps]);
  useEffect(() => () => inst.dispose(), [inst]);
  return inst;
}

/** A car on display (garage, studio, replays): idles with a gentle steer, repaints when the livery changes. */
export function CarModel({ build, lod, physical, shadows, steer = 0, onInstance }: {
  build: CarBuild; lod: CarLod; physical?: boolean; shadows?: boolean; steer?: number; onInstance?: (c: CarInstance) => void;
}) {
  const inst = useCarInstance(build, lod, { physical, shadows }, [physical, shadows]);
  useEffect(() => { inst.repaint(build); }, [inst, build]);
  useEffect(() => { onInstance?.(inst); }, [inst, onInstance]);
  const t = useRef(0);
  useFrame((_, dt) => {
    t.current += dt;
    animateCar(inst, { steer: steer + Math.sin(t.current * 0.6) * 0.1, speed: 0, yawRate: 0, lockF: 0, lockR: 0, spin: 0, ax: 0, ay: 0, dt: Math.min(dt, 0.1) });
  });
  return <primitive object={inst.root} />;
}
