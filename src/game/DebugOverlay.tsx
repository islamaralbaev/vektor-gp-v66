/**
 * Track debug view (G key / settings): spline and control points, track edges and
 * barriers, sector gates, corner labels, braking points with entry→apex speeds,
 * the racing line coloured by braking need, Wing Boost zones and TV camera spots.
 */
import { useMemo } from 'react';
import * as THREE from 'three';
import { normalizePoints, type BuiltTrack } from '../tracks/buildTrack';
import type { CarSpec } from '../data/carSpec';
import { getProfile } from '../ai/profile';

function label(text: string, color = '#ffffff', bg = 'rgba(10,12,16,0.82)', w = 256) {
  const c = document.createElement('canvas');
  c.width = w; c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = bg; g.fillRect(0, 0, w, 64);
  g.fillStyle = color; g.font = 'bold 34px Saira, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, 33, w - 10);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  s.scale.set((w / 64) * 1.6, 1.6, 1);
  s.renderOrder = 10;
  return s;
}

function line(points: number[], color: string | null, colors?: number[], width = 1) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  if (colors) g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const m = new THREE.LineBasicMaterial({ color: color ?? '#ffffff', vertexColors: !!colors, depthTest: false, transparent: true, linewidth: width });
  const l = new THREE.Line(g, m);
  l.renderOrder = 9;
  l.frustumCulled = false;
  return l;
}

export function buildDebug(t: BuiltTrack, spec?: CarSpec) {
  const root = new THREE.Group();
  const n = t.n;
  const pt = (i: number, d: number, up: number) => [t.px[i] + t.nx[i] * d, t.py[i] + up, t.pz[i] + t.nz[i] * d];
  const loop = (fn: (i: number) => number[]) => { const a: number[] = []; for (let j = 0; j <= n; j++) a.push(...fn(j % n)); return a; };
  root.add(line(loop((i) => pt(i, 0, 0.35)), '#ffffff'));
  root.add(line(loop((i) => pt(i, t.hw[i], 0.3)), '#8a93a3'));
  root.add(line(loop((i) => pt(i, -t.hw[i], 0.3)), '#8a93a3'));
  root.add(line(loop((i) => pt(i, t.wallL[i], 1.4)), '#ff9f43'));
  root.add(line(loop((i) => pt(i, -t.wallR[i], 1.4)), '#ff9f43'));
  // racing line coloured by the car's target speed (red slow → yellow → green fast)
  const prof = spec ? getProfile(t, spec) : { speed: t.racing.speed, zone: t.racing.zone, brakePoints: [] as { i: number }[] };
  let vmin = Infinity, vmax = 0;
  for (let i = 0; i < n; i++) { vmin = Math.min(vmin, prof.speed[i]); vmax = Math.max(vmax, prof.speed[i]); }
  const col = new THREE.Color();
  const rlPts: number[] = [], rlCol: number[] = [];
  for (let j = 0; j <= n; j++) {
    const i = j % n;
    rlPts.push(t.racing.x[i], t.py[i] + 0.5, t.racing.z[i]);
    const f = (prof.speed[i] - vmin) / Math.max(1, vmax - vmin);
    col.setHSL(f * 0.33, 0.95, 0.5);
    rlCol.push(col.r, col.g, col.b);
  }
  root.add(line(rlPts, null, rlCol));
  // Wing Boost zones
  for (const [a, b] of t.wingZones) {
    const pts: number[] = [];
    const ia = Math.floor(a / t.spacing), ib = Math.floor(b / t.spacing);
    for (let k = ia; k !== ib; k = (k + 1) % n) pts.push(...pt(k, 0, 0.8));
    root.add(line(pts, '#22e06b'));
  }
  // control points
  const cp = new THREE.InstancedMesh(new THREE.SphereGeometry(0.9, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffd23f', depthTest: false }), t.data.points.length);
  normalizePoints(t.data).forEach(({ x, z, y }, k) => {
    cp.setMatrixAt(k, new THREE.Matrix4().makeTranslation(x, (y ?? 0) + 1, z));
    const s = label(String(k), '#ffd23f', 'rgba(10,12,16,0.7)', 96);
    s.position.set(x, (y ?? 0) + 3.2, z);
    s.scale.multiplyScalar(0.9);
    root.add(s);
  });
  cp.renderOrder = 9;
  root.add(cp);
  // sector gates
  const gate = (s: number, text: string, color: string) => {
    const i = Math.floor(s / t.spacing) % n;
    const pts = [...pt(i, t.wallL[i], 0), ...pt(i, t.wallL[i], 8), ...pt(i, -t.wallR[i], 8), ...pt(i, -t.wallR[i], 0)];
    root.add(line(pts, color));
    const l = label(text, color);
    const p = pt(i, 0, 10); l.position.set(p[0], p[1], p[2]);
    root.add(l);
  };
  gate(0, 'START / S1', '#ff3b2f');
  gate(t.sectorS[0], 'S2', '#2fd4ff');
  gate(t.sectorS[1], 'S3', '#b45cff');
  // corner labels
  for (const c of t.corners) {
    const i = Math.floor(c.s / t.spacing) % n;
    const l = label(c.name ? `${c.label} ${c.name}` : c.label, '#ffffff', 'rgba(27,63,158,0.85)', c.name ? 384 : 128);
    const p = pt(i, 0, 7); l.position.set(p[0], p[1], p[2]);
    root.add(l);
  }
  // braking points: where the racing line turns red, with entry and minimum speed
  const v = prof.speed;
  for (let i = 0; i < n; i++) {
    const prev = (i - 1 + n) % n;
    if (!(prof.zone[i] === 2 && prof.zone[prev] !== 2)) continue;
    let mn = v[i];
    for (let k = 0; k < 120; k++) mn = Math.min(mn, v[(i + k) % n]);
    const x = t.racing.x[i], z = t.racing.z[i], y = t.py[i];
    root.add(line([x, y, z, x, y + 5, z], '#ff3b2f'));
    const l = label(`${Math.round(v[i] * 3.6)} → ${Math.round(mn * 3.6)} km/h`, '#ff6b5f', 'rgba(10,12,16,0.82)', 320);
    l.position.set(x, y + 5.8, z);
    root.add(l);
  }
  // pit lane centre line
  if (t.pit) {
    const p = t.pit, pts: number[] = [];
    for (let i = 0; i < n; i++) if (p.mode[i]) pts.push(...pt(i, p.center[i] * p.side, 0.6));
    root.add(line(pts, '#2fd4ff'));
  }
  // TV camera positions
  for (const c of t.tvCams) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#2fd4ff', wireframe: true }));
    m.position.set(c.x, c.y, c.z);
    root.add(m);
  }
  return root;
}

export function DebugOverlay({ track, spec }: { track: BuiltTrack; spec?: CarSpec }) {
  const obj = useMemo(() => buildDebug(track, spec), [track, spec]);
  return <primitive object={obj} />;
}
