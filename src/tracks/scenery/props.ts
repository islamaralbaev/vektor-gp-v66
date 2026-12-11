/** Low-poly, vertex-coloured prop geometries for the old-town circuit (merged for instancing). */
import * as THREE from 'three';
import { part, merge, M, TINT } from './helpers';

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cyl = (r1: number, r2: number, h: number, seg = 6) => new THREE.CylinderGeometry(r1, r2, h, seg);
const sph = (r: number, d = 0) => new THREE.IcosahedronGeometry(r, d);
const cone = (r: number, h: number, seg = 6) => new THREE.ConeGeometry(r, h, seg);

const SKIN = ['#e0b48f', '#c99470', '#a8754f'];

/** Spectator; magenta parts take the atlas/clothing colour per instance. ~44 triangles. */
export function personGeometry(armsUp: boolean, skin = 0) {
  const parts = [
    part(box(0.34, 0.8, 0.22), '#2c2f3a', M(0, 0.4, 0)),          // legs
    part(box(0.46, 0.62, 0.26), TINT, M(0, 1.11, 0)),             // atlas robe / shirt
    part(sph(0.13, 0), SKIN[skin % 3], M(0, 1.56, 0)),            // head
    part(box(0.24, 0.07, 0.24), '#15161a', M(0, 1.68, 0)),        // doppi skullcap
  ];
  if (armsUp) {
    parts.push(part(box(0.09, 0.55, 0.09), TINT, M(-0.3, 1.62, 0, 0, 0, 0.35)));
    parts.push(part(box(0.09, 0.55, 0.09), TINT, M(0.3, 1.62, 0, 0, 0, -0.35)));
  } else {
    parts.push(part(box(0.62, 0.5, 0.09), TINT, M(0, 1.05, 0.05)));
  }
  return merge(parts);
}

/** Market stall: table, posts, coloured canopy (tint) and goods. */
export function stallGeometry(kind: 'spice' | 'fruit' | 'melon' | 'bread') {
  const wood = '#6e4a2c';
  const parts = [
    part(box(2.4, 0.08, 1.2), wood, M(0, 0.86, 0)),
    part(box(2.3, 0.82, 1.1), '#5a3c24', M(0, 0.41, 0)),
    part(box(2.9, 0.07, 1.9), TINT, M(0, 2.3, 0.1, 0.12)),
  ];
  for (const [x, z] of [[-1.3, -0.6], [1.3, -0.6], [-1.3, 0.75], [1.3, 0.75]]) parts.push(part(cyl(0.04, 0.04, 2.3, 4), wood, M(x, 1.15, z)));
  if (kind === 'spice') {
    const cols = ['#b3261e', '#e3a21a', '#7a4a22', '#d8641c', '#6f7d2c', '#9c1c1c'];
    cols.forEach((c, k) => parts.push(part(cone(0.2, 0.34, 7), c, M(-0.95 + k * 0.38, 1.07, (k % 2) * 0.3 - 0.15))));
  } else if (kind === 'fruit') {
    const cols = ['#e8761c', '#c0281e', '#8fb43a', '#7b1f3a', '#e7c43a'];
    for (let k = 0; k < 14; k++) parts.push(part(sph(0.09, 0), cols[k % cols.length], M(-1 + (k % 7) * 0.32, 0.98, k < 7 ? -0.2 : 0.2)));
  } else if (kind === 'melon') {
    for (let k = 0; k < 6; k++) parts.push(part(sph(0.16, 1), '#d9b440', M(-1 + k * 0.4, 1.75, 0.3, 0, 0, 0, 0.8, 1.6, 0.8))); // hanging dried melons
    for (let k = 0; k < 4; k++) parts.push(part(sph(0.22, 1), '#c9b04a', M(-0.8 + k * 0.5, 1.06, 0, 0, 0, 0, 1, 0.8, 1.4)));
  } else {
    for (let st = 0; st < 3; st++) for (let k = 0; k < 6; k++) parts.push(part(cyl(0.17, 0.17, 0.05, 8), k % 2 ? '#b7752f' : '#c98a3c', M(-0.8 + st * 0.8, 0.93 + k * 0.055, 0)));
  }
  return merge(parts);
}

/** Clay tandir oven. */
export function tandirGeometry() {
  return merge([
    part(cyl(0.75, 0.85, 0.5, 8), '#8f6a49', M(0, 0.25, 0)),
    part(new THREE.SphereGeometry(0.72, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), '#b07b4d', M(0, 0.48, 0)),
    part(cyl(0.22, 0.22, 0.06, 8), '#1a1410', M(0, 1.2, 0)),
  ]);
}

/** Big plov kazan on a brick hearth. */
export function kazanGeometry() {
  return merge([
    part(cyl(0.95, 0.95, 0.6, 8), '#8a5a3b', M(0, 0.3, 0)),
    part(new THREE.SphereGeometry(0.85, 10, 5, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), '#151515', M(0, 0.95, 0)),
    part(cyl(0.8, 0.8, 0.04, 10), '#e7c27a', M(0, 0.93, 0)),
    part(cone(0.3, 0.2, 8), '#d8721c', M(0, 1.02, 0)),
  ]);
}

/** Small white minivan (generic, unbranded). */
export function minivanGeometry() {
  const parts = [
    part(box(1.55, 1.25, 3.4), '#f2f2ef', M(0, 1.0, 0)),
    part(box(1.56, 0.42, 1.0), '#26303c', M(0, 1.3, 1.1)),
    part(box(1.57, 0.36, 2.0), '#26303c', M(0, 1.36, -0.4)),
    part(box(1.6, 0.18, 3.45), '#9aa0a6', M(0, 0.38, 0)),
  ];
  for (const [x, z] of [[-0.72, 1.1], [0.72, 1.1], [-0.72, -1.1], [0.72, -1.1]]) parts.push(part(cyl(0.3, 0.3, 0.2, 8), '#111', M(x, 0.3, z, 0, 0, Math.PI / 2)));
  return merge(parts);
}

/** Boxy old sedan; body takes the instance colour. */
export function sedanGeometry() {
  const parts = [
    part(box(1.7, 0.65, 4.3), TINT, M(0, 0.62, 0)),
    part(box(1.55, 0.55, 2.1), TINT, M(0, 1.2, -0.2)),
    part(box(1.57, 0.4, 2.0), '#2a3440', M(0, 1.22, -0.2)),
    part(box(1.72, 0.12, 0.2), '#c8ccd0', M(0, 0.45, 2.15)),
  ];
  for (const [x, z] of [[-0.8, 1.35], [0.8, 1.35], [-0.8, -1.35], [0.8, -1.35]]) parts.push(part(cyl(0.32, 0.32, 0.2, 8), '#111', M(x, 0.32, z, 0, 0, Math.PI / 2)));
  return merge(parts);
}

/** Closed buildings with inset-looking windows, sill, lintels and facade paint on every side. */
function facadeParts(high: boolean) {
  const result = [part(box(1, 1, 1), TINT, M(0, 0.5, 0))];
  const rows = high ? [0.26, 0.5, 0.74] : [0.44];
  for (let face = 0; face < 4; face++) {
    const angle = face * Math.PI / 2;
    const wall = new THREE.Matrix4().makeRotationY(angle);
    for (const y of rows) for (const x of [-0.29, 0, 0.29]) {
      result.push(part(box(0.18, 0.165, 0.028), '#c9b798', wall.clone().multiply(M(x, y, 0.499))));
      result.push(part(box(0.138, 0.12, 0.018), '#354a50', wall.clone().multiply(M(x, y + 0.007, 0.516))));
    }
    if (!high) result.push(part(box(0.14, 0.35, 0.023), '#6a4d35', wall.clone().multiply(M(-0.29, 0.177, 0.51))));
  }
  return result;
}

export function buildingGeometry() {
  return merge([...facadeParts(true),
    part(box(1.022, 0.085, 1.022), '#d3c8ac', M(0, 0.995, 0)),
    part(box(0.97, 0.05, 0.97), '#8d8273', M(0, 1.046, 0)),
  ]);
}

export function houseGeometry() {
  const roof = cyl(0.71, 0.71, 1.09, 4).rotateZ(Math.PI / 2).rotateY(Math.PI / 2).scale(1, 0.33, 1);
  return merge([...facadeParts(false),
    part(box(1.1, 0.04, 1.12), '#674734', M(0, 1.02, 0)),
    part(roof, '#98765b', M(0, 1.04, 0, 0, 0, 0, 1.08, 0.75, 1)),
  ]);
}

export function buildingFarGeometry() {
  return merge([
    part(box(1, 1, 1), TINT, M(0, 0.5, 0)),
    part(box(1.04, 0.08, 1.04), '#a39987', M(0, 1.025, 0)),
  ]);
}

export function trafficSignalGeometry() {
  const parts = [
    part(cyl(0.09, 0.11, 4.6, 6), '#817e73', M(0, 2.3, 0)),
    part(box(0.39, 0.99, 0.23), '#29312e', M(0, 4.1, 0)),
  ];
  for (const [y, c] of [[4.38, '#d75546'], [4.08, '#b58b2d'], [3.78, '#386759']] as const) {
    parts.push(part(cyl(0.099, 0.099, 0.08, 10), c, M(0, y, 0.126, Math.PI / 2)));
  }
  return merge(parts);
}

/** Chinor (oriental plane tree): pale bark trunk forking into three limbs (vertex coloured). */
export function chinorGeometry() {
  return merge([
    part(cyl(0.5, 0.78, 5.2, 8), '#c4baa2', M(0, 2.6, 0)),
    part(cyl(0.22, 0.4, 5.0, 6), '#cfc6ae', M(1.1, 6.6, 0.2, 0, 0, -0.42)),
    part(cyl(0.2, 0.38, 4.6, 6), '#bdb39d', M(-0.9, 6.5, 0.6, 0.25, 0, 0.38)),
    part(cyl(0.18, 0.34, 4.2, 6), '#c9bfa7', M(0.1, 6.8, -1.0, -0.4, 0, 0)),
  ]);
}

/** Multi-lobed, closed foliage with independent normals and branches. */
export function chinorVolumeGeometry() {
  return merge([
    part(sph(3.65, 1), '#679554', M(0, 10.2, 0, 0, 0, 0, 1.11, 0.83, 1)),
    part(sph(3.1, 1), '#477844', M(2.65, 9.05, 1, 0, 0.4, 0, 1.04, 0.85, 0.9)),
    part(sph(3.35, 1), '#5b8847', M(-2.28, 9.45, 0.98, 0, 0.5, 0, 1.03, 0.82, 0.83)),
    part(sph(2.91, 1), '#729950', M(-0.5, 10.5, -2.65, 0, 0.6, 0, 1.03, 0.89, 0.99)),
  ]);
}

/** Far chinor: one low-poly dome of foliage colour (used beyond the near distance). */
export function chinorFarGeometry() {
  return merge([
    part(cyl(0.5, 0.78, 6, 5), '#c4baa2', M(0, 3, 0)),
    part(sph(5.2, 1), '#4f7f36', M(0, 9.6, 0, 0, 0, 0, 1.05, 0.7, 1.05)),
  ]);
}

/** Far spectator: two boxes (body tinted, head) — 24 triangles instead of ~70. */
export function personFarGeometry() {
  return merge([
    part(box(0.46, 1.4, 0.26), TINT, M(0, 0.7, 0)),
    part(box(0.24, 0.26, 0.24), '#c99470', M(0, 1.55, 0)),
  ]);
}

/** Carved-gate canopy: timber eave with brackets above a mahalla gate. */
export function gateCanopyGeometry() {
  return merge([
    part(box(3.2, 0.14, 0.8), '#6b4a2e', M(0, 3.75, 0.25)),
    part(box(3.0, 0.08, 0.7), '#4a3220', M(0, 3.65, 0.22)),
    part(box(0.12, 0.5, 0.12), '#5a3d24', M(-1.35, 3.45, 0.12, 0.6)),
    part(box(0.12, 0.5, 0.12), '#5a3d24', M(1.35, 3.45, 0.12, 0.6)),
  ]);
}

export function lampGeometry() {
  return merge([
    part(cyl(0.08, 0.12, 7, 6), '#2f3438', M(0, 3.5, 0)),
    part(box(0.1, 0.1, 1.4), '#2f3438', M(0, 6.95, 0.7)),
  ]);
}
export function lampHeadGeometry() {
  return merge([part(box(0.35, 0.16, 0.6), '#fff4d6', M(0, 6.85, 1.3))]);
}

/** Small bird for the pigeon flock (body + two wings). */
export function birdGeometry() {
  const wing = new THREE.BufferGeometry();
  wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.08, 0.32, 0, -0.02, 0, 0, -0.1], 3));
  wing.computeVertexNormals();
  const wing2 = wing.clone().applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1));
  return merge([
    part(box(0.12, 0.1, 0.3), '#7d8591', M(0, 0, 0)),
    part(sph(0.06, 0), '#5f6670', M(0, 0.05, 0.16)),
    part(wing, '#9aa2ad'),
    part(wing2, '#9aa2ad'),
  ]);
}

/** Vendor's hand cart with a tinted cover. */
export function cartGeometry() {
  const parts = [
    part(box(1.1, 0.5, 1.7), '#7a5330', M(0, 0.75, 0)),
    part(box(1.15, 0.06, 1.75), TINT, M(0, 1.45, 0)),
    part(cyl(0.03, 0.03, 0.9, 4), '#3b2a1a', M(-0.5, 1.1, 0.8)),
    part(cyl(0.03, 0.03, 0.9, 4), '#3b2a1a', M(0.5, 1.1, -0.8)),
    part(cyl(0.38, 0.38, 0.08, 10), '#2b2118', M(-0.6, 0.38, 0, 0, 0, Math.PI / 2)),
    part(cyl(0.38, 0.38, 0.08, 10), '#2b2118', M(0.6, 0.38, 0, 0, 0, Math.PI / 2)),
    part(box(0.06, 0.06, 1.2), '#3b2a1a', M(0.3, 0.8, 1.4)),
    part(box(0.06, 0.06, 1.2), '#3b2a1a', M(-0.3, 0.8, 1.4)),
  ];
  for (let k = 0; k < 8; k++) parts.push(part(sph(0.12, 0), k % 2 ? '#e8761c' : '#c0281e', M(-0.35 + (k % 4) * 0.23, 1.06, k < 4 ? -0.3 : 0.3)));
  return merge(parts);
}
