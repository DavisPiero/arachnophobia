// Hand-held flashlight, toggled with T (desktop) or the LIGHT button (touch).
// A spot light that travels with the camera, held a little low and to the right so it throws real shadows.
// The light always exists (intensity 0 when off) so switching never forces shaders to recompile.
import * as THREE from 'three';
import { Config } from '../core/Config.js';

const F = Config.flashlight;

export class Flashlight {
  constructor({ camera, audio, events, quality }) {
    this.camera = camera;
    this.audio = audio;
    this.events = events;
    this.on = false;
    this.level = 0;          // 0..1 eased brightness
    this.flicker = 0;        // seconds left in a flicker
    this.nextFlicker = 20 + Math.random() * 40;
    const spot = new THREE.SpotLight(F.color, 0, F.range, F.angle, F.penumbra, F.decay);
    spot.position.set(0.16, -0.14, 0.02);
    spot.target.position.set(0.03, -0.06, -6);
    camera.add(spot, spot.target);
    if (quality.shadows && quality.level >= 2) {
      spot.castShadow = true;
      spot.shadow.mapSize.set(512, 512);
      spot.shadow.camera.near = 0.1;
      spot.shadow.camera.far = F.range;
      spot.shadow.bias = -0.0008;
      spot.shadow.normalBias = 0.03;
      spot.shadow.autoUpdate = false;
    }
    this.spot = spot;
    if (spot.castShadow) spot.map = beamCookie();
  }

  /** Graphics level changed: the beam casts shadows from high up, and then gets its reflector pattern (a cookie). */
  applyQuality(q) {
    const s = this.spot, want = !!q.shadows && q.level >= 2;
    s.map = want ? beamCookie() : null;
    if (want && !s.shadow.camera.far) s.shadow.camera.far = s.distance;
    if (want && s.shadow.mapSize.x !== 512) s.shadow.mapSize.set(512, 512);
    s.castShadow = want;
    if (want) { s.shadow.bias = -0.0008; s.shadow.normalBias = 0.03; s.shadow.camera.near = 0.1; s.shadow.needsUpdate = true; }
  }
  reset() { this.on = false; this.level = 0; this.spot.intensity = 0; }

  toggle() {
    this.on = !this.on;
    this.audio.play('torchClick', { volume: 0.7 });
    this.events.emit('flashlight', { on: this.on });
  }

  /** Is this world point inside the beam (and close enough to be lit)? Walls are not checked. */
  lights(point, maxDist = F.scareRange) {
    if (this.level < 0.5) return false;
    const origin = this.spot.getWorldPosition(_o);
    const dir = this.camera.getWorldDirection(_d);
    const to = _t.copy(point).sub(origin);
    const d = to.length();
    return d < maxDist && to.dot(dir) / (d || 1) > Math.cos(F.angle * 0.85);
  }

  update(dt, danger = 0) {
    const target = this.on ? 1 : 0;
    this.level += (target - this.level) * (1 - Math.exp(-dt * (this.on ? 40 : 60)));
    // an old bulb: very rarely it stutters, more often when things are close
    this.nextFlicker -= dt * (1 + danger * 3);
    if (this.on && this.nextFlicker <= 0) { this.flicker = 0.12 + Math.random() * 0.3; this.nextFlicker = 25 + Math.random() * 50; }
    let f = 1;
    if (this.flicker > 0) { this.flicker -= dt; f = Math.random() < 0.5 ? 0.15 : 0.85; }
    this.spot.intensity = F.intensity * this.level * f;
    if (this.spot.castShadow) this.spot.shadow.autoUpdate = this.level > 0.01;
  }
}

const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _t = new THREE.Vector3();

// A real torch beam: a hot centre, a dimmer spill around it and a faint ring from the reflector, never a flat disc.
// (SpotLight.map needs the beam's shadow, so it is used from 'high' up.)
let cookie = null;
function beamCookie() {
  if (cookie) return cookie;
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
  const ctx = c.getContext('2d'), img = ctx.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (x + 0.5) / N * 2 - 1, dy = (y + 0.5) / N * 2 - 1, r = Math.hypot(dx, dy);
    const hot = Math.exp(-(r * r) / 0.22);
    const spill = 0.45 * (1 - THREE.MathUtils.smoothstep(r, 0.6, 1.0));
    const ring = 0.12 * Math.exp(-((r - 0.42) ** 2) / 0.002);
    const grain = 1 + 0.05 * Math.sin(Math.atan2(dy, dx) * 9 + r * 20);
    const v = Math.min(1, (hot + spill + ring) * grain);
    const o = (y * N + x) * 4;
    img.data[o] = img.data[o + 1] = img.data[o + 2] = v * 255; img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  cookie = new THREE.CanvasTexture(c);
  cookie.colorSpace = THREE.SRGBColorSpace;
  return cookie;
}
