// First-person view: gloved hands, the lever-action rifle, the shotgun, the axe, a flare and bare fists, and how
// they move. The shotgun and the flare are code-made for now (no Blender generator yet); the fists are the closed
// fist from the hands generator (arm_fist_r), mirrored for the left hand.
// They are drawn in the weapon's own scene (on top of the world, never clipping walls).
//
// Models come from the Blender pipeline (rifle.glb, hands.glb, axe.glb), with code-made fallbacks.
// Every pivot and grip position comes from assets/params/{rifle,hands,axe}.json, the same numbers Blender used.
//
// Spaces: "rifle space" = the params' GAME space (x right, y up, z towards the player, origin = receiver).
// The root follows the camera, so everything under it is in camera space.
import * as THREE from 'three';
import { Config } from '../core/Config.js';
import { loadModel, loadParams } from '../core/Assets.js';

// Defaults match assets/params/rifle.json, used if the file cannot be read.
const RIFLE_DEFAULTS = {
  lever: { pivot: [0, -0.028, -0.07], openAngle: 52 },
  hammer: { pivot: [0, 0.012, 0.068], cockAngle: 38 },
  sights: { lineY: 0.046 },
  muzzle: [0, 0.022, -0.665],
  ejectPort: [0.006, 0.048, -0.01],
  loadingGate: [0.021, -0.008, -0.03],
  grips: { right: [0, -0.004, 0.105], left: [0, 0.006, -0.25] },
  // where the rifle sits in front of the eye (camera space): hip pose position + rotation (x pitch, y yaw); aimed depth
  view: { hip: { pos: [0.17, -0.165, -0.4], rot: [0.03, 0.07, 0] }, aimZ: -0.5 },
};

const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const smooth = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const ramp = (t, a, b) => smooth((t - a) / (b - a));
const lerp = THREE.MathUtils.lerp;

/** Quaternion for an axe (or any tool) whose local -z points along `h` and local -y along `b`. */
function toolQ(h, b, out = new THREE.Quaternion()) {
  const z = _a.copy(h).normalize().negate();
  const y = _b.copy(b).negate();
  y.addScaledVector(z, -y.dot(z)).normalize();
  const x = _c.crossVectors(y, z);
  _m.makeBasis(x, y, z);
  return out.setFromRotationMatrix(_m);
}

// The held axe at rest, in camera space: hand position, handle direction (grip -> head), bit direction.
// The head stands up and a little forward on the right, bit facing left, so you see the side of the head.
const AXE_IDLE = [[0.27, -0.29, -0.5], [-0.06, 0.8, -0.6], [-0.95, 0.1, -0.2]];
// Axe swing keyframes: t (0..1 of the swing), then as AXE_IDLE. Starts and ends at rest.
// The chop (0.46) lines up with Config.melee.axe.hitAt / time.
const AXE_KEYS = [
  [0.0, ...AXE_IDLE],
  [0.26, [0.3, 0.02, -0.4], [0.45, 0.85, 0.15], [-0.55, 0.35, -0.75]],
  [0.46, [0.02, -0.14, -0.44], [-0.2, 0.3, -0.93], [-0.45, -0.85, -0.2]],
  [0.6, [-0.16, -0.36, -0.38], [-0.6, -0.25, -0.75], [-0.3, -0.9, 0.3]],
  [0.76, [-0.05, -0.6, -0.36], [-0.3, 0.3, -0.9], [-0.6, -0.3, 0.3]],
  [1.0, ...AXE_IDLE],
];

// Fists (right hand; the left is the same, mirrored). The wrist stays straight: the knuckles always point along the
// line from the shoulder through the fist, so a key only gives where the fist is and which way the palm faces.
// Guard: low in the corner, knuckles up and forward, palm turned in (thumb up). The jab goes out towards the crosshair
// and turns palm-down as it lands (0.36 = Config.melee.fists.hitAt / time), then comes back to the guard.
const FIST_IDLE = [[0.15, -0.165, -0.36], [-0.35, -0.94, 0]];
const PUNCH_KEYS = [
  [0.0, ...FIST_IDLE],
  [0.12, [0.17, -0.19, -0.3], [-0.45, -0.9, 0]],
  [0.36, [0.07, -0.1, -0.47], [0.05, -1, 0]],
  [0.55, [0.085, -0.115, -0.43], [-0.1, -1, 0]],
  [1.0, ...FIST_IDLE],
];
// The flare in the right hand at rest, and the throw (released at FLARE_RELEASE).
const FLARE_IDLE = [[0.24, -0.27, -0.46], [-0.1, 0.75, -0.65], [-0.95, 0.1, -0.2]];
const THROW_KEYS = [
  [0.0, ...FLARE_IDLE],
  [0.3, [0.3, -0.02, -0.25], [0.1, 0.9, 0.4], [-0.9, 0.1, 0.3]],
  [0.55, [0.08, -0.08, -0.7], [0.0, 0.4, -0.9], [-1, 0, 0]],
  [0.8, [0.12, -0.45, -0.5], [0.0, 0.5, -0.8], [-1, 0, 0]],
  [1.0, ...FLARE_IDLE],
];
export const FLARE_RELEASE = 0.5;

export class ViewModel {
  constructor() {
    this.P = RIFLE_DEFAULTS;
    // bounce: a springy offset on whatever is held [y, z, pitch, roll], kicked by switching, firing and swinging.
    // Under-damped on purpose, so it overshoots and settles (user: "little things that make it feel responsive").
    this.bounce = { p: [0, 0, 0, 0], v: [0, 0, 0, 0] };
    this._lastDraw = 1; this._lastAxeT = -1; this._lastHeld = 'rifle';
    this.root = new THREE.Group();          // follows the camera (in the weapon scene)
    this.rifle = new THREE.Group();         // the posed rifle, with the arms that hold it
    this.root.add(this.rifle);
    this.leverPivot = new THREE.Group();
    this.hammerPivot = new THREE.Group();
    this.armRPivot = new THREE.Group();     // the right hand rides the lever part of the way
    this.muzzle = new THREE.Object3D();
    this.rifle.add(this.leverPivot, this.hammerPivot, this.armRPivot, this.muzzle);
    this.axe = new THREE.Group();           // grip at the origin, handle along -z
    this.axe.visible = false;
    this.root.add(this.axe);
    this.shotgun = new THREE.Group();       // same "rifle space" as the rifle, so the same grips and sight line fit
    this.shotgun.visible = false;
    this.barrels = new THREE.Group();       // breaks open on its hinge for a reload
    this.barrels.position.set(0, 0.012, -0.05);
    this.shotgun.add(this.barrels);
    this.shotMuzzle = new THREE.Object3D();
    this.shotMuzzle.position.set(0, 0.018, -0.67);   // barrels space
    this.barrels.add(this.shotMuzzle);
    this.root.add(this.shotgun);
    this.fistR = new THREE.Group();          // the closed fist (hands.glb arm_fist_r): knuckles -z, back of the hand +y
    this.fistMirror = new THREE.Group();     // scale.x = -1: the left fist is the right one, mirrored
    this.fistMirror.scale.x = -1;
    this.fistL = new THREE.Group();
    this.fistMirror.add(this.fistL);
    this.fistR.visible = this.fistMirror.visible = false;
    this.root.add(this.fistR, this.fistMirror);
    this.flare = new THREE.Group();          // a road flare in the right hand
    this.flare.visible = false;
    this.root.add(this.flare);
    this.axeForearm = new THREE.Vector3(0.35, -0.45, 0.82).normalize();   // hands.json forearm.axe (axe space)
    this.shoulder = new THREE.Vector3(0.32, -0.5, 0.12);                  // camera space: where the right arm comes from
    this.fistShoulder = new THREE.Vector3(0.15, -0.22, 0.16);             // the punching arm's line starts higher (a real shoulder)
    // spent cases flying out of the action
    this.cases = [];
    this.caseIdx = 0;
    this.roundInHand = null;
    this.usingAssets = false;
    this.buildFallback();
    this.applyPivots();
  }

  // ------------------------------------------------------------------ models
  buildFallback() {
    const wood = new THREE.MeshStandardMaterial({ color: 0x4a2c18, roughness: 0.55 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.4, metalness: 0.6 });
    const glove = new THREE.MeshStandardMaterial({ color: 0x2a1d14, roughness: 0.8 });
    const cloth = new THREE.MeshStandardMaterial({ color: 0x23251f, roughness: 0.95 });
    const brass = new THREE.MeshStandardMaterial({ color: 0x9c7a3a, roughness: 0.3, metalness: 0.9 });
    const mesh = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); return m;
    };
    const body = new THREE.Group();
    body.add(mesh(new THREE.BoxGeometry(0.04, 0.069, 0.175), steel, 0, 0.0085, -0.0125));
    body.add(mesh(new THREE.CylinderGeometry(0.0092, 0.0105, 0.56, 8), steel, 0, 0.022, -0.38, Math.PI / 2));
    body.add(mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.48, 10), steel, 0, 0.0015, -0.36, Math.PI / 2));
    body.add(mesh(new THREE.BoxGeometry(0.04, 0.046, 0.255), wood, 0, 0.012, -0.232));
    body.add(mesh(new THREE.BoxGeometry(0.036, 0.075, 0.36), wood, 0, -0.03, 0.255, -0.12));
    body.add(mesh(new THREE.BoxGeometry(0.0026, 0.012, 0.006), steel, 0, 0.04, -0.645));
    body.add(mesh(new THREE.BoxGeometry(0.018, 0.006, 0.003), steel, 0, 0.046, -0.27));
    const lever = mesh(new THREE.TorusGeometry(0.032, 0.0042, 6, 16), steel, 0, -0.072, 0.115, 0, Math.PI / 2);
    const leverBar = mesh(new THREE.BoxGeometry(0.009, 0.008, 0.13), steel, 0, -0.032, -0.01);
    const hammer = mesh(new THREE.BoxGeometry(0.009, 0.036, 0.012), steel, 0, 0.03, 0.068);
    const armGeo = new THREE.CapsuleGeometry(0.035, 0.3, 4, 10).rotateX(Math.PI / 2).translate(0, 0, 0.17);
    const fist = new THREE.SphereGeometry(0.042, 12, 10);
    const arm = (dir) => {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(fist, glove));
      const sl = new THREE.Mesh(armGeo, cloth);
      sl.lookAt(dir[0], dir[1], dir[2]);   // the capsule runs along +z, which lookAt points at dir
      g.add(sl);
      return g;
    };
    // fallback fist, in the Blender fist's frame: knuckles towards -z, the sleeve straight back along +z to the shoulder
    const fistFb = new THREE.Group();
    fistFb.add(new THREE.Mesh(new THREE.BoxGeometry(0.084, 0.072, 0.076), glove));
    fistFb.add(mesh(new THREE.CylinderGeometry(0.036, 0.045, 0.8, 10), cloth, 0, 0, 0.45, Math.PI / 2));
    const axe = new THREE.Group();
    axe.add(mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.62, 8), wood, 0, 0, -0.22, Math.PI / 2));
    axe.add(mesh(new THREE.BoxGeometry(0.018, 0.13, 0.05), steel, 0, -0.04, -0.49));
    // the shotgun, in rifle space (receiver at the origin, wrist at z 0.105, forend at z -0.25, rib on the sight line)
    const blued = new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.35, metalness: 0.7 });
    const sgWood = new THREE.MeshStandardMaterial({ color: 0x3a2312, roughness: 0.55 });
    this.shotgun.add(mesh(new THREE.BoxGeometry(0.046, 0.058, 0.11), blued, 0, 0.004, 0.0));
    this.shotgun.add(mesh(new THREE.BoxGeometry(0.034, 0.058, 0.28), sgWood, 0, -0.085, 0.19, 0.42));   // stock: drops away below the eye
    this.shotgun.add(mesh(new THREE.BoxGeometry(0.008, 0.03, 0.05), blued, 0, -0.035, 0.04));          // trigger guard
    for (const x of [-0.0115, 0.0115]) this.barrels.add(mesh(new THREE.CylinderGeometry(0.0112, 0.0118, 0.66, 10), blued, x, 0.018, -0.33, Math.PI / 2));
    this.barrels.add(mesh(new THREE.BoxGeometry(0.008, 0.006, 0.64), blued, 0, 0.032, -0.33));        // rib
    this.barrels.add(mesh(new THREE.SphereGeometry(0.0028, 6, 4), brass, 0, 0.036, -0.65));            // bead
    this.barrels.add(mesh(new THREE.BoxGeometry(0.042, 0.03, 0.2), sgWood, 0, -0.004, -0.2));          // forend
    for (const x of [-0.0115, 0.0115]) this.barrels.add(mesh(new THREE.TorusGeometry(0.0112, 0.0018, 4, 10), blued, x, 0.018, -0.66));
    // the flare: a red paper tube with a cap
    const red = new THREE.MeshStandardMaterial({ color: 0x7a1a12, roughness: 0.75 });
    const cap = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.6 });
    this.flareStick = new THREE.Group();
    this.flareStick.add(mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.24, 10), red, 0, 0, -0.06, Math.PI / 2));
    this.flareStick.add(mesh(new THREE.CylinderGeometry(0.0145, 0.0145, 0.03, 10), cap, 0, 0, -0.19, Math.PI / 2));
    this.flare.add(this.flareStick);
    // mark the code-made shotgun and flare so the Blender ones can replace them (arms are added later)
    for (const g of [this.shotgun, this.barrels, this.flareStick]) for (const c of g.children) c.userData.fb = true;
    this.sgMats = { blued, wood: sgWood, brass, red, cap };
    const round = mesh(new THREE.CylinderGeometry(0.0062, 0.0062, 0.064, 8), brass, 0, 0, -0.032, Math.PI / 2);
    this.setParts({
      body, lever: new THREE.Group().add(lever, leverBar), hammer: new THREE.Group().add(hammer),
      armR: arm([0.32, -0.36, 0.88]), armL: arm([-0.42, -0.5, 0.76]), armLoad: arm([-0.55, -0.45, 0.7]), armAxe: arm([0.18, -0.9, 0.38]),
      axe, fist: fistFb, round, caseMesh: () => mesh(new THREE.CylinderGeometry(0.0062, 0.0062, 0.044, 8), brass, 0, 0, 0, Math.PI / 2),
    });
  }

  /** Swap in the Blender models. Any family that fails keeps its fallback. */
  async loadAssets(quality) {
    const [rifle, hands, axe, rp, hp, sg] = await Promise.all([loadModel('rifle', quality), loadModel('hands', quality), loadModel('axe', quality), loadParams('rifle'), loadParams('hands'), loadModel('shotgun', quality)]);
    if (sg) this.useShotgunModel(sg);
    if (rp && rp.lever) this.P = { ...RIFLE_DEFAULTS, ...rp, view: { ...RIFLE_DEFAULTS.view, ...(rp.view || {}) } };
    if (hp?.poses?.axe?.forearm) this.axeForearm.fromArray(hp.poses.axe.forearm).normalize();
    const lod = quality?.tier === 'low' ? '_lod1' : '';
    const pick = (m, name) => m && (m.get(name + lod) || m.get(name));
    const fix = (mat) => {
      // the glTF metallicRoughness texture holds both; MeshStandard reads roughness from G and metalness from B
      if (mat.roughnessMap && !mat.metalnessMap) mat.metalnessMap = mat.roughnessMap;
      mat.envMapIntensity = 0.6;
      // the baked colours are very dark (gloves ~3% reflectance): lift them so the hands and gun never render as
      // black shapes in lantern light (user: pitch black on phones). See Config.render.viewAlbedo.
      if (!mat.userData.lifted) { mat.color.multiplyScalar(Config.render.viewAlbedo); mat.userData.lifted = true; }
      return mat;
    };
    const mk = (m, name) => { const e = pick(m, name); if (!e) return null; const o = new THREE.Mesh(e.geometry, fix(e.material)); o.frustumCulled = false; return o; };
    const parts = {};
    if (rifle && pick(rifle, 'rifle_body')) {
      parts.body = mk(rifle, 'rifle_body');
      parts.lever = mk(rifle, 'rifle_lever');
      parts.hammer = mk(rifle, 'rifle_hammer');
      parts.round = mk(rifle, 'rifle_round');
      const e = pick(rifle, 'rifle_case');
      parts.caseMesh = () => { const o = new THREE.Mesh(e.geometry, e.material); o.frustumCulled = false; return o; };
    }
    if (hands && pick(hands, 'arm_grip_r')) {
      parts.armR = mk(hands, 'arm_grip_r'); parts.armL = mk(hands, 'arm_support_l');
      parts.armLoad = mk(hands, 'arm_load_l'); parts.armAxe = mk(hands, 'arm_axe_r');
      if (pick(hands, 'arm_fist_r')) parts.fist = mk(hands, 'arm_fist_r');
    }
    if (axe && pick(axe, 'axe')) parts.axe = mk(axe, 'axe');
    if (Object.keys(parts).length) this.setParts(parts);
    this.applyPivots();
    this.usingAssets = !!(rifle || hands || axe);
    return this.usingAssets;
  }

  /** The Blender shotgun and flare (blender/generators/shotgun.py): meshes named <part>__<material>. */
  useShotgunModel(models) {
    const M = this.sgMats;
    const mats = {
      blued: new THREE.MeshStandardMaterial({ color: 0x1b1d21, metalness: 0.75, roughness: 0.38 }),
      wood: new THREE.MeshStandardMaterial({ color: 0x2e1a0c, roughness: 0.62 }),
      rubber: new THREE.MeshStandardMaterial({ color: 0x151413, roughness: 0.9 }),
      brass: M.brass.clone(), red: new THREE.MeshStandardMaterial({ color: 0x8a1c12, roughness: 0.7 }),
      cap: new THREE.MeshStandardMaterial({ color: 0x2b2b2b, roughness: 0.55 }),
      label: new THREE.MeshStandardMaterial({ color: 0xc9b24a, roughness: 0.6 }),
    };
    // lift the dull colours like the other models; not the steel and brass (lifted, they shone like copper)
    mats.blued.userData.lifted = mats.brass.userData.lifted = true;
    for (const m of Object.values(mats)) if (!m.userData.lifted) { m.color.multiplyScalar(Config.render.viewAlbedo); m.userData.lifted = true; }
    const put = (holder, prefix) => {
      const meshes = [];
      for (const [name, e] of models) {
        if (!name.startsWith(prefix + '__')) continue;
        const key = name.slice(prefix.length + 2).split('.')[0];
        const o = new THREE.Mesh(e.geometry, mats[key] || mats.blued); o.frustumCulled = false;
        meshes.push(o);
      }
      if (!meshes.length) return;
      for (const c of [...holder.children]) if (c.userData.fb) holder.remove(c);
      holder.add(...meshes);
    };
    put(this.shotgun, 'shotgun_body');
    put(this.barrels, 'shotgun_barrels');
    put(this.flareStick, 'flare');
  }

  setParts(p) {
    const swap = (holder, key, obj) => {
      if (!obj) return;
      if (this[key]) holder.remove(this[key]);
      this[key] = obj;
      holder.add(obj);
    };
    if (p.body) swap(this.rifle, 'bodyMesh', p.body);
    if (p.lever) swap(this.leverPivot, 'leverMesh', p.lever);
    if (p.hammer) swap(this.hammerPivot, 'hammerMesh', p.hammer);
    if (p.armR) swap(this.armRPivot, 'armR', p.armR);
    if (p.armL) swap(this.rifle, 'armL', p.armL);
    if (p.armLoad) { swap(this.rifle, 'armLoad', p.armLoad); this.armLoad.visible = false; }
    if (p.round) { if (this.roundInHand) this.armLoad?.remove(this.roundInHand); this.roundInHand = p.round; }
    if (this.armLoad && this.roundInHand && this.roundInHand.parent !== this.armLoad) this.armLoad.add(this.roundInHand);
    if (p.axe) swap(this.axe, 'axeMesh', p.axe);
    if (p.armAxe) swap(this.axe, 'armAxe', p.armAxe);
    if (p.fist) this.fistPart = p.fist;
    if (p.armR || p.armL || p.armAxe || p.fist) this.cloneArms();
    if (p.caseMesh) {
      for (const c of this.cases) this.root.remove(c.obj);
      this.cases = [];
      for (let i = 0; i < 3; i++) { const obj = p.caseMesh(); obj.visible = false; this.root.add(obj); this.cases.push({ obj, v: new THREE.Vector3(), spin: new THREE.Vector3(), t: 9 }); }
    }
  }

  /** The shotgun and the flare borrow the rifle's and the axe's arm meshes; the two fists share one (shared geometry). */
  cloneArms() {
    const swap = (holder, key, src) => {
      if (!src) return;
      if (this[key]) holder.remove(this[key]);
      const o = src.clone(); o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.visible = true;
      this[key] = o; holder.add(o);
    };
    swap(this.shotgun, 'sgArmR', this.armR);
    swap(this.barrels, 'sgArmL', this.armL);
    swap(this.fistR, 'fistArmR', this.fistPart);
    swap(this.fistL, 'fistArmL', this.fistPart);
    swap(this.flare, 'flareArm', this.armAxe);
  }

  applyPivots() {
    const P = this.P;
    const lp = v3(P.lever.pivot), hp = v3(P.hammer.pivot);
    this.leverPivot.position.copy(lp);
    this.hammerPivot.position.copy(hp);
    this.armRPivot.position.copy(lp);
    // lever and hammer meshes (Blender and fallback alike) are built in rifle space: shift them back by their pivot
    if (this.leverMesh) this.leverMesh.position.copy(lp).negate();
    if (this.hammerMesh) this.hammerMesh.position.copy(hp).negate();
    if (this.armR) this.armR.position.copy(v3(P.grips.right)).sub(lp);
    if (this.armL) this.armL.position.copy(v3(P.grips.left));
    if (this.sgArmR) this.sgArmR.position.copy(v3(P.grips.right));
    if (this.sgArmL) this.sgArmL.position.copy(v3(P.grips.left)).sub(this.barrels.position);
    this.muzzle.position.copy(v3(P.muzzle));
    this.gate = v3(P.loadingGate);
    this.eject = v3(P.ejectPort);
    if (this.roundInHand) this.roundInHand.position.set(0, 0, 0);
  }

  // ------------------------------------------------------------------ animation
  /**
   * s: { aimK, sprintK, kick, swayX, swayY, bob, reloading, reloadT, rounds, leverT, axeT, stompT }
   * leverT: seconds since the last shot (large when idle). axeT/stompT: 0..1 progress, or <0 when idle.
   */
  /** Kick the bounce spring (velocities: metres/s and radians/s, camera space). */
  bump(y = 0, z = 0, pitch = 0, roll = 0) {
    const v = this.bounce.v; v[0] += y; v[1] += z; v[2] += pitch; v[3] += roll;
  }

  updateBounce(dt, s) {
    const held = s.held || 'rifle', draw = s.drawK ?? 1;
    // switching: the new weapon comes up, overshoots and settles; the old one drops with a small jolt
    if (held !== this._lastHeld) { this.bump(-0.25, 0, -1.2, 0.6); this._lastHeld = held; }
    if (draw >= 0.999 && this._lastDraw < 0.999) this.bump(0.22, -0.08, 1.2, -0.4);
    this._lastDraw = draw;
    // axe: a lurch as the swing starts, a heavy jolt at the bottom of the chop, a settle on the way back
    const at = s.axeT ?? -1;
    if (at >= 0 && this._lastAxeT < 0) this.bump(0.12, 0.1, 0.8, 0.4);
    if (at >= 0.5 && this._lastAxeT < 0.5) this.bump(-0.3, 0.15, -1.8, -0.8);
    if (at >= 0.78 && this._lastAxeT < 0.78) this.bump(0.15, 0, 0.9, 0.3);
    this._lastAxeT = at >= 1 ? -1 : at;
    const { p, v } = this.bounce, k = 190, c = 13, n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
    for (let j = 0; j < n; j++) for (let i = 0; i < 4; i++) { v[i] += (-k * p[i] - c * v[i]) * h; p[i] += v[i] * h; }
  }

  update(dt, camera, s) {
    this.updateBounce(dt, s);
    const B = this.bounce.p;
    this.root.position.copy(camera.position);
    this.root.quaternion.copy(camera.quaternion);
    const a = smooth(s.aimK), sp = smooth(s.sprintK);
    const steady = 1 - 0.75 * a;
    const r = s.reloading ? reloadCurve(s.reloadT) : 0;
    // the stomp lowers whatever you hold; switching weapons lowers one and raises the other
    const stompDown = s.stompT >= 0 ? Math.min(ramp(s.stompT, 0, 0.12), 1 - ramp(s.stompT, 0.6, 1)) * 0.6 : 0;
    const held = s.held || 'rifle', draw = s.drawK ?? 1;
    const holdDown = 1 - smooth(draw);
    const gunHeld = held === 'rifle' || held === 'shotgun';
    const down = gunHeld ? Math.max(stompDown, holdDown) : 1;
    this.rifle.visible = held === 'rifle' && down < 0.98;
    this.shotgun.visible = held === 'shotgun' && down < 0.98;

    const sx = s.swayX * steady, sy = s.swayY * steady;
    const sightY = this.P.sights.lineY;
    // hip pose -> aimed pose: the sights line up on the centre of the screen
    const H = this.P.view.hip;
    const hx = lerp(H.pos[0], 0, a), hy = lerp(H.pos[1], -sightY - 0.001, a), hz = lerp(H.pos[2], this.P.view.aimZ, a);
    // the lever kick: the rifle dips slightly as the lever is thrown
    const lv = leverCurve(s.leverT / 0.5);
    const g = held === 'shotgun' ? this.shotgun : this.rifle;
    g.position.set(
      hx + sx - r * 0.12 + sp * 0.03,
      hy + s.bob + sy + r * 0.05 - s.kick * 0.014 * (1 - a * 0.5) - sp * 0.07 - lv * 0.008 - down * 0.4,
      hz + s.kick * 0.06 + r * 0.08 + sp * 0.04,
    );
    g.position.y += B[0]; g.position.z += B[1];
    // reload: rifle turned so the loading gate on its right side faces up towards the eye
    g.rotation.set(
      lerp(H.rot[0], 0.005, a) + s.kick * 0.1 * (1 - a * 0.4) + r * 0.18 - sp * 0.35 - lv * 0.05 - down * 0.7,
      lerp(H.rot[1], 0, a) + r * 0.3 + sp * 0.6,
      r * 0.95 + sp * 0.25,
    );
    g.rotation.x += B[2]; g.rotation.z += B[3];
    // the shotgun breaks open on its hinge for a reload
    this.barrels.rotation.x = held === 'shotgun' && s.reloading ? -0.55 * reloadCurve(s.reloadT) : 0;
    // lever and hammer
    const P = this.P;
    const leverAng = THREE.MathUtils.degToRad(P.lever.openAngle) * Math.max(lv, s.reloading ? leverReload(s.reloadT) : 0);
    this.leverPivot.rotation.x = leverAng;
    this.armRPivot.rotation.x = leverAng * 0.7;
    const cock = s.leverT < 0.5 ? ramp(s.leverT, 0.1, 0.2) * (1 - ramp(s.leverT, 0.45, 0.5)) : 0;
    this.hammerPivot.rotation.x = THREE.MathUtils.degToRad(P.hammer.cockAngle) * (s.leverT < 0.02 ? 0 : 1 - 0.85 * (1 - cock));

    // left hand: on the forend, or feeding rounds into the loading gate during a reload
    this.updateLoading(s);

    // axe: held at rest, or mid-swing; lowered by the stomp and the weapon switch
    this.axe.visible = held === 'axe' && holdDown < 0.98;
    if (this.axe.visible) {
      this.poseAxe(s.axeT >= 0 && s.axeT < 1 ? s.axeT : 0);
      const ad = Math.max(holdDown, stompDown);
      this.axe.position.x += sx * 0.6 + ad * 0.08;
      this.axe.position.y += s.bob + sy * 0.6 - ad * 0.55 - sp * 0.06;
      if (ad > 0) this.axe.rotateX(-ad * 0.6);
      this.axe.position.y += B[0]; this.axe.position.z += B[1];
      this.axe.rotateX(B[2]); this.axe.rotateZ(B[3]);
    }

    // fists: a guard, and punches left and right in turn
    const fists = held === 'fists' && holdDown < 0.98;
    this.fistR.visible = this.fistMirror.visible = fists;
    if (fists) {
      const pt = s.punchT >= 0 && s.punchT < 1 ? s.punchT : 0;
      const ad = Math.max(holdDown, stompDown);
      for (const [grp, side] of [[this.fistR, 1], [this.fistL, 0]]) {
        // the hand not punching pulls back a little (guard)
        const mine = s.punchSide === side ? pt : 0, other = s.punchSide === side ? 0 : pt;
        this.poseFist(grp, mine);
        grp.position.z += Math.sin(Math.PI * Math.min(1, other * 1.4)) * 0.05;
        grp.position.x += sx * 0.5 + ad * 0.06;
        grp.position.y += s.bob + sy * 0.5 - ad * 0.5 - sp * 0.08 + B[0];
        grp.position.z += B[1];
        grp.rotateX(B[2] * 0.6);
      }
    }
    // the flare: held at rest, thrown overhand; a fresh one comes up after the throw (none left: the hand stays down)
    const fl = held === 'flare' && holdDown < 0.98;
    this.flare.visible = fl;
    if (fl) {
      const tt = s.throwT >= 0 && s.throwT < 1 ? s.throwT : 0;
      poseKeys(this.flare, THROW_KEYS, tt);
      this.armToShoulder(this.flare, this.flareArm);
      const empty = (s.flares ?? 1) <= 0 && tt === 0;
      this.flareStick.visible = !empty && !(tt > FLARE_RELEASE && tt < 0.9);
      const ad = Math.max(holdDown, stompDown, empty ? 0.6 : 0);
      this.flare.position.y += s.bob + sy * 0.5 - ad * 0.5 - sp * 0.06 + B[0];
      this.flare.position.x += sx * 0.5; this.flare.position.z += B[1];
      this.flare.rotateX(B[2] - ad * 0.4);
    }

    // spent cases
    for (const c of this.cases) {
      if (c.t > 0.7) { c.obj.visible = false; continue; }
      c.t += dt;
      c.v.y -= 9.8 * dt;
      c.obj.position.addScaledVector(c.v, dt);
      c.obj.rotation.x += c.spin.x * dt; c.obj.rotation.y += c.spin.y * dt; c.obj.rotation.z += c.spin.z * dt;
    }
  }

  updateLoading(s) {
    const show = s.reloading && (s.held || 'rifle') === 'rifle' && s.reloadT > 0.08 && s.reloadT < 0.9;
    if (this.armL) this.armL.visible = !show;
    if (!this.armLoad) return;
    this.armLoad.visible = show;
    if (!show) return;
    // each round: rise from the table, push into the gate, drop back down
    const n = Math.max(1, s.rounds || 1);
    const t0 = 0.12, t1 = 0.84;
    const u = Math.min(0.999, Math.max(0, (s.reloadT - t0) / (t1 - t0))) * n;
    const k = u - Math.floor(u);
    const rise = ramp(k, 0, 0.45), push = ramp(k, 0.45, 0.68), drop = ramp(k, 0.75, 1);
    const off = _a.set(0.06, -0.2, 0.12).lerp(_b.set(0.03, 0.006, 0.05), rise).lerp(_c.set(0.008, 0.002, 0.006), push);
    off.y -= drop * 0.2; off.x += drop * 0.04;
    this.armLoad.position.copy(this.gate).add(off);
    // the round points into the gate (forward and slightly inward)
    this.armLoad.rotation.set(0.15, -0.35, 0.2);
    if (this.roundInHand) this.roundInHand.visible = push < 0.98 && drop < 0.01 || k < 0.4;
  }

  /** Turn a gripping arm around its (imaginary) handle so the forearm points back to the shoulder. */
  armToShoulder(grp, arm) {
    if (!arm) return;
    const d = _a.subVectors(this.shoulder, grp.position).applyQuaternion(_qa.copy(grp.quaternion).invert());
    const f = this.axeForearm;
    arm.rotation.set(0, 0, Math.atan2(d.y, d.x) - Math.atan2(f.y, f.x));
  }

  /** A fist at punch time t (0..1): position and palm direction from PUNCH_KEYS, knuckles along shoulder -> fist. */
  poseFist(grp, t) {
    let i = 0;
    while (i < PUNCH_KEYS.length - 2 && t > PUNCH_KEYS[i + 1][0]) i++;
    const A = PUNCH_KEYS[i], B = PUNCH_KEYS[i + 1];
    const k = smooth((t - A[0]) / (B[0] - A[0]));
    grp.position.lerpVectors(_a.fromArray(A[1]), _b.fromArray(B[1]), k);
    const palm = _e.fromArray(A[2]).lerp(_d.fromArray(B[2]), k);
    toolQ(_d.subVectors(grp.position, this.fistShoulder), palm, grp.quaternion);
  }

  poseAxe(t) {
    let i = 0;
    while (i < AXE_KEYS.length - 2 && t > AXE_KEYS[i + 1][0]) i++;
    const A = AXE_KEYS[i], B = AXE_KEYS[i + 1];
    const k = smooth((t - A[0]) / (B[0] - A[0]));
    this.axe.position.lerpVectors(_a.fromArray(A[1]), _b.fromArray(B[1]), k);
    toolQ(_d.fromArray(A[2]), _e.fromArray(A[3]), _qa);
    toolQ(_d.fromArray(B[2]), _e.fromArray(B[3]), _qb);
    this.axe.quaternion.slerpQuaternions(_qa, _qb, k);
    // turn the arm around the handle (the grip stays closed on it) so the forearm points back to the shoulder
    if (this.armAxe) {
      const d = _a.subVectors(this.shoulder, this.axe.position).applyQuaternion(_qa.copy(this.axe.quaternion).invert());
      const f = this.axeForearm;
      this.armAxe.rotation.set(0, 0, Math.atan2(d.y, d.x) - Math.atan2(f.y, f.x));
    }
  }

  /** Throw a spent case out of the ejection port (camera space). */
  ejectCase() {
    if (!this.cases.length) return;
    const c = this.cases[this.caseIdx++ % this.cases.length];
    this.rifle.updateMatrix();
    c.obj.position.copy(this.eject).applyMatrix4(this.rifle.matrix);
    c.v.set(0.5 + Math.random() * 0.4, 1.3 + Math.random() * 0.4, 0.15 + Math.random() * 0.2);
    c.spin.set(15 + Math.random() * 10, Math.random() * 8, 20 + Math.random() * 10);
    c.obj.rotation.set(0, Math.random() * 6, 0);
    c.t = 0;
    c.obj.visible = true;
  }
}

/** Pose a group from keyframes like AXE_KEYS at t (0..1). */
function poseKeys(grp, keys, t) {
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
  const A = keys[i], B = keys[i + 1];
  const k = smooth((t - A[0]) / (B[0] - A[0]));
  grp.position.lerpVectors(_a.fromArray(A[1]), _b.fromArray(B[1]), k);
  toolQ(_d.fromArray(A[2]), _e.fromArray(A[3]), _qa);
  toolQ(_d.fromArray(B[2]), _e.fromArray(B[3]), _qb);
  grp.quaternion.slerpQuaternions(_qa, _qb, k);
}

// 0..1 lever opening over one cycle (x = fraction of the 0.5 s cycle since the shot)
function leverCurve(x) {
  if (!(x >= 0) || x >= 1) return 0;
  return ramp(x, 0.16, 0.44) * (1 - ramp(x, 0.52, 0.8));
}
// one lever cycle at the very end of a reload (chambers a round)
function leverReload(t) { return ramp(t, 0.88, 0.93) * (1 - ramp(t, 0.95, 0.99)); }
function reloadCurve(t) {
  if (t < 0.1) return smooth(t / 0.1);
  if (t > 0.9) return smooth(1 - (t - 0.9) / 0.1);
  return 1;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3();
const _m = new THREE.Matrix4(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
