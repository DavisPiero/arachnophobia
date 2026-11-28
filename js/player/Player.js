// First-person player: walking, looking, collisions inside the cabin, footsteps, health.
import * as THREE from 'three';
import { Config } from '../core/Config.js';
import { CABIN, DOOR, CRATER, craterOverrun } from '../world/Layout.js';

const C = Config.player;

export class Player {
  constructor(camera, audio, events) {
    this.camera = camera;
    this.audio = audio;
    this.events = events;
    this.position = new THREE.Vector3(0, 0, 2.2);   // feet position
    this.velocity = new THREE.Vector3();
    this.yaw = 0;            // 0 = looking toward -z (north)
    this.pitch = 0;
    this.recoil = 0;         // extra pitch from weapon kick
    this.recoilYaw = 0;      // sideways kick
    this.push = new THREE.Vector3(); // view knocked away from a hit: (yaw, pitch, roll) radians, decays
    this.dip = 0;            // extra downward look (the stomp), radians
    this.health = C.maxHealth;
    this.locked = false;     // true while reloading (cannot move)
    this.colliders = [];
    this.floorTypeAt = () => 'wood';
    // outside (Survival, SURVIVAL.md S1): set by the game. canLeave false keeps you inside the walls as before.
    this.canLeave = false;
    this.obstacles = null;            // js/world/Obstacles.js: trunks, rocks, logs
    this.groundAt = () => 0;          // ground height outside
    this.stepTimer = 0;
    this.bobPhase = 0;
    this.shake = 0;
    this.hurtFlash = 0;
    this.hurtDir = new THREE.Vector2(0, 0); // screen direction the last hit came from (x right, y up); 0 = all round
    this.dead = false;
    this.sprinting = false;
    this.aiming = false;     // set by the game from the weapon (true once the rifle is up)
    this.lookScale = 1;      // the game lowers this while aiming
    camera.rotation.order = 'YXZ';
  }
  reset() {
    this.position.set(0, 0, 2.2);
    this.onPorch = false;
    this.velocity.set(0, 0, 0);
    this.yaw = 0; this.pitch = 0; this.recoil = 0; this.recoilYaw = 0; this.push.set(0, 0, 0); this.dip = 0;
    this.health = C.maxHealth; this.dead = false; this.locked = false; this.sprinting = false; this.aiming = false;
    this.shake = 0; this.hurtFlash = 0;
  }
  get eye() { return this.camera.position; }
  /** True when standing outside the cabin's walls. */
  get outside() { return Math.abs(this.position.x) > CABIN.halfX || Math.abs(this.position.z) > CABIN.halfZ; }
  forward(out = new THREE.Vector3()) {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }
  aimDirection(out = new THREE.Vector3()) {
    return this.camera.getWorldDirection(out);
  }

  update(dt, input) {
    // --- look ---
    this.yaw += input.lookDX * this.lookScale;
    this.pitch = THREE.MathUtils.clamp(this.pitch + input.lookDY * this.lookScale, -C.pitchLimit, C.pitchLimit);
    this.recoil *= Math.exp(-Config.weapon.recoilRecover * dt);
    this.recoilYaw *= Math.exp(-Config.weapon.recoilRecover * 1.4 * dt);
    this.push.multiplyScalar(Math.exp(-7 * dt));

    // --- move ---
    const mv = this.locked || this.dead ? { x: 0, y: 0 } : input.getMove();
    const fwd = this.forward(_v1);
    const right = _v2.set(-fwd.z, 0, fwd.x);
    this.sprinting = !this.locked && !this.dead && !this.aiming && input.sprint && mv.y > 0.5;
    const speedMul = this.sprinting ? C.sprintMultiplier : this.aiming ? C.aimMoveMultiplier : 1;
    const target = _v3.set(0, 0, 0).addScaledVector(fwd, mv.y).addScaledVector(right, mv.x).multiplyScalar(C.walkSpeed * speedMul * (this.slow ?? 1));
    const k = 1 - Math.exp(-C.accel * dt);
    this.velocity.lerp(target, k);
    if (this.locked) this.velocity.multiplyScalar(0.5);
    this.position.addScaledVector(this.velocity, dt);
    this.collide();
    this.followGround(dt);

    // --- footsteps and head bob ---
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    const moving = speed > 0.4;
    if (moving) {
      this.bobPhase += dt * speed * 3.2;
      this.stepTimer -= dt * (speed / C.walkSpeed);
      if (this.stepTimer <= 0) {
        this.stepTimer = C.stepInterval;
        const surface = this.floorTypeAt(this.position.x, this.position.z);
        const loud = this.sprinting ? C.sprintStepVolume : 1;
        this.audio.play(this.outside && !this.onPorch ? 'footForest' : surface === 'rug' ? 'footRug' : 'footWood', { volume: Math.min(1.2, (0.55 + 0.25 * Math.min(1, speed / C.walkSpeed)) * loud), reverb: 0.15 });
      }
    } else {
      this.stepTimer = Math.min(this.stepTimer, 0.12);
      this.bobPhase *= 0.9;
    }
    this.bobAmp = THREE.MathUtils.lerp(this.bobAmp ?? 1, this.sprinting ? C.sprintBob : this.aiming ? 0.4 : 1, 1 - Math.exp(-6 * dt));
    const bob = Math.sin(this.bobPhase) * C.headBob * Math.min(1, speed / C.walkSpeed) * this.bobAmp;
    const sway = Math.cos(this.bobPhase * 0.5) * C.headBob * 0.5 * Math.min(1, speed / C.walkSpeed) * this.bobAmp;

    // --- camera ---
    this.shake *= Math.exp(-6 * dt);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 1.1);
    const sh = this.shake;
    const deadDrop = this.dead ? 1.2 : 0;
    this.camera.position.set(
      this.position.x + right.x * sway + (Math.random() - 0.5) * sh * 0.04,
      this.position.y + C.eyeHeight + bob - deadDrop + (Math.random() - 0.5) * sh * 0.04,
      this.position.z + right.z * sway,
    );
    this.camera.rotation.set(
      THREE.MathUtils.clamp(this.pitch + this.recoil - this.dip + this.push.y, -1.5, 1.5) + (Math.random() - 0.5) * sh * 0.02,
      this.yaw + this.recoilYaw + this.push.x,
      (this.dead ? 0.5 : 0) + this.push.z,
    );
  }

  /** Feet on the floor inside, on the step by the door, on the ground outside (smoothed so steps do not jolt). */
  followGround(dt) {
    const p = this.position;
    const W = CABIN.wallThickness;
    let y = 0;
    this.onPorch = false;
    if (this.canLeave && (Math.abs(p.x) > CABIN.halfX + W * 0.5 || Math.abs(p.z) > CABIN.halfZ + W * 0.5)) {
      const g = this.groundAt(p.x, p.z);
      // the doorstep: from the sill down to the ground over the first metre out of the door
      const out = p.z - (CABIN.halfZ + W);
      if (Math.abs(p.x - DOOR.center.x) < 0.9 && out < 1.0) { this.onPorch = true; y = THREE.MathUtils.lerp(0, Math.min(0, g), THREE.MathUtils.clamp(out, 0, 1)); }
      else y = g;
    }
    const k = 1 - Math.exp(-14 * dt);
    p.y += (y - p.y) * (dt > 0 ? k : 1);
  }

  collide() {
    const p = this.position, r = C.radius;
    if (!this.canLeave) {
      // stay inside the cabin
      p.x = THREE.MathUtils.clamp(p.x, -CABIN.halfX + r, CABIN.halfX - r);
      p.z = THREE.MathUtils.clamp(p.z, -CABIN.halfZ + r, CABIN.halfZ - r);
    } else {
      // outside: the trees and rocks, and the scree at the foot of the crater's cliffs turns you back
      this.obstacles?.push(p, r);
      const over = craterOverrun(p.x, p.z);
      if (over > 0) {
        const dx = p.x - CRATER.x, dz = p.z - CRATER.z, d = Math.hypot(dx, dz);
        p.x -= dx / d * over; p.z -= dz / d * over;
      }
    }
    // push out of furniture boxes (circle vs box), a few passes for corners
    for (let pass = 0; pass < 2; pass++) {
      for (const b of this.colliders) {
        const cx = THREE.MathUtils.clamp(p.x, b.minX, b.maxX);
        const cz = THREE.MathUtils.clamp(p.z, b.minZ, b.maxZ);
        const dx = p.x - cx, dz = p.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 < r * r) {
          if (d2 > 1e-8) {
            const d = Math.sqrt(d2);
            p.x = cx + (dx / d) * r; p.z = cz + (dz / d) * r;
          } else {
            // centre inside the box: push out along the shallowest side
            const opts = [[b.minX - r - p.x, 0], [b.maxX + r - p.x, 0], [0, b.minZ - r - p.z], [0, b.maxZ + r - p.z]];
            opts.sort((a, c) => Math.abs(a[0] + a[1]) - Math.abs(c[0] + c[1]));
            p.x += opts[0][0]; p.z += opts[0][1];
          }
        }
      }
    }
  }

  /** from: world position of what hit us (optional). The view is knocked away from it. */
  damage(amount, from) {
    if (this.dead) return;
    if (!from) this.hurtDir.set(0, 0);
    this.health = Math.max(0, this.health - amount);
    this.shake = Math.min(1.5, this.shake + amount / 20);
    if (from) {
      // direction of the hit relative to where we look: from the right pushes the view left and rolls it
      const dx = from.x - this.position.x, dz = from.z - this.position.z;
      const ang = Math.atan2(dx, dz) - Math.atan2(-Math.sin(this.yaw), -Math.cos(this.yaw)); // 0 = straight ahead
      const side = Math.sin(ang), front = Math.cos(ang);
      this.hurtDir.set(-side, front >= 0 ? front * 0.6 : front).normalize();
      const k = Math.min(1.4, amount / 14);
      this.push.x += -side * 0.07 * k;       // yaw away (side < 0 = hit from the right)
      this.push.y += front * 0.05 * k;       // hit from the front snaps the head up
      this.push.z += -side * 0.09 * k;       // roll away
      // and the body is shoved back, away from the hit (walking and collisions take over from there)
      const d = Math.hypot(dx, dz) || 1;
      this.velocity.x -= (dx / d) * 2.6 * k; this.velocity.z -= (dz / d) * 2.6 * k;
    }
    this.hurtFlash = Math.min(1, this.hurtFlash + 0.35 + amount / 25);  // even a small hit shows clearly
    this.audio.play('playerHurt', { volume: 0.9 });
    this.events.emit('playerHurt', { amount, health: this.health });
    if (this.health <= 0) this.dead = true;
  }
}

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
