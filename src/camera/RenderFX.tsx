/**
 * Image quality helpers for the race view.
 *  - MaxAnisotropy: raises every loaded texture to the GPU's maximum anisotropy (sharp kerbs and road at grazing angles).
 *  - SpeedBlur (High only): above 200 km/h the scene is rendered to a target and drawn back with a
 *    radial blur that leaves the centre sharp. Below that speed it costs nothing extra.
 */
import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { getSession } from '../game/session';
import { SPEED_FX } from './cameras';
import { warmPasses } from '../game/prewarm';
import { drawn } from '../game/gfxGuard';

/** (kept for the scene tree) Anisotropy is now set once in the pre-warm, before the textures' first upload. */
export function MaxAnisotropy() { return null; }

/**
 * v56: the canvas' own render (Low / Medium; High: SpeedBlur renders). Behind the loading curtain the scene is not drawn
 * every frame at full size — on a slow GPU each such frame took 0.3–0.5 s while the cars and shaders were prepared; the
 * pre-warm draws everything it needs itself (small viewport).
 */
export function MainRender() {
  const { gl, scene, camera } = useThree();
  useFrame(() => { if (getSession()?.ready) { gl.render(scene, camera); drawn(gl.getContext()); } }, 1);
  return null;
}

const blurShader = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null }, amount: { value: 0 }, clear: { value: SPEED_FX.clearRadius } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float amount; uniform float clear; varying vec2 vUv;
    void main(){
      vec2 dir = vUv - 0.5;
      float r = length(dir);
      float k = amount * smoothstep(clear * 0.5, 0.75, r);
      vec4 acc = vec4(0.0);
      for (int i = 0; i < 8; i++) acc += texture2D(tDiffuse, vUv - dir * k * float(i) / 7.0);
      gl_FragColor = acc / 8.0;
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

export function SpeedBlur() {
  const { gl, scene, camera, size } = useThree();
  const dprNow = useThree((s) => s.viewport.dpr);
  const rt = useMemo(() => new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType }), []);
  const quad = useMemo(() => {
    const mat = new THREE.ShaderMaterial({ ...blurShader, uniforms: THREE.UniformsUtils.clone(blurShader.uniforms), depthTest: false, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    mesh.frustumCulled = false;
    const sc = new THREE.Scene(); sc.add(mesh);
    return { mesh, mat, sc, cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
  }, []);
  useEffect(() => {
    const dpr = gl.getPixelRatio();
    rt.setSize(Math.floor(size.width * dpr), Math.floor(size.height * dpr));
  }, [gl, size, rt, dprNow]);
  useEffect(() => () => { rt.dispose(); quad.mat.dispose(); quad.mesh.geometry.dispose(); }, [rt, quad]);
  // pre-warm: the scene's shader variants for this target and the blur quad itself
  useEffect(() => {
    const pass = { target: rt, extra: () => { quad.mat.uniforms.tDiffuse.value = rt.texture; gl.render(quad.sc, quad.cam); } };
    warmPasses.add(pass);
    return () => { warmPasses.delete(pass); };
  }, [rt, quad, gl]);
  // priority 1: this component takes over rendering for the canvas
  useFrame(() => {
    if (!getSession()?.ready) return;   // (v56: behind the loading curtain nothing is drawn — the pre-warm draws itself)
    const kmh = Math.abs(getSession()?.car.u ?? 0) * 3.6;
    const f = THREE.MathUtils.clamp((kmh - SPEED_FX.blurFromKmh) / (SPEED_FX.blurFullKmh - SPEED_FX.blurFromKmh), 0, 1);
    if (f <= 0) { gl.render(scene, camera); drawn(gl.getContext()); return; }
    gl.setRenderTarget(rt);
    gl.render(scene, camera);
    gl.setRenderTarget(null);
    quad.mat.uniforms.tDiffuse.value = rt.texture;
    quad.mat.uniforms.amount.value = f * SPEED_FX.blurStrength;
    // the target holds linear HDR colour; the quad's shader applies tone mapping and sRGB output
    gl.render(quad.sc, quad.cam);
    drawn(gl.getContext());
  }, 1);
  return null;
}
