/**
 * Collisions with Rapier (@dimforge/rapier3d-compat, the engine behind @react-three/rapier) — and ONLY collisions:
 * cars against the wall colliders of the circuit and against each other. The driving forces come from our own
 * vehicle model (carPhysics.ts), which sets each body's velocity every tick; Rapier moves the bodies and resolves
 * contacts; the result is read back into the car states.
 *
 * The collision world is planar (top-down): walls are vertical triangle strips from the circuit's colliders, cars
 * are boxes locked to the plane (they may only slide and yaw). Height comes from the track surface as before.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import type { BuiltTrack } from '../tracks/buildTrack';
import type { CarState } from './carPhysics';
import type { CarSpec } from '../data/carSpec';
import { PHYSICS } from './carParams';
import { logAeroClose } from './activeAero';
import { nearbySegments } from '../tracks/colliders';

let ready: Promise<void> | null = null;
let loaded = false;

/** Load the Rapier WASM once (call before creating a world; resolves immediately afterwards). */
export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init().then(() => { loaded = true; });
  return ready;
}
export const physicsReady = () => loaded;

const BODY_Y = 0.5;   // plane of the car bodies in the collision world

interface Entry { car: CarState; body: RAPIER.RigidBody; kinematic: boolean; ccd: boolean; vx: number; vz: number; r0: number; lastX: number; lastZ: number; lastYaw: number; hx: number; hz: number; mass: number }

export class PhysicsWorld {
  readonly world: RAPIER.World;
  private entries: Entry[] = [];
  private track: BuiltTrack;

  constructor(track: BuiltTrack) {
    this.track = track;
    if (!loaded) throw new Error('initPhysics() must finish before creating a PhysicsWorld');
    this.world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    this.world.timestep = 1 / PHYSICS.hz;
    this.addWalls(track);
  }

  /**
   * Vertical strips (−1 … +2 m) along every collider polyline, as many small trimeshes (CHUNK segments each, in
   * collider order = along the walls): one trimesh for the whole circuit made every continuous-collision query
   * test against all of it (3.4 ms per tick for 20 cars); small ones are only touched where a car is.
   */
  private addWalls(track: BuiltTrack) {
    const c = track.colliders;
    if (!c || !c.count) return;
    const CHUNK = 48;
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    for (let s0 = 0; s0 < c.count; s0 += CHUNK) {
      const n = Math.min(CHUNK, c.count - s0);
      const verts = new Float32Array(n * 4 * 3);
      const idx = new Uint32Array(n * 6);
      for (let k = 0; k < n; k++) {
        const s = s0 + k, o = k * 12;
        verts.set([c.ax[s], -1, c.az[s], c.bx[s], -1, c.bz[s], c.bx[s], 2, c.bz[s], c.ax[s], 2, c.az[s]], o);
        const v = k * 4;
        idx.set([v, v + 1, v + 2, v, v + 2, v + 3], k * 6);
      }
      const desc = RAPIER.ColliderDesc.trimesh(verts, idx)
        .setRestitution(PHYSICS.wallRestitution).setFriction(PHYSICS.wallFriction);
      this.world.createCollider(desc, body);
    }
  }

  /** Register a car (kinematic = a remote car moved by the network). */
  addCar(car: CarState, spec: CarSpec, kinematic = false, ghost = false) {
    const q = yawQuat(car.yaw);
    const bd = (kinematic ? RAPIER.RigidBodyDesc.kinematicPositionBased() : RAPIER.RigidBodyDesc.dynamic())
      .setTranslation(car.x, BODY_Y, car.z).setRotation(q)
      .enabledTranslations(true, false, true).enabledRotations(false, true, false)
      .setLinearDamping(0).setAngularDamping(0).setCcdEnabled(false).setCanSleep(false);
    const body = this.world.createRigidBody(bd);
    const hx = spec.width / 2, hz = spec.length / 2, hy = 0.4;
    const density = spec.mass / (8 * hx * hy * hz);
    const cd = RAPIER.ColliderDesc.cuboid(hx, hy, hz).setDensity(density)
      .setRestitution(PHYSICS.carRestitution).setFriction(PHYSICS.carFriction);
    // a ghost (AI training): collides with the walls (group 1), not with other cars (group 2)
    if (ghost) cd.setCollisionGroups((0x0002 << 16) | 0x0001);
    this.world.createCollider(cd, body);
    this.entries.push({ car, body, kinematic, ccd: false, vx: 0, vz: 0, r0: 0, lastX: car.x, lastZ: car.z, lastYaw: car.yaw, hx, hz, mass: spec.mass });
  }

  /**
   * v61: the cars whose bodies are touching this one right now (Rapier's contact pairs with at least one contact
   * point, however light — the Safety car rule: any touch counts).
   */
  touching(car: CarState): CarState[] {
    const e = this.entries.find((x) => x.car === car);
    if (!e) return [];
    const col = e.body.collider(0);
    const out: CarState[] = [];
    this.world.contactPairsWith(col, (other) => {
      const o = this.entries.find((x) => x.body.handle === other.parent()?.handle);
      if (!o || o === e) return;
      let touch = false;
      this.world.contactPair(col, other, (m) => { if (m.numContacts() > 0) touch = true; });
      if (touch) out.push(o.car);
    });
    return out;
  }

  removeCar(car: CarState) {
    const k = this.entries.findIndex((e) => e.car === car);
    if (k < 0) return;
    this.world.removeRigidBody(this.entries[k].body);
    this.entries.splice(k, 1);
  }

  /**
   * Pre-warm (loading screen): one collision step with every car standing still where it is, so the first real step
   * does not build the broad phase / acceleration structures of a big circuit (over a second on the model circuit).
   * Every body is put back exactly where it was.
   */
  warm() {
    for (const e of this.entries) {
      if (e.kinematic) continue;
      e.body.setLinvel({ x: 0, y: 0, z: 0 }, false); e.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
    }
    this.world.step();
    for (const e of this.entries) {
      const c = e.car;
      e.body.setTranslation({ x: c.x, y: BODY_Y, z: c.z }, false); e.body.setRotation(yawQuat(c.yaw), false);
      e.body.setLinvel({ x: 0, y: 0, z: 0 }, false); e.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
      e.lastX = c.x; e.lastZ = c.z; e.lastYaw = c.yaw;
    }
  }

  /**
   * Move every car by its current velocity and resolve contacts. Cars whose position was changed from outside
   * (reset, pit, teleport) are placed there first.
   */
  step() {
    for (const e of this.entries) {
      const c = e.car;
      if (c.x !== e.lastX || c.z !== e.lastZ || c.yaw !== e.lastYaw) {
        if (e.kinematic) { e.body.setNextKinematicTranslation({ x: c.x, y: BODY_Y, z: c.z }); e.body.setNextKinematicRotation(yawQuat(c.yaw)); }
        else { e.body.setTranslation({ x: c.x, y: BODY_Y, z: c.z }, true); e.body.setRotation(yawQuat(c.yaw), true); }
      }
      if (e.kinematic) continue;
      // u, v are body velocities at the END of the tick (the vehicle model already rotated its frame by r·dt),
      // so they are put into world space with the end-of-tick heading — otherwise the frame rotation counts twice
      const yawEnd = c.yaw + c.r * this.world.timestep;
      const sy = Math.sin(yawEnd), cy = Math.cos(yawEnd);
      e.vx = c.u * sy + c.v * cy; e.vz = c.u * cy - c.v * sy;
      e.body.setLinvel({ x: e.vx, y: 0, z: e.vz }, true);
      // continuous collision detection costs ≈ 0.17 ms per car and tick even standing still (3.4 ms for a 20-car
      // grid — most of the simulation's time): it is switched on only where a car could go through a wall in one
      // tick, i.e. near a wall at speed
      const ccd = this.needsCcd(e);
      if (ccd !== e.ccd) { e.ccd = ccd; e.body.enableCcd(ccd); }
      e.body.setAngvel({ x: 0, y: c.r, z: 0 }, true);
      e.r0 = c.r;
    }
    this.world.step();
    for (const e of this.entries) {
      if (e.kinematic) { e.lastX = e.car.x; e.lastZ = e.car.z; e.lastYaw = e.car.yaw; continue; }
      const c = e.car;
      const t = e.body.translation(), q = e.body.rotation(), lv = e.body.linvel(), av = e.body.angvel();
      c.x = t.x; c.z = t.z;
      c.yaw = 2 * Math.atan2(q.y, q.w);
      const sy = Math.sin(c.yaw), cy = Math.cos(c.yaw);
      c.u = lv.x * sy + lv.z * cy;
      c.v = lv.x * cy - lv.z * sy;
      c.r = av.y;
      // a contact changed the velocity: that is a hit
      const dv = Math.hypot(lv.x - e.vx, lv.z - e.vz);
      if (dv > PHYSICS.impactEvent) {
        c.hit = Math.max(c.hit, dv); c.hitEvent++;
        if (c.wingOpen) logAeroClose(this.track, c, 'collision');
        c.wingOpen = false;
        c.impact = this.impactOf(e, lv.x - e.vx, lv.z - e.vz, av.y - e.r0);
      }
      e.lastX = c.x; e.lastZ = c.z; e.lastYaw = c.yaw;
    }
  }

  /**
   * Where and how a car was hit, from its velocity change (impulse direction) and yaw-rate change (lever arm):
   * the contact lies on the side of the car facing against the impulse, offset across it by Δω·I / |J|.
   */
  private impactOf(e: Entry, dvx: number, dvz: number, dw: number): NonNullable<CarState['impact']> {
    const c = e.car, dv = Math.hypot(dvx, dvz) || 1e-6;
    const jx = dvx / dv, jz = dvz / dv;
    const I = e.body.principalInertia().y || e.mass * (e.hx * e.hx + e.hz * e.hz) / 3;
    const lever = Math.max(-e.hz, Math.min(e.hz, (dw * I) / (e.mass * dv)));
    const sy = Math.sin(c.yaw), cy = Math.cos(c.yaw);
    // extent of the car's box along the impulse, in world space
    const along = e.hx * Math.abs(jx * cy - jz * sy) + e.hz * Math.abs(jx * sy + jz * cy);
    const px = -jz * lever - jx * along, pz = jx * lever - jz * along;
    const fwd = px * sy + pz * cy, left = px * cy - pz * sy;
    // impact angle: between the velocity before the hit and the struck surface (normal ≈ the impulse)
    const sp = Math.hypot(e.vx, e.vz);
    // another car's box within reach of the contact point → car contact
    const cx = c.x + px, cz = c.z + pz;
    const wall = !this.entries.some((o) => o !== e && Math.hypot(o.car.x - cx, o.car.z - cz) < Math.hypot(o.hx, o.hz) + 0.4);
    // impact angle: between the velocity before the hit and the struck surface — the nearest wall segment's normal
    // (the impulse direction also carries the wall friction, so it would read scrapes as steeper hits)
    let nxw = jx, nzw = jz;
    const seg = wall ? this.nearestWall(cx, cz) : -1;
    if (seg >= 0) { const cs = this.track.colliders!; nxw = cs.nx[seg]; nzw = cs.nz[seg]; }
    const angle = sp > 0.5 ? (Math.asin(Math.min(1, Math.abs(e.vx * nxw + e.vz * nzw) / sp)) * 180) / Math.PI : 90;
    const dvn = seg >= 0 ? Math.abs(dvx * nxw + dvz * nzw) : dv;
    return { seq: c.hitEvent, dv, dvn, angle, speed: sp, fwd: Math.max(-e.hz, Math.min(e.hz, fwd)), left: Math.max(-e.hx, Math.min(e.hx, left)), nx: jx, nz: jz, wall, x: cx, z: cz };
  }

  /**
   * Only a car heading INTO a nearby wall fast can pass through it in one tick: a wall within the car's half length
   * plus 3 ticks of travel, approached at > 8 m/s (0.13 m per tick) across it. Running along a wall needs no CCD.
   */
  private needsCcd(e: Entry) {
    const c = e.car, cs = this.track.colliders;
    const sp = Math.hypot(e.vx, e.vz);
    if (!cs || sp < 8) return false;
    const r = e.hz + sp * this.world.timestep * 3 + 0.5;
    for (const k of nearbySegments(cs, c.x, c.z, r, this.tmpSeg)) {
      if (Math.abs(e.vx * cs.nx[k] + e.vz * cs.nz[k]) < 8) continue;
      const ax = cs.ax[k], az = cs.az[k], ex = cs.bx[k] - ax, ez = cs.bz[k] - az;
      const u = Math.max(0, Math.min(1, ((c.x - ax) * ex + (c.z - az) * ez) / (ex * ex + ez * ez || 1)));
      if (Math.hypot(c.x - ax - ex * u, c.z - az - ez * u) < r) return true;
    }
    return false;
  }

  private nearestWall(x: number, z: number) {
    const cs = this.track.colliders;
    if (!cs) return -1;
    let best = -1, bd = 2.5;
    for (const k of nearbySegments(cs, x, z, 2.5, this.tmpSeg)) {
      const ax = cs.ax[k], az = cs.az[k], ex = cs.bx[k] - ax, ez = cs.bz[k] - az;
      const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
      const d = Math.hypot(x - ax - ex * u, z - az - ez * u);
      if (d < bd) { bd = d; best = k; }
    }
    return best;
  }
  private tmpSeg: number[] = [];

  free() { this.world.free(); this.entries = []; }
}

function yawQuat(yaw: number) { return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }; }
