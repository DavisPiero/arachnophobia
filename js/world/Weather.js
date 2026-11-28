// Weather (visual pass): rain that belongs to the place.
//  - The rain falls in a box that follows the camera, so it rains wherever you walk in the crater.
//  - It stops under roofs (the cabin, the sheds) and thins under the trees: a canopy map made from where the trees
//    stand says how much gets through; under the trees fewer, bigger drops fall (drips from the branches).
//  - Drops end at the ground (a height map of the terrain) and splash there; puddles ripple (Terrain.js).
//  - Water runs off the cabin's eaves in strings of drops.
//  - Everything gets wet while it rains (darker, shinier ground and wood) and dries out slowly by day.
//  - Each day picks its weather: overcast, mist or drizzle (never clear: user, 2026-11-28); nights rain, as they always have (the horror needs it).
// Lamps and the flashlight light the drops near them; lightning lights them all.
//
//   buildWeather({ quality, terrain, trees, roofs }) -> { group, update(dt, time, camera, flash, ctx), applyQuality(q), state }
import * as THREE from 'three';
import { CABIN, CRATER, roofHeight } from './Layout.js';
import { groundHeight, EXTENT } from './Terrain.js';

const MAP = 256;               // height and canopy maps over the terrain square
const BOX = new THREE.Vector3(36, 16, 36);   // the rain box around the camera

function heightAndCanopy(trees) {
  const h = new Float32Array(MAP * MAP), c = new Float32Array(MAP * MAP);
  for (let j = 0; j < MAP; j++) for (let i = 0; i < MAP; i++) {
    const x = -EXTENT + (i + 0.5) / MAP * EXTENT * 2, z = -EXTENT + (j + 0.5) / MAP * EXTENT * 2;
    h[j * MAP + i] = groundHeight(x, z);
  }
  const cell = (EXTENT * 2) / MAP;
  for (const t of trees) {
    const r = 2.6 * t.s, ci = (t.x + EXTENT) / cell, cj = (t.z + EXTENT) / cell, rc = Math.ceil(r / cell);
    for (let j = Math.floor(cj - rc); j <= cj + rc; j++) for (let i = Math.floor(ci - rc); i <= ci + rc; i++) {
      if (i < 0 || j < 0 || i >= MAP || j >= MAP) continue;
      const d = Math.hypot((i + 0.5 - ci) * cell, (j + 0.5 - cj) * cell);
      if (d < r) c[j * MAP + i] = Math.min(1, c[j * MAP + i] + 0.55 * (1 - d / r));
    }
  }
  // pack: R = ground height, G = canopy cover
  const data = new Float32Array(MAP * MAP * 4);
  for (let k = 0; k < MAP * MAP; k++) { data[k * 4] = h[k]; data[k * 4 + 1] = c[k]; data[k * 4 + 3] = 1; }
  const tex = new THREE.DataTexture(data, MAP, MAP, THREE.RGBAFormat, THREE.FloatType);
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

const COMMON = /* glsl */`
  uniform sampler2D tGround;
  uniform float uExtent;
  uniform vec4 uRoofs[6];      // xz min, xz max of each roof
  uniform float uRoofTop[6];
  uniform float uCanopyOn;
  vec2 groundUv(vec2 xz) { return (xz + uExtent) / (2.0 * uExtent); }
  vec2 groundAt(vec2 xz) { return texture2D(tGround, groundUv(xz)).rg; }   // height, canopy
  float underRoof(vec3 p) {
    for (int i = 0; i < 6; i++) {
      vec4 r = uRoofs[i];
      if (p.x > r.x && p.z > r.y && p.x < r.z && p.z < r.w && p.y < uRoofTop[i]) return 1.0;
    }
    return 0.0;
  }`;

export function buildWeather({ quality, trees, roofs = [] }) {
  const group = new THREE.Group();
  group.name = 'weather';
  const ground = heightAndCanopy(trees);
  // roofs: the cabin always, plus whatever Places adds (up to 6)
  const outer = { x: CABIN.halfX + CABIN.wallThickness + CABIN.eaveOverhang, z: CABIN.halfZ + CABIN.wallThickness + CABIN.eaveOverhang };
  const roofList = [{ minX: -outer.x, minZ: -outer.z, maxX: outer.x, maxZ: outer.z, top: CABIN.ridgeY }, ...roofs].slice(0, 6);
  const roofU = Array.from({ length: 6 }, (_, i) => roofList[i] ? new THREE.Vector4(roofList[i].minX, roofList[i].minZ, roofList[i].maxX, roofList[i].maxZ) : new THREE.Vector4(1e5, 1e5, 1e5, 1e5));
  const roofTop = Array.from({ length: 6 }, (_, i) => roofList[i]?.top ?? -1e5);

  const shared = {
    tGround: { value: ground }, uExtent: { value: EXTENT }, uRoofs: { value: roofU }, uRoofTop: { value: roofTop },
    uCanopyOn: { value: quality.rainOcclusion ? 1 : 0 },
    uTime: { value: 0 }, uFlash: { value: 0 }, uRain: { value: 1 }, uCam: { value: new THREE.Vector3() },
    uWind: { value: new THREE.Vector2(0.35, 0.15) }, uBox: { value: BOX },
    uLights: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) },   // xyz, strength
    uSpotPos: { value: new THREE.Vector3() }, uSpotDir: { value: new THREE.Vector3() }, uSpotOn: { value: 0 },
    uAmbient: { value: new THREE.Color(0.32, 0.36, 0.42) },
  };

  // ---- falling rain: line segments, two ends per drop
  let rain = null;
  function buildRain(n) {
    if (rain) { group.remove(rain); rain.geometry.dispose(); }
    const pos = new Float32Array(n * 6), end = new Float32Array(n * 2), seed = new Float32Array(n * 2);
    for (let k = 0; k < n; k++) {
      const x = Math.random() * BOX.x, y = Math.random() * BOX.y, z = Math.random() * BOX.z, s = Math.random();
      for (let e = 0; e < 2; e++) { const i = k * 2 + e; pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; end[i] = e; seed[i] = s; }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    rain = new THREE.LineSegments(geo, rainMat);
    rain.frustumCulled = false; rain.name = 'rain'; rain.renderOrder = 3;
    group.add(rain);
  }
  const rainMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]),
    vertexShader: COMMON + /* glsl */`
      uniform float uTime, uRain;
      uniform vec3 uCam, uBox;
      uniform vec2 uWind;
      attribute float aEnd, aSeed;
      varying float vEnd, vDist, vHide, vDrip;
      varying vec3 vWorld;
      #include <fog_pars_vertex>
      void main() {
        float speed = 7.5 + aSeed * 2.5;
        // wrap the drop into a box that follows the camera
        vec3 o = uCam - uBox * 0.5;
        vec3 p = position;
        p.y = mod(position.y - uTime * speed, uBox.y);
        p.x = mod(position.x - o.x, uBox.x) + o.x;
        p.z = mod(position.z - o.z, uBox.z) + o.z;
        p.y += uCam.y - uBox.y * 0.35;
        p.xz += uWind * (p.y - uCam.y) * 0.15;
        vec2 gc = groundAt(p.xz);
        float canopy = gc.y * uCanopyOn;
        // under the trees: most drops are caught; the rest fall as fat drips
        float caught = step(aSeed, canopy * 0.85);
        vDrip = canopy;
        float len = mix(0.32 + aSeed * 0.2, 0.12, canopy);
        p.y += aEnd * len;
        p.xz += aEnd * len * uWind * 0.15;
        // gone below the ground, under a roof, caught by the trees, or thinned by a light shower
        vHide = max(max(step(p.y, gc.x), underRoof(p)), max(caught, step(uRain, fract(aSeed * 13.7))));
        vEnd = aEnd;
        vWorld = p;
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        vDist = -mvPosition.z;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform float uFlash, uSpotOn;
      uniform vec4 uLights[4];
      uniform vec3 uSpotPos, uSpotDir, uAmbient;
      varying float vEnd, vDist, vHide, vDrip;
      varying vec3 vWorld;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        if (vHide > 0.5) discard;
        float warm = 0.0;
        for (int i = 0; i < 4; i++) warm += uLights[i].w * smoothstep(3.0, 0.2, distance(vWorld, uLights[i].xyz));
        vec3 v = vWorld - uSpotPos;
        float beam = uSpotOn * smoothstep(0.93, 0.98, dot(normalize(v), uSpotDir)) * smoothstep(18.0, 2.0, length(v));
        vec3 c = uAmbient + vec3(0.9, 0.55, 0.25) * warm * 0.5 + vec3(1.0, 0.9, 0.75) * beam * 1.4 + vec3(1.0) * uFlash * 1.2;
        float a = (0.16 + 0.12 * warm + 0.3 * beam + 0.4 * uFlash) * smoothstep(0.25, 1.2, vDist) * (0.4 + 0.6 * vEnd) * (1.0 + vDrip * 0.6);
        gl_FragColor = vec4(c, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  Object.assign(rainMat.uniforms, shared);

  // ---- splashes: little crowns that pop on the ground around you
  let splash = null;
  const splashMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]),
    vertexShader: COMMON + /* glsl */`
      uniform float uTime, uRain;
      uniform vec3 uCam;
      attribute vec3 aSpot;   // x, z offset in a 14 m disc, phase
      varying vec2 vUv;
      varying float vAge, vHide;
      #include <fog_pars_vertex>
      float h1(float n) { return fract(sin(n) * 43758.5453); }
      void main() {
        float period = 0.55;
        float cyc = floor(uTime / period + aSpot.z);
        float age = fract(uTime / period + aSpot.z);
        // a new place every cycle
        vec2 off = (vec2(h1(cyc * 1.7 + aSpot.x * 31.0), h1(cyc * 2.3 + aSpot.y * 17.0)) - 0.5) * 28.0;
        vec2 xz = uCam.xz + off;
        vec2 gc = groundAt(xz);
        vec3 base = vec3(xz.x, gc.x + 0.01, xz.y);
        vHide = max(underRoof(base + vec3(0.0, 0.5, 0.0)), max(step(uRain, h1(cyc + aSpot.x * 7.0)), step(0.5, gc.y * uCanopyOn * h1(cyc * 3.1 + aSpot.y))));
        vAge = age;
        vUv = uv;
        // a small crown, facing the camera
        vec3 toCam = normalize(vec3(uCam.x - base.x, 0.0, uCam.z - base.z) + 1e-4);
        vec3 side = vec3(-toCam.z, 0.0, toCam.x);
        float s = 0.06 + age * 0.12;
        vec3 p = base + side * (uv.x - 0.5) * s * 2.0 + vec3(0.0, uv.y * s * 1.2, 0.0);
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform float uFlash;
      uniform vec3 uAmbient;
      varying vec2 vUv;
      varying float vAge, vHide;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        if (vHide > 0.5 || vAge > 0.35) discard;
        vec2 q = vUv - vec2(0.5, 0.0);
        float crown = smoothstep(0.5, 0.3, length(q * vec2(1.0, 1.6))) * smoothstep(0.15, 0.35, length(q * vec2(1.0, 1.6)));
        float a = crown * (1.0 - vAge / 0.35) * 0.45;
        gl_FragColor = vec4(uAmbient * 1.4 + uFlash, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  Object.assign(splashMat.uniforms, shared);
  function buildSplash(n) {
    if (splash) { group.remove(splash); splash.geometry.dispose(); splash = null; }
    if (!n) return;
    const geo = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1).translate(0.5, 0.5, 0));
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = Math.random(); a[i * 3 + 1] = Math.random(); a[i * 3 + 2] = Math.random(); }
    geo.setAttribute('aSpot', new THREE.InstancedBufferAttribute(a, 3));
    geo.instanceCount = n;
    splash = new THREE.Mesh(geo, splashMat);
    splash.frustumCulled = false; splash.name = 'splashes'; splash.renderOrder = 3;
    group.add(splash);
  }

  // ---- water running off the eaves of the cabin: strings of drops along both long sides
  const drips = (() => {
    const n = 90, pos = new Float32Array(n * 6), seed = new Float32Array(n * 2), end = new Float32Array(n * 2);
    const ex = CABIN.halfX + CABIN.wallThickness + CABIN.eaveOverhang - 0.05, eaveY = roofHeight(ex) - 0.05;
    for (let k = 0; k < n; k++) {
      const side = k % 2 ? 1 : -1, z = -CABIN.halfZ - 0.3 + Math.random() * (CABIN.halfZ * 2 + 0.6), s = Math.random();
      for (let e = 0; e < 2; e++) { const i = k * 2 + e; pos[i * 3] = side * ex; pos[i * 3 + 1] = eaveY; pos[i * 3 + 2] = z; seed[i] = s; end[i] = e; }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geo.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uGroundY: { value: CABIN.groundY } }]),
      vertexShader: /* glsl */`
        uniform float uTime, uRain, uGroundY;
        attribute float aSeed, aEnd;
        varying float vA;
        #include <fog_pars_vertex>
        void main() {
          float fall = position.y - uGroundY;
          float t = fract(uTime * (0.9 + aSeed * 0.6) + aSeed * 9.0);
          vec3 p = position;
          p.y = position.y - fall * t * t + aEnd * (0.08 + 0.25 * t);
          vA = step(fract(aSeed * 7.1), uRain) * (1.0 - t * 0.3);
          vec4 mvPosition = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        uniform float uFlash;
        uniform vec3 uAmbient;
        varying float vA;
        #include <common>
        #include <fog_pars_fragment>
        void main() {
          if (vA <= 0.0) discard;
          gl_FragColor = vec4(uAmbient * 1.3 + uFlash, 0.35 * vA);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    Object.assign(mat.uniforms, { uTime: shared.uTime, uRain: shared.uRain, uFlash: shared.uFlash, uAmbient: shared.uAmbient });
    const m = new THREE.LineSegments(geo, mat);
    m.frustumCulled = false; m.name = 'eaveDrips'; m.renderOrder = 3;
    group.add(m);
    return m;
  })();

  buildRain(quality.rainDrops);
  buildSplash(quality.splashes);

  // ---- the weather itself
  const state = { rain: 1, cloud: 0.9, wet: 0.6, mist: 0, kind: 'rain' };
  let target = { rain: 1, cloud: 0.95, mist: 0 };
  const KINDS = { overcast: { rain: 0, cloud: 0.86 }, mist: { rain: 0, cloud: 0.92, mist: 1 }, drizzle: { rain: 0.35, cloud: 0.95 }, rain: { rain: 1, cloud: 0.97 } };
  let lastDay = -1, first = true;
  /** ctx: { daylight 0..1, dayNumber, night (bool) } */
  function pick(ctx) {
    if (ctx.night || ctx.daylight < 0.05) { state.kind = 'rain'; return { ...KINDS.rain, mist: 0 }; }
    if (ctx.dayNumber !== lastDay) {
      lastDay = ctx.dayNumber;
      const r = Math.abs(Math.sin(ctx.dayNumber * 91.7 + 3.1)) % 1;
      state.kind = ctx.dayNumber === 1 ? 'overcast' : r < 0.45 ? 'overcast' : r < 0.75 ? 'mist' : 'drizzle';
    }
    // the rain comes back with the dusk
    const k = KINDS[state.kind];
    const dusk = 1 - Math.min(1, ctx.daylight / 0.6);
    return { rain: k.rain + (1 - k.rain) * dusk * dusk, cloud: k.cloud + (0.97 - k.cloud) * dusk, mist: (k.mist || 0) * (1 - dusk) };
  }

  const _v = new THREE.Vector3();
  function update(dt, time, camera, flash, ctx) {
    target = pick(ctx);
    const k = first ? 1 : 1 - Math.exp(-dt / 25);
    if (first) state.wet = ctx.daylight > 0.5 ? 0.15 : 0.6;
    first = false;
    state.rain += (target.rain - state.rain) * k;
    state.cloud += (target.cloud - state.cloud) * k;
    state.mist += (target.mist - state.mist) * k;
    // wet: soaks in over a minute of rain, dries over a few minutes (faster in sun)
    if (state.rain > 0.05) state.wet = Math.min(1, state.wet + dt * state.rain / 50);
    else state.wet = Math.max(0, state.wet - dt * (1 + ctx.daylight * 2 * (1 - state.cloud)) / 300);
    shared.uTime.value = time;
    shared.uFlash.value = Math.min(1, flash);
    shared.uRain.value = state.rain;
    camera.getWorldPosition(shared.uCam.value);
    rain.visible = state.rain > 0.01;
    if (splash) splash.visible = state.rain > 0.05;
    drips.visible = state.rain > 0.05 || state.wet > 0.4;
    shared.uRain.value = Math.max(state.rain, drips.visible && state.rain < 0.05 ? 0.15 : 0);
    // what lights the drops: the strongest lamps near the camera, the flashlight, the sky
    const L = ctx.lights || [];
    for (let i = 0; i < 4; i++) {
      const l = L[i];
      if (l) { l.getWorldPosition(_v); shared.uLights.value[i].set(_v.x, _v.y, _v.z, Math.min(1.5, l.intensity / 12)); }
      else shared.uLights.value[i].set(0, -1e4, 0, 0);
    }
    if (ctx.spot && ctx.spot.intensity > 0.01) {
      ctx.spot.getWorldPosition(shared.uSpotPos.value);
      ctx.spot.target.getWorldPosition(_v); shared.uSpotDir.value.copy(_v).sub(shared.uSpotPos.value).normalize();
      shared.uSpotOn.value = Math.min(1, ctx.spot.intensity / 60);
    } else shared.uSpotOn.value = 0;
    shared.uAmbient.value.setRGB(0.32, 0.36, 0.42).lerp(_c.setRGB(0.7, 0.72, 0.75), ctx.daylight);
  }
  const _c = new THREE.Color();

  function applyQuality(q) {
    buildRain(q.rainDrops);
    buildSplash(q.splashes);
    shared.uCanopyOn.value = q.rainOcclusion ? 1 : 0;
  }

  /** Places adds its roofs (sheds) once it knows them: the cabin stays first. */
  function setRoofs(list) {
    const all = [roofList[0], ...list].slice(0, 6);
    for (let i = 0; i < 6; i++) {
      const r = all[i];
      if (r) { roofU[i].set(r.minX, r.minZ, r.maxX, r.maxZ); roofTop[i] = r.top; } else { roofU[i].set(1e5, 1e5, 1e5, 1e5); roofTop[i] = -1e5; }
    }
  }

  return { group, update, applyQuality, setRoofs, state, groundTexture: ground };
}

export { CRATER };
