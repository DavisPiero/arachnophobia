// The sky (visual pass): one function, skyColor(dir), shared by the dome you see and the reflections every
// material picks up (an equirectangular render target the renderer turns into a PMREM). So when the sun goes down the
// sky, the fog at the horizon and the shine on wet ground all go orange together.
//  - day: always overcast, a grey lid of rolling cloud, the sun only a brighter patch (user, 2026-11-28)
//  - sunset and sunrise: the horizon warms toward the sun, the zenith deepens
//  - drizzle and rain (uCloud -> 1): a heavier, darker lid
//  - night: the old dark palette (the game's darkness is tuned to it) and a cloud-hidden moon
// The horizon colour is the fog colour (uHorizon), so the land fades into the sky without a seam.
import * as THREE from 'three';

export const SKY_UNIFORMS = {
  uSunDir: { value: new THREE.Vector3(0.3, 0.6, 0.5).normalize() },
  uMoonDir: { value: new THREE.Vector3(0.62, 0.62, -0.38).normalize() },
  uSunCol: { value: new THREE.Color(1, 0.9, 0.8) },
  uHorizon: { value: new THREE.Color(0.2, 0.22, 0.24) },
  uDay: { value: 0 },        // 0 night .. 1 day (eased)
  uWarm: { value: 0 },       // 0 noon .. 1 the sun on the horizon
  uCloud: { value: 0.55 },   // 0 clear .. 1 overcast
  uTime: { value: 0 },
  uFlash: { value: 0 },      // lightning
};

const SKY_GLSL = /* glsl */`
  uniform vec3 uSunDir, uMoonDir, uSunCol, uHorizon;
  uniform float uDay, uWarm, uCloud, uTime, uFlash;
  float sHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float sNoise(vec2 x) {
    vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(sHash(i), sHash(i + vec2(1, 0)), f.x), mix(sHash(i + vec2(0, 1)), sHash(i + vec2(1, 1)), f.x), f.y);
  }
  float sFbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * sNoise(p); p = p * 2.03 + 1.7; a *= 0.5; } return s; }
  vec3 skyColor(vec3 dir, bool disk, bool env) {
    float e = dir.y;
    float mu = max(dot(dir, uSunDir), 0.0);
    // --- night: the old palette, a little cloud texture in the moonlight
    vec3 night = mix(vec3(0.016, 0.02, 0.027), vec3(0.006, 0.0075, 0.011), smoothstep(0.3, 0.95, e));
    night = mix(night, vec3(0.006, 0.008, 0.011), smoothstep(0.02, -0.05, e));
    float m = max(dot(dir, uMoonDir), 0.0);
    night += vec3(0.05, 0.06, 0.08) * pow(m, 10.0) + vec3(0.02, 0.025, 0.03) * pow(m, 3.0);
    // --- day: always overcast (user, 2026-11-28: grey and overcast, never blue). A low lid of cloud: paler toward the
    // horizon, where it meets the fog, darker overhead, with slow rolls of darker cloud and thin paler breaks. The sun
    // is only a brighter patch behind it; dusk and dawn warm the lid near the horizon on the sun's side.
    float side = pow(max(dot(normalize(dir.xz + 1e-4), normalize(uSunDir.xz + 1e-4)), 0.0), 3.0);
    vec3 day = mix(vec3(0.40, 0.42, 0.44), vec3(0.23, 0.245, 0.26), smoothstep(0.0, 0.75, e)) * mix(1.0, 0.7, uWarm);
    day = mix(day, day * vec3(1.35, 0.95, 0.72), uWarm * side * (1.0 - smoothstep(0.0, 0.35, e)) * 0.7);
    day += uSunCol * (pow(mu, 4.0) * 0.07 + pow(mu, 22.0) * 0.12) * (1.0 - 0.5 * smoothstep(0.85, 1.0, uCloud));
    day *= mix(1.0, 0.78, smoothstep(0.85, 1.0, uCloud));     // drizzle and rain: a heavier, darker lid
    if (e > -0.02) {
      vec2 p = dir.xz / (e + 0.1) * 0.9 + vec2(uTime * 0.006, uTime * 0.0024);
      float n = sFbm(p * 1.1);
      float n2 = sFbm(p * 3.4 + 5.1);
      float lit = clamp(0.5 + (sFbm(p * 1.1 + uSunDir.xz * 0.08) - n) * 4.0, 0.0, 1.0);
      float shade = mix(0.74, 1.12, smoothstep(0.25, 0.8, n)) * mix(0.93, 1.06, n2) * mix(0.96, 1.04, lit);
      day *= mix(1.0, shade, smoothstep(0.0, 0.3, e));
      float cover = mix(0.72, 0.2, uCloud);                   // the night's cloud cover, as it always was (the darkness checks)
      float c = smoothstep(cover, cover + 0.25, n) * smoothstep(-0.02, 0.18, e);
      vec3 cloudNight = vec3(0.012, 0.014, 0.019) + vec3(0.03, 0.035, 0.045) * pow(m, 4.0) * lit;
      night = mix(night, cloudNight, c * 0.8);
    }
    vec3 col = mix(night, day, uDay);
    // meet the fog at the horizon, and under it
    // (the reflections keep the old night's brighter horizon band: guns and wet wood at night are tuned to it)
    col = mix(col, uHorizon, (1.0 - smoothstep(-0.03, 0.22, e)) * (env ? uDay : mix(0.6, 1.0, uDay)));
    if (env) col += vec3(0.008, 0.011, 0.016) * (1.0 - uDay) * (1.0 - smoothstep(0.0, 0.5, abs(e - 0.02)));
    col += vec3(0.35, 0.38, 0.45) * uFlash * (0.4 + 0.6 * smoothstep(-0.1, 0.4, e));
    return col;
  }`;

/** The dome you see. Centred on the camera wherever you walk, drawn behind everything. */
export function buildSkyDome() {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 24), new THREE.ShaderMaterial({
    uniforms: SKY_UNIFORMS, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: SKY_GLSL + /* glsl */`
      varying vec3 vDir;
      #include <common>
      void main() {
        gl_FragColor = vec4(skyColor(normalize(vDir), true, false), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  mesh.name = 'sky';
  return mesh;
}

/**
 * The reflections: the same sky rendered into a small equirectangular target. Materials keep pointing at
 * env.texture; refresh() re-renders it and asks the renderer for a new PMREM.
 */
export function buildSkyEnv(renderer) {
  const rt = new THREE.WebGLRenderTarget(256, 128, { type: THREE.HalfFloatType, depthBuffer: false });
  rt.texture.mapping = THREE.EquirectangularReflectionMapping;
  rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: SKY_UNIFORMS, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: SKY_GLSL + /* glsl */`
      varying vec2 vUv;
      void main() {
        float phi = (vUv.x - 0.5) * 6.2831853, th = (vUv.y - 0.5) * 3.1415927;
        vec3 d = vec3(cos(th) * cos(phi), sin(th), cos(th) * sin(phi));
        vec3 c = skyColor(d, false, true);
        // the ground half: what the forest floor bounces back
        c = mix(c, mix(vec3(0.003, 0.0035, 0.004), uHorizon * 0.35, uDay), smoothstep(0.0, -0.25, d.y));
        gl_FragColor = vec4(c, 1.0);
      }`,
  })));
  function refresh() {
    const prev = renderer.getRenderTarget(), tm = renderer.toneMapping, xr = renderer.xr.enabled;
    renderer.toneMapping = THREE.NoToneMapping; renderer.xr.enabled = false;
    renderer.setRenderTarget(rt);
    renderer.render(scene, cam);
    renderer.setRenderTarget(prev);
    renderer.toneMapping = tm; renderer.xr.enabled = xr;
    rt.texture.needsPMREMUpdate = true;
  }
  return { texture: rt.texture, refresh };
}
