/**
 * Team garage interiors (procedural pits): one per team garage along the pit lane, used in free practice (the car
 * starts in its garage), pit stops and when driving down the pit lane.
 *
 * Room frame (local): +Z out of the door towards the lane, +X along the lap, floor at y = 0;
 * the room is GARAGE.width × GARAGE.depth (walls inside), door at z = +depth/2.
 *
 * Contents: epoxy floor in team colours with markings, livery + logo on the back and side walls, an overhead
 * gantry with light panels and TV screens (timing / telemetry), engineers' desks with monitors, tool trolleys,
 * tyre racks with sets in blankets (compound colour bands), stands and jacks, wheel guns with air lines, a spare
 * front wing on a stand, cooling fans and low-poly mechanics (idle; around the car when it is in).
 * Geometry is merged per garage kind and instanced over the garages; everything is hidden beyond a distance, the
 * mechanics animate only in the garage nearest to the camera.
 */
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { useFrame } from '@react-three/fiber';
import type { BuiltTrack } from '../buildTrack';
import type { Quality } from '../../game/store';
import { GARAGE, garageRooms, pointAt } from '../garages';
import { TEAMS, type Team } from '../../data/teams';
import { TYRES } from '../../data/tyres';
import { garageColor } from '../garageColors';
import { part, merge, M, TINT, tintMaterial, applyFade, fadeUniform, dropFade, getLodScale } from './helpers';

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cyl = (r1: number, r2: number, h: number, seg = 12) => new THREE.CylinderGeometry(r1, r2, h, seg);
const W = GARAGE.width - 2 * GARAGE.wall, D = GARAGE.depth;
/** bay centre from the room centre in the room's x (both signs: the two bays) */
const BAY = GARAGE.bay;

/** Local → world matrix of a garage room (floor centre). */
export function garageMatrix(t: BuiltTrack, s: number, outer: number) {
  const side = t.pit!.side;
  const c = pointAt(t, s, side * (outer + D / 2));
  const yaw = Math.atan2(-side * c.nx, -side * c.nz);
  return new THREE.Matrix4().compose(new THREE.Vector3(c.x, c.y, c.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1));
}

/* ------------------------------------------------------------------ textures */

const texCache = new Map<string, THREE.CanvasTexture>();
function canvasTex(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  let t = texCache.get(key);
  if (t) return t;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  texCache.set(key, t);
  return t;
}
const shade = (hex: string, f: number) => '#' + new THREE.Color(hex).multiplyScalar(f).getHexString();

/** Epoxy floor: dark team tone with a gloss speckle, car box outline, centre line, team logo, hatched work zones. */
function floorTex(team: Team) {
  return canvasTex('gfloor:' + team.id + team.primary + team.secondary, 512, 512, (g) => {
    const base = new THREE.Color(team.secondary).lerp(new THREE.Color('#2a2e36'), 0.55);
    g.fillStyle = '#' + base.getHexString(); g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`; g.fillRect(Math.random() * 512, Math.random() * 512, 2, 2); }
    // the two bays' car boxes (x: along the room → canvas x, bay centres at ±BAY; z: towards the door → canvas y)
    for (const bx of [256 - (BAY / W) * 512, 256 + (BAY / W) * 512]) {
      g.strokeStyle = team.accent; g.lineWidth = 6; g.strokeRect(bx - 74, 70, 148, 372);
      g.setLineDash([18, 12]); g.lineWidth = 3; g.beginPath(); g.moveTo(bx, 20); g.lineTo(bx, 492); g.stroke(); g.setLineDash([]);
    }
    // hatched zones along the side walls (keep clear)
    g.fillStyle = team.primary;
    for (let y = 0; y < 512; y += 22) { g.save(); g.beginPath(); g.rect(0, 0, 60, 512); g.rect(452, 0, 60, 512); g.clip(); g.translate(0, y); g.rotate(-0.6); g.fillRect(-40, 0, 700, 7); g.restore(); }
    // logo between the bays: team emblem (8-point star) + name
    emblem(g, 256, 120, 36, team);
    g.fillStyle = '#ffffff'; g.font = '800 22px system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText(team.name.toUpperCase(), 256, 185);
  });
}
function emblem(g: CanvasRenderingContext2D, x: number, y: number, r: number, team: Team) {
  g.fillStyle = team.primary; g.beginPath();
  for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2 - Math.PI / 2; const rr = k % 2 ? r * 0.55 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  g.closePath(); g.fill(); g.strokeStyle = team.accent; g.lineWidth = 4; g.stroke();
  g.fillStyle = team.accent; g.beginPath(); g.arc(x, y, r * 0.25, 0, Math.PI * 2); g.fill();
}
/** Back / side wall livery: team colour sweep, accent stripes, logo and name. */
function wallTex(team: Team) {
  return canvasTex('gwall:' + team.id + team.primary + team.secondary, 1024, 384, (g) => {
    const grad = g.createLinearGradient(0, 0, 1024, 384);
    grad.addColorStop(0, team.primary); grad.addColorStop(0.65, shade(team.primary, 0.55)); grad.addColorStop(1, team.secondary);
    g.fillStyle = grad; g.fillRect(0, 0, 1024, 384);
    g.fillStyle = team.accent;
    for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(560 + k * 70, 384); g.lineTo(720 + k * 70, 0); g.lineTo(745 + k * 70, 0); g.lineTo(585 + k * 70, 384); g.fill(); }
    emblem(g, 200, 170, 90, team);
    g.fillStyle = '#ffffff'; g.font = '900 64px system-ui, sans-serif'; g.textAlign = 'left';
    g.fillText(team.name.toUpperCase(), 320, 200);
    g.font = '600 26px system-ui, sans-serif'; g.fillStyle = 'rgba(255,255,255,0.75)';
    g.fillText('VEKTOR GP · ' + team.country.toUpperCase(), 324, 244);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 352, 1024, 32);
  });
}
/** Monitors: telemetry traces / timing tower (static, cheap; the player's garage has a live board, see below). */
function screenTex(kind: 'tele' | 'timing') {
  return canvasTex('gscreen:' + kind, 256, 160, (g) => {
    g.fillStyle = '#05080d'; g.fillRect(0, 0, 256, 160);
    if (kind === 'tele') {
      const cols = ['#2fd4ff', '#ffd23f', '#ff4f6d', '#6fe08a'];
      cols.forEach((c, k) => {
        g.strokeStyle = c; g.lineWidth = 2; g.beginPath();
        for (let x = 0; x <= 256; x += 4) g.lineTo(x, 20 + k * 36 + Math.sin(x * (0.05 + k * 0.02) + k) * 12 * (k % 2 ? Math.cos(x * 0.01) : 1));
        g.stroke();
      });
    } else {
      g.font = '700 13px monospace';
      TEAMS.slice(0, 10).forEach((tm, k) => {
        g.fillStyle = tm.primary; g.fillRect(8, 8 + k * 15, 4, 12);
        g.fillStyle = '#e8edf2'; g.fillText(`${k + 1}  ${tm.drivers[0].split(' ').pop()!.slice(0, 3).toUpperCase()}  1:${(18 + k * 0.4).toFixed(3)}`, 18, 18 + k * 15);
      });
    }
  });
}

/* ------------------------------------------------------------------ geometry (local room frame) */

/** Fixed furniture, vertex-coloured; TINT = team primary (instance colour). */
function furnitureGeometry() {
  const P: THREE.BufferGeometry[] = [];
  const grey = '#3a3f48', dark = '#1b1e24', steel = '#9aa3ad', red = '#b3261e';
  // overhead gantry: two beams across the room, light panels, cable trays
  P.push(part(box(W - 0.4, 0.3, 0.3), grey, M(0, 6.3, -1.2)), part(box(W - 0.4, 0.3, 0.3), grey, M(0, 6.3, 2.6)));
  for (const z of [-4, -1.2, 2.6, 5]) P.push(part(box(0.2, 0.2, 0.2), grey, M(0, 6.3, z)));
  P.push(part(box(0.25, 0.25, D - 1), grey, M(-2.5, 6.45, 0)), part(box(0.25, 0.25, D - 1), grey, M(2.5, 6.45, 0)));
  // engineers' desks along the back wall (left): two desks, chairs
  for (const x of [-4.6, -2.2]) {
    P.push(part(box(2.2, 0.06, 0.9), '#e6e9ee', M(x, 0.76, -D / 2 + 1.0)));
    P.push(part(box(2.1, 0.72, 0.06), TINT, M(x, 0.38, -D / 2 + 0.6)));
    for (const sx of [-0.8, 0.8]) P.push(part(box(0.06, 0.74, 0.8), dark, M(x + sx, 0.37, -D / 2 + 1.0)));
    P.push(part(box(0.5, 0.08, 0.5), dark, M(x, 0.5, -D / 2 + 1.9)), part(box(0.5, 0.55, 0.08), dark, M(x, 0.8, -D / 2 + 2.15)), part(cyl(0.04, 0.04, 0.45, 6), steel, M(x, 0.25, -D / 2 + 1.9)));
  }
  // tool trolleys (red, black drawers) along the right wall
  for (const z of [-2.5, 0.2]) {
    P.push(part(box(1.1, 0.9, 0.55), red, M(W / 2 - 0.5, 0.55, z)));
    for (let k = 0; k < 4; k++) P.push(part(box(1.0, 0.03, 0.02), dark, M(W / 2 - 0.5, 0.25 + k * 0.2, z + 0.28)));
    for (const [dx, dz] of [[-0.45, -0.22], [0.45, -0.22], [-0.45, 0.22], [0.45, 0.22]]) P.push(part(cyl(0.05, 0.05, 0.05, 8), dark, M(W / 2 - 0.5 + dx, 0.05, z + dz, 0, 0, Math.PI / 2)));
  }
  // tyre rack frame (back right): two shelves
  P.push(part(box(3.2, 0.06, 0.8), steel, M(W / 2 - 1.9, 0.5, -D / 2 + 0.7)), part(box(3.2, 0.06, 0.8), steel, M(W / 2 - 1.9, 1.35, -D / 2 + 0.7)));
  for (const x of [-1.6, 1.6]) for (const z of [-0.35, 0.35]) P.push(part(box(0.06, 2.0, 0.06), steel, M(W / 2 - 1.9 + x, 1.0, -D / 2 + 0.7 + z)));
  // spare front wing on its stand (left side, near the door)
  P.push(part(box(0.1, 0.9, 0.1), steel, M(-W / 2 + 1.0, 0.45, 3.6)), part(box(0.1, 0.9, 0.1), steel, M(-W / 2 + 1.0, 0.45, 5.0)));
  P.push(part(box(0.35, 1.8, 0.05), TINT, M(-W / 2 + 1.05, 1.2, 4.3, Math.PI / 2, 0, 0)));
  P.push(part(box(0.35, 0.6, 0.8), dark, M(-W / 2 + 1.05, 1.15, 3.3)), part(box(0.35, 0.6, 0.8), dark, M(-W / 2 + 1.05, 1.15, 5.3)));
  // front and rear jacks + four stands leaning by the left wall
  for (const z of [-3.6, -4.8]) P.push(part(box(0.5, 0.18, 1.6), dark, M(-W / 2 + 2.6, 0.12, z)), part(cyl(0.03, 0.03, 1.2, 6), steel, M(-W / 2 + 2.6, 0.55, z + 0.9, 0.7, 0, 0)));
  for (let k = 0; k < 4; k++) P.push(part(box(0.3, 0.45, 0.3), red, M(-W / 2 + 0.5, 0.23, -1.5 + k * 0.45)));
  // compressed-air line drops from the gantry with wheel guns hanging at the four wheel stations of each bay
  for (const bx of [-BAY, BAY]) for (const [x, z] of [[-1.45, 2.0], [1.45, 2.0], [-1.45, -1.8], [1.45, -1.8]]) {
    P.push(part(cyl(0.025, 0.025, 4.6, 6), '#d8a31a', M(bx + x, 4.0, z)));
    P.push(part(box(0.16, 0.22, 0.34), dark, M(bx + x, 1.62, z)), part(cyl(0.06, 0.06, 0.18, 8), steel, M(bx + x, 1.55, z + 0.24, Math.PI / 2, 0, 0)));
  }
  // cooling fans on stands (blow into the sidepods of each bay's car)
  for (const x of [-BAY - 1.7, -BAY + 1.7, BAY - 1.7, BAY + 1.7]) {
    P.push(part(cyl(0.04, 0.04, 1.0, 6), steel, M(x, 0.5, 0.4)), part(cyl(0.45, 0.45, 0.25, 16), '#2c3038', M(x, 1.1, 0.4, 0, 0, Math.PI / 2)));
    P.push(part(cyl(0.38, 0.38, 0.26, 16), '#6c7480', M(x, 1.1, 0.4, 0, 0, Math.PI / 2)));
  }
  // pit wall gantry over the door: the team's timing screen frame
  P.push(part(box(3.2, 1.9, 0.12), dark, M(-3.0, 5.0, -D / 2 + 0.2)), part(box(3.2, 1.9, 0.12), dark, M(3.0, 5.0, -D / 2 + 0.2)));
  return merge(P);
}
/** Light panels under the gantry (emissive, cool white). */
function lightsGeometry() {
  const P: THREE.BufferGeometry[] = [];
  for (const x of [-4.5, -1.5, 1.5, 4.5]) for (const z of [-3.6, 0.6, 4.4]) P.push(new THREE.BoxGeometry(2.2, 0.06, 0.6).translate(x, 6.6, z));
  return mergeSimple(P);
}
/** Tyres in blankets on the rack (blanket = dark, band = compound colour via vertex colours). */
function tyreRackGeometry() {
  const P: THREE.BufferGeometry[] = [];
  const sets: string[] = ['soft', 'soft', 'medium', 'medium', 'hard', 'hard', 'inter', 'wet'];
  sets.forEach((c, k) => {
    const x = W / 2 - 3.1 + (k % 4) * 0.8, y = k < 4 ? 0.88 : 1.73, z = -D / 2 + 0.7;
    P.push(part(cyl(0.36, 0.36, 0.36, 18), '#1b1e24', M(x, y, z, Math.PI / 2, 0, 0)));
    P.push(part(cyl(0.365, 0.365, 0.08, 18), TYRES[c as keyof typeof TYRES].color, M(x, y, z, Math.PI / 2, 0, 0)));
  });
  return merge(P);
}
/** Mechanic: overalls tinted (team), dark legs, head, headset. */
export function mechanicGeometry() {
  return merge([
    part(box(0.36, 0.8, 0.24), '#20232a', M(0, 0.4, 0)),
    part(box(0.48, 0.64, 0.28), TINT, M(0, 1.12, 0)),
    part(box(0.12, 0.6, 0.12), TINT, M(-0.31, 1.08, 0.04)), part(box(0.12, 0.6, 0.12), TINT, M(0.31, 1.08, 0.04)),
    part(new THREE.IcosahedronGeometry(0.13, 1), '#c99470', M(0, 1.58, 0)),
    part(box(0.3, 0.06, 0.28), '#111318', M(0, 1.7, 0)),
  ]);
}
function mergeSimple(gs: THREE.BufferGeometry[]) {
  const pos: number[] = [], nor: number[] = [];
  for (const g0 of gs) { const g = g0.index ? g0.toNonIndexed() : g0; pos.push(...(g.attributes.position.array as Float32Array)); nor.push(...(g.attributes.normal.array as Float32Array)); }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return out;
}

/* ------------------------------------------------------------------ component */

const SHOW_DIST: Record<Quality, number> = { low: 110, medium: 170, high: 260 };
/** mechanic positions (local) when the room is empty: by the desks, the racks and the trolleys */
const IDLE: [number, number, number][] = [[-4.6, -D / 2 + 2.3, 0], [-2.0, -D / 2 + 2.3, 0.4], [W / 2 - 1.9, -D / 2 + 1.7, Math.PI], [W / 2 - 1.4, -1.2, -Math.PI / 2], [-1.0, 3.8, 2.6], [1.6, 4.2, -2.4]];
/** around the car (jack men, wheel men) — used in the garage holding the player's car */
export const AT_CAR: [number, number, number][] = [[0, 4.2, Math.PI], [0, -4.2, 0], [-1.6, 2.0, Math.PI / 2], [1.6, 2.0, -Math.PI / 2], [-1.6, -1.8, Math.PI / 2], [1.6, -1.8, -Math.PI / 2]];

/** Shared state: which garage holds the player's car (index into garageRooms) and its bay's x in the room. */
export const garageScene = { carIn: -1, carX: 0 };

export function GarageInteriors({ track, quality }: { track: BuiltTrack; quality: Quality }) {
  const rooms = useMemo(() => garageRooms(track), [track]);
  const group = useRef<THREE.Group>(null);
  const built = useMemo(() => {
    if (!rooms.length) return null;
    const mats = rooms.map((r) => garageMatrix(track, r.s, r.outer));
    const teams = rooms.map((r) => garageColor(TEAMS[r.team % TEAMS.length]));
    const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, colors = true) => {
      const m = new THREE.InstancedMesh(geo, mat, rooms.length);
      mats.forEach((mx, k) => { m.setMatrixAt(k, mx); if (colors) m.setColorAt(k, new THREE.Color(teams[k].primary)); });
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
      return m;
    };
    const tint = tintMaterial({ rough: 0.6 });
    const furniture = inst(furnitureGeometry(), tint);
    const racks = inst(tyreRackGeometry(), tint);
    const lights = inst(lightsGeometry(), new THREE.MeshBasicMaterial({ color: '#eaf3ff' }), false);
    // per-team textured surfaces: floor, back wall, side walls, screens
    const screens: Record<'tele' | 'timing', THREE.BufferGeometry[]> = { tele: [], timing: [] };
    const perRoom = rooms.map((_, k) => {
      const g = new THREE.Group();
      g.matrixAutoUpdate = false; g.matrix.copy(mats[k]);
      const team = teams[k];
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2).rotateY(Math.PI / 2 * 0).translate(0, 0.03, 0), new THREE.MeshStandardMaterial({ map: floorTex(team), roughness: 0.22, metalness: 0.15 }));
      floor.receiveShadow = true;
      // the floor texture's x runs along the lap (local X), y towards the door (local +Z)
      const wm = new THREE.MeshStandardMaterial({ map: wallTex(team), roughness: 0.55 });
      // (v58: the three walls as one mesh, the screens of every garage merged per kind below — was 12 draw calls per
      // garage, now 2)
      const walls = mergeGeometries([
        new THREE.PlaneGeometry(W - 0.2, 4.2).translate(0, 2.6, -D / 2 + 0.02),
        new THREE.PlaneGeometry(D - 2, 2.2).rotateY(Math.PI / 2).translate(-W / 2 + 0.02, 1.4, 0),
        new THREE.PlaneGeometry(D - 2, 2.2).rotateY(-Math.PI / 2).translate(W / 2 - 0.02, 1.4, 0),
      ], false)!;
      const wallMesh = new THREE.Mesh(walls, wm);
      const scr = (kind: 'tele' | 'timing', x: number, y: number, z: number, w: number, h: number, ry = 0) => {
        screens[kind].push(new THREE.PlaneGeometry(w, h).rotateY(ry).translate(x, y, z).applyMatrix4(mats[k]));
      };
      scr('timing', -3.0, 5.0, -D / 2 + 0.27, 3.0, 1.75); scr('tele', 3.0, 5.0, -D / 2 + 0.27, 3.0, 1.75);
      // desk monitors (three per desk, facing the engineers)
      for (const x of [-4.6, -2.2]) for (const dx of [-0.6, 0, 0.6]) scr(dx === 0 ? 'timing' : 'tele', x + dx, 1.12, -D / 2 + 0.78, 0.55, 0.36);
      g.add(floor, wallMesh);
      return g;
    });
    const screenMeshes = (['tele', 'timing'] as const).map((kind) => new THREE.Mesh(mergeGeometries(screens[kind], false)!, new THREE.MeshBasicMaterial({ map: screenTex(kind) })));
    for (const k of ['tele', 'timing'] as const) screens[k].forEach((x) => x.dispose());
    // mechanics: 6 per garage (instanced, one mesh); animated in the nearest garage
    const mech = new THREE.InstancedMesh(mechanicGeometry(), tintMaterial({ rough: 0.8 }), rooms.length * IDLE.length);
    const place = (k: number, j: number, p: [number, number, number], bob = 0) => {
      const l = new THREE.Matrix4().compose(new THREE.Vector3(p[0], bob, p[1]), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p[2]), new THREE.Vector3(1, 1 - Math.abs(bob) * 2, 1));
      mech.setMatrixAt(k * IDLE.length + j, mats[k].clone().multiply(l));
    };
    rooms.forEach((_, k) => IDLE.forEach((p, j) => { place(k, j, p); mech.setColorAt(k * IDLE.length + j, new THREE.Color(teams[k].primary)); }));
    mech.instanceMatrix.needsUpdate = true; if (mech.instanceColor) mech.instanceColor.needsUpdate = true;
    mech.computeBoundingSphere();
    const centres = mats.map((m) => new THREE.Vector3().setFromMatrixPosition(m));
    return { furniture, racks, lights, perRoom, mech, place, centres, screenMeshes };
  }, [rooms, track]);

  const fade = useMemo(() => {
    if (!built) return null;
    const f = fadeUniform(0, SHOW_DIST[quality]);
    for (const o of [built.furniture, built.racks, built.lights, built.mech, ...built.perRoom, ...built.screenMeshes]) applyFade(o, 'far', f);
    return f;
  }, [built, quality]);
  useEffect(() => () => { if (fade) dropFade(fade); }, [fade]);
  const tick = useRef(0);
  useFrame(({ camera }, dt) => {
    if (!built || !group.current) return;
    tick.current += dt;
    // visibility by distance; animate the mechanics of the nearest garage (around the car when it is in)
    let near = -1, nd = Infinity;
    built.centres.forEach((c, k) => {
      const d = c.distanceTo(camera.position);
      // (the interiors fade out by distance in the shader; they are switched off only well beyond the fade)
      built.perRoom[k].visible = d < SHOW_DIST[quality] * getLodScale() * 1.45 + 10;
      if (d < nd) { nd = d; near = k; }
    });
    group.current.visible = nd < SHOW_DIST[quality] * getLodScale() * 1.45 + 40;
    if (near >= 0 && nd < 60) {
      const k = near, spots = garageScene.carIn === k ? AT_CAR.map(([x, z, a]) => [x + garageScene.carX, z, a] as [number, number, number]) : IDLE;
      spots.forEach((p, j) => built.place(k, j, p, Math.max(0, Math.sin(tick.current * (1.3 + j * 0.37) + j)) * (garageScene.carIn === k ? 0.12 : 0.03)));
      built.mech.instanceMatrix.needsUpdate = true;
    }
  });

  if (!built) return null;
  return (
    <>
    {/* bright, even, slightly cool light inside the garage nearest to the camera. Outside the group that is hidden
        by distance, and never hidden itself: the number of lights in the scene must not change while driving (every
        lit material gets another shader program for another light count — a long stall passing the pits) */}
    <GarageLight centres={built.centres} />
    <group ref={group}>
      <primitive object={built.furniture} />
      <primitive object={built.racks} />
      <primitive object={built.lights} />
      <primitive object={built.mech} />
      {built.perRoom.map((g, k) => <primitive key={k} object={g} />)}
      {built.screenMeshes.map((m, k) => <primitive key={'s' + k} object={m} />)}
    </group>
    </>
  );
}

function GarageLight({ centres }: { centres: THREE.Vector3[] }) {
  const light = useRef<THREE.PointLight>(null);
  useFrame(({ camera }) => {
    if (!light.current) return;
    let best: THREE.Vector3 | null = null, bd = Infinity;
    for (const c of centres) { const d = c.distanceTo(camera.position); if (d < bd) { bd = d; best = c; } }
    // (off = intensity 0, fading over the last metres: no pop and no change in the light count)
    light.current.intensity = best ? 60 * Math.max(0, Math.min(1, (55 - bd) / 10)) : 0;
    if (best) light.current.position.set(best.x, best.y + 5.6, best.z);
  });
  return <pointLight ref={light} color="#e6f0ff" intensity={60} distance={18} decay={1.4} />;
}
