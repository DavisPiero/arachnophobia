// Light in the air (visual pass), one screen pass after the world is drawn and before the hands:
//  - lamps, the stove, flares and muzzle flashes glow in the fog around them (medium and up). The scattering is
//    worked out along each pixel's view ray and stops at the first surface, so a wall still hides a lamp behind it.
//  - the flashlight's beam shows as a cone in the mist (high and up)
//  - sun shafts through the trees: light streaming from where the sky shows between the trunks (high and up)
// Strength follows the fog: thick morning mist and rainy nights glow most. Quality.atmos: 0 off, 1, 2, 3 (more steps).
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { FOGX } from '../world/Fog.js';
import { SKY_UNIFORMS } from '../world/Sky.js';

const MAX_LIGHTS = 6;

const shader = {
  uniforms: {
    tDiffuse: { value: null }, tDepth: { value: null },
    uProjInv: { value: new THREE.Matrix4() }, uNear: { value: 0.03 }, uFar: { value: 200 },
    uLightPos: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector3()) },   // view space
    uLightCol: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector3()) },
    uLightCount: { value: 0 },
    uSpotPos: { value: new THREE.Vector3() }, uSpotDir: { value: new THREE.Vector3(0, 0, -1) }, uSpotCol: { value: new THREE.Vector3() },
    uSpotCos: { value: new THREE.Vector2(0.9, 0.95) }, uSpotRange: { value: 25 },
    uSunUv: { value: new THREE.Vector2() }, uSunCol: { value: new THREE.Vector3() }, uSunOn: { value: 0 },
    uScatter: { value: 0.04 }, uSteps: { value: 16 }, uRays: { value: 32 }, uTime: { value: 0 }, uAspect: { value: 1 },
  },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */`
    #include <packing>
    uniform sampler2D tDiffuse, tDepth;
    uniform mat4 uProjInv;
    uniform float uNear, uFar;
    uniform vec3 uLightPos[${MAX_LIGHTS}], uLightCol[${MAX_LIGHTS}];
    uniform int uLightCount;
    uniform vec3 uSpotPos, uSpotDir, uSpotCol;
    uniform vec2 uSpotCos;
    uniform float uSpotRange;
    uniform vec2 uSunUv;
    uniform vec3 uSunCol;
    uniform float uSunOn, uScatter, uTime, uAspect;
    uniform int uSteps, uRays;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime * 0.0) * 43758.5453); }
    vec3 viewPos(vec2 uv, float depth) {
      vec4 p = uProjInv * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
      return p.xyz / p.w;
    }
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      float depth = texture2D(tDepth, vUv).x;
      vec3 P = viewPos(vUv, depth);
      float L = depth >= 0.99999 ? 60.0 : min(length(P), 60.0);
      vec3 D = normalize(viewPos(vUv, 0.5));
      vec3 add = vec3(0.0);
      // point lights: the in-scatter of 1/d^2 along the ray, worked out exactly
      for (int i = 0; i < ${MAX_LIGHTS}; i++) {
        if (i >= uLightCount) break;
        vec3 Q = uLightPos[i];
        float b = dot(Q, D);
        float h2 = max(dot(Q, Q) - b * b, 1e-3);
        float h = sqrt(h2);
        float I = (atan((L - b) / h) - atan(-b / h)) / h;
        add += uLightCol[i] * I;
      }
      // the flashlight cone: march the ray, jittered so few steps look smooth
      if (uSpotCol.r + uSpotCol.g + uSpotCol.b > 0.0) {
        float Ls = min(L, uSpotRange);
        float j = hash(gl_FragCoord.xy);
        float dt = Ls / float(uSteps);
        vec3 acc = vec3(0.0);
        for (int k = 0; k < 64; k++) {
          if (k >= uSteps) break;
          vec3 X = D * dt * (float(k) + j);
          vec3 v = X - uSpotPos;
          float d = length(v);
          float c = dot(v / d, uSpotDir);
          float cone = smoothstep(uSpotCos.x, uSpotCos.y, c);
          float fall = 1.0 / (1.0 + d * d * 0.35);
          acc += cone * fall * (1.0 - d / uSpotRange);
        }
        add += uSpotCol * acc * dt;
      }
      add *= uScatter;
      // sun shafts: march toward the sun on screen, counting sky pixels
      if (uSunOn > 0.0) {
        vec2 dir = (uSunUv - vUv);
        float j = hash(gl_FragCoord.yx);
        float acc = 0.0, w = 0.0;
        for (int k = 0; k < 96; k++) {
          if (k >= uRays) break;
          float t = (float(k) + j) / float(uRays);
          vec2 uv = vUv + dir * t * 0.9;
          if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) continue;
          float sky = step(0.99999, texture2D(tDepth, uv).x);
          float wt = 1.0 - t * 0.6;
          acc += sky * wt; w += wt;
        }
        float glow = acc / max(w, 1.0);
        vec2 dd = (vUv - uSunUv) * vec2(uAspect, 1.0);
        float fall = exp(-dot(dd, dd) * 1.6);
        add += uSunCol * glow * fall * uSunOn;
      }
      gl_FragColor = vec4(base.rgb + add, base.a);
    }`,
};

export class AtmosPass extends Pass {
  constructor(scene, camera) {
    super();
    this.scene = scene; this.camera = camera;
    this.material = new THREE.ShaderMaterial(shader);
    this.quad = new FullScreenQuad(this.material);
    this.lights = []; this.lightTimer = 0;
    this.spot = null;        // the flashlight SpotLight (set by the game)
    this.level = 0;
    this.inside = () => false;
    this._v = new THREE.Vector3(); this._c = new THREE.Color();
  }
  setLevel(level) {
    this.level = level;
    this.enabled = level > 0;
    const u = this.material.uniforms;
    u.uSteps.value = level >= 3 ? 28 : 16;
    u.uRays.value = level >= 3 ? 64 : 32;
  }
  update(dt) {
    const u = this.material.uniforms, cam = this.camera;
    u.uTime.value += dt;
    u.uProjInv.value.copy(cam.projectionMatrixInverse);
    u.uNear.value = cam.near; u.uFar.value = cam.far;
    // the scattering follows the fog; little of it indoors
    const day = SKY_UNIFORMS.uDay.value;
    u.uScatter.value = (0.035 + FOGX.height * 0.8) * (1 - day * 0.55) * (this.inside() ? 0.12 : 1);
    // point lights: re-collect now and then, keep the strongest few near the camera
    this.lightTimer -= dt;
    if (this.lightTimer <= 0) {
      this.lightTimer = 0.5;
      this.lights = [];
      this.scene.traverse((o) => { if (o.isPointLight) this.lights.push(o); });
    }
    const camPos = cam.getWorldPosition(this._v.clone());
    const list = this.lights.filter((l) => l.visible && l.intensity > 0.01)
      .map((l) => ({ l, p: l.getWorldPosition(new THREE.Vector3()) }))
      .map((o) => ({ ...o, k: o.l.intensity / (1 + o.p.distanceToSquared(camPos)) }))
      .sort((a, b) => b.k - a.k).slice(0, MAX_LIGHTS);
    u.uLightCount.value = list.length;
    list.forEach((o, i) => {
      u.uLightPos.value[i].copy(o.p).applyMatrix4(cam.matrixWorldInverse);
      this._c.copy(o.l.color).multiplyScalar(o.l.intensity * 0.045);
      u.uLightCol.value[i].set(this._c.r, this._c.g, this._c.b);
    });
    // flashlight (camera-attached spot), high and up
    const s = this.spot;
    if (s && this.level >= 2 && s.intensity > 0.01) {
      const p = s.getWorldPosition(new THREE.Vector3()).applyMatrix4(cam.matrixWorldInverse);
      const t = s.target.getWorldPosition(new THREE.Vector3()).applyMatrix4(cam.matrixWorldInverse);
      u.uSpotPos.value.copy(p); u.uSpotDir.value.copy(t).sub(p).normalize();
      u.uSpotCos.value.set(Math.cos(s.angle), Math.cos(s.angle * (1 - s.penumbra * 0.9)));
      u.uSpotRange.value = Math.min(s.distance || 25, 30);
      this._c.copy(s.color).multiplyScalar(s.intensity * 0.012);
      u.uSpotCol.value.set(this._c.r, this._c.g, this._c.b);
    } else u.uSpotCol.value.set(0, 0, 0);
    // sun shafts, high and up, when the sun is up and in front of you
    u.uSunOn.value = 0;
    if (this.level >= 2 && day > 0.05) {
      const sd = SKY_UNIFORMS.uSunDir.value;
      const sp = this._v.copy(camPos).addScaledVector(sd, 500).project(cam);
      const facing = sd.dot(cam.getWorldDirection(new THREE.Vector3()));
      if (facing > 0.1 && sd.y > -0.02) {
        u.uSunUv.value.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5);
        const k = day * (1 - 0.7 * SKY_UNIFORMS.uCloud.value) * Math.min(1, (facing - 0.1) * 2);
        const c = SKY_UNIFORMS.uSunCol.value;
        u.uSunCol.value.set(c.r, c.g, c.b).multiplyScalar(0.35 * (0.6 + FOGX.height * 8));
        u.uSunOn.value = k;
      }
    }
  }
  render(renderer, writeBuffer, readBuffer) {
    const u = this.material.uniforms;
    u.tDiffuse.value = readBuffer.texture;
    u.tDepth.value = readBuffer.depthTexture;
    const w = readBuffer.width, h = readBuffer.height;
    u.uAspect.value = w / h;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
  dispose() { this.material.dispose(); this.quad.dispose(); }
}
