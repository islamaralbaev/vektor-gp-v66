/**
 * Road material: rubbered-in racing line when dry; when wet the asphalt turns
 * darker and glossy, puddles reflect the sky, and a dry line grows along the
 * racing line as the session goes on. Driven by two uniforms per frame.
 */
import * as THREE from 'three';

export const roadUniforms = {
  uWet: { value: 0 },      // 0 dry … 1 soaked
  uDry: { value: 0 },      // 0 no dry line … 1 dry line fully formed
  uPuddle: { value: null as THREE.Texture | null },
};

function puddleNoise() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256);
  let s = 12345;
  const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 70; i++) {
    const x = r() * 256, y = r() * 256, rad = 8 + r() * 30;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, 'rgba(255,255,255,0.9)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) { g.save(); g.translate(ox, oy); g.beginPath(); g.ellipse(x, y, rad * 1.6, rad, r() * 3, 0, Math.PI * 2); g.fill(); g.restore(); }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function createRoadMaterial(map: THREE.Texture) {
  roadUniforms.uPuddle.value ??= puddleNoise();
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.92, metalness: 0, envMapIntensity: 1 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWet = roadUniforms.uWet;
    sh.uniforms.uDry = roadUniforms.uDry;
    sh.uniforms.uPuddle = roadUniforms.uPuddle;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aLine;\nvarying float vLine;\nvarying vec2 vWorldXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLine = aLine;\nvWorldXZ = (modelMatrix * vec4(position, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uWet;\nuniform float uDry;\nuniform sampler2D uPuddle;\nvarying float vLine;\nvarying vec2 vWorldXZ;\nfloat gWet;\nfloat gPuddle;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float onLine = 1.0 - smoothstep(0.7, 2.4, vLine);
        // rubbered-in racing line (dry) — darker, slightly smoother
        diffuseColor.rgb *= 1.0 - 0.22 * onLine;
        gWet = uWet * (1.0 - uDry * onLine);
        gPuddle = smoothstep(0.55, 0.8, texture2D(uPuddle, vWorldXZ * 0.018).r) * gWet * (1.0 - onLine * 0.8);
        diffuseColor.rgb *= mix(1.0, 0.5, gWet);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.06, 0.07), gPuddle * 0.6);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.28, gWet);
        roughnessFactor = mix(roughnessFactor, 0.04, gPuddle);
        roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.85, onLine);`);
  };
  m.customProgramCacheKey = () => 'wetRoad';
  return m;
}
