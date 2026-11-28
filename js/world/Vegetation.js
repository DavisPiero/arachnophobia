// Trees and plants over the whole crater (visual pass).
// Conifers come from blender/generators/trees.py (assets/models/trees.glb + the foliage atlas); until that loads, or
// if it never does, the old code-made trees stand in (Forest.js hands them over as fallbacks).
// Level of detail: every ~0.3 s the trees are sorted by distance from the camera into three sets: near (full model),
// middle (fewer, bigger foliage cards) and far (two crossed cards with the tree rendered on them). Grass and ferns
// are kept only around the camera and shrink away at the edge of their radius, so a phone draws a few hundred and
// ultra thousands. Everything stays an InstancedMesh: a few dozen draw calls whatever the level.
//
//   buildVegetation({ quality, env, terrain, obstacles, fallback, avoid }) ->
//     { group, update(dt, time, camera), applyQuality(q), useModels(models, cards), uniforms }
import * as THREE from 'three';
import { CABIN, CRATER, PLACES, LANDMARKS, smooth } from './Layout.js';
import { groundHeight, creekCenter, slopeAt, pathDistance } from './Terrain.js';
import { tex } from './TexLoader.js';
import { SKY_UNIFORMS } from './Sky.js';

// four shapes of each species (overhaul: plain, leaning, one-sided, broken top); indices: pine 0-3, spruce 4-7, fir 8-11
export const SPECIES = ['pine', 'spruce', 'fir'].flatMap((sp) => [0, 1, 2, 3].map((i) => `${sp}_${i}`));
const PINE = 0, SPRUCE = 4, FIR = 8;
const FOLIAGE_U = { uTime: { value: 0 }, uWind: { value: 1 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(0, 0, 0) },
  uPush: { value: new THREE.Vector4(1e5, 1e5, 1e5, 1e5) } };   // where you are (xy) and where you were a moment ago (zw)

// ------------------------------------------------------------------ shader patch: wind, fade-out, light through leaves
// push: { r, amt, tree } bends the plant away from you as you walk through it (overhaul). Two points push: where you
// are and where you were a moment ago, so a branch you pass swings back gently instead of snapping.
function foliage(mat, { wind = 0.0003, fade = null, translucent = 0, cards = 0, push = null } = {}) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, FOLIAGE_U);
    if (fade) sh.uniforms.uFade = fade;
    sh.vertexShader = `uniform float uTime;\nuniform float uWind;\nuniform vec4 uPush;\n${fade ? 'uniform vec2 uFade;\n' : ''}${cards ? 'attribute float aCell;\n' : ''}` + sh.vertexShader
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        ${cards ? `#ifdef USE_MAP
          vMapUv.x = (vMapUv.x + aCell) / ${cards.toFixed(1)};
        #endif` : ''}`)
      .replace('#include <project_vertex>', /* glsl */`
        vec4 mvPosition = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
          vec3 org = instanceMatrix[3].xyz;
        #else
          vec3 org = vec3(0.0);
        #endif
        ${fade ? `{
          float dc = distance((modelMatrix * vec4(org, 1.0)).xyz, cameraPosition);
          float k = 1.0 - smoothstep(uFade.x, uFade.y, dc);
          mvPosition.xyz = org + (mvPosition.xyz - org) * k;
        }` : ''}
        vec4 wp = modelMatrix * mvPosition;
        float hgt = max(mvPosition.y - org.y, 0.0);
        float ph = dot(wp.xz, vec2(0.05, 0.035)) + dot(org.xz, vec2(0.7, 0.3));
        float gust = 0.6 + 0.4 * sin(uTime * 0.23 + wp.x * 0.02);
        float sway = (sin(uTime * 0.9 + ph) * 0.7 + sin(uTime * 2.1 + ph * 1.9) * 0.3) * gust * uWind * ${wind.toFixed(5)} * hgt * hgt;
        mvPosition.x += sway;
        mvPosition.z += sway * 0.45;
        ${push ? `{
          vec2 dA = wp.xz - uPush.xy, dB = wp.xz - uPush.zw;
          float lA = length(dA), lB = length(dB);
          float kA = 1.0 - smoothstep(${(push.r * 0.2).toFixed(2)}, ${push.r.toFixed(2)}, lA);
          float kB = (1.0 - smoothstep(${(push.r * 0.2).toFixed(2)}, ${push.r.toFixed(2)}, lB)) * 0.6;
          float k = max(kA, kB);
          if (k > 0.0) {
            vec2 dir = normalize(dA / max(lA, 1e-3) * kA + dB / max(lB, 1e-3) * kB + vec2(1e-5));
            float lever = ${push.tree
              ? 'smoothstep(0.2, 1.3, length(wp.xz - org.xz)) * (1.0 - smoothstep(1.9, 2.9, wp.y - org.y))'
              : 'smoothstep(0.02, 0.45, hgt)'};
            float b = k * lever * ${push.amt.toFixed(2)};
            mvPosition.xz += dir * b;
            mvPosition.y -= b * 0.3;
          }
        }` : ''}
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`);
    sh.fragmentShader = (translucent ? 'uniform vec3 uSunDir;\nuniform vec3 uSunCol;\n' : '') + sh.fragmentShader
      // right against your face foliage dissolves (a dither) instead of filling the screen with flat dark cards
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        {
          float dEye = length(vViewPosition);
          if (dEye < 0.9 && fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453) > smoothstep(0.25, 0.9, dEye)) discard;
        }`)
      .replace('#include <normal_fragment_begin>',
        THREE.ShaderChunk.normal_fragment_begin.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;'));
    if (translucent) {
      // light coming through the needles when you look toward the sun or moon
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          vec3 vSun = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
          float back = pow(max(dot(normalize(vViewPosition), vSun), 0.0), 4.0);
          totalEmissiveRadiance += diffuseColor.rgb * uSunCol * back * ${translucent.toFixed(2)};
        }`);
    }
  };
  mat.customProgramCacheKey = () => `foliage${wind}${fade ? 'f' : ''}${translucent}${cards}`;
  return mat;
}

function depthMat(map, cards = 0) {
  const m = new THREE.MeshDepthMaterial({ map, alphaTest: 0.45, depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  return foliage(m, { cards });
}

// ------------------------------------------------------------------ placement
const rng = (seed) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
function hash2(i, j) { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, z) {
  const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash2(i, j), b = hash2(i + 1, j), c = hash2(i, j + 1), d = hash2(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

// Open ground around each place, so it can be seen and walked into.
const CLEAR = [
  ...PLACES.sheds.map((s) => [s.x, s.z, 8]), [PLACES.tower.x, PLACES.tower.z, 10], [PLACES.truck.x, PLACES.truck.z, 9],
  ...PLACES.dens.map((d) => [d.x, d.z, 7]), [PLACES.camp.x, PLACES.camp.z, 8], [PLACES.breach.x, PLACES.breach.z, 14],
  [LANDMARKS.shed.position.x, LANDMARKS.shed.position.z, 4.2],
];
function nearPlace(x, z, pad = 0) {
  for (const [px, pz, r] of CLEAR) if (Math.hypot(x - px, z - pz) < r + pad) return true;
  const L = PLACES.lab;
  if (Math.abs(x - L.x) < L.w / 2 + 9 + pad && Math.abs(z - L.z) < L.d / 2 + 9 + pad) return true;
  return Math.hypot(x - PLACES.pond.x, z - PLACES.pond.z) < PLACES.pond.r + 3 + pad;
}

export function buildVegetation({ quality, env, terrain, obstacles, fallback, avoid }) {
  const group = new THREE.Group();
  group.name = 'vegetation';
  const R = rng(9137);

  // ---- where trees grow
  const inClearing = (x, z) => x > 4.5 && x < 30.5 && Math.abs(z) < 19 + 4 * Math.sin(x * 0.21 + 1);
  const density = (x, z) => {
    const r = Math.hypot(x, z);
    if (Math.abs(x) < 6.5 && z > -8.6 && z < 9.5) return 0;                // the yard
    if (Math.abs(x - creekCenter(z)) < 2.6) return 0;
    if (nearPlace(x, z)) return 0;
    if (avoid(x, z)) return 0;                                              // spider routes, fallen logs
    { const p = pathDistance(x, z); if (p.d * p.w < (p.w > 3 ? 4.5 : 2.8)) return 0; }   // paths and the road stay open
    if (r < 45) {
      if (inClearing(x, z)) return 0;
      if (x > 29 && x < 35.5 && Math.abs(z) < 30) return 0;                 // the dead tree line itself
      if (z < -8.6 && x > -25 && x < 25) return 1.0;                        // north: dense
      if (x < -6.5) return 0.42;                                            // west slope: thinner
      return 0.8;
    }
    const dc = Math.hypot(x - CRATER.x, z - CRATER.z);
    if (dc > CRATER.radius - 12) return 0;                                  // the scree and the cliffs
    if (slopeAt(x, z) > 0.3) return 0;
    const s = terrain.splatAt(x, z);
    if (s.A[1] > 0.5) return 0.04;                                          // glades and meadows
    const patch = vnoise(x * 0.025 + 3, z * 0.025 - 1);
    return (0.35 + 0.65 * smooth(0.25, 0.6, patch)) * (s.A[2] > 0.4 ? 0.4 : 1);
  };
  const pick = (x, z) => {
    // pines in the warm south and west, spruce and fir in the damp north and up high
    const north = smooth(-5, -60, z), k = vnoise(x * 0.04, z * 0.04) + north * 0.5 - (x < -10 ? 0.15 : 0);
    const v = Math.min(3, Math.floor(hash2(Math.floor(x * 3), Math.floor(z * 3)) * 4));
    return (k < 0.38 ? PINE : k < 0.75 ? SPRUCE : FIR) + v;
  };

  // all trees: { x, y, z, s, ry, v } ; v = species index
  const trees = [];
  const grid = new Map(), cell = 3;
  const tooClose = (x, z, r) => {
    const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const l = grid.get((cx + i) * 10007 + cz + j);
      if (l) for (const q of l) if ((q[0] - x) ** 2 + (q[1] - z) ** 2 < Math.max(r, q[2]) ** 2) return true;
    }
    return false;
  };
  const occupy = (x, z, r) => { const k = Math.floor(x / cell) * 10007 + Math.floor(z / cell); if (!grid.has(k)) grid.set(k, []); grid.get(k).push([x, z, r]); };
  const add = (x, z, s, v, solid = true) => {
    // each tree its own lean and shade of green (overhaul: they all looked the same)
    trees.push({ x, y: groundHeight(x, z) - 0.15 * s, z, s, ry: R() * Math.PI * 2, v, k: R(),
      lx: (R() - 0.5) * 0.07, lz: (R() - 0.5) * 0.07, sy: 0.9 + R() * 0.2, tint: R() });
    if (solid) obstacles.circle(x, z, 0.36 * s);
  };

  // young firs close in the north (eye-level foliage from the north window)
  for (let k = 0, t = 0; k < 70 && t < 20000; t++) {
    const x = (R() - 0.5) * 40, z = -7.5 - R() * 20;
    if (z > -8.2 || density(x, z) === 0 || tooClose(x, z, 1.4)) continue;
    add(x, z, 0.17 + R() * 0.2, FIR + (k & 3), false); occupy(x, z, 0.8); k++;
  }
  // the crater: rejection sampling over a disc around the crater centre, closer spacing near the cabin
  // the same trees on every level (what you can bump into must not change); the level only thins the far cards
  const target = 4600;
  for (let placed = 0, tries = 0; placed < target && tries < target * 40; tries++) {
    const a = R() * Math.PI * 2, rr = Math.sqrt(R()) * (CRATER.radius - 10);
    const x = CRATER.x + Math.cos(a) * rr, z = CRATER.z + Math.sin(a) * rr;
    if (Math.hypot(x, z) < 7) continue;
    const d = density(x, z);
    if (d === 0 || R() > d) continue;
    const minD = Math.hypot(x, z) < 20 ? 2.0 : 2.7;
    if (tooClose(x, z, minD)) continue;
    occupy(x, z, minD);
    add(x, z, 0.72 + R() * 0.5, pick(x, z));
    placed++;
  }
  // saplings: young spruce and fir under the big trees (you brush through them)
  for (let k = 0, t = 0, n = Math.round(target * 0.12); k < n && t < n * 30; t++) {
    const a = R() * Math.PI * 2, rr = Math.sqrt(R()) * (CRATER.radius - 12);
    const x = CRATER.x + Math.cos(a) * rr, z = CRATER.z + Math.sin(a) * rr;
    if (Math.hypot(x, z) < 9 || density(x, z) === 0 || tooClose(x, z, 1.2)) continue;
    add(x, z, 0.14 + R() * 0.22, SPRUCE + Math.floor(R() * 8), false); occupy(x, z, 0.7); k++;
  }
  // on the cliff tops: a dark ragged skyline (always far, so always cards)
  const rim = [];
  for (let k = 0, n = 1200; k < n; k++) {
    const a = R() * Math.PI * 2, rr = CRATER.radius + 12 + R() * 40;
    const x = CRATER.x + Math.cos(a) * rr, z = CRATER.z + Math.sin(a) * rr;
    rim.push({ x, y: groundHeight(x, z) - 0.3, z, s: 0.8 + R() * 0.6, ry: R() * 6, v: SPRUCE + Math.floor(R() * 8), k: R() * 0.6, lx: 0, lz: 0, sy: 1, tint: R() });
  }

  // ---- materials
  const barkMat = new THREE.MeshStandardMaterial({ map: tex('bark', 'c', { repeat: [1, 1] }), normalMap: tex('bark', 'n'), roughness: 0.92, envMap: env, envMapIntensity: 0.3 });
  barkMat.normalScale.set(1.4, 1.4);
  const fol = tex('foliage', 'c'); fol.wrapS = fol.wrapT = THREE.ClampToEdgeWrapping;
  const leafMat = foliage(new THREE.MeshStandardMaterial({ map: fol, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75, vertexColors: true,
    color: new THREE.Color(1.15, 1.25, 1.15), envMap: env, envMapIntensity: 0.35 }), { translucent: 0.7, push: { r: 1.4, amt: 0.5, tree: true } });
  const leafDepth = depthMat(fol);
  const trunkWind = foliage(barkMat.clone(), { wind: 0.0003 });
  const cardTex = tex('treecards', 'c'); cardTex.wrapS = cardTex.wrapT = THREE.ClampToEdgeWrapping;
  let cardCells = SPECIES.length;
  const cardMat = foliage(new THREE.MeshStandardMaterial({ map: cardTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1, color: 0x8e968e }), { wind: 0.00015, cards: cardCells, translucent: 0.3 });

  // ---- meshes per species and level
  const levels = { near: [], mid: [] };
  const cap = new Array(SPECIES.length).fill(0);
  for (const t of trees) cap[t.v]++;
  const mk = (geo, mat, n, name, depth) => {
    const im = new THREE.InstancedMesh(geo, mat, Math.max(1, n));
    im.count = 0; im.name = name; im.frustumCulled = false;
    im.castShadow = true; im.receiveShadow = true;
    if (depth) im.customDepthMaterial = depth;
    // the cabin's point lights never render the forest into their shadow maps
    im.onBeforeShadow = function (r, o, c, sc) { if (sc.isPerspectiveCamera) { this.userData.c = this.count; this.count = 0; } };
    im.onAfterShadow = function (r, o, c, sc) { if (sc.isPerspectiveCamera) this.count = this.userData.c; };
    group.add(im);
    return im;
  };
  const tinted = (im) => { im.setColorAt(0, new THREE.Color(1, 1, 1)); return im; };
  SPECIES.forEach((name, i) => {
    const fb = fallback.conifer[name.split('_')[0]];
    levels.near.push({ trunk: mk(fb.trunk, trunkWind, cap[i], name + '-trunk', null), leaves: tinted(mk(fb.foliage, fallback.needleMat, cap[i], name + '-leaves', fallback.needleDepth)) });
    levels.mid.push({ trunk: mk(fb.trunk, trunkWind, cap[i], name + '-trunk1', null), leaves: tinted(mk(fb.foliage, fallback.needleMat, cap[i], name + '-leaves1', fallback.needleDepth)) });
  });
  // far cards: two crossed quads per tree, which cell of the card texture in an instance attribute
  let cardH = 22, cardW = 22 * 256 / 1024;
  const cardGeo = () => {
    const parts = [0, Math.PI / 2].map((a) => new THREE.PlaneGeometry(cardW, cardH).translate(0, cardH / 2 - 0.2, 0).rotateY(a));
    const g = new THREE.BufferGeometry();
    const pos = [], nor = [], uv = [], idx = [];
    parts.forEach((p, k) => {
      const o = pos.length / 3;
      for (let i = 0; i < p.attributes.position.count; i++) {
        const x = p.attributes.position.getX(i), y = p.attributes.position.getY(i), z = p.attributes.position.getZ(i);
        pos.push(x, y, z);
        const n = new THREE.Vector3(x * 0.25, 0.6 + 0.4 * y / cardH, z * 0.25).normalize(); nor.push(n.x, n.y, n.z);
        uv.push(p.attributes.uv.getX(i), p.attributes.uv.getY(i));
      }
      for (let i = 0; i < p.index.count; i++) idx.push(p.index.array[i] + o);
    });
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  };
  const allFar = trees.length + rim.length;
  const cardCell = new THREE.InstancedBufferAttribute(new Float32Array(allFar), 1);
  let cards = tinted(mk(cardGeo(), cardMat, allFar, 'tree-cards', null));
  cards.castShadow = false;
  cards.geometry.setAttribute('aCell', cardCell);
  let usingModels = false;

  // ---- dead trees, stumps, fallen logs (static)
  const deadList = [], snagList = [], stumpList = [];
  for (let z = -30; z <= 30; z += 2.4 + R() * 2.2) {                         // the east dead tree line
    const x = LANDMARKS.deadTreeLineX + (R() - 0.5) * 3.5;
    if (avoid(x, z, 0.4)) continue;
    (R() < 0.3 ? snagList : deadList).push([x, z, 0.8 + R() * 0.5]);
  }
  for (const [x, z] of [[14, -14], [21, 11], [9, 15], [-10, -4.5], [-23, 8], [-8, 13], [26, -19]]) {
    if (!avoid(x, z)) (R() < 0.5 ? snagList : deadList).push([x, z, 0.7 + R() * 0.4]);
  }
  for (const d of PLACES.dens) for (let k = 0; k < 9; k++) {                 // a dead ring around each den
    const a = R() * 6.28, rr = 8 + R() * 12, x = d.x + Math.cos(a) * rr, z = d.z + Math.sin(a) * rr;
    (R() < 0.5 ? snagList : deadList).push([x, z, 0.7 + R() * 0.5]);
  }
  for (let k = 0, t = 0; k < 170 && t < 4000; t++) {   // stumps and strays
    const a = R() * 6.28, rr = Math.sqrt(R()) * (CRATER.radius - 14), x = CRATER.x + Math.cos(a) * rr, z = CRATER.z + Math.sin(a) * rr;
    if (density(x, z) === 0 || Math.hypot(x, z) < 9) continue;
    (R() < 0.75 ? stumpList : R() < 0.5 ? deadList : snagList).push([x, z, 0.7 + R() * 0.6]); k++;
  }
  const deadMatLocal = new THREE.MeshStandardMaterial({ map: tex('deadbark', 'c'), normalMap: tex('deadbark', 'n'), roughness: 0.95, color: 0xb8b0a8, envMap: env, envMapIntensity: 0.3 });
  const staticMesh = (geo, list, name, k) => {
    const im = new THREE.InstancedMesh(geo, deadMatLocal, Math.max(1, list.length));
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    list.forEach(([x, z, s], i) => {
      e.set((R() - 0.5) * 0.12, R() * 6.28, (R() - 0.5) * 0.12);
      m.compose(new THREE.Vector3(x, groundHeight(x, z) - 0.1 * s, z), q.setFromEuler(e), new THREE.Vector3(s, s, s));
      im.setMatrixAt(i, m);
      obstacles.circle(x, z, k * s);
    });
    im.count = list.length; im.castShadow = im.receiveShadow = true; im.name = name;
    im.onBeforeShadow = levels.near[0].trunk.onBeforeShadow; im.onAfterShadow = levels.near[0].trunk.onAfterShadow;
    group.add(im);
    return im;
  };
  const statics = {
    dead: staticMesh(fallback.dead, deadList, 'dead', 0.3),
    snag: staticMesh(fallback.snag, snagList, 'snag', 0.3),
    stump: staticMesh(fallback.stump, stumpList, 'stumps', 0.45),
  };

  // ---- grass and ferns around the camera
  const ground = { grass: [], ferns: [], bushes: [] };
  {
    const n = 90000;
    for (let k = 0; k < n; k++) {
      const a = R() * 6.28, rr = Math.sqrt(R()) * (CRATER.radius - 8);
      const x = CRATER.x + Math.cos(a) * rr, z = CRATER.z + Math.sin(a) * rr;
      if (Math.abs(x) < CABIN.halfX + 0.4 && Math.abs(z) < CABIN.halfZ + 0.4) continue;
      if (Math.abs(x - creekCenter(z)) < 1.6 || nearPlace(x, z, -3)) continue;
      const s = terrain.splatAt(x, z);
      if (s.A[3] > 0.5 || s.B[0] > 0.3) continue;                             // not on paths and gravel
      const meadow = s.A[1], forest = 1 - meadow;
      const y = groundHeight(x, z) - 0.04;
      if (R() < meadow * 0.95 + 0.05 + (inClearing(x, z) ? 0.6 : 0)) ground.grass.push([x, y, z, (0.7 + R() * 0.6) * (meadow > 0.4 || inClearing(x, z) ? 1.2 : 0.65), R() * 6.28]);
      else if (R() < forest * 0.35 + s.A[0] * 0.3) ground.ferns.push([x, y, z, 0.6 + R() * 0.8, R() * 6.28]);
      else if (R() < forest * 0.06) ground.bushes.push([x, y + 0.02, z, 0.7 + R() * 0.6, R() * 6.28, Math.floor(R() * 3)]);
    }
  }
  // grass: real blades (overhaul; the old crossed cards read as dark stiff tufts). A clump of thin tapered blades,
  // each bent outward in three rows, darker at the root (vertex colour) so a meadow has depth; no texture.
  const grassGeo = (() => {
    const pos = [], nor = [], col = [], uv = [], idx = [];
    const r = rng(311);
    const blades = quality.level >= 2 ? 14 : 9;
    for (let b = 0; b < blades; b++) {
      const a = r() * Math.PI * 2, off = Math.sqrt(r()) * 0.16, h = 0.35 + r() * 0.45, w = 0.022 + r() * 0.018;
      const bend = 0.08 + r() * 0.25, ox = Math.cos(a) * off, oz = Math.sin(a) * off;
      const dx = Math.cos(a), dz = Math.sin(a), sx = -dz, sz = dx;          // leans out along (dx, dz); flat across (sx, sz)
      const o = pos.length / 3, rows = 3;
      for (let i = 0; i <= rows; i++) {
        const t = i / rows, y = h * t, out = bend * t * t, ww = w * (1 - t * 0.92);
        for (const sg of [-1, 1]) {
          pos.push(ox + dx * out + sx * ww * sg, y, oz + dz * out + sz * ww * sg);
          const n = new THREE.Vector3(dx * 0.4, 1, dz * 0.4).normalize(); nor.push(n.x, n.y, n.z);
          const c = 0.35 + 0.65 * t; col.push(c, c, c);
          uv.push(0.5, t);
        }
      }
      for (let i = 0; i < rows; i++) { const q = o + i * 2; idx.push(q, q + 1, q + 3, q, q + 3, q + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    return g;
  })();
  const fernGeo = (() => {
    const pos = [], nor = [], uv = [], idx = [];
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2 + k * 0.3, len = 0.75 + (k % 3) * 0.15, o = pos.length / 3;
      for (let i = 0; i <= 3; i++) for (const w of [-0.18, 0.18]) {
        const u = i / 3, x = u * len, y = 0.38 * Math.sin(u * 2.2) * len - u * u * 0.28;
        const px = Math.cos(a) * x - Math.sin(a) * w, pz = Math.sin(a) * x + Math.cos(a) * w;
        pos.push(px, y, pz); const nn = new THREE.Vector3(px * 0.3, 1, pz * 0.3).normalize(); nor.push(nn.x, nn.y, nn.z);
        uv.push(0.5 * (0.02 + 0.96 * u), 0.5 * (0.5 + (w > 0 ? 0.48 : -0.48)) - 0.0);
      }
      for (let i = 0; i < 3; i++) { const b = o + i * 2; idx.push(b, b + 1, b + 3, b, b + 3, b + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    return g;
  })();
  const grassFade = { value: new THREE.Vector2(20, 28) }, fernFade = { value: new THREE.Vector2(25, 34) };
  const grassMat = foliage(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8, vertexColors: true, color: new THREE.Color(0.32, 0.4, 0.17), envMap: env, envMapIntensity: 0.1 }), { wind: 0.09, fade: grassFade, translucent: 0.5, push: { r: 0.75, amt: 0.35 } });
  const fernMat = foliage(new THREE.MeshStandardMaterial({ map: fol, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.6, color: new THREE.Color(0.9, 0.95, 0.85), envMap: env, envMapIntensity: 0.15 }), { wind: 0.08, fade: fernFade, translucent: 0.5, push: { r: 0.95, amt: 0.4 } });
  const grassIM = new THREE.InstancedMesh(grassGeo, grassMat, 1), fernIM = new THREE.InstancedMesh(fernGeo, fernMat, 1);
  for (const im of [grassIM, fernIM]) { im.frustumCulled = false; im.receiveShadow = true; group.add(im); }
  grassIM.name = 'grass'; fernIM.name = 'ferns';
  // juniper bushes (from trees.glb; nothing until it loads)
  const bushFade = { value: new THREE.Vector2(30, 40) };
  const bushMat = foliage(new THREE.MeshStandardMaterial({ map: fol, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75, vertexColors: true,
    color: new THREE.Color(1.5, 1.65, 1.4), envMap: env, envMapIntensity: 0.4 }), { wind: 0.02, fade: bushFade, translucent: 0.6, push: { r: 1.3, amt: 0.35 } });
  const stemMat = foliage(new THREE.MeshStandardMaterial({ map: tex('bark', 'c'), roughness: 0.95, color: 0x8a7a6a }), { wind: 0.02, fade: bushFade });
  const bushIM = [0, 1, 2].map((v) => {
    const pair = [new THREE.InstancedMesh(new THREE.BufferGeometry(), bushMat, 1), new THREE.InstancedMesh(new THREE.BufferGeometry(), stemMat, 1)];
    for (const im of pair) { im.frustumCulled = false; im.receiveShadow = true; im.count = 0; im.name = `bush-${v}`; group.add(im); }
    pair[0].castShadow = quality.level >= 2;
    return pair;
  });
  let bushCap = 0, bushReady = false;
  let grassCap = 0, fernCap = 0;
  function sizeGround(q) {
    grassCap = q.grassCount; fernCap = Math.round(q.grassCount * 0.35 * q.fernDensity);
    bushCap = Math.round(60 + q.grassCount * 0.02);
    for (const pair of bushIM) for (const im of pair) {
      im.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(bushCap * 16), 16);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.count = 0;
    }
    for (const [im, n] of [[grassIM, grassCap], [fernIM, fernCap]]) {
      im.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(n * 16), 16);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.count = 0;
    }
  }
  sizeGround(quality);

  // ---- level of detail
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
  let near2 = quality.lodNear ** 2, mid2 = quality.lodMid ** 2, cardKeep = Math.min(1, quality.treeDensity + 0.25), card2 = quality.cardRange ** 2;
  const last = new THREE.Vector3(1e9, 0, 0);
  let timer = 0;
  const _e = new THREE.Euler(), _c = new THREE.Color();
  function setInst(im, i, t) {
    _p.set(t.x, t.y, t.z); _e.set(t.lx || 0, t.ry, t.lz || 0); _q.setFromEuler(_e); _s.set(t.s, t.s * (t.sy || 1), t.s);
    _m.compose(_p, _q, _s); im.setMatrixAt(i, _m);
    if (im.instanceColor) {
      // a little lighter or darker, a little yellower or bluer
      const k = t.tint ?? 0.5, j = ((k * 7.31) % 1) - 0.5;
      _c.setRGB(0.86 + 0.26 * k + 0.06 * j, 0.9 + 0.2 * k, 0.86 + 0.2 * k - 0.1 * j);
      im.setColorAt(i, _c);
    }
  }
  function relod(cam) {
    const cx = cam.x, cz = cam.z;
    const nCount = new Array(SPECIES.length).fill(0), mCount = new Array(SPECIES.length).fill(0);
    let fc = 0;
    for (const t of trees) {
      const d2 = (t.x - cx) ** 2 + (t.z - cz) ** 2;
      if (d2 < near2) { const L = levels.near[t.v]; setInst(L.trunk, nCount[t.v], t); setInst(L.leaves, nCount[t.v], t); nCount[t.v]++; }
      else if (d2 < mid2) { const L = levels.mid[t.v]; setInst(L.trunk, mCount[t.v], t); setInst(L.leaves, mCount[t.v], t); mCount[t.v]++; }
      else if (t.k < cardKeep && d2 < card2) { setInst(cards, fc, t); cardCell.array[fc] = usingModels ? t.v : 0; fc++; }
    }
    for (const t of rim) { if (t.k > cardKeep || (t.x - cx) ** 2 + (t.z - cz) ** 2 > card2 * 4) continue; setInst(cards, fc, t); cardCell.array[fc] = usingModels ? t.v : 0; fc++; }
    SPECIES.forEach((_, i) => {
      for (const [L, n] of [[levels.near[i], nCount[i]], [levels.mid[i], mCount[i]]]) {
        L.trunk.count = L.leaves.count = n;
        L.trunk.instanceMatrix.needsUpdate = L.leaves.instanceMatrix.needsUpdate = true;
        if (L.leaves.instanceColor) L.leaves.instanceColor.needsUpdate = true;
      }
    });
    cards.count = fc; cards.instanceMatrix.needsUpdate = true; cardCell.needsUpdate = true;
    if (cards.instanceColor) cards.instanceColor.needsUpdate = true;
    // grass and ferns: the nearest ones, up to the level's count
    for (const [list, im, cap0, fade, base] of [[ground.grass, grassIM, grassCap, grassFade, 26], [ground.ferns, fernIM, fernCap, fernFade, 32]]) {
      const r = base * Math.sqrt(Math.max(0.2, cap0 / 8000)) + 6;
      fade.value.set(r * 0.72, r);
      const r2 = r * r;
      let n = 0;
      for (const g of list) {
        if (n >= cap0) break;
        const d2 = (g[0] - cx) ** 2 + (g[2] - cz) ** 2;
        if (d2 > r2) continue;
        _p.set(g[0], g[1], g[2]); _q.setFromAxisAngle(_up, g[4]); _s.set(g[3], g[3], g[3]);
        _m.compose(_p, _q, _s); im.setMatrixAt(n++, _m);
      }
      im.count = n; im.instanceMatrix.needsUpdate = true;
    }
    if (bushReady) {
      const r = 34 + Math.min(10, bushCap / 40), r2 = r * r, n = [0, 0, 0];
      bushFade.value.set(r * 0.75, r);
      for (const b of ground.bushes) {
        if ((b[0] - cx) ** 2 + (b[2] - cz) ** 2 > r2 || n[b[5]] >= bushCap) continue;
        _p.set(b[0], b[1], b[2]); _q.setFromAxisAngle(_up, b[4]); _s.set(b[3], b[3] * 0.9, b[3]);
        _m.compose(_p, _q, _s);
        for (const im of bushIM[b[5]]) im.setMatrixAt(n[b[5]], _m);
        n[b[5]]++;
      }
      bushIM.forEach((pair, v) => { for (const im of pair) { im.count = n[v]; im.instanceMatrix.needsUpdate = true; } });
    }
  }

  function update(dt, time, camera) {
    FOLIAGE_U.uTime.value = time;
    FOLIAGE_U.uWind.value = 1 + 0.4 * Math.sin(time * 0.11);
    const day = SKY_UNIFORMS.uDay.value;
    // meadow grass: as dark as it always was at night (the darkness checks are tuned to it), brighter by day
    // by night the blades catch the moon more than the old grass cards did: kept darker so the darkness checks hold
    grassMat.color.setRGB(0.06 + 0.25 * day, 0.075 + 0.285 * day, 0.032 + 0.118 * day);   // blade green (no texture any more)
    FOLIAGE_U.uSunDir.value.copy(day > 0.05 ? SKY_UNIFORMS.uSunDir.value : SKY_UNIFORMS.uMoonDir.value);
    FOLIAGE_U.uSunCol.value.copy(SKY_UNIFORMS.uSunCol.value).multiplyScalar(day * (1 - 0.6 * SKY_UNIFORMS.uCloud.value));
    const p = camera.getWorldPosition(_p.clone());
    // what bends the plants: you now, and you a moment ago (it trails you, so branches swing back slowly)
    const P = FOLIAGE_U.uPush.value;
    if (P.x > 1e4) P.set(p.x, p.z, p.x, p.z);
    const lag = 1 - Math.exp(-dt * 2.2);
    P.set(p.x, p.z, P.z + (p.x - P.z) * lag, P.w + (p.z - P.w) * lag);
    timer -= dt;
    if (timer <= 0 || p.distanceToSquared(last) > 9) {
      timer = 0.35;
      if (p.distanceToSquared(last) > 0.25) { last.copy(p); relod(p); }
    }
  }

  // soft cut-out edges where there is multisampling (medium and up)
  function a2c(q) { for (const m of [leafMat, fernMat, bushMat, cardMat, cards.material]) { const on = (q.msaa || 0) > 0; if (m.alphaToCoverage !== on) { m.alphaToCoverage = on; m.needsUpdate = true; } } }
  a2c(quality);
  function applyQuality(q) {
    a2c(q);
    near2 = q.lodNear ** 2; mid2 = q.lodMid ** 2; cardKeep = Math.min(1, q.treeDensity + 0.25); card2 = q.cardRange ** 2;
    sizeGround(q);
    last.set(1e9, 0, 0);
  }

  /** Swap the code-made stand-ins for the Blender models. models: Map from Assets.loadModel('trees'). */
  function useModels(models, info) {
    if (!models) return false;
    const g = (n) => models.get(n)?.geometry;
    if (!g('pine_0_trunk')) return false;
    SPECIES.forEach((name, i) => {
      const set = (im, geo, mat, depth) => { if (!geo) return; im.geometry = geo; im.material = mat; im.customDepthMaterial = depth || undefined; };
      set(levels.near[i].trunk, g(name + '_trunk'), trunkWind, null);
      set(levels.near[i].leaves, g(name + '_leaves'), leafMat, leafDepth);
      set(levels.mid[i].trunk, g(name + '_trunk_lod1') || g(name + '_trunk'), trunkWind, null);
      set(levels.mid[i].leaves, g(name + '_leaves_lod1') || g(name + '_leaves'), leafMat, leafDepth);
    });
    if (g('bush_0_leaves')) {
      bushIM.forEach((pair, v) => { pair[0].geometry = g(`bush_${v}_leaves`) || g('bush_0_leaves'); pair[1].geometry = g(`bush_${v}_stems`) || g('bush_0_stems'); });
      bushReady = true;
    }
    if (g('dead_0')) statics.dead.geometry = g('dead_0');
    if (g('snag_0')) statics.snag.geometry = g('snag_0');
    if (g('stump_0')) statics.stump.geometry = g('stump_0');
    if (info?.cardHeight) {
      cardH = info.cardHeight; cardW = cardH * (info.cellW || 384) / (info.cellH || 1024); cardCells = info.cells || 6;
      const geo = cardGeo(); geo.setAttribute('aCell', cardCell);
      cards.geometry.dispose(); cards.geometry = geo;
      cards.material = foliage(cardMat.clone(), { wind: 0.00015, cards: cardCells, translucent: 0.3 });
      cards.material.map = cardTex;
    }
    usingModels = true;
    last.set(1e9, 0, 0);
    return true;
  }

  return { group, update, applyQuality, useModels, uniforms: FOLIAGE_U, trees, counts: () => ({ trees: trees.length, rim: rim.length, grass: ground.grass.length, ferns: ground.ferns.length, bushes: ground.bushes.length }) };
}
