// Lights, sky, fog and the lantern model.
//  - Lantern: warm PointLight with shadows, hanging from the beam above LANTERN.position. Organic flicker.
//  - Moon: cold DirectionalLight from high east-north-east; shadows only on quality.moonShadows.
//  - Hemisphere: weak cold fill for the exterior.
//  - Interior materials are patched (interiorMaterial) so the moon and hemisphere barely reach inside;
//    the walls would otherwise let the moon "leak" in on the low tier, which has no moon shadows.
//  - Stove fire: an orange PointLight low in front of the stove door and glowing slits in the door; setFire(level)
//    (0 = out, 1 = full) from js/systems/Firewood.js. No shadows (cheap on every tier).
//  - flash(strength): lightning. muzzleFlash(position): 60 ms warm burst.
import * as THREE from 'three';
import { LANTERN, WALL_LAMP, CABIN, STOVE } from './Layout.js';
import { Config } from '../core/Config.js';
const MUZZLE = Config.weapon.muzzleLight;
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glow, setCached } from './Textures.js';
import { SKY_UNIFORMS, buildSkyDome, buildSkyEnv } from './Sky.js';
import { FOGX } from './Fog.js';

// How much outside light (moon + hemisphere) reaches interior surfaces. Raised briefly by lightning.
const OUTSIDE_INSIDE_BASE = 0.05;
export const outsideInside = { value: OUTSIDE_INSIDE_BASE };

// Patch a MeshStandardMaterial so the moon and hemisphere light are scaled by outsideInside.
export function interiorMaterial(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uOutsideInside = outsideInside;
    const chunk = THREE.ShaderChunk.lights_fragment_begin
      .replace('getDirectionalLightInfo( directionalLight, directLight );',
        'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= uOutsideInside;')
      .replace('irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );',
        'irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal ) * uOutsideInside;');
    sh.fragmentShader = 'uniform float uOutsideInside;\n' + sh.fragmentShader.replace('#include <lights_fragment_begin>', chunk);
  };
  mat.customProgramCacheKey = () => 'interior';
  mat.userData.interior = true;
  mat.fog = false; // the room is small; scene fog would only add a cold haze indoors
  return mat;
}

// Restrict which shadow passes a mesh is drawn into: 'dir' = moon only, 'point' = lantern only.
// (Skipped passes return before issuing a draw call.)
export function limitShadow(mesh, only) {
  mesh.onBeforeShadow = function (r, o, cam, shadowCamera) {
    const isPoint = !!shadowCamera.isPerspectiveCamera;
    if ((only === 'dir' && isPoint) || (only === 'point' && !isPoint)) {
      const g = this.geometry;
      g.userData._dc = g.drawRange.count;
      g.drawRange.count = -1;
    }
  };
  mesh.onAfterShadow = function () {
    const g = this.geometry;
    if (g.userData._dc !== undefined) { g.drawRange.count = g.userData._dc; delete g.userData._dc; }
  };
  return mesh;
}

// Colour temperature helpers (approximate, in linear sRGB).
const LANTERN_COLOR = new THREE.Color().setRGB(1.0, 0.6, 0.3, THREE.LinearSRGBColorSpace); // ~2400 K
const CANDLE_COLOR = new THREE.Color().setRGB(1.0, 0.56, 0.24, THREE.LinearSRGBColorSpace);
const MOON_COLOR = new THREE.Color().setRGB(0.62, 0.72, 0.95, THREE.SRGBColorSpace);
// Night fog is close to black: things get DARKER with distance, not hazier. (It was a blue-grey haze,
// which made the far forest brighter than the near one.)
const N = Config.night;
const FOG_COLOR = new THREE.Color().setRGB(...N.fogColor, THREE.LinearSRGBColorSpace);
const FLASH_FOG = new THREE.Color().setRGB(0.16, 0.18, 0.22, THREE.LinearSRGBColorSpace);

const LANTERN_INTENSITY = 15;   // was 11.5 in the 6 x 8 m cabin
const WALL_LAMP_INTENSITY = 6.5;
const MOON_INTENSITY = N.moon;
const HEMI_INTENSITY = N.hemi;

// smooth pseudo-random 0..1 signal
function wobble(t, seed) {
  return 0.5 + 0.25 * Math.sin(t * 1.7 + seed) + 0.15 * Math.sin(t * 3.9 + seed * 2.1) + 0.1 * Math.sin(t * 9.3 + seed * 0.7);
}

export function buildLighting(scene, renderer, quality) {
  const group = new THREE.Group();
  group.name = 'lighting';
  scene.add(group);

  scene.background = new THREE.Color().setRGB(0.012, 0.015, 0.02, THREE.LinearSRGBColorSpace);
  scene.fog = new THREE.FogExp2(FOG_COLOR.clone(), quality.tier === 'high' ? N.fogDensityHigh : N.fogDensity);
  renderer.toneMappingExposure = quality.tier === 'low' ? Config.render.exposureLow : Config.render.exposure;

  // ---------------------------------------------------------- sky dome and reflections (js/world/Sky.js)
  const skyUniforms = SKY_UNIFORMS;
  const sky = buildSkyDome();
  group.add(sky);
  const skyEnv = buildSkyEnv(renderer);
  setCached('nightEnv', skyEnv.texture);   // every material that asks Textures.nightEnv() reflects the live sky
  let envTimer = 0, envDay = -1, envWarm = -1, envCloud = -1;

  // ---------------------------------------------------------- moon + hemisphere
  const moon = new THREE.DirectionalLight(MOON_COLOR, MOON_INTENSITY);
  moon.position.set(19, 21, -11.5);
  moon.target.position.set(0, 0, 0);
  group.add(moon, moon.target);
  // the moon by night and the sun by day are the same light; its shadow box follows the camera (see placeSun)
  moon.shadow.bias = -0.0005;
  moon.shadow.normalBias = 0.04;
  moon.shadow.radius = 2;
  let shadowRange = 26;
  function shadowSetup(q) {
    const size = q.moonShadows ? Math.max(q.sunShadowSize || 1024, 1024) : 0;
    moon.castShadow = size > 0;
    if (!size) return;
    if (moon.shadow.mapSize.x !== size) { moon.shadow.mapSize.set(size, size); moon.shadow.map?.dispose(); moon.shadow.map = null; }
    shadowRange = Math.max(26, q.sunShadowRange || 26);
    const c = moon.shadow.camera;
    c.left = -shadowRange; c.right = shadowRange; c.top = shadowRange; c.bottom = -shadowRange; c.near = 1; c.far = 220;
    c.updateProjectionMatrix();
  }
  shadowSetup(quality);
  const hemi = new THREE.HemisphereLight(
    new THREE.Color().setRGB(0.32, 0.4, 0.55, THREE.SRGBColorSpace),
    new THREE.Color().setRGB(0.05, 0.05, 0.06, THREE.SRGBColorSpace), HEMI_INTENSITY);
  group.add(hemi);

  // ---------------------------------------------------------- lantern
  const lantern = new THREE.PointLight(LANTERN_COLOR, LANTERN_INTENSITY, 16, 2);
  lantern.position.copy(LANTERN.position);
  if (quality.shadows) {
    lantern.castShadow = true;
    lantern.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
    lantern.shadow.camera.near = 0.08;
    lantern.shadow.camera.far = 20;
    lantern.shadow.bias = -0.004;
    lantern.shadow.normalBias = 0.02;
    lantern.shadow.radius = 3;
  }
  group.add(lantern);
  const lanternModel = buildLanternModel();
  lanternModel.position.copy(LANTERN.position);
  group.add(lanternModel);

  // ---------------------------------------------------------- wall lamp (second light, north end of the room)
  const wallLamp = new THREE.PointLight(LANTERN_COLOR, WALL_LAMP_INTENSITY, 9, 2);
  wallLamp.position.copy(WALL_LAMP.position);
  if (quality.shadows && quality.level >= 2) {
    wallLamp.castShadow = true;
    wallLamp.shadow.mapSize.set(512, 512);
    wallLamp.shadow.camera.near = 0.08;
    wallLamp.shadow.camera.far = 10;
    wallLamp.shadow.bias = -0.004;
    wallLamp.shadow.normalBias = 0.02;
    wallLamp.shadow.radius = 3;
  }
  group.add(wallLamp);
  const wallLampModel = buildLanternModel({ wall: WALL_LAMP });
  wallLampModel.scale.setScalar(0.85);
  wallLampModel.position.copy(WALL_LAMP.position);
  group.add(wallLampModel);

  // ---------------------------------------------------------- stove fire
  const FIRE = Config.fire;
  const fireColor = new THREE.Color().setRGB(1.0, 0.42, 0.12, THREE.LinearSRGBColorSpace); // redder than the lantern
  const stoveLight = new THREE.PointLight(fireColor, 0, FIRE.range, 2);
  stoveLight.position.copy(STOVE.door).add(new THREE.Vector3(-0.22, 0.02, 0)); // just out from the door, low
  group.add(stoveLight);
  const fireGlow = new THREE.Group();
  {
    // three draught slits across the door (the door is a 0.02 m plate on the stove's west face)
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.45, 0.12), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.018), mat);
      m.rotation.y = -Math.PI / 2;
      m.position.set(STOVE.door.x - 0.022, STOVE.door.y - 0.08 + i * 0.035, STOVE.door.z);
      fireGlow.add(m);
    }
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow(), color: new THREE.Color(1.0, 0.4, 0.12), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    halo.scale.setScalar(0.5);
    halo.position.set(STOVE.door.x - 0.06, STOVE.door.y - 0.04, STOVE.door.z);
    fireGlow.add(halo);
    fireGlow.userData = { slits: mat, halo };
  }
  group.add(fireGlow);
  let fireLevel = 0;
  function setFire(level) { fireLevel = Math.max(0, Math.min(1, level)); }

  // ---------------------------------------------------------- muzzle flash
  const muzzle = new THREE.PointLight(new THREE.Color().setRGB(1, 0.72, 0.4, THREE.SRGBColorSpace), 0, 16, 2);
  group.add(muzzle);
  let muzzleAge = 1;

  // ---------------------------------------------------------- flicker / lightning state
  const extraFlames = []; // { light, base, sprite, seed }
  const flashes = [];     // pulses: { t, s }
  let clock = 0, dip = 0, nextDip = 6 + Math.random() * 8, dipT = -1;
  let flashLevel = 0;
  // daylight, 0 = night (as the game always was) .. 1 = full day. Set by js/survival/DayCycle.js through the game,
  // with the hour (setTime) that moves the sun, and the weather (setWeather) from js/world/Weather.js.
  let day = 0, hours = 22, cloud = 0.86, rain = 0, mist = 0, fogLevel = quality;
  const D = Config.day;
  const SRGB = THREE.SRGBColorSpace, LIN = THREE.LinearSRGBColorSpace;
  const MOON_DIR = moon.position.clone().normalize();
  const sunDir = new THREE.Vector3(0, 1, 0), lightDir = new THREE.Vector3(), _cam = new THREE.Vector3();
  const SUN_HIGH = new THREE.Color().setRGB(1.0, 0.94, 0.84, SRGB), SUN_LOW = new THREE.Color().setRGB(1.0, 0.48, 0.2, SRGB);
  const sunCol = new THREE.Color();
  const HEMI_SKY = hemi.color.clone(), HEMI_GROUND = hemi.groundColor.clone();
  const DAY_SKY = new THREE.Color().setRGB(0.72, 0.8, 0.9, SRGB), DAY_GROUND = new THREE.Color().setRGB(0.3, 0.28, 0.22, SRGB);
  const WARM_SKY = new THREE.Color().setRGB(0.85, 0.62, 0.5, SRGB);
  const FOG_CLEAR = new THREE.Color().setRGB(0.34, 0.4, 0.47, LIN), FOG_GREY = new THREE.Color().setRGB(...D.fogColor, LIN);
  const FOG_WARM = new THREE.Color().setRGB(0.52, 0.33, 0.2, LIN), FOG_MORNING = new THREE.Color().setRGB(0.4, 0.42, 0.45, LIN);
  const NIGHT_FOG_DENSITY = scene.fog.density, NIGHT_EXPOSURE = renderer.toneMappingExposure;
  const NIGHT_BG = scene.background.clone();
  const _dayFog = new THREE.Color(), _white = new THREE.Color(1, 1, 1), _c = new THREE.Color();
  let e = 0, f = 0, warm = 0, elev = 0;
  function setDaylight(k) { day = Math.max(0, Math.min(1, k)); computeSky(); }
  function setTime(h) { hours = h; }
  function setWeather(w) { if (w.cloud != null) cloud = w.cloud; if (w.rain != null) rain = w.rain; if (w.mist != null) mist = w.mist; }
  function computeSky() {
    e = day * day * (3 - 2 * day);   // eased: dusk falls off quickly at the end
    f = Math.sqrt(day);              // the mist stays pale longer than the light (else dusk is black fog)
    // the sun's path: up at 6, highest at 13 (about 52 degrees), down at 20; east (+x) through south (+z) to west
    const sp = THREE.MathUtils.clamp((hours - 6) / 14, -0.05, 1.05);
    elev = Math.sin(sp * Math.PI) * 0.95 - 0.03;
    const az = sp * Math.PI;
    sunDir.set(Math.cos(elev) * Math.cos(az), Math.sin(elev), Math.cos(elev) * Math.sin(az)).normalize();
    warm = 1 - THREE.MathUtils.smoothstep(elev, 0.04, 0.5);
    sunCol.copy(SUN_HIGH).lerp(SUN_LOW, warm);
    // fog: grey under the cloud (the sky is always overcast now), amber at sunrise and sunset; thicker in the morning and in rain
    _c.copy(FOG_CLEAR).lerp(FOG_GREY, THREE.MathUtils.smoothstep(cloud, 0.3, 0.9));
    _c.lerp(FOG_MORNING, (1 - THREE.MathUtils.smoothstep(hours, 7, 10.5)) * 0.6);
    _c.lerp(FOG_WARM, warm * (1 - cloud * 0.5) * 0.8).multiplyScalar(THREE.MathUtils.lerp(0.35, 1, THREE.MathUtils.smoothstep(elev, -0.08, 0.25)));
    _dayFog.copy(FOG_COLOR).lerp(_c, e * 0.5 + f * 0.5);
    const morning = 1 - THREE.MathUtils.smoothstep(hours, 7.5, 11);
    const dayDensity = D.fogDensity * (1 + rain * 0.35 + mist * 0.45) * (fogLevel.dayFog || 1);
    scene.fog.density = THREE.MathUtils.lerp(NIGHT_FOG_DENSITY, dayDensity, f);
    FOGX.height = THREE.MathUtils.lerp(0.012, 0.03 + 0.05 * morning + 0.02 * rain + 0.03 * mist + 0.012 * warm, f);
    FOGX.falloff = THREE.MathUtils.lerp(3.5, 5 + 3 * morning, f);
    FOGX.noise = fogLevel.fogNoise ? 0.85 : 0;
    hemi.color.copy(HEMI_SKY).lerp(_c.copy(DAY_SKY).lerp(WARM_SKY, warm), e);
    hemi.groundColor.copy(HEMI_GROUND).lerp(DAY_GROUND, e);
    scene.background.copy(NIGHT_BG).lerp(_dayFog, e);
    renderer.toneMappingExposure = NIGHT_EXPOSURE * THREE.MathUtils.lerp(1, D.exposure * (1 + 0.15 * cloud), e);
    skyUniforms.uDay.value = e;
    skyUniforms.uWarm.value = warm;
    skyUniforms.uCloud.value = cloud;
    skyUniforms.uSunDir.value.copy(sunDir);
    skyUniforms.uSunCol.value.copy(sunCol).multiplyScalar(THREE.MathUtils.smoothstep(elev, -0.1, 0.05));
  }
  _dayFog.copy(FOG_COLOR);
  computeSky();

  /** Keep the sun's shadow box on the camera, snapped to its texels so edges do not crawl as you walk. */
  function placeSun(camera) {
    lightDir.copy(MOON_DIR).lerp(sunDir, THREE.MathUtils.smoothstep(day, 0.02, 0.3)).normalize();
    if (lightDir.y < 0.08) { lightDir.y = 0.08; lightDir.normalize(); }
    if (camera) camera.getWorldPosition(_cam); else _cam.set(0, 0, 0);
    const texel = (shadowRange * 2) / Math.max(1, moon.shadow.mapSize.x);
    _cam.x = Math.round(_cam.x / texel) * texel; _cam.z = Math.round(_cam.z / texel) * texel; _cam.y = Math.round(_cam.y / texel) * texel;
    moon.target.position.copy(_cam);
    moon.position.copy(_cam).addScaledVector(lightDir, 110);
    moon.target.updateMatrixWorld();
    FOGX.sunDir.copy(lightDir);
  }

  function applyQuality(q) { fogLevel = q; shadowSetup(q); computeSky(); }

  function flash(strength = 1) {
    const s = Math.max(0, Math.min(1, strength));
    flashes.push({ t: clock, s }, { t: clock + 0.11 + Math.random() * 0.05, s: s * 0.55 }, { t: clock + 0.3 + Math.random() * 0.15, s: s * (0.3 + Math.random() * 0.5) });
  }
  function muzzleFlash(position) {
    muzzle.position.copy(position);
    muzzleAge = 0;
    muzzle.intensity = MUZZLE;
  }
  function addFlame(light, sprite) {
    extraFlames.push({ light, base: light.intensity, sprite, seed: Math.random() * 100, spriteBase: sprite ? sprite.scale.x : 0 });
  }

  addFlame(wallLamp, wallLampModel.userData.glow);

  function update(dt, time, camera) {
    clock += dt;
    skyUniforms.uTime.value = time;
    FOGX.time = time;
    computeSky();
    placeSun(camera);
    // lantern flicker: slow breathing + fast shimmer + occasional dip
    if (clock > nextDip && dipT < 0) { dipT = 0; nextDip = clock + 5 + Math.random() * 12; }
    if (dipT >= 0) {
      dipT += dt;
      const a = dipT < 0.12 ? dipT / 0.12 : Math.max(0, 1 - (dipT - 0.12) / 0.5);
      dip = a * 0.38;
      if (dipT > 0.62) { dipT = -1; dip = 0; }
    }
    const f = 1 + (wobble(clock * 2.3, 1) - 0.5) * 0.1 + (wobble(clock * 11, 5) - 0.5) * 0.06;
    lantern.intensity = LANTERN_INTENSITY * f * (1 - dip);
    lanternModel.userData.flame.scale.setScalar(lanternModel.userData.flameBase * (0.85 + 0.15 * f) * (1 - dip * 0.6));
    lanternModel.userData.glow.material.opacity = 0.3 * f * (1 - dip);
    for (const e of extraFlames) {
      const g = 1 + (wobble(clock * 3.1, e.seed) - 0.5) * 0.25 + (wobble(clock * 14, e.seed + 3) - 0.5) * 0.1;
      e.light.intensity = e.base * g;
      if (e.sprite) e.sprite.scale.setScalar(e.spriteBase * (0.9 + 0.1 * g));
    }
    // stove fire: livelier than the lantern, and embers (low level) pulse slowly
    {
      const g = 1 + (wobble(clock * 4.2, 21) - 0.5) * 0.35 + (wobble(clock * 17, 23) - 0.5) * 0.15;
      const k = fireLevel * g;
      stoveLight.intensity = FIRE.light * k;
      fireGlow.userData.slits.opacity = Math.min(1, 0.25 + 0.75 * fireLevel) * (fireLevel > 0 ? g : 0);
      fireGlow.userData.halo.material.opacity = 0.35 * k;
    }
    // lightning envelope
    let fl = 0;
    for (let i = flashes.length - 1; i >= 0; i--) {
      const age = clock - flashes[i].t;
      if (age < 0) continue;
      if (age > 1.2) { flashes.splice(i, 1); continue; }
      fl += flashes[i].s * Math.exp(-age / 0.075);
    }
    flashLevel = Math.min(1.5, fl);
    const e = skyUniforms.uDay.value;
    const sunUp = THREE.MathUtils.smoothstep(elev, -0.04, 0.14);
    moon.intensity = THREE.MathUtils.lerp(MOON_INTENSITY, D.sun * (1 - 0.62 * cloud) * (0.25 + 0.75 * sunUp), e) + flashLevel * 3;
    moon.color.copy(MOON_COLOR).lerp(sunCol, e).lerp(_white, Math.min(1, flashLevel));
    hemi.intensity = THREE.MathUtils.lerp(HEMI_INTENSITY, D.hemi * (0.75 + 0.5 * cloud), e) + flashLevel * 2;
    FOGX.sunCol.copy(sunCol).multiplyScalar(0.22 * e * (1 - 0.6 * cloud) * sunUp);
    skyUniforms.uHorizon.value.copy(scene.fog.color);
    // reflections follow the sky every few seconds (on low only when the light has changed a lot)
    envTimer -= dt;
    const changed = Math.abs(e - envDay) + Math.abs(warm - envWarm) * 0.5 + Math.abs(cloud - envCloud) * 0.5;
    if ((fogLevel.envUpdate && envTimer <= 0 && changed > 0.004) || changed > 0.08) {
      envTimer = fogLevel.envUpdate || 5; envDay = e; envWarm = warm; envCloud = cloud;
      skyEnv.refresh();
    }
    outsideInside.value = OUTSIDE_INSIDE_BASE + e * 0.2 + flashLevel * 0.12;
    skyUniforms.uFlash.value = flashLevel;
    scene.fog.color.copy(_dayFog).lerp(FLASH_FOG, Math.min(1, flashLevel) * (1 - e));
    // muzzle
    if (muzzleAge < 1) {
      muzzleAge += dt;
      muzzle.intensity = muzzleAge < 0.08 ? MUZZLE * Math.pow(1 - muzzleAge / 0.08, 1.5) : 0;
    }
  }

  return {
    group, lantern, wallLamp, moon, hemi, sky, lanternModel,
    stoveLight, update, flash, muzzleFlash, addFlame, setFire, setDaylight, setTime, setWeather, applyQuality,
    get sunDir() { return sunDir; }, get sunElevation() { return elev; }, get cloud() { return cloud; },
    get daylight() { return day; },
    get flashLevel() { return flashLevel; },
  };
}

// Hurricane lantern: tank, glass globe, wire guards, cap, bail handle, chain to the beam above.
function buildLanternModel({ wall = null, standing = false } = {}) {
  const g = new THREE.Group();
  g.name = 'lanternModel';
  // unlit dark metal: the light sits centimetres away and would blow out a lit cap and guards
  const metal = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.035, 0.027, 0.018) });
  const rust = interiorMaterial(new THREE.MeshStandardMaterial({ color: 0x3a2618, roughness: 0.8, metalness: 0.5 }));
  // metal parts are collected and merged into one mesh per material at the end
  const parts = new Map();
  const add = (geo, mat, x = 0, y = 0, z = 0) => {
    if (mat === metal || mat === rust) {
      const gg = geo.index ? geo.toNonIndexed() : geo.clone();
      const o = { geo: gg, position: new THREE.Vector3(x, y, z), rotation: new THREE.Euler(), scale: new THREE.Vector3(1, 1, 1) };
      if (!parts.has(mat)) parts.set(mat, []);
      parts.get(mat).push(o);
      return o;
    }
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m;
  };
  // fuel tank (below flame), light centre is the origin of this group
  add(new THREE.CylinderGeometry(0.07, 0.078, 0.06, 20), rust, 0, -0.1, 0);
  add(new THREE.TorusGeometry(0.072, 0.006, 6, 20).rotateX(Math.PI / 2), metal, 0, -0.07, 0);
  // burner
  add(new THREE.CylinderGeometry(0.02, 0.028, 0.03, 12), metal, 0, -0.06, 0);
  // globe
  const pts = [];
  for (let i = 0; i <= 12; i++) { const t = i / 12; pts.push(new THREE.Vector2(0.03 + Math.sin(t * Math.PI) * 0.035, -0.06 + t * 0.15)); }
  // unlit: the point light sits a few cm inside the globe and would blow a lit material out to white
  const glass = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.55, 0.3, 0.12), transparent: true, opacity: 0.35,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: true });
  add(new THREE.LatheGeometry(pts, 20), glass);
  // wire guards
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2 + Math.PI / 4;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * 0.072, -0.07, Math.sin(a) * 0.072),
      new THREE.Vector3(Math.cos(a) * 0.075, 0.01, Math.sin(a) * 0.075),
      new THREE.Vector3(Math.cos(a) * 0.05, 0.1, Math.sin(a) * 0.05)]);
    add(new THREE.TubeGeometry(curve, 8, 0.003, 4), metal);
  }
  // cap + chimney
  add(new THREE.CylinderGeometry(0.035, 0.06, 0.035, 16), metal, 0, 0.105, 0);
  add(new THREE.CylinderGeometry(0.02, 0.025, 0.03, 12), metal, 0, 0.135, 0);
  // bail handle (half ring)
  add(new THREE.TorusGeometry(0.075, 0.004, 5, 20, Math.PI), metal, 0, 0.1, 0);
  if (wall) {
    // iron bracket: a plate on the wall, an arm out to a hook above the bail handle (model space, scaled 0.85)
    const toWall = (wall.position.x - (-CABIN.halfX)) / 0.85;   // distance from flame centre back to the wall face
    const s = -Math.sign(wall.wallNormal.x || 1);                 // direction toward the wall along x
    add(new THREE.BoxGeometry(0.012, 0.16, 0.07), rust, s * (toWall - 0.006), 0.2, 0);
    const arm = new THREE.CylinderGeometry(0.006, 0.006, toWall, 6).rotateZ(Math.PI / 2);
    add(arm, metal, s * toWall / 2, 0.24, 0);
    const brace = new THREE.CylinderGeometry(0.004, 0.004, Math.hypot(toWall * 0.6, 0.1), 5).rotateZ(Math.atan2(toWall * 0.6, 0.1) * -s);
    add(brace, metal, s * toWall * 0.7, 0.19, 0);
    add(new THREE.TorusGeometry(0.014, 0.003, 4, 10, Math.PI * 1.5).rotateY(Math.PI / 2), metal, 0, 0.215, 0);
  } else if (!standing) {
    // chain up to the beam bottom (0.18 m under the ceiling)
    const chainTop = CABIN.wallHeight - 0.18 - LANTERN.position.y;
    const linkGeo = new THREE.TorusGeometry(0.012, 0.0028, 4, 8);
    for (let y = 0.18, k = 0; y < chainTop; y += 0.022, k++) {
      const l = add(linkGeo, metal, 0, y, 0);
      l.rotation.y = k % 2 ? Math.PI / 2 : 0;
      l.scale.set(1, 1.4, 1);
    }
  }
  // flame
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.1, 0.35), fog: false });
  const flame = add(new THREE.SphereGeometry(0.012, 10, 8).scale(1, 2, 1), flameMat, 0, -0.025, 0);
  const glowSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow(), color: new THREE.Color(1.0, 0.55, 0.22), transparent: true,
    opacity: 0.42, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  glowSprite.scale.setScalar(0.55);
  glowSprite.position.y = -0.02;
  g.add(glowSprite);
  for (const [mat, list] of parts) {
    const geos = list.map((o) => o.geo.applyMatrix4(new THREE.Matrix4().compose(o.position, new THREE.Quaternion().setFromEuler(o.rotation), o.scale)));
    for (const q of geos) for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k);
    g.add(new THREE.Mesh(mergeGeometries(geos), mat));
  }
  g.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
  g.userData.flame = flame;
  g.userData.flameBase = 1;
  g.userData.glow = glowSprite;
  return g;
}

export { CANDLE_COLOR, buildLanternModel };
