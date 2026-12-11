/**
 * Bolid 2026 v2 interior: every system as its own named node inside the car body,
 *   interior/<group>/<NN>_<Name>   userData = { id, nameEn, nameUz, functionUz, group }
 * built phase by phase (phase 1: cockpit & safety, parts 8–15; phase 2: front section, parts 1–7;
 * phase 3: electronics, parts 16–21;
 * phase 4: power unit, parts 22–30; phase 5: cooling, parts 31–36;
 * phase 6: transmission, parts 37–42;
 * phase 7: rear section, parts 43–49;
 * phase 8: braking, parts 50–54;
 * phase 9: wheels, parts 55–59;
 * phase 10: aerodynamics, parts 60–65).
 *
 * Garage: the whole interior with LODs, the body panels get a real thickness, and the views ("Ichki tuzilish"
 * X-ray, exploded view, group filter, picking + highlight) are driven through the rig. Races: only what is seen from
 * outside or from the cockpit camera is built (seat, belts, steering wheel + display) — the rest is culled.
 */
import * as THREE from 'three';
import { GROUPS, PART_BY_ID, partNodeName, type InteriorGroup, type PartInfo } from './catalog';
import { buildCockpitSteps, type BuiltPart } from './cockpit';
import { buildFrontSteps } from './front';
import { buildElectronics } from './electronics';
import { buildPower } from './power';
import { buildCooling } from './cooling';
import { buildTransmission } from './transmission';
import { buildRear } from './rear';
import { buildBrakes } from './brakes';
import { buildWheelParts } from './wheelParts';
import { buildAero } from './aero';
import { addBodyThickness } from './bodyShell';
import { triCount } from './shapes';
import { imat } from './materials';

export interface InteriorRig {
  root: THREE.Group;
  /** part id → its node */
  parts: Map<number, THREE.Object3D>;
  wheelSpin: THREE.Object3D | null;
  wheelScreen: THREE.Mesh | null;
  /** per-frame: steering wheel, pedals */
  update(s: { wheel: number; throttle: number; brake: number; speed?: number; dt?: number }): void;
  /** exploded view 0 … 1 */
  setExplode(t: number): void;
  /** X-ray: enclosing structures (the monocoque) turn half see-through so what is inside them shows */
  setXRay(on: boolean): void;
  /** only one group visible (null = all) */
  setFilter(g: InteriorGroup | null): void;
  highlight(id: number | null): void;
  /** triangle count per part (LOD 0) */
  stats(): { id: number; name: string; tris: number }[];
  dispose(): void;
}

/** Display canvas for the garage (static demo values); races use the live display from the cockpit camera code. */
export function demoDisplay() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#050608'; g.fillRect(0, 0, 256, 128);
  for (let k = 0; k < 15; k++) { g.fillStyle = k < 5 ? '#22e06b' : k < 9 ? '#ff2a2a' : '#1a1d23'; g.beginPath(); g.arc(14 + k * 16.4, 11, 6, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 68px Arial'; g.fillText('N', 128, 74);
  g.textAlign = 'left'; g.font = 'bold 30px Arial'; g.fillText('0', 10, 66);
  g.font = '14px Arial'; g.fillStyle = '#9aa1ad'; g.fillText('KM/S', 10, 92);
  g.textAlign = 'right'; g.font = 'bold 20px Arial'; g.fillStyle = '#22e06b'; g.fillText('−0.12', 250, 50);
  g.fillStyle = '#cfd5de'; g.fillText('100%', 250, 84);
  g.fillStyle = '#ffd23f'; g.fillRect(176, 108, 74, 8);
  g.textAlign = 'center'; g.font = 'bold 15px Arial'; g.fillStyle = '#2fd4ff'; g.fillText('MID', 124, 114);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

let tubGlassMat: THREE.MeshStandardMaterial | null = null;
const tubGlass = () => {
  if (!tubGlassMat) {
    tubGlassMat = (imat('carbon').clone() as THREE.MeshStandardMaterial);
    tubGlassMat.transparent = true; tubGlassMat.opacity = 0.42; tubGlassMat.depthWrite = false;
    tubGlassMat.userData.shared = true;
  }
  return tubGlassMat;
};

const highlightMat = new Map<THREE.Material, THREE.Material>();
function glow(m: THREE.Material) {
  let h = highlightMat.get(m);
  if (!h) {
    h = m.clone();
    const s = h as THREE.MeshStandardMaterial;
    if ('emissive' in s) { s.emissive = new THREE.Color('#2fd4ff'); s.emissiveIntensity = 0.55; }
    // unlit materials (the live display, glass): tint them instead
    else if ('color' in s && (s as unknown as THREE.MeshBasicMaterial).color) (s as unknown as THREE.MeshBasicMaterial).color = new THREE.Color('#8fe9ff');
    h.userData.shared = true;
    highlightMat.set(m, h);
  }
  return h;
}

/** Build the interior at once (races: only the few visible parts, from the loading screen). */
export function buildInterior(body: THREE.Object3D, byName: (n: string) => THREE.Object3D | null, mode: 'garage' | 'race', anchorsPos: Partial<Record<string, THREE.Vector3>> = {}): InteriorRig {
  const it = interiorSteps(body, byName, mode, anchorsPos);
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}

/**
 * Build the interior a phase per frame (the garage's "Ichki tuzilish": the fitting takes seconds on a phone, so the
 * screen keeps drawing and shows the progress 0 … 1 instead of freezing).
 */
export async function buildInteriorAsync(body: THREE.Object3D, byName: (n: string) => THREE.Object3D | null, mode: 'garage' | 'race', anchorsPos: Partial<Record<string, THREE.Vector3>>, onProgress?: (f: number) => void, cancelled?: () => boolean): Promise<InteriorRig | null> {
  const it = interiorSteps(body, byName, mode, anchorsPos);
  const times: number[] = [];
  if (import.meta.env.DEV) (globalThis as { __interiorSteps?: number[] }).__interiorSteps = times;
  for (;;) {
    const t0 = performance.now();
    const r = it.next();
    times.push(Math.round(performance.now() - t0));
    if (r.done) return r.value;
    onProgress?.(r.value);
    await new Promise((res) => requestAnimationFrame(() => setTimeout(res, 0)));
    if (cancelled?.()) { for (;;) { const e = it.next(); if (e.done) { e.value.dispose(); return null; } } }
  }
}

function* interiorSteps(body: THREE.Object3D, byName: (n: string) => THREE.Object3D | null, mode: 'garage' | 'race', anchorsPos: Partial<Record<string, THREE.Vector3>> = {}): Generator<number, InteriorRig, void> {
  const garage = mode === 'garage';
  const root = new THREE.Group();
  root.name = 'interior';
  body.add(root);
  const groups = new Map<InteriorGroup, THREE.Group>();
  const groupNode = (g: InteriorGroup) => {
    let n = groups.get(g);
    if (!n) { n = new THREE.Group(); n.name = g; root.add(n); groups.set(g, n); }
    return n;
  };
  const own: { dispose(): void }[] = [];
  const screenTex = garage ? demoDisplay() : null;
  const screenMat = new THREE.MeshBasicMaterial({ map: screenTex, color: screenTex ? '#ffffff' : '#050608', toneMapped: false });
  own.push(screenMat);
  if (screenTex) own.push(screenTex);

  const parts = new Map<number, THREE.Object3D>();
  const explodeOf = new Map<THREE.Object3D, { base: THREE.Vector3; v: THREE.Vector3 }>();
  let explodeT = 0;
  const tag = (info: PartInfo, node: THREE.Object3D) => {
    node.userData = { ...node.userData, id: info.id, nameEn: info.nameEn, nameUz: info.nameUz, functionUz: info.functionUz, group: info.group, interiorId: info.id };
    node.traverse((o) => { o.userData.interiorPart = info.id; if ((o as THREE.Mesh).isMesh) o.userData.carPart ??= 'interior'; });
  };
  const place = (bp: BuiltPart) => {
    const info = PART_BY_ID.get(bp.id)!;
    const name = partNodeName(info);
    let node = bp.node;
    if (node.parent) {
      // already lives inside another part (the display in the wheel): just name and tag it
      node.name = name;
    } else {
      const wrap = new THREE.Group();
      wrap.name = name;
      wrap.add(node);
      groupNode(info.group).add(wrap);
      node = wrap;
    }
    tag(info, node);
    if (node.userData.ownPart === 15 || bp.id === 15) node.traverse((o) => { o.userData.interiorPart = 15; });
    node.userData.path = `interior/${info.group}/${name}`;
    parts.set(bp.id, node);
    explodeOf.set(node, { base: node.position.clone(), v: bp.explode.clone() });
  };

  // ---- phase 1: cockpit & safety
  const ck = yield* buildCockpitSteps(body, byName, mode, screenMat);
  for (const bp of ck.parts) place(bp);
  // the halo itself (an existing outside part) belongs to part 9 too: it moves with its mounts in the exploded view
  const halo = byName('halo');
  if (garage && halo) {
    halo.traverse((o) => { o.userData.interiorPart = 9; });
    explodeOf.set(halo, { base: halo.position.clone(), v: new THREE.Vector3(0, 0.55, 0) });
  }
  // the driver rises with the seat in the exploded view
  for (const n of ['driver_body', 'driver_helmet']) {
    const d = byName(n);
    if (garage && d) explodeOf.set(d, { base: d.position.clone(), v: new THREE.Vector3(0, 0.6, -0.15) });
  }

  if (garage) yield 0.12;
  // ---- phase 2: front section (garage only; races keep the model's own simple suspension)
  const fr = garage ? yield* buildFrontSteps(body, byName, ck.shell, ck.tub, { FL: anchorsPos.FL, FR: anchorsPos.FR }) : null;
  if (fr) {
    for (const bp of fr.parts) place(bp);
    for (const e of fr.extras) explodeOf.set(e.obj, { base: e.obj.position.clone(), v: e.v.clone() });
  }
  if (garage) yield 0.25;
  // ---- phase 3: electronics (garage: everything; races: only the antennas / pitot outside the bodywork)
  const el = buildElectronics(body, mode, ck.shell, ck.container, fr?.corners ?? [], ck.pedals);
  for (const bp of el.parts) place(bp);

  if (garage) yield 0.35;
  // ---- phase 4: power unit (garage only: hidden under the engine cover in races)
  const pw = garage ? buildPower(ck.shell, ck.container, ck.tub) : null;
  if (pw) for (const bp of pw.parts) place(bp);
  if (garage) yield 0.5;
  // ---- phase 5: cooling (garage only)
  const cl = pw ? buildCooling(ck.shell, ck.container, pw.ceAt) : null;
  if (cl) for (const bp of cl.parts) place(bp);
  if (garage) yield 0.58;
  // ---- phase 6: transmission (garage only)
  const tr = garage ? buildTransmission(body, byName, ck.shell, { RL: anchorsPos.RL, RR: anchorsPos.RR }) : null;
  if (tr) for (const bp of tr.parts) place(bp);
  if (garage) yield 0.66;
  // ---- phase 7: rear section (garage only)
  const rr = garage ? buildRear(body, byName, ck.shell, { RL: anchorsPos.RL, RR: anchorsPos.RR }) : null;
  if (rr) for (const bp of rr.parts) place(bp);
  if (garage) yield 0.76;
  // ---- phase 8: braking (garage only: the rims carry wheel covers, so the discs never show in races)
  const br = garage ? buildBrakes(body, byName, mode, ck.shell, ck.container, anchorsPos as Partial<Record<'FL' | 'FR' | 'RL' | 'RR', THREE.Vector3>>, ck.pedals) : null;
  if (br) for (const bp of br.parts) place(bp);
  if (garage) yield 0.84;
  // ---- phase 9: wheels (garage only; the tyres and rims themselves are adopted once the wheels exist)
  const wp = garage ? buildWheelParts(byName, anchorsPos as Partial<Record<'FL' | 'FR' | 'RL' | 'RR', THREE.Vector3>>) : null;
  if (wp) for (const bp of wp.parts) place(bp);

  // existing model pieces that are these parts: they move with them in the exploded view and light up with them
  const adopted: { node: THREE.Object3D; id: number; v: THREE.Vector3 }[] = [];
  if (garage && halo) adopted.push({ node: halo, id: 9, v: new THREE.Vector3(0, 0.55, 0) });
  const wing = byName('front_wing'), noseNode = byName('nose');
  if (fr && wing) adopted.push({ node: wing, id: 1, v: new THREE.Vector3(0, 0, 0.95) });
  if (fr && noseNode) adopted.push({ node: noseNode, id: 2, v: new THREE.Vector3(0, 0.05, 0.6) });
  if (rr) for (const a of rr.adopt) {
    if (a.id > 0) adopted.push(a);
    else explodeOf.set(a.node, { base: a.node.position.clone(), v: a.v.clone() });
  }
  for (const a of adopted) if (a.id !== 9) {
    a.node.traverse((o) => { if (!o.userData.interiorPart) o.userData.interiorPart = a.id; });
    explodeOf.set(a.node, { base: a.node.position.clone(), v: a.v });
  }
  if (garage) yield 0.92;
  // ---- phase 10: aerodynamics (garage only); the flaps / actuators are carved out of the wings adopted above
  const ae = garage ? buildAero(body, byName, ck.shell) : null;
  if (ae) {
    for (const bp of ae.parts) place(bp);
    for (const a of ae.adopt) {
      a.node.traverse((o) => { if (a.force || !o.userData.interiorPart) o.userData.interiorPart = a.id; });
      adopted.push(a);
      explodeOf.set(a.node, { base: a.node.position.clone(), v: a.v });
    }
  }

  // ---- exploded view: the bodywork itself moves away too (nothing may stay where the car was — the see-through
  // panels left behind looked like a copy of the car): the engine cover up, the sidepods outwards, the chassis skin
  // and its mirrors up off the monocoque, the floor and diffuser down / back
  if (garage) {
    const panelMoves: [string, THREE.Vector3][] = [
      ['chassis', V3(0, 0.42, 0)], ['mirror_L', V3(0.22, 0.42, 0)], ['mirror_R', V3(-0.22, 0.42, 0)],
      ['engine_cover', V3(0, 0.78, -0.3)], ['sidepod_L', V3(0.9, 0.12, 0)], ['sidepod_R', V3(-0.9, 0.12, 0)],
      ['floor', V3(0, -0.1, 0)], ['diffuser', V3(0, -0.06, -0.55)], ['rain_light', V3(0, 0.05, -0.75)],
    ];
    for (const [n, v] of panelMoves) {
      const o = byName(n);
      if (o && !explodeOf.has(o)) explodeOf.set(o, { base: o.position.clone(), v });
    }
  }

  // ---- body panels with a real thickness (garage: the car is opened up there)
  if (garage) addBodyThickness(['chassis', 'nose', 'sidepod_L', 'sidepod_R', 'engine_cover', 'floor'].map(byName));

  let highlighted: number | null = null;
  const swapped = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  return {
    root, parts, wheelSpin: ck.wheelSpin, wheelScreen: ck.wheelScreen,
    update(s) {
      // the wheel's local +Z faces the driver: a left turn (input > 0) is anticlockwise as the driver sees it
      fr?.update();
      el.update();
      pw?.update();
      tr?.update();
      rr?.update();
      br?.update({ brake: s.brake, speed: s.speed ?? 0, dt: s.dt ?? 1 / 60 });
      if (wp) {
        wp.update();
        for (const a of wp.adoptLater()) {
          a.node.userData.interiorPart = a.id;
          adopted.push(a);
          explodeOf.set(a.node, { base: a.node.position.clone(), v: a.v.clone() });
          if (explodeT > 0) a.node.position.copy(a.node.position).addScaledVector(a.v, explodeT);
        }
      }
      if (ck.wheelSpin) ck.wheelSpin.rotation.z = THREE.MathUtils.clamp(s.wheel, -1, 1) * Math.PI;
      if (ck.pedals) {
        ck.pedals.throttle.rotation.x = ck.pedals.throttle.userData.rest + s.throttle * 0.32;
        ck.pedals.brake.rotation.x = ck.pedals.brake.userData.rest + s.brake * 0.18;
      }
    },
    setExplode(t) {
      const e = t * t * (3 - 2 * t);
      explodeT = e;
      for (const [o, x] of explodeOf) o.position.copy(x.base).addScaledVector(x.v, e);
    },
    setXRay(on) {
      // the monocoque and the impact structure: half see-through, so what is inside them shows
      for (const n of parts.values()) n.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || !m.userData.xray) return;
        if (on) { if (!m.userData.solid) m.userData.solid = m.material; m.material = tubGlass(); }
        else if (m.userData.solid) { m.material = m.userData.solid; delete m.userData.solid; }
      });
    },
    setFilter(g) {
      for (const [id, n] of parts) {
        const info = PART_BY_ID.get(id)!;
        if (id === 15) continue;
        n.visible = !g || info.group === g;
      }
      if (halo && garage) halo.visible = !g || g === 'cockpit';
      // the driver only with the cockpit group (he hides the other systems)
      for (const d of ['driver_body', 'driver_helmet']) { const o = byName(d); if (o && garage) o.visible = !g || g === 'cockpit'; }
    },
    highlight(id) {
      for (const [m, mat] of swapped) m.material = mat;
      swapped.clear();
      highlighted = id;
      if (id === null) return;
      const targets: THREE.Object3D[] = [];
      const n = parts.get(id);
      if (n) targets.push(n);
      for (const a of adopted) if (a.id === id) targets.push(a.node);
      for (const t of targets) t.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || m.userData.carPart === 'skin') return;
        if (id !== 15 && m.userData.interiorPart === 15) return;
        if (m.userData.interiorPart !== undefined && m.userData.interiorPart !== id && t !== n) return;   // e.g. the wing's flaps (own parts)
        swapped.set(m, m.material);
        // see-through bodywork (nose, wing) lights up in its own solid material
        const base = ORIG.get(m) ?? m.material;
        m.material = Array.isArray(base) ? base.map(glow) : glow(base);
      });
      void highlighted;
    },
    stats() {
      return [...parts.entries()].sort((a, b) => a[0] - b[0]).map(([id, n]) => ({ id, name: n.name, tris: triCount(n) + adopted.filter((a) => a.id === id).reduce((s, a) => s + triCount(a.node), 0) }));
    },
    dispose() { for (const o of own) o.dispose(); },
  };
}

export { GROUPS };

/** Body panel groups that can be hidden one by one in the "Ichki tuzilish" view. */
export const PANELS: { id: string; nameUz: string; nameEn: string; nodes: string[] }[] = [
  { id: 'nose', nameUz: 'Burun', nameEn: 'Nose', nodes: ['nose'] },
  { id: 'chassis', nameUz: 'Kuzov', nameEn: 'Chassis', nodes: ['chassis'] },
  { id: 'sidepods', nameUz: 'Yon qutilar', nameEn: 'Sidepods', nodes: ['sidepod_L', 'sidepod_R'] },
  { id: 'cover', nameUz: 'Dvigatel qopqog‘i', nameEn: 'Engine cover', nodes: ['engine_cover'] },
  { id: 'floor', nameUz: 'Pol', nameEn: 'Floor', nodes: ['floor', 'diffuser'] },
  { id: 'wings', nameUz: 'Qanotlar', nameEn: 'Wings', nodes: ['front_wing', 'rear_wing'] },
];

const glassCache = new Map<string, THREE.MeshStandardMaterial>();
const glass = (inner: boolean) => {
  const k = inner ? 'in' : 'out';
  let m = glassCache.get(k);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: inner ? '#33404c' : '#9fd8ff', transparent: true, opacity: inner ? 0.08 : 0.13, depthWrite: false, roughness: 0.5, metalness: 0 });
    m.userData.shared = true;
    glassCache.set(k, m);
  }
  return m;
};
const ORIG = new WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>();
/**
 * Garage "Ichki tuzilish": the bodywork turns see-through (its inner skin too) so every interior part shows; any
 * panel group can also be hidden completely. `on` false restores the normal car.
 */
export function setBodyView(byName: (n: string) => THREE.Object3D | null, on: boolean, hidden: string[] = []) {
  for (const p of PANELS) {
    const hide = on && hidden.includes(p.id);
    for (const n of p.nodes) {
      const node = byName(n);
      node?.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || m.userData.carPart === 'interior' || m.userData.carPart === 'aero' || m.userData.carPart === 'debug') return;
        // model pieces replaced by the interior parts stay hidden
        if (m.userData.replaced || m.parent?.userData.replaced) { m.visible = false; return; }
        // the wings' moving flaps stay solid (they are parts 64 / 65)
        if (p.id === 'wings' && /flap/.test(m.parent?.name ?? '')) return;
        const skin = m.userData.carPart === 'skin';
        if (on) { if (!ORIG.has(m)) ORIG.set(m, m.material); m.material = glass(skin); }
        else if (ORIG.has(m)) { m.material = ORIG.get(m)!; ORIG.delete(m); }
        m.visible = !hide;
      });
    }
  }
}
