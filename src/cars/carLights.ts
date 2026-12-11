/**
 * v61 — the 2026 F1 safety lights (docs/v61-manba/Vektor_GP_Safety_Lights_va_Safety_Car.docx, vektor_lights.html).
 *
 *   rear: three red LEDs in one phase — the RIS light at the back of the crash structure (the car's existing
 *         `rain_light`, its shape unchanged) and a vertical LED on each rear-wing endplate;
 *   amber: one LED on each mirror pod, seen from the front / the side only.
 *
 * Priority of the rear signal: safety > wet tyres > MGU-K signal > off. Braking never lights them (no stop lamp on an
 * F1 car); straight mode has no signal of its own; the night does not change the logic, only the glow (halo).
 * The timings are the game's own choice (the FIA intervals are not published) — they follow vektor_lights.html.
 *
 * One pure function decides everything for every car (player, AI, remote): carLights(input, simTime). The blink
 * phase runs on the race clock (simulation time), so a low frame rate never breaks the rhythm and every client of a
 * LAN race that shares the clock draws the same phase.
 */
import * as THREE from 'three';

export type RearPattern = 'off' | 'safety' | 'rain' | 'single' | 'double' | 'rapid';

export interface LightInput {
  /** SC or VSC out */
  neutral: boolean;
  /** double yellow in the car's mini-sector */
  doubleYellow: boolean;
  /** pit limiter on (in the pit lane's limiter zone) */
  limiter: boolean;
  /** engine off: retired / stopped for good */
  engineOff: boolean;
  /** intermediate or full-wet tyres fitted (the tyres decide, not the rain) */
  wetTyre: boolean;
  /** MGU-K power to the wheels now / recovered now (kW), the car's full MGU-K power (kW) */
  deployKw: number; harvestKw: number; fullKw: number;
  throttle: number;
  speedKmh: number;
  /** spun / crashed: facing badly off the track direction or hit something within the last seconds */
  spun: boolean;
  /** stopped on the track (not in the pit lane / garage) in a dangerous place */
  stoppedOnTrack: boolean;
  /** start procedure: on the grid in neutral (1st gear selected switches the amber off) */
  startNeutral: boolean;
  /** in the pit lane / box / garage (a normal stop is not a dangerous stop) */
  inPit: boolean;
}

export interface LightState { rear: boolean; amber: boolean; pattern: RearPattern }

/** which rear signal the car shows (priority: safety > wet tyres > MGU-K > off) */
export function rearPattern(i: LightInput): RearPattern {
  if (i.neutral || i.doubleYellow || i.limiter || i.engineOff) return 'safety';
  if (i.wetTyre) return 'rain';
  // MGU-K signals only at full throttle on the move (the driver asks for power and does not get all of it)
  if (i.throttle > 0.9 && i.speedKmh > 60) {
    if (i.harvestKw > 5) return 'rapid';                        // super clipping: recovering while flat out
    if (i.deployKw <= 1) return 'double';                       // no MGU-K power, not recharging
    if (i.deployKw < i.fullKw * 0.97) return 'single';          // reduced positive power (< full 350 kW)
  }
  return 'off';
}

/** the docx / html timings (ms): single 150/1350 · double 150-150-150-1050 · rapid & rain 125/125 · safety 250/250 */
export function blinkOn(p: RearPattern, t: number): boolean {
  const ms = ((t * 1000) % 1500 + 1500) % 1500;
  switch (p) {
    case 'safety': return ms % 500 < 250;
    case 'rain': case 'rapid': return ms % 250 < 125;
    case 'single': return ms < 150;
    case 'double': return ms < 150 || (ms >= 300 && ms < 450);
    default: return false;
  }
}

/** mirror amber: spin / crash below 20 km/h, a dangerous stop or a stalled engine on track, neutral on the grid */
export function amberOn(i: LightInput): boolean {
  if (i.startNeutral) return true;
  if (i.inPit) return false;
  if (i.speedKmh < 20 && (i.spun || i.stoppedOnTrack || i.engineOff)) return true;
  return false;
}

export function carLights(i: LightInput, simTime: number): LightState {
  const pattern = rearPattern(i);
  return { pattern, rear: blinkOn(pattern, simTime), amber: amberOn(i) };
}

/* ------------------------------------------------------------------ the LEDs on a car instance */

export interface CarLeds {
  /** the endplate + mirror LEDs (one mesh, vertex colours) */
  mesh: THREE.Mesh;
  /** the RIS light meshes with this car's own material */
  ris: THREE.MeshStandardMaterial[];
  /** halo anchors (body space): 3 red (RIS, endplate L, R) then 2 amber (mirror L, R) */
  anchors: THREE.Object3D[];
  /** last applied state (colours only change on a change) */
  last: string;
  set(rear: boolean, amber: boolean, night: boolean, mirrorOff?: [boolean, boolean]): void;
}

const RED = new THREE.Color('#ff2a22'), RED_OFF = new THREE.Color('#2a0806');
const AMB = new THREE.Color('#ffae1e'), AMB_OFF = new THREE.Color('#2b1d05');

function boxInto(P: number[], C: number[], ch: number[], cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, chan: number) {
  const g = new THREE.BoxGeometry(sx, sy, sz).toNonIndexed();
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) { P.push(p.getX(i) + cx, p.getY(i) + cy, p.getZ(i) + cz); C.push(0, 0, 0); ch.push(chan); }
  g.dispose();
}

/** body-space bounding box of a part (null when missing / empty) */
function boxOf(body: THREE.Object3D, part: THREE.Object3D | null, filter?: (m: THREE.Mesh) => boolean) {
  if (!part) return null;
  body.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(body.matrixWorld).invert();
  const b = new THREE.Box3(), t = new THREE.Box3();
  part.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (filter && !filter(m))) return;
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    t.copy(m.geometry.boundingBox!).applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    b.union(t);
  });
  return b.isEmpty() ? null : b;
}

/**
 * Fit the LEDs to one car instance (call before its static parts are merged): the RIS light gets this car's own
 * material, the two endplate LEDs and the two mirror LEDs are one small vertex-coloured mesh on the body
 * (+1 draw call per car). Returns null when the model has no rear wing (garage previews etc. still work).
 */
export function fitCarLeds(body: THREE.Object3D, parts: { rearWing: THREE.Object3D | null; mirrorL: THREE.Object3D | null; mirrorR: THREE.Object3D | null }): CarLeds | null {
  // RIS: own material per car (the shared one stays for the garage)
  const ris: THREE.MeshStandardMaterial[] = [];
  const own = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  let risMesh: THREE.Mesh | null = null;
  body.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material)) return;
    const src = m.material as THREE.MeshStandardMaterial;
    if (src?.name !== 'rain_light') return;
    let mm = own.get(src);
    if (!mm) {
      mm = src.clone(); mm.name = 'rain_light_car'; mm.toneMapped = false; mm.emissive.set('#ff2018'); mm.emissiveIntensity = 0;
      mm.userData = {}; own.set(src, mm); ris.push(mm);
    }
    m.material = mm; risMesh ??= m;
  });
  const rw = boxOf(body, parts.rearWing, (m) => /endplate/i.test(m.name) || /endplate/i.test(m.parent?.name ?? ''));
  const rwAll = rw ?? boxOf(body, parts.rearWing);
  if (!rwAll) return null;
  const P: number[] = [], C: number[] = [], ch: number[] = [];
  const anchors: THREE.Object3D[] = [];
  const anchor = (x: number, y: number, z: number) => { const o = new THREE.Object3D(); o.position.set(x, y, z); anchors.push(o); return o; };
  // RIS anchor: the centre of the existing light
  const risBox = risMesh ? boxOf(body, risMesh) : null;
  const rc = risBox ? risBox.getCenter(new THREE.Vector3()) : new THREE.Vector3(0, 0.44, -2.67);
  anchor(rc.x, rc.y, (risBox?.min.z ?? rc.z) - 0.01);
  // endplate LEDs: a vertical strip on the trailing edge of each endplate, upper part
  const h = (rwAll.max.y - rwAll.min.y), sy = Math.min(0.2, h * 0.45);
  const cy = rwAll.max.y - sy * 0.5 - h * 0.08, z = rwAll.min.z + 0.012;
  for (const s of [1, -1]) {
    const x = s > 0 ? rwAll.max.x - 0.012 : rwAll.min.x + 0.012;
    boxInto(P, C, ch, x, cy, z, 0.022, sy, 0.03, 0);
    anchor(x, cy, z - 0.02);
  }
  // mirror LEDs: on the front face of each mirror pod, outer half (seen from the front / side only)
  for (const [part, s] of [[parts.mirrorL, 1], [parts.mirrorR, -1]] as const) {
    const b = boxOf(body, part);
    if (!b) { anchor(s * 0.48, 0.75, 0.9); continue; }
    const x = s > 0 ? b.max.x - (b.max.x - b.min.x) * 0.22 : b.min.x + (b.max.x - b.min.x) * 0.22;
    const y = (b.min.y + b.max.y) / 2, zf = b.max.z + 0.006;
    boxInto(P, C, ch, x, y, zf, Math.min(0.07, (b.max.x - b.min.x) * 0.35), 0.022, 0.012, s > 0 ? 1 : 2);
    anchor(x, y, zf + 0.02);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.computeVertexNormals();
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  mat.name = 'car_leds';
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'car_leds';
  mesh.userData.carPart = 'leds';
  body.add(mesh);
  for (const a of anchors) body.add(a);
  const col = g.getAttribute('color') as THREE.BufferAttribute;
  const leds: CarLeds = {
    mesh, ris, anchors, last: '',
    set(rear, amber, night, mirrorOff) {
      const key = `${+rear}${+amber}${+night}${mirrorOff ? +mirrorOff[0] + '' + +mirrorOff[1] : ''}`;
      if (key === leds.last) return;
      leds.last = key;
      for (const m of ris) m.emissiveIntensity = rear ? (night ? 9 : 6) : 0;
      for (let i = 0; i < ch.length; i++) {
        const c = ch[i] === 0 ? (rear ? RED : RED_OFF) : (amber && !(mirrorOff?.[ch[i] - 1]) ? AMB : AMB_OFF);
        col.setXYZ(i, c.r, c.g, c.b);
      }
      col.needsUpdate = true;
    },
  };
  leds.set(false, false, false);
  return leds;
}

/* ------------------------------------------------------------------ halo: one instanced billboard for all cars */

const haloVert = /* glsl */ `
attribute vec4 aHalo; // rgb colour (premultiplied by intensity), size (m)
varying vec3 vCol; varying vec2 vUv;
void main() {
  vUv = position.xy * 2.0;
  vCol = aHalo.rgb;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mv.xy += position.xy * aHalo.w;
  // pulled a little towards the camera so the glow is not cut by the bodywork it sits on
  mv.xyz += normalize(-mv.xyz) * 0.12;
  gl_Position = projectionMatrix * mv;
}`;
const haloFrag = /* glsl */ `
varying vec3 vCol; varying vec2 vUv;
void main() {
  float r = length(vUv);
  float a = exp(-r * r * 5.0) + 0.6 * exp(-r * r * 40.0);
  if (a < 0.01) discard;
  gl_FragColor = vec4(vCol * a, 1.0);
}`;

export function makeHaloMesh(max: number) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const halo = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
  halo.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aHalo', halo);
  const m = new THREE.ShaderMaterial({
    vertexShader: haloVert, fragmentShader: haloFrag, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false,
  });
  const mesh = new THREE.InstancedMesh(g, m, max);
  mesh.name = 'light_halos';
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.count = 0;
  return { mesh, halo };
}
