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

export const SPECIES = ['pine_0', 'pine_1', 'spruce_0', 'spruce_1', 'fir_0', 'fir_1'];
const FOLIAGE_U = { uTime: { value: 0 }, uWind: { value: 1 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(0, 0, 0) } };

// ------------------------------------------------------------------ shader patch: wind, fade-out, light through leaves
function foliage(mat, { wind = 0.0003, fade = null, translucent = 0, cards = 0 } = {}) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, FOLIAGE_U);
    if (fade) sh.uniforms.uFade = fade;
    sh.vertexShader = `uniform float uTime;\nuniform float uWind;\n${fade ? 'uniform vec2 uFade;\n' : ''}${cards ? 'attribute float aCell;\n' : ''}` + sh.vertexShader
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
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`);
    sh.fragmentShader = (translucent ? 'uniform vec3 uSunDir;\nuniform vec3 uSunCol;\n' : '') + sh.fragmentShader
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
    const v = hash2(Math.floor(x * 3), Math.floor(z * 3)) < 0.5 ? 0 : 1;
    return k < 0.38 ? 0 + v : k < 0.75 ? 2 + v : 4 + v;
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
    trees.push({ x, y: groundHeight(x, z) - 0.15 * s, z, s, ry: R() * Math.PI * 2, v, k: R() });
    if (solid) obstacles.circle(x, z, 0.36 * s);
  };

  // young firs close in the north (eye-level foliage from the north window)
  for (let k = 0, t = 0; k < 70 && t < 20000; t++) {
    const x = (R() - 0.5) * 40, z = -7.5 - R() * 20;
    if (z > -8.2 || density(x, z) === 0 || tooClose(x, z, 1.4)) continue;
    add(x, z, 0.17 + R() * 0.2, 2 + (k & 1), false); occupy(x, z, 0.8); k++;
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
    add(x, z, 0.14 + R() * 0.22, 2 + Math.floor(R() * 4), false); occupy(x, z, 0.7); k++;
  }
  // on the cliff tops: a dark ragged skyline (always far, so always cards)
  const rim = [];
  for (let k = 0, n = 1200; k < n; k++) {
    const a = R() * Math.PI * 2, rr = CRATER.radius + 12 + R() * 40;
    const x = CRATER.x + Math.cos(a) * rr, z = CRATER.z + Math.sin(a) * rr;
    rim.push({ x, y: groundHeight(x, z) - 0.3, z, s: 0.8 + R() * 0.6, ry: R() * 6, v: 2 + Math.floor(R() * 4), k: R() * 0.6 });
  }

  // ---- materials
  const barkMat = new THREE.MeshStandardMaterial({ map: tex('bark', 'c', { repeat: [1, 1] }), normalMap: tex('bark', 'n'), roughness: 0.92, envMap: env, envMapIntensity: 0.3 });
  barkMat.normalScale.set(1.4, 1.4);
  const fol = tex('foliage', 'c'); fol.wrapS = fol.wrapT = THREE.ClampToEdgeWrapping;
  const leafMat = foliage(new THREE.MeshStandardMaterial({ map: fol, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75, vertexColors: true,
    color: new THREE.Color(1.15, 1.25, 1.15), envMap: env, envMapIntensity: 0.35 }), { translucent: 0.7 });
  const leafDepth = depthMat(fol);
  const trunkWind = foliage(barkMat.clone(), { wind: 0.0003 });
  const cardTex = tex('treecards', 'c'); cardTex.wrapS = cardTex.wrapT = THREE.ClampToEdgeWrapping;
  let cardCells = 6;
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
  SPECIES.forEach((name, i) => {
    const fb = fallback.conifer[name.split('_')[0]];
    levels.near.push({ trunk: mk(fb.trunk, trunkWind, cap[i], name + '-trunk', null), leaves: mk(fb.foliage, fallback.needleMat, cap[i], name + '-leaves', fallback.needleDepth) });
    levels.mid.push({ trunk: mk(fb.trunk, trunkWind, cap[i], name + '-trunk1', null), leaves: mk(fb.foliage, fallback.needleMat, cap[i], name + '-leaves1', fallback.needleDepth) });
  });
  // far cards: two crossed quads per tree, which cell of the card texture in an instance attribute
  let cardH = 22, cardW = 22 * 384 / 1024;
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
  let cards = mk(cardGeo(), cardMat, allFar, 'tree-cards', null);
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
  const ground = { grass: [], ferns: [] };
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
    }
  }
  const grassGeo = (() => {
    const parts = [0, 1, 2].map((k) => new THREE.PlaneGeometry(0.9, 0.9).translate(0, 0.43, 0).rotateY(k * Math.PI / 3));
    const g = new THREE.BufferGeometry(); const pos = [], nor = [], uv = [], idx = [];
    parts.forEach((p) => { const o = pos.length / 3; for (let i = 0; i < 4; i++) { const x = p.attributes.position.getX(i), y = p.attributes.position.getY(i), z = p.attributes.position.getZ(i); pos.push(x, y, z); const nn = new THREE.Vector3(x * 0.3, 1, z * 0.3).normalize(); nor.push(nn.x, nn.y, nn.z); uv.push(0.5 + 0.5 * p.attributes.uv.getX(i), 0.5 * p.attributes.uv.getY(i)); } for (let i = 0; i < 6; i++) idx.push(p.index.array[i] + o); });
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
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
  const grassMat = foliage(new THREE.MeshStandardMaterial({ map: fol, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.65, color: new THREE.Color(1.15, 1.15, 0.88), envMap: env, envMapIntensity: 0.15 }), { wind: 0.09, fade: grassFade, translucent: 0.5 });
  const fernMat = foliage(new THREE.MeshStandardMaterial({ map: fol, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.6, color: new THREE.Color(0.9, 0.95, 0.85), envMap: env, envMapIntensity: 0.15 }), { wind: 0.08, fade: fernFade, translucent: 0.5 });
  const grassIM = new THREE.InstancedMesh(grassGeo, grassMat, 1), fernIM = new THREE.InstancedMesh(fernGeo, fernMat, 1);
  for (const im of [grassIM, fernIM]) { im.frustumCulled = false; im.receiveShadow = true; group.add(im); }
  grassIM.name = 'grass'; fernIM.name = 'ferns';
  let grassCap = 0, fernCap = 0;
  function sizeGround(q) {
    grassCap = q.grassCount; fernCap = Math.round(q.grassCount * 0.35 * q.fernDensity);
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
  function setInst(im, i, t) {
    _p.set(t.x, t.y, t.z); _q.setFromAxisAngle(_up, t.ry); _s.set(t.s, t.s, t.s);
    _m.compose(_p, _q, _s); im.setMatrixAt(i, _m);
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
      }
    });
    cards.count = fc; cards.instanceMatrix.needsUpdate = true; cardCell.needsUpdate = true;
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
  }

  function update(dt, time, camera) {
    FOLIAGE_U.uTime.value = time;
    FOLIAGE_U.uWind.value = 1 + 0.4 * Math.sin(time * 0.11);
    const day = SKY_UNIFORMS.uDay.value;
    // meadow grass: as dark as it always was at night (the darkness checks are tuned to it), brighter by day
    grassMat.color.setRGB(0.85 + 0.45 * day, 0.9 + 0.4 * day, 0.75 + 0.25 * day);
    FOLIAGE_U.uSunDir.value.copy(day > 0.05 ? SKY_UNIFORMS.uSunDir.value : SKY_UNIFORMS.uMoonDir.value);
    FOLIAGE_U.uSunCol.value.copy(SKY_UNIFORMS.uSunCol.value).multiplyScalar(day * (1 - 0.6 * SKY_UNIFORMS.uCloud.value));
    timer -= dt;
    const p = camera.getWorldPosition(_p.clone());
    if (timer <= 0 || p.distanceToSquared(last) > 9) {
      timer = 0.35;
      if (p.distanceToSquared(last) > 0.25) { last.copy(p); relod(p); }
    }
  }

  // soft cut-out edges where there is multisampling (medium and up)
  function a2c(q) { for (const m of [leafMat, grassMat, fernMat, cardMat, cards.material]) { const on = (q.msaa || 0) > 0; if (m.alphaToCoverage !== on) { m.alphaToCoverage = on; m.needsUpdate = true; } } }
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
    if (g('dead_0')) statics.dead.geometry = g('dead_0');
    if (g('snag_0')) statics.snag.geometry = g('snag_0');
    if (g('stump_0')) statics.stump.geometry = g('stump_0');
    if (info?.cardHeight) {
      cardH = info.cardHeight; cardW = cardH * 384 / 1024; cardCells = info.cells || 6;
      const geo = cardGeo(); geo.setAttribute('aCell', cardCell);
      cards.geometry.dispose(); cards.geometry = geo;
      cards.material = foliage(cardMat.clone(), { wind: 0.00015, cards: cardCells, translucent: 0.3 });
      cards.material.map = cardTex;
    }
    usingModels = true;
    last.set(1e9, 0, 0);
    return true;
  }

  return { group, update, applyQuality, useModels, uniforms: FOLIAGE_U, trees, counts: () => ({ trees: trees.length, rim: rim.length, grass: ground.grass.length, ferns: ground.ferns.length }) };
}
