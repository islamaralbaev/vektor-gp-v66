/**
 * v61 — the race side of the 2026 safety lights (src/cars/carLights.ts): what each car's lights must show (from
 * race control, the tyres, the MGU-K, the car's speed / attitude) and the glow ("halo") of every lit LED — ONE
 * instanced billboard mesh for all cars (one draw call), bigger at night and on a wet track.
 */
import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { Session } from './session';
import type { RaceCar } from './race';
import { inLimiterZone, inPitLane } from './pit';
import { makeHaloMesh, type CarLeds, type LightInput, type LightState } from '../cars/carLights';
import { useGame } from './store';

/** night / wet, set by the scene (the car views read it) */
export const lightEnv = { night: false, wet: false };
/** the lit state of every car shown this frame (filled by each car view, read by the halos) */
export const litCars = new Map<RaceCar, { leds: CarLeds; st: LightState; root: THREE.Object3D }>();

const inputs = new WeakMap<RaceCar, LightInput>();
/** the lights' inputs for one car (one record per car, refilled: no garbage) */
export function lightInputOf(s: Session, rc: RaceCar): LightInput {
  let i = inputs.get(rc);
  if (!i) { i = {} as LightInput; inputs.set(rc, i); }
  const c = rc.car, rcl = s.rc, t = s.track;
  const kmh = Math.abs(c.u) * 3.6;
  const inPit = !!t.pit && (inPitLane(t, c) || !!rc.svc || !!rc.lift || !!rc.scripted || (rc === s.player && s.pitPhase !== 'track'));
  i.neutral = !!rcl && (rcl.state === 'vsc' || rcl.state === 'vscEnd' || rcl.state === 'sc' || rcl.state === 'scIn');
  i.doubleYellow = !!rcl && rcl.yellowAt(c.s) >= 2;
  i.limiter = !!t.pit && inLimiterZone(t, c);
  i.engineOff = rc.damage.retired && !rc.cleared;
  i.wetTyre = rc.tyres.compound === 'inter' || rc.tyres.compound === 'wet';
  i.deployKw = c.deployKw; i.harvestKw = c.harvestKw;
  // full power = what the selected energy mode deploys below the high-speed derate (the derate / an empty battery
  // = "reduced power")
  const modes = rc.spec.energy?.modes;
  const share = modes?.[c.hybridActive ? 3 : c.energyMode]?.share ?? 1;
  i.fullKw = (rc.spec.hybridPower ?? 350000) * share / 1000;
  i.throttle = c.throttle;
  i.speedKmh = kmh;
  // spun: facing more than ~60° off the track direction, or a hard hit in the last 8 s
  const hT = Math.atan2(t.tx[c.trackIdx], t.tz[c.trackIdx]);
  let dy = c.yaw - hT; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
  const hit = rc.damage.last && s.wallTime - rc.damage.last.at < 8 && rc.damage.last.g > 3;
  i.spun = Math.abs(dy) > 1.05 || !!hit;
  i.stoppedOnTrack = !inPit && kmh < 5 && !!s.race && s.race.phase === 'racing' && !rc.finished;
  const grid = !!s.race && (s.race.phase === 'grid' || s.race.phase === 'lights');
  i.startNeutral = grid && c.gear === 0;
  i.inPit = inPit;
  return i;
}

const MAX = 24 * 5;
const RED = new THREE.Color('#ff3020'), AMB = new THREE.Color('#ffb020');
const v = new THREE.Vector3(), fwd = new THREE.Vector3(), toCam = new THREE.Vector3(), m4 = new THREE.Matrix4();

/** the glow of every lit LED: one instanced mesh, one draw call */
export function CarLightHalos({ session, night }: { session: Session; night: boolean }) {
  const { camera } = useThree();
  const wet = useGame((s) => s.settings.weather === 'wet');
  const h = useMemo(() => makeHaloMesh(MAX), []);
  useEffect(() => { lightEnv.night = night; lightEnv.wet = wet; }, [night, wet]);
  useEffect(() => () => { h.mesh.geometry.dispose(); (h.mesh.material as THREE.Material).dispose(); litCars.clear(); }, [h]);
  useFrame(() => {
    const arr = h.halo.array as Float32Array;
    const k = (night ? 1.9 : 1) * (wet ? 1.35 : 1);
    const gain = night ? 1.5 : 0.8;
    let n = 0;
    for (const [rc, e] of litCars) {
      if (!session.cars.includes(rc) || rc.gone || rc.cleared || !e.root.visible) { litCars.delete(rc); continue; }
      if (!e.st.rear && !e.st.amber) continue;
      e.root.updateWorldMatrix(true, false);   // (the root alone: the anchors below update their own chain)
      fwd.set(0, 0, 1).transformDirection(e.root.matrixWorld);
      e.leds.anchors.forEach((a, j) => {
        const red = j < 3;
        if (red ? !e.st.rear : !e.st.amber) return;
        if (!red && e.leds.last.length > 3 && e.leds.last[3 + (j - 3)] === '1') return;   // mirror knocked off
        if (n >= MAX) return;
        a.getWorldPosition(v);
        toCam.copy(camera.position).sub(v);
        const dist = toCam.length();
        toCam.divideScalar(dist || 1);
        // red seen from behind, amber from the front / side
        const face = red ? -fwd.dot(toCam) : fwd.dot(toCam) + 0.35;
        if (face <= 0.02) return;
        const f = Math.min(1, face * 1.6) * gain;
        const c = red ? RED : AMB;
        // a minimum size on screen so the light still reads far away
        const size = (j === 0 ? 0.45 : red ? 0.4 : 0.3) * k * Math.max(1, dist / 90);
        m4.makeTranslation(v.x, v.y, v.z);
        h.mesh.setMatrixAt(n, m4);
        arr[n * 4] = c.r * f; arr[n * 4 + 1] = c.g * f; arr[n * 4 + 2] = c.b * f; arr[n * 4 + 3] = size;
        n++;
      });
    }
    h.mesh.count = n;
    if (n) { h.mesh.instanceMatrix.needsUpdate = true; h.halo.needsUpdate = true; }
  });
  return <primitive object={h.mesh} />;
}
