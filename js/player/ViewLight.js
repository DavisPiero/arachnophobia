// Light on the hands and weapons (overhaul, 2026-11-28). The hands and guns are drawn in their own scene
// (Weapon.viewScene) so they never clip into walls; until now that scene had two fixed lights, so the hands looked the
// same in the sun, by the lantern and in the dark (user: "stuck with the same lighting all the time").
// Now, every frame, the view scene borrows the world's light at the camera:
//  - the sky: the world's hemisphere light (its colours, its strength, lightning included) and the live sky reflections
//  - the sun or moon: a directional light from the same direction, full outside, a little through the windows inside
//  - the nearest lamps, fires, flares and the muzzle flash: copied (position, colour, strength, range), the 4 that
//    light the camera most, so the hands warm as you walk up to the lantern and go red by a flare
//  - the flashlight: a soft spill on whatever is in the beam
// The view scene shares world coordinates with the camera, so copied lights sit exactly where the real ones are.
import * as THREE from 'three';
import { Config } from '../core/Config.js';
import { getCached } from '../world/Textures.js';

const SLOTS = 4;
const _p = new THREE.Vector3();

export class ViewLight {
  constructor({ viewScene, scene, lighting, flashlight, player, camera }) {
    Object.assign(this, { viewScene, scene, lighting, flashlight, player, camera });
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x222222, 0);
    this.sun = new THREE.DirectionalLight(0xffffff, 0);
    this.floor = new THREE.PointLight(0x8a96a8, 0, 2.5, 2);    // the least you ever see your own hands by
    this.floor.position.set(0.2, 0.35, 0.3);
    this.spill = new THREE.PointLight(0xffffff, 0, 2.2, 2);    // the flashlight bouncing back off your hands
    this.slots = [];
    for (let i = 0; i < SLOTS; i++) { const l = new THREE.PointLight(0xffffff, 0, 1, 2); this.slots.push(l); }
    viewScene.add(this.hemi, this.sun, this.sun.target, this.spill, ...this.slots);
    viewScene.add(this.floorHolder = new THREE.Object3D());
    this.floorHolder.add(this.floor);
    this.outK = 0;
    this.sources = [];
    this.scanT = 0;
  }

  /** Every PointLight in the world that might light the hands (re-scanned now and then: flares and fires come and go). */
  scan() {
    this.sources.length = 0;
    this.scene.traverse((o) => { if (o.isPointLight) this.sources.push(o); });
  }

  update(dt) {
    const { lighting, camera, player } = this;
    if ((this.scanT -= dt) <= 0) { this.scan(); this.scanT = 1.5; }
    // how much of the open sky you are under: 1 outside, a little inside (the windows, the open door)
    const want = player.outside ? 1 : 0.18;
    this.outK += (want - this.outK) * (1 - Math.exp(-dt * 6));
    const k = this.outK;

    // sky
    const h = lighting.hemi;
    this.hemi.color.copy(h.color); this.hemi.groundColor.copy(h.groundColor);
    this.hemi.intensity = h.intensity * (0.25 + 0.75 * k) * Config.render.viewSky;
    // sun or moon, from the same direction as the world's
    const m = lighting.moon;
    this.sun.color.copy(m.color);
    this.sun.intensity = m.intensity * k * Config.render.viewSun;
    camera.getWorldPosition(_p);
    this.sun.target.position.copy(_p);
    this.sun.position.copy(_p).add(lighting.sunDir || m.position.clone().normalize());
    // sky reflections (wet glove leather, the gun's steel)
    const env = getCached('nightEnv');
    if (env && this.viewScene.environment !== env) this.viewScene.environment = env;
    // (by day the sky is most of the light; the gloves and steel are partly metallic and show nothing without it)
    const dayK = THREE.MathUtils.clamp((h.intensity - 0.45) / 1.3, 0, 1);
    this.viewScene.environmentIntensity = (0.25 + 0.75 * k) * (0.3 + 1.7 * dayK) * Config.render.viewEnv;

    // the nearest lamps: score each by how much light reaches the camera
    const best = [];
    for (const s of this.sources) {
      if (!s.visible || s.intensity <= 0.001 || !s.parent) continue;
      const d = s.getWorldPosition(s.userData._vw ||= new THREE.Vector3()).distanceTo(_p);
      if (s.distance > 0 && d > s.distance) continue;
      const fall = s.distance > 0 ? Math.pow(Math.max(0, 1 - Math.pow(d / s.distance, 4)), 2) : 1;
      const score = s.intensity * fall / Math.max(0.25, d * d);
      if (score < 0.002) continue;
      best.push([score, s]);
    }
    best.sort((a, b) => b[0] - a[0]);
    for (let i = 0; i < SLOTS; i++) {
      const l = this.slots[i], b = best[i];
      if (!b) { l.intensity = 0; continue; }
      const s = b[1];
      l.position.copy(s.userData._vw); l.color.copy(s.color);
      l.intensity = s.intensity * Config.render.viewLamps; l.distance = s.distance; l.decay = s.decay;
    }

    // flashlight spill and the floor
    const f = this.flashlight;
    this.spill.position.copy(_p).add(_dirAhead(camera, 0.5));
    this.spill.color.copy(f.spot.color);
    this.spill.intensity = f.spot.intensity * 0.003;
    this.floor.intensity = Config.render.viewFloor;
    this.floorHolder.position.copy(_p); this.floorHolder.quaternion.copy(camera.quaternion);
  }
}

const _a = new THREE.Vector3();
function _dirAhead(camera, d) { return camera.getWorldDirection(_a).multiplyScalar(d); }
