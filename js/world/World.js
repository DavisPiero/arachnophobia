// Builds the whole world (cabin, forest, lighting) and wires it to the event bus.
// API (the lead codes against this):
//   buildWorld(scene, renderer, quality, events) -> {
//     cabin:    { group, colliders, floorTypeAt(x, z), ammoTable: { group, supplies }, windowFrames: { north, east, west } },
//     forest:   { group, update(dt, time) },
//     lighting: { lantern, moon, update(dt, time), flash(strength), muzzleFlash(position) },
//     update(dt, time),
//   }
import { initTextures } from './Textures.js';
import { initTexLoader, retier } from './TexLoader.js';
import { installFog } from './Fog.js';
import { buildLighting } from './Lighting.js';
import { buildCabin } from './Cabin.js';
import { buildForest } from './Forest.js';
import { loadModel, loadParams } from '../core/Assets.js';

export function buildWorld(scene, renderer, quality, events, camera) {
  installFog();
  initTextures(renderer, quality);
  initTexLoader(renderer, quality);
  const lighting = buildLighting(scene, renderer, quality);
  const cabin = buildCabin(quality);
  scene.add(cabin.group);
  if (cabin.candle) lighting.addFlame(cabin.candle.light, cabin.candle.sprite);
  const forest = buildForest(scene, quality, lighting);
  scene.add(forest.group);

  if (events) {
    events.on('lightning', (e) => lighting.flash(e && e.strength != null ? e.strength : 1));
    events.on('muzzleFlash', (e) => { if (e && e.position) lighting.muzzleFlash(e.position); });
  }

  const forestUpdate = (dt, time) => forest.update(dt, time, lighting.flashLevel);
  function update(dt, time) {
    lighting.update(dt, time, camera);
    forestUpdate(dt, time);
    if (camera) {
      forest.vegetation.update(dt, time, camera);
      const W = forest.weather;
      W.update(dt, time, camera, lighting.flashLevel, {
        daylight: lighting.daylight, dayNumber: world.dayNumber, night: lighting.daylight < 0.02,
        lights: [lighting.lantern, lighting.wallLamp, lighting.stoveLight], spot: world.spot,
      });
      lighting.setWeather({ cloud: W.state.cloud, rain: W.state.rain, mist: W.state.mist });
      forest.terrain.update(time, W.state.wet, W.state.rain);
      forest.places.update(time, lighting.daylight);
      world.wet = W.state.wet;
    }
  }
  const world = { dayNumber: 1, spot: null, wet: 0 };

  /** Graphics level changed while playing (Quality.setQualityTier). */
  function applyQuality(q) {
    forest.terrain.applyQuality(q);
    forest.vegetation.applyQuality(q);
    forest.weather.applyQuality(q);
    lighting.applyQuality?.(q);
    forest.applyQuality?.(q);
    retier(q);
  }

  // Swap built-in models for Blender ones where a .glb exists. Safe to skip: everything already works without it.
  const used = [];
  async function loadAssets() {
    const [rocks, rockParams, trees, cards] = await Promise.all([loadModel('rocks'), loadParams('rocks'), loadModel('trees'),
      fetch('./assets/textures/treecards.json').then((r) => (r.ok ? r.json() : null)).catch(() => null)]);
    if (forest.useRocks(rocks, rockParams)) used.push('rocks');
    if (forest.vegetation.useModels(trees, cards)) used.push('trees');
    const places = await loadModel('places');
    if (forest.places.useModels(places)) { used.push('places'); forest.oldShed.visible = false; }
    return used;
  }

  return Object.assign(world, {
    loadAssets, assetsUsed: used, applyQuality,
    cabin: {
      group: cabin.group,
      colliders: cabin.colliders,
      floorTypeAt: cabin.floorTypeAt,
      ammoTable: cabin.ammoTable,
      medBandages: cabin.medBandages,
      interactables: cabin.interactables,
      windowFrames: cabin.windowFrames,
      candle: cabin.candle.light,
      door: cabin.door,
    },
    forest: { group: forest.group, update: forestUpdate, rain: forest.rain, obstacles: forest.obstacles },
    lighting: {
      lantern: lighting.lantern,
      wallLamp: lighting.wallLamp,
      moon: lighting.moon,
      hemi: lighting.hemi,
      update: lighting.update,
      flash: lighting.flash,
      muzzleFlash: lighting.muzzleFlash,
      setFire: lighting.setFire,
      setDaylight: lighting.setDaylight,
      setTime: lighting.setTime,
      onDay: (n) => { world.dayNumber = n; },
      setWeather: lighting.setWeather,
      get sunDir() { return lighting.sunDir; },
      get cloud() { return lighting.cloud; },
      stoveLight: lighting.stoveLight,
      get flashLevel() { return lighting.flashLevel; },
    },
    update,
  });
}
