import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Session } from './session';
import type { RaceCar } from './race';
import { boxPose, garagePose, dsAlong, inPitLane, serviceAt, type PitBox } from './pit';
import { TEAMS } from '../data/teams';
import { mechanicGeometry } from '../tracks/scenery/Garage';
import { tintMaterial } from '../tracks/scenery/helpers';
import { garageColor } from '../tracks/garageColors';

/**
 * Race pit crews: 16 mechanics per pit box in use. They wait inside their team's garage, walk out to the box marker
 * when a car of that team comes down the pit lane (≤ 150 m before the box), do the stop (3 men per wheel — gun,
 * old wheel off, new wheel on — front and rear jack, a stabiliser, the lollipop / release man) and walk back
 * after the car has left. The new wheels are carried out, the old ones carried back.
 *
 * Car-local frame for the work spots: +z forward along the car, +x to the car's left.
 */
const N = 16;
const MAX_CREWS = 6;
const FW = 1.75, RW = -1.6, SIDE = 1.25;
/** [x, z, yaw] — yaw so each man faces his work */
const WORK: [number, number, number][] = [];
for (const z of [FW, RW]) for (const sd of [1, -1]) {
  const face = sd > 0 ? -Math.PI / 2 : Math.PI / 2;
  WORK.push([sd * SIDE, z, face]);                // wheel gun
  WORK.push([sd * (SIDE + 0.45), z + 0.75, face]); // old wheel off
  WORK.push([sd * (SIDE + 0.45), z - 0.75, face]); // new wheel on
}
WORK.push([0, 3.7, Math.PI]);      // front jack
WORK.push([0, -3.5, 0]);           // rear jack
WORK.push([-1.0, 0.2, Math.PI / 2]); // stabiliser (right side, by the sidepod)
WORK.push([0.55, 6.2, Math.PI]);   // lollipop / release man, in front of the car
const LOLLI = 15;
/** index of the "wheel off" / "wheel on" man of each wheel */
const OFF = [1, 4, 7, 10], ON = [2, 5, 8, 11];

interface CrewState { box: PitBox; f: number; out: boolean; rc: RaceCar | null; served: boolean; busy: boolean; color: THREE.Color }

export function PitCrews({ session }: { session: Session }) {
  const obj = useMemo(() => {
    const g = new THREE.Group();
    g.name = 'pitCrews';
    const geo = mechanicGeometry();
    const men = new THREE.InstancedMesh(geo, tintMaterial({ rough: 0.8 }), N * MAX_CREWS);
    men.frustumCulled = false;
    men.castShadow = true;
    const white = new THREE.Color('#ffffff');
    for (let k = 0; k < N * MAX_CREWS; k++) men.setColorAt(k, white);
    // the wheels carried by the crew: 4 new (until fitted), 4 old (after they come off)
    const tyreGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.36, 18).rotateZ(Math.PI / 2);
    const tyres = new THREE.InstancedMesh(tyreGeo, new THREE.MeshStandardMaterial({ color: '#16171a', roughness: 0.9 }), 8 * MAX_CREWS);
    tyres.frustumCulled = false;
    // the lollipops: pole + round sign (red while the work goes on, green to release)
    const lollis = Array.from({ length: MAX_CREWS }, () => {
      const l = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.6, 8).rotateX(Math.PI / 2 - 0.25).translate(0, 1.15, -0.75), new THREE.MeshStandardMaterial({ color: '#d8dde3' }));
      const mat = new THREE.MeshBasicMaterial({ color: '#e1261c', side: THREE.DoubleSide });
      const sign = new THREE.Mesh(new THREE.CircleGeometry(0.32, 24), mat);
      sign.position.set(0, 1.0, -1.5); sign.rotation.y = Math.PI;
      l.add(pole, sign);
      l.userData.mat = mat;
      g.add(l);
      return l;
    });
    g.add(men, tyres);
    return { g, men, tyres, lollis, crews: new Map<number, CrewState>(), last: session.wallTime };
  }, [session]);

  useFrame(() => {
    // the crew walks in session time (stops with the game when paused)
    const now = session.wallTime, dt = Math.max(0, Math.min(2, now - obj.last));
    obj.last = now;
    const t = session.track;
    if (!t.pit || !session.race) { obj.g.visible = false; return; }
    const crews = obj.crews;
    // which boxes are wanted: a team car in the lane before its box, stopped in it, or just leaving
    const want = new Map<number, { box: PitBox; rc: RaceCar }>();
    for (const rc of session.cars) {
      let box: PitBox | null = null;
      if (rc === session.player) {
        box = session.pitBox;
        if (box && !(session.pitPhase === 'service' || (inPitLane(t, rc.car) && dsAlong(t, rc.car.s, box.s) > -6 && dsAlong(t, rc.car.s, box.s) < 150))) box = null;
      } else if (rc.ai?.pit) {
        const p = rc.ai.pit;
        box = p.box;
        if (!(p.phase === 'stop' || (inPitLane(t, rc.car) && dsAlong(t, rc.car.s, box.s) > -6 && dsAlong(t, rc.car.s, box.s) < 150))) box = null;
      }
      if (box) want.set(box.k, { box, rc });
    }
    for (const [k, w] of want) {
      let c = crews.get(k);
      if (!c) {
        if (crews.size >= MAX_CREWS) continue;
        const team = garageColor(TEAMS.find((tm) => tm.id === w.rc.teamId) ?? TEAMS[0]);
        c = { box: w.box, f: 0, out: true, rc: w.rc, served: false, busy: false, color: new THREE.Color(team.primary) };
        crews.set(k, c);
      }
      if (!c.out) { c.served = false; c.busy = false; }
      c.out = true; c.rc = w.rc;
    }
    for (const [k, c] of crews) {
      // served = the stop has been done (the old wheels are carried back, the lollipop stays up and green)
      if (c.rc?.svc) { c.busy = true; c.served = false; } else if (c.busy) { c.busy = false; c.served = true; }
      if (!want.has(k)) c.out = false;
      // walk out in ~1.6 s, back in ~2.4 s
      c.f = Math.max(0, Math.min(1, c.f + (c.out ? dt / 1.6 : -dt / 2.4)));
      if (!c.out && c.f <= 0) crews.delete(k);
    }
    obj.g.visible = crews.size > 0;
    if (!crews.size) return;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    let slot = 0;
    for (const c of crews.values()) {
      const bp = boxPose(t, c.box), gp = garagePose(t, c.box);
      const y = t.py[c.box.i];
      const sv = c.rc?.svc ?? null;
      const st = sv ? serviceAt(sv.t, sv.tyreT, sv.wingT) : null;
      const fitted = st ? st.fitted : c.served;
      const e = c.f * c.f * (3 - 2 * c.f);   // eased walk
      const green = !!st?.green || (c.served && !sv);

      const sB = Math.sin(bp.yaw), cB = Math.cos(bp.yaw), sG = Math.sin(gp.yaw), cG = Math.cos(gp.yaw);
      // the garage's side of the car in its local frame (+x = left)
      const aside = Math.sign((gp.x - bp.x) * cB - (gp.z - bp.z) * sB) || 1;
      for (let n = 0; n < N; n++) {
        const [lx0, lz, la] = WORK[n];
        // released: the jack men and the lollipop man step aside towards the garage (out of the car's way)
        const lx = (n === 12 || n === 13 || n === LOLLI) && green ? lx0 + aside * 2.6 : lx0;
        // work spot (world) and home spot in the garage (two rows facing the lane)
        const wx = bp.x + lx * cB + lz * sB, wz = bp.z - lx * sB + lz * cB;
        const hx0 = ((n % 8) - 3.5) * 0.85, hz0 = 1.2 + Math.floor(n / 8) * 1.1;
        const hx = gp.x + hx0 * cG + hz0 * sG, hz = gp.z - hx0 * sG + hz0 * cG;
        p.set(hx + (wx - hx) * e, y, hz + (wz - hz) * e);
        const walking = c.f > 0.02 && c.f < 0.98;
        const yaw = walking ? (c.out ? Math.atan2(wx - hx, wz - hz) : Math.atan2(hx - wx, hz - wz)) : c.f >= 0.98 ? bp.yaw + la : gp.yaw;
        m.compose(p, q.setFromAxisAngle(up, yaw), one);
        const id = slot * N + n;
        obj.men.setMatrixAt(id, m);
        obj.men.setColorAt(id, n === LOLLI ? c.color.clone().multiplyScalar(0.6) : c.color);
        // carried wheels: in front of the man, at hip height
        const wi = ON.indexOf(n), oi = OFF.indexOf(n);
        if (wi >= 0 || oi >= 0) {
          const ti = slot * 8 + (wi >= 0 ? wi : 4 + oi);
          const show = wi >= 0 ? !fitted : fitted;
          const fx = Math.sin(yaw), fz = Math.cos(yaw);
          m.compose(new THREE.Vector3(p.x + fx * 0.42, y + (show ? 0.62 : -50), p.z + fz * 0.42), q.setFromAxisAngle(up, yaw), one);
          obj.tyres.setMatrixAt(ti, m);
        }
      }
      // the lollipop: held out in front of the car; up and green to release
      const l = obj.lollis[slot];
      const lm = WORK[LOLLI], lmx = lm[0] + (green ? aside * 2.6 : 0);
      const lx = bp.x + lmx * cB + lm[1] * sB, lz = bp.z - lmx * sB + lm[1] * cB;
      const hx = gp.x, hz = gp.z;
      l.visible = true;
      l.position.set(hx + (lx - hx) * e, y, hz + (lz - hz) * e);
      l.rotation.set(0, bp.yaw, 0);
      (l.userData.mat as THREE.MeshBasicMaterial).color.set(green ? '#21c25a' : '#e1261c');
      l.rotateZ(green ? 1.1 : 0);
      slot++;
    }
    // hide the unused slots
    for (let s = slot; s < MAX_CREWS; s++) {
      obj.lollis[s].visible = false;
      for (let n = 0; n < N; n++) { m.makeScale(0, 0, 0); obj.men.setMatrixAt(s * N + n, m); }
      for (let n = 0; n < 8; n++) { m.makeScale(0, 0, 0); obj.tyres.setMatrixAt(s * 8 + n, m); }
    }
    obj.men.instanceMatrix.needsUpdate = true;
    if (obj.men.instanceColor) obj.men.instanceColor.needsUpdate = true;
    obj.tyres.instanceMatrix.needsUpdate = true;
  });
  return <primitive object={obj.g} />;
}
