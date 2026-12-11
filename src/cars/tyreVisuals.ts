/**
 * Procedural tyres: LatheGeometry from a profile curve (flat crowned tread, rounded shoulders, bulged
 * sidewall), sidewall artwork on a CanvasTexture (invented brand "TURON", Uzbek compound name, compound
 * colour ring), slick or grooved tread as a normal map, a "worn" overlay blended by wear %, and a
 * rotational blur at speed (the texture is smeared round the wheel) so wheels never strobe backwards.
 *
 * Geometry frame: axle along local X, tyre centred on the origin. Everything here is cached and shared.
 */
import * as THREE from 'three';
import { TYRES, TYRE_SIZE, type Compound } from '../data/tyres';

export type Axle = 'front' | 'rear';
export type TyreDetail = 'high' | 'medium' | 'low';
const SEGMENTS: Record<TyreDetail, number> = { high: 96, medium: 64, low: 32 };
const PROFILE_PTS: Record<TyreDetail, number> = { high: 72, medium: 40, low: 18 };

interface Profile { points: THREE.Vector2[]; vTread: [number, number]; vRing: [number, number]; vText: [number, number] }
const profileCache = new Map<string, Profile>();

/** Cross-section from bead to bead (x = radius, y = position across the width). */
function profile(axle: Axle, detail: TyreDetail = 'high'): Profile {
  const hit = profileCache.get(axle + detail);
  if (hit) return hit;
  const R = TYRE_SIZE.radius;
  const { width, bead } = TYRE_SIZE[axle];
  const hw = width / 2;
  const side = (s: number) => [
    new THREE.Vector2(bead, s * hw * 0.86),             // bead seat on the rim
    new THREE.Vector2(bead + 0.03, s * hw * 0.97),
    new THREE.Vector2((bead + R) / 2, s * hw * 1.0),    // sidewall bulge
    new THREE.Vector2(R - 0.032, s * hw * 0.985),
    new THREE.Vector2(R - 0.012, s * hw * 0.93),        // shoulder
    new THREE.Vector2(R - 0.003, s * hw * 0.8),
  ];
  const ctrl = [...side(-1), new THREE.Vector2(R, 0), ...side(1).reverse()];
  const curve = new THREE.SplineCurve(ctrl);
  const N = PROFILE_PTS[detail];
  const points = curve.getSpacedPoints(N);
  // the spline overshoots the crown a little: clamp the tread to the nominal radius
  for (const p of points) p.x = Math.min(p.x, R);
  // v ranges (v = i / N along the profile)
  let t0 = 1, t1 = 0, r0 = 1, r1 = 0;
  points.forEach((p, i) => {
    const v = i / N;
    if (p.x > R - 0.008) { t0 = Math.min(t0, v); t1 = Math.max(t1, v); }
    if (p.x > R - 0.05 && p.x < R - 0.036 && v < 0.5) { r0 = Math.min(r0, v); r1 = Math.max(r1, v); }
  });
  const out: Profile = { points, vTread: [t0, t1], vRing: [r0, r1], vText: [0.05, r0 - 0.015] };
  profileCache.set(axle + detail, out);
  return out;
}

const geoCache = new Map<string, THREE.BufferGeometry>();
/** Tyre mesh geometry, axle along X, smooth normals (perfectly round outline). */
export function tyreGeometry(axle: Axle, detail: TyreDetail) {
  const key = axle + detail;
  const hit = geoCache.get(key);
  if (hit) return hit;
  const g = new THREE.LatheGeometry(profile(axle, detail).points, SEGMENTS[detail]);
  // lathe axis is Y: turn it onto X
  g.rotateZ(-Math.PI / 2);
  g.computeVertexNormals();
  g.userData.shared = true;
  geoCache.set(key, g);
  return g;
}

/* ------------------------------------------------------------------ textures */
const W = 1024, H = 256;
const texCache = new Map<string, THREE.Texture>();

function canvas(w = W, h = H) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function rng(seed: number) { return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }

/** Groove pattern of a tread (1 = groove) in canvas pixels of the tread band. */
function grooveAt(kind: 'inter' | 'wet', u: number, t: number) {
  // u 0..1 round the tyre, t 0..1 across the tread
  const n = kind === 'wet' ? 36 : 24;                   // chevrons round the tyre
  const circ = kind === 'wet' ? [0.3, 0.7] : [0.33, 0.67]; // circumferential grooves
  const cw = kind === 'wet' ? 0.035 : 0.025;
  for (const c of circ) if (Math.abs(t - c) < cw) return 1;
  const tc = Math.abs(t - 0.5);
  const phase = (u * n + tc * (kind === 'wet' ? 1.6 : 1.2)) % 1;
  const width = kind === 'wet' ? 0.13 : 0.09;
  const reach = kind === 'wet' ? 0.47 : 0.42;
  if (tc < reach && tc > 0.04 && phase < width) return 1;
  return 0;
}

/** Colour map: rubber, sidewall art and grooves. Shared per compound and axle. */
export function tyreColorMap(compound: Compound, axle: Axle) {
  const key = 'c' + compound + axle;
  const hit = texCache.get(key);
  if (hit) return hit;
  const spec = TYRES[compound];
  const pr = profile(axle);
  const c = canvas();
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1c1d20';
  ctx.fillRect(0, 0, W, H);
  // sidewalls a touch darker and smoother than the tread
  const vy = (v: number) => v * H;
  ctx.fillStyle = '#151618';
  ctx.fillRect(0, 0, W, vy(pr.vTread[0]));
  ctx.fillRect(0, vy(pr.vTread[1]), W, H - vy(pr.vTread[1]));
  // compound ring on both sidewalls
  ctx.fillStyle = spec.color;
  const rh = Math.max(3, vy(pr.vRing[1] - pr.vRing[0]));
  ctx.fillRect(0, vy(pr.vRing[0]), W, rh);
  ctx.fillRect(0, H - vy(pr.vRing[0]) - rh, W, rh);
  // brand + compound name along the arc, twice round each sidewall
  const textBand = (vA: number, vB: number, flip: boolean) => {
    const y0 = vy(vA), y1 = vy(vB), hpx = Math.abs(y1 - y0);
    for (const u of [0.12, 0.62]) {
      ctx.save();
      ctx.translate(u * W, (y0 + y1) / 2);
      ctx.scale(flip ? -1 : 1, flip ? -1 : 1);
      ctx.font = `900 ${Math.round(hpx * 0.62)}px "Arial Black", Arial, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#e9ebee';
      ctx.fillText('TURON', 0, 0);
      ctx.font = `800 ${Math.round(hpx * 0.42)}px Arial, sans-serif`;
      ctx.fillStyle = spec.color === '#EEEEEE' ? '#dfe2e6' : spec.color;
      ctx.fillText(spec.nameUz, W * 0.2, 0);
      ctx.fillText(spec.nameUz, -W * 0.2, 0);
      ctx.restore();
    }
  };
  // CanvasTexture is flipped (v = 1 − y/H): the top of the canvas is the +X sidewall, the bottom the −X one.
  // Seen from +X the u direction runs counter-clockwise and "outward" is canvas-down, so that side is drawn
  // rotated 180°; seen from −X it is clockwise and outward is canvas-up, drawn as is.
  textBand(pr.vText[0], pr.vText[1], true);
  textBand(1 - pr.vText[1], 1 - pr.vText[0], false);
  // tread: grooves darker for rain tyres, fine graining for slicks
  const t0 = vy(pr.vTread[0]), t1 = vy(pr.vTread[1]);
  if (spec.tread !== 'slick') {
    const img = ctx.getImageData(0, Math.floor(t0), W, Math.ceil(t1 - t0));
    for (let y = 0; y < img.height; y++) for (let x = 0; x < W; x++) {
      if (!grooveAt(spec.tread, x / W, y / img.height)) continue;
      const i = (y * W + x) * 4;
      img.data[i] = 9; img.data[i + 1] = 9; img.data[i + 2] = 10;
    }
    ctx.putImageData(img, 0, Math.floor(t0));
  } else {
    const r = rng(7);
    ctx.fillStyle = 'rgba(255,255,255,0.025)';
    for (let k = 0; k < 2500; k++) ctx.fillRect(r() * W, t0 + r() * (t1 - t0), 2 + r() * 6, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  texCache.set(key, tex);
  return tex;
}

/** Normal map from a height field: grooves for inter/wet, graining for slicks. Shared per tread kind and axle. */
export function tyreNormalMap(tread: 'slick' | 'inter' | 'wet', axle: Axle) {
  const key = 'n' + tread + axle;
  const hit = texCache.get(key);
  if (hit) return hit;
  const pr = profile(axle);
  const w = 512, h = 128;
  const height = new Float32Array(w * h);
  const r = rng(tread === 'slick' ? 3 : 11);
  const t0 = pr.vTread[0] * h, t1 = pr.vTread[1] * h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0;
    if (y >= t0 && y <= t1) {
      if (tread === 'slick') v = r() * 0.12;
      else v = grooveAt(tread, x / w, (y - t0) / (t1 - t0)) ? -(tread === 'wet' ? 1 : 0.7) : 0;
    } else v = r() * 0.03;
    height[y * w + x] = v;
  }
  const c = canvas(w, h);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const s = tread === 'slick' ? 1.2 : 3.2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const hx = height[y * w + ((x + 1) % w)] - height[y * w + ((x - 1 + w) % w)];
    const hy = height[Math.min(h - 1, y + 1) * w + x] - height[Math.max(0, y - 1) * w + x];
    const n = new THREE.Vector3(-hx * s, -hy * s, 1).normalize();
    const i = (y * w + x) * 4;
    img.data[i] = (n.x * 0.5 + 0.5) * 255; img.data[i + 1] = (n.y * 0.5 + 0.5) * 255; img.data[i + 2] = (n.z * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  texCache.set(key, tex);
  return tex;
}

/** Marbles, scuffs and rubber pick-up, blended in as the tyre wears (alpha = coverage). */
export function tyreWornMap(axle: Axle) {
  const key = 'w' + axle;
  const hit = texCache.get(key);
  if (hit) return hit;
  const pr = profile(axle);
  const c = canvas(512, 128);
  const ctx = c.getContext('2d')!;
  const r = rng(29);
  const t0 = pr.vTread[0] * 128, t1 = pr.vTread[1] * 128;
  // grained, lighter tread surface
  for (let k = 0; k < 900; k++) {
    ctx.fillStyle = `rgba(${120 + r() * 40},${115 + r() * 35},${105 + r() * 30},${0.25 + r() * 0.35})`;
    ctx.fillRect(r() * 512, t0 + r() * (t1 - t0), 4 + r() * 22, 1 + r() * 2);
  }
  // pick-up (marbles) on the shoulders, brake dust on the sidewalls
  for (let k = 0; k < 320; k++) {
    const edge = r() < 0.5 ? t0 + r() * 8 : t1 - r() * 8;
    ctx.fillStyle = `rgba(30,26,22,${0.5 + r() * 0.4})`;
    ctx.beginPath(); ctx.arc(r() * 512, edge, 1 + r() * 2.5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = 'rgba(70,58,46,0.35)';
  ctx.fillRect(0, 0, 512, t0 * 0.5);
  ctx.fillRect(0, 128 - (128 - t1) * 0.5, 512, (128 - t1) * 0.5);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  texCache.set(key, tex);
  return tex;
}

/* ------------------------------------------------------------------ material */
export interface TyreDeform { uSpin: { value: number }; uSquash: { value: number }; uLat: { value: number }; uTwist: { value: number } }
export interface TyreMaterial extends THREE.MeshStandardMaterial {
  userData: { uWear: { value: number }; uBlur: { value: number }; compound: Compound; axle: Axle } & TyreDeform;
}

/**
 * The tyre deforms with its load (vertex shader, in the wheel's non-spinning frame; everything in car units):
 *   uSquash  the tread under the hub is pressed flat onto the road and the sidewall bulges out (vertical load)
 *   uLat     the contact patch shifts sideways relative to the rim and the sidewall leans (lateral force)
 *   uTwist   the contact patch twists a little about the vertical (slip angle)
 *   uSpin    the wheel's rolling angle (to find "down" on the spinning mesh)
 * All zero = the round tyre (distant cars).
 */
const DEFORM_VERTEX = `
  vec3 transformed = vec3( position );
  if ( uSquash + abs( uLat ) + abs( uTwist ) > 0.0 ) {
    float cs = cos( uSpin ), sn = sin( uSpin );
    vec3 p = vec3( transformed.x, cs * transformed.y - sn * transformed.z, sn * transformed.y + cs * transformed.z );
    float r = max( length( p.yz ), 1e-4 );
    float h = clamp( ( r - uBead ) / max( 1e-4, uTyreR - uBead ), 0.0, 1.0 );   // 0 at the rim … 1 at the tread
    float down = -p.y / r;                                                   // 1 straight below the hub
    // squash: a flat contact patch at R − squash; points that would sink below it are pulled in (radially)
    float flatR = ( uTyreR - uSquash ) / max( down, 0.05 );
    float push = max( 0.0, r - flatR ) * smoothstep( 0.0, 0.25, down );
    p.yz *= ( r - push * h ) / r;
    // the sidewall bulges out where it is squashed
    p.x += sign( p.x ) * uSquash * 0.9 * sin( 3.14159 * h ) * smoothstep( 0.45, 1.0, down );
    // lateral deflection: the lower sidewall leans, the contact patch moves sideways relative to the rim
    float lean = h * h * smoothstep( -0.3, 1.0, down );
    p.x += uLat * lean;
    // twist of the contact patch about the vertical
    float tw = uTwist * h * smoothstep( 0.5, 1.0, down );
    float ct = cos( tw ), st = sin( tw );
    p.xz = vec2( p.x * ct - p.z * st, p.x * st + p.z * ct );
    transformed = vec3( p.x, cs * p.y + sn * p.z, -sn * p.y + cs * p.z );
  }
`;

/** Tyre material (one per wheel: wear and blur are per wheel; textures are shared). */
export function createTyreMaterial(compound: Compound, axle: Axle): TyreMaterial {
  const spec = TYRES[compound];
  const m = new THREE.MeshStandardMaterial({
    map: tyreColorMap(compound, axle),
    normalMap: tyreNormalMap(spec.tread, axle),
    normalScale: new THREE.Vector2(1, 1),
    roughness: 0.82,
    metalness: 0,
  }) as TyreMaterial;
  const uWear = { value: 0 }, uBlur = { value: 0 };
  const uSpin = { value: 0 }, uSquash = { value: 0 }, uLat = { value: 0 }, uTwist = { value: 0 };
  const worn = tyreWornMap(axle);
  m.userData = { uWear, uBlur, compound, axle, uSpin, uSquash, uLat, uTwist };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWear = uWear;
    sh.uniforms.uBlur = uBlur;
    sh.uniforms.wornMap = { value: worn };
    Object.assign(sh.uniforms, { uSpin, uSquash, uLat, uTwist, uTyreR: { value: TYRE_SIZE.radius }, uBead: { value: TYRE_SIZE[axle].bead } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uSpin;\nuniform float uSquash;\nuniform float uLat;\nuniform float uTwist;\nuniform float uTyreR;\nuniform float uBead;')
      .replace('#include <begin_vertex>', DEFORM_VERTEX);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uWear;\nuniform float uBlur;\nuniform sampler2D wornMap;')
      .replace('#include <map_fragment>', `
#ifdef USE_MAP
  // rotational blur: average samples round the wheel (u), more at speed
  vec4 sampledDiffuseColor = vec4(0.0);
  float bw = uBlur * 0.06;
  for (int i = 0; i < 7; i++) sampledDiffuseColor += texture2D(map, vMapUv + vec2(bw * (float(i) / 6.0 - 0.5), 0.0));
  sampledDiffuseColor /= 7.0;
  vec4 wornC = texture2D(wornMap, vMapUv);
  sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, wornC.rgb, wornC.a * clamp(uWear * 1.25, 0.0, 1.0));
  diffuseColor *= sampledDiffuseColor;
#endif`)
      .replace('#include <normal_fragment_maps>', `
#ifdef USE_NORMALMAP_TANGENTSPACE
  vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
  // lower tread contrast at speed (and a little as the tread wears flat)
  mapN.xy *= normalScale * (1.0 - 0.85 * uBlur) * (1.0 - 0.3 * uWear);
  normal = normalize( tbn * mapN );
#endif`);
  };
  m.customProgramCacheKey = () => 'tyre';
  return m;
}

/** A soft radial "spin blur" disc laid over the rim face at speed. Shared texture. */
export function spinBlurTexture() {
  const hit = texCache.get('blur');
  if (hit) return hit;
  const c = canvas(256, 256);
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 6, 128, 128, 128);
  g.addColorStop(0, 'rgba(40,42,46,0.9)');
  g.addColorStop(0.18, 'rgba(70,72,78,0.55)');
  g.addColorStop(0.55, 'rgba(48,50,55,0.6)');
  g.addColorStop(0.8, 'rgba(30,31,34,0.75)');
  g.addColorStop(0.97, 'rgba(25,25,28,0.85)');
  g.addColorStop(1, 'rgba(25,25,28,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  // faint concentric streaks
  for (let k = 0; k < 18; k++) {
    ctx.strokeStyle = `rgba(255,255,255,${0.02 + (k % 3) * 0.01})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(128, 128, 30 + k * 5.3, 0, Math.PI * 2); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  texCache.set('blur', tex);
  return tex;
}
