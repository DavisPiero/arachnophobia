// The crater's ground (visual pass): one mesh over the whole basin, denser near the cabin, with eight photo-scanned
// ground materials blended by a painted "splat" map (moss, meadow, mud, dirt paths, gravel, leaves, puddles), by slope
// (rock on the steep parts and the cliffs, projected from three sides so it never stretches) and by height.
// Two tricks keep it from repeating: every layer is read twice at different scales and angles and mixed by a slow
// noise, and big soft colour patches vary the whole map. Rain makes it darker and shinier, and fills the puddles.
//
//   buildTerrain(quality, env) -> { mesh, splatAt(x, z), applyQuality(q), update(time), uniforms }
//   groundHeight(x, z), creekCenter(z)   (what you walk on; the creek's line)
import * as THREE from 'three';
import { CABIN, CREEK_X, CRATER, PLACES, PATHS, terrainHeight, smooth } from './Layout.js';
import { texArray, placeholderArray } from './TexLoader.js';

export const LAYERS = ['litter', 'moss', 'grass', 'mud', 'dirt', 'rock', 'gravel', 'leaves'];
// metres per tile for each layer
const SCALE = [2.6, 3.0, 2.2, 2.8, 2.6, 6.0, 2.0, 2.2];
// colours drawn until the photos arrive (and if they never do)
const FLAT = [[62, 48, 38, 255], [70, 74, 44, 255], [80, 88, 52, 255], [58, 54, 48, 255], [96, 78, 60, 255], [70, 70, 72, 255], [104, 100, 94, 255], [96, 66, 40, 255]];
export const EXTENT = 215;    // the mesh spans [-EXTENT, EXTENT] around the cabin

// ------------------------------------------------------------------ the creek and the walkable ground
export function creekCenter(z) {
  // north of the cabin it bends east toward the falls, south it wanders off to the pond
  const south = smooth(40, 110, z);
  return CREEK_X + Math.sin(z * 0.07) * 0.8 + Math.sin(z * 0.19 + 1) * 0.3
    + Math.sin(z * 0.021) * 6 * smooth(30, 90, -z) + south * (PLACES.pond.x - CREEK_X) * 0.7;
}
/** Half the creek channel's width at z (overhaul: it widens and narrows instead of one even ditch). */
export function creekHalf(z) {
  return 1.7 + 0.55 * Math.sin(z * 0.047 + 1.1) + 0.3 * Math.sin(z * 0.153 - 0.6) + 0.15 * Math.sin(z * 0.41);
}
/** How deep the water stands over the bed's middle. */
export const CREEK_DEPTH = 0.42;
export function creekCarve(x, z) {
  const d = Math.abs(x - creekCenter(z)), w = creekHalf(z);
  const inPond = z > PLACES.pond.z - PLACES.pond.r - 2;      // the creek ends in the pond
  if (z > PLACES.pond.z) return 0;
  // a rounded bed, a steeper cut bank on the outside of each bend, and a soft lip where the grass starts
  const side = Math.sign(x - creekCenter(z)) * Math.sign(Math.cos(z * 0.07));
  const bank = w * (side > 0 ? 1.0 : 1.25);
  const bed = 1 - smooth(w * 0.15, bank + 0.9, d);
  const depth = -0.72 * bed * bed * (3 - 2 * bed) - 0.06 * (1 - smooth(bank + 0.6, bank + 2.2, d));
  return depth * (inPond ? 1 - smooth(PLACES.pond.z - PLACES.pond.r - 2, PLACES.pond.z, z) : 1);
}
/** Ground height outside, creek bed included (what you walk on). */
export function groundHeight(x, z) { return terrainHeight(x, z) + creekCarve(x, z); }

// ------------------------------------------------------------------ helpers
function distSeg(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(ax + dx * t - x, az + dz * t - z);
}
function hash2(i, j) { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, z) {
  const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash2(i, j), b = hash2(i + 1, j), c = hash2(i, j + 1), d = hash2(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, z) { return vnoise(x, z) * 0.55 + vnoise(x * 2.1 + 7, z * 2.1 - 3) * 0.3 + vnoise(x * 4.3 - 1, z * 4.3 + 5) * 0.15; }
export function pathDistance(x, z) {
  let best = 1e9, w = 1;
  for (const p of PATHS) for (let i = 0; i < p.pts.length - 1; i++) {
    const d = distSeg(x, z, p.pts[i][0], p.pts[i][1], p.pts[i + 1][0], p.pts[i + 1][1]) / p.w;
    if (d < best) { best = d; w = p.w; }
  }
  return { d: best, w };
}

// What covers the ground at (x, z): [moss, grass, mud, dirt] and [gravel, leaves, puddle, shade], each 0..1.
function splat(x, z) {
  const A = [0, 0, 0, 0], B = [0, 0, 0, 0];
  const r = Math.hypot(x, z);
  const n1 = fbm(x * 0.06, z * 0.06), n2 = fbm(x * 0.13 + 40, z * 0.13 - 17), n3 = fbm(x * 0.3 - 9, z * 0.3 + 2);
  // moss: patches all over the forest, more in the damp north and west
  A[0] = smooth(0.45, 0.7, n1 + (z < -10 ? 0.12 : 0) + (x < -10 ? 0.08 : 0)) * 0.9;
  // meadow: the east clearing, the pond's shore, a few open glades far out
  const clearing = smooth(4, 9, x) * (1 - smooth(29, 36, x)) * (1 - smooth(15, 24, Math.abs(z)));
  const pond = Math.hypot(x - PLACES.pond.x, z - PLACES.pond.z);
  const glade = smooth(0.62, 0.78, fbm(x * 0.018 + 3, z * 0.018 - 8)) * smooth(60, 80, r);
  A[1] = Math.max(clearing * smooth(0.25, 0.5, n3 + 0.3), glade, (1 - smooth(PLACES.pond.r + 2, PLACES.pond.r + 9, pond)) * 0.9);
  // mud: creek banks, the pond rim, low wet spots
  const cd = Math.abs(x - creekCenter(z));
  A[2] = Math.max(1 - smooth(1.2, 4.0 + n2 * 2, cd), (1 - smooth(PLACES.pond.r - 1, PLACES.pond.r + 3, pond)) * (z < PLACES.pond.z + PLACES.pond.r ? 1 : 0)) * (z > PLACES.pond.z + 2 ? 0 : 1);
  // dirt: paths, the trampled yard, around every place
  const pth = pathDistance(x, z);
  const edge = 0.6 + 0.5 * n3;
  A[3] = 1 - smooth(edge * 0.6, edge * 1.1, pth.d);
  const yard = (1 - smooth(1.5, 4.5, Math.max(Math.abs(x) - CABIN.halfX, Math.abs(z) - CABIN.halfZ))) * smooth(0.3, 0.6, n3 + 0.25);
  A[3] = Math.max(A[3], yard * 0.8);
  // gravel: the middle of the road and the lab yard
  const lab = PLACES.lab, inLab = Math.max(Math.abs(x - lab.x) - lab.w / 2 + 2, Math.abs(z - lab.z) - lab.d / 2 + 2);
  B[0] = Math.max(pth.w > 3 ? (1 - smooth(0.15, 0.45, pth.d)) * smooth(0.3, 0.55, n3 + 0.2) : 0, 1 - smooth(-2, 1, inLab));
  if (B[0] > 0.01) A[3] = Math.max(A[3], 1 - smooth(-1, 4, inLab));
  // fallen leaves: drifts away from the paths
  B[1] = smooth(0.55, 0.75, n2) * (1 - A[3]) * 0.85;
  // puddles: in ruts on the paths and in damp hollows
  const hollow = smooth(0.66, 0.8, n2 * 0.6 + n3 * 0.4);
  B[2] = Math.max(A[3] * smooth(0.6, 0.78, n3), hollow * (A[2] * 0.6 + 0.25)) * (1 - B[0] * 0.5);
  // shade: darker under the cabin's floor and its eaves
  const under = (1 - smooth(CABIN.halfX, CABIN.halfX + 0.8, Math.abs(x))) * (1 - smooth(CABIN.halfZ, CABIN.halfZ + 0.8, Math.abs(z)));
  B[3] = under * 0.85;
  return [A, B];
}

// ------------------------------------------------------------------ material
function terrainMaterial(env, quality, U) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMap: env, envMapIntensity: 0.8 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTW;\nvarying vec3 vTN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvTW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvTN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vTW;
        varying vec3 vTN;
        uniform highp sampler2DArray tCol, tNrm, tMsk;
        uniform sampler2D tSplatA, tSplatB;
        uniform vec4 uSplatRect;
        uniform float uScale[8];
        uniform float uWet, uTime, uRipple, uDetail;
        float tHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float tNoise(vec2 x) {
          vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(tHash(i), tHash(i + vec2(1, 0)), f.x), mix(tHash(i + vec2(0, 1)), tHash(i + vec2(1, 1)), f.x), f.y);
        }
        // read one layer twice (two scales, two angles) and mix by a slow noise: no visible repeat
        void tLayer(int L, vec2 p, float mixK, out vec3 c, out vec3 n, out vec3 m) {
          float s = 1.0 / uScale[L];
          vec2 uv1 = p * s;
          c = texture(tCol, vec3(uv1, float(L))).rgb;
          n = texture(tNrm, vec3(uv1, float(L))).xyz * 2.0 - 1.0;
          m = texture(tMsk, vec3(uv1, float(L))).rgb;
          if (uDetail > 0.5) {
            vec2 uv2 = mat2(0.8, -0.6, 0.6, 0.8) * p * s * 0.71 + vec2(0.37, 0.71);
            vec3 c2 = texture(tCol, vec3(uv2, float(L))).rgb;
            vec3 n2 = texture(tNrm, vec3(uv2, float(L))).xyz * 2.0 - 1.0;
            vec3 m2 = texture(tMsk, vec3(uv2, float(L))).rgb;
            // the second read is rotated: turn its normal back
            n2.xy = mat2(0.8, 0.6, -0.6, 0.8) * n2.xy;
            float k = smoothstep(0.35, 0.65, mixK + (m2.b - m.b) * 0.5);
            c = mix(c, c2, k); n = mix(n, n2, k); m = mix(m, m2, k);
          }
        }
      `)
      .replace('#include <map_fragment>', `
        // the painted map is read through a small wobble, so the edges between layers wander like real ground
        // instead of following the map's texels in straight runs (overhaul: "clear splits between tiles")
        vec2 wob = (vec2(tNoise(vTW.xz * 0.55), tNoise(vTW.xz * 0.55 + 7.3)) - 0.5) * 1.1
                 + (vec2(tNoise(vTW.xz * 2.1 + 3.1), tNoise(vTW.xz * 2.1 - 4.7)) - 0.5) * 0.35;
        vec2 sUV = (vTW.xz + wob - uSplatRect.xy) / uSplatRect.zw;
        vec4 sA = texture2D(tSplatA, sUV), sB = texture2D(tSplatB, sUV);
        vec3 N0 = normalize(vTN);
        float slope = 1.0 - N0.y;
        float rockW = smoothstep(0.22, 0.42, slope + (tNoise(vTW.xz * 0.15) - 0.5) * 0.12);
        #ifdef TERRAIN_CHEAP
          // low: the forest floor, the strongest painted layer, and rock seen from one side
          float sw[6]; sw[0] = sA.r; sw[1] = sA.g; sw[2] = sA.b; sw[3] = sA.a; sw[4] = sB.r; sw[5] = sB.g;
          // the two strongest painted layers, blended by weight and the scans' heights (low used to take only the
          // strongest one, which drew a hard line wherever two layers met)
          int bi = 0, bj = -1; float bv = sw[0], bv2 = 0.0;
          for (int i = 1; i < 6; i++) {
            if (sw[i] > bv) { bv2 = bv; bj = bi; bv = sw[i]; bi = i; }
            else if (sw[i] > bv2) { bv2 = sw[i]; bj = i; }
          }
          int bl = bi < 4 ? bi + 1 : bi + 2;
          vec3 tc = vec3(0.0), tn = vec3(0.0), tm = vec3(0.0); float wsum = 0.0;
          float mixK = 0.0;
          vec3 c0, n0, m0; tLayer(0, vTW.xz, mixK, c0, n0, m0);
          float w0 = max(0.35 - bv, 0.05) + m0.b * 0.2;
          tc += c0 * w0; tn += vec3(n0.x, 0.0, n0.y) * w0; tm += m0 * w0; wsum += w0;
          if (bv > 0.05) {
            vec3 c1, n1, m1; tLayer(bl, vTW.xz, mixK, c1, n1, m1);
            float w1 = bv + m1.b * 0.2;
            tc += c1 * w1; tn += vec3(n1.x, 0.0, n1.y) * w1; tm += m1 * w1; wsum += w1;
          }
          if (bj >= 0 && bv2 > 0.05) {
            int bl2 = bj < 4 ? bj + 1 : bj + 2;
            vec3 c2, n2, m2; tLayer(bl2, vTW.xz, mixK, c2, n2, m2);
            float w2 = bv2 + m2.b * 0.2;
            tc += c2 * w2; tn += vec3(n2.x, 0.0, n2.y) * w2; tm += m2 * w2; wsum += w2;
          }
          if (rockW > 0.02) {
            vec3 cr, nr, mr;
            bool sideX = abs(N0.x) > abs(N0.z);
            tLayer(5, sideX ? vTW.zy : vTW.xy, mixK, cr, nr, mr);
            float wr = rockW * 3.0;
            tc += cr * wr; tn += (sideX ? vec3(0.0, nr.y, nr.x) : vec3(nr.x, nr.y, 0.0)) * wr; tm += mr * wr; wsum += wr;
          }
        #else
        float w[8];
        w[0] = 0.35; w[1] = sA.r; w[2] = sA.g; w[3] = sA.b; w[4] = sA.a; w[5] = rockW * 3.0; w[6] = sB.r; w[7] = sB.g;
        float mixK = tNoise(vTW.xz * 0.11) * 0.7 + tNoise(vTW.xz * 0.37 + 5.0) * 0.3;
        vec3 tc = vec3(0.0), tn = vec3(0.0), tm = vec3(0.0); float wsum = 0.0;
        // pass 1: heights for the height blend
        float hmax = -1.0;
        vec3 lc[8]; vec3 ln[8]; vec3 lm[8]; float lw[8];
        for (int L = 0; L < 8; L++) {
          lw[L] = 0.0;
          if (w[L] < 0.02) continue;
          if (L == 5) {
            // rock: projected from three sides by the surface direction (cliffs never stretch)
            vec3 bw = pow(abs(N0), vec3(4.0)); bw /= (bw.x + bw.y + bw.z);
            vec3 cx, nx, mx, cy, ny, my, cz, nz, mz;
            tLayer(5, vTW.zy, mixK, cx, nx, mx);
            tLayer(5, vTW.xz, mixK, cy, ny, my);
            tLayer(5, vTW.xy, mixK, cz, nz, mz);
            lc[L] = cx * bw.x + cy * bw.y + cz * bw.z;
            lm[L] = mx * bw.x + my * bw.y + mz * bw.z;
            // to world space: x-projection bends y/z, z-projection bends x/y, top bends x/z
            ln[L] = vec3(0.0, nx.y, nx.x) * bw.x * sign(N0.x) + vec3(ny.x, 0.0, ny.y) * bw.y + vec3(nz.x, nz.y, 0.0) * bw.z * sign(N0.z);
          } else {
            vec3 c, n, m; tLayer(L, vTW.xz, mixK, c, n, m);
            lc[L] = c; lm[L] = m; ln[L] = vec3(n.x, 0.0, n.y);
          }
          lw[L] = w[L];
          hmax = max(hmax, lm[L].b + w[L]);
        }
        for (int L = 0; L < 8; L++) {
          if (lw[L] <= 0.0) continue;
          float hw = max(lm[L].b + lw[L] - hmax + 0.42, 0.0);   // a wider window: softer edges between layers
          tc += lc[L] * hw; tn += ln[L] * hw; tm += lm[L] * hw; wsum += hw;
        }
        #endif
        tc /= wsum; tn /= wsum; tm /= wsum;
        // big soft colour patches across the map
        float macro = tNoise(vTW.xz * 0.012) * 0.6 + tNoise(vTW.xz * 0.045 + 11.0) * 0.4;
        tc *= 0.78 + 0.44 * macro;
        tc *= 1.0 - sB.a;                         // shade under the cabin
        tc *= mix(1.0, tm.g, 0.8);                // ambient occlusion from the scan
        // rain: darker, glossier; puddles fill in the hollows
        float puddle = smoothstep(0.35, 0.75, sB.b + (tNoise(vTW.xz * 0.9) - 0.5) * 0.3) * smoothstep(0.25, 0.9, uWet) * (1.0 - rockW);
        tc *= mix(1.0, 0.58, uWet * (1.0 - puddle));
        tc = mix(tc, tc * 0.35, puddle);
        diffuseColor.rgb *= tc;
      `)
      .replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = mix(tm.r, max(tm.r * 0.55, 0.3), uWet);
        roughnessFactor = mix(roughnessFactor, 0.04, puddle);
      `)
      .replace('#include <normal_fragment_maps>', `
        float nk = mix(1.1, 0.7, uWet) / (1.0 + length(vViewPosition) * 0.03);
        vec3 wn = normalize(N0 + tn * mix(nk, 0.15, puddle));
        if (puddle > 0.0 && uRipple > 0.0) {
          // rain rings on the water
          vec2 g = vTW.xz * 3.0; vec2 cell = floor(g); vec2 f = fract(g) - 0.5;
          float ph = fract(uTime * 1.3 + tHash(cell) * 7.0);
          float d = length(f + (vec2(tHash(cell + 3.1), tHash(cell + 7.7)) - 0.5) * 0.5);
          float ring = sin((d - ph * 0.5) * 60.0) * (1.0 - ph) * smoothstep(0.5 * ph + 0.06, 0.5 * ph, d);
          wn.xz += normalize(f + 1e-4) * ring * 0.25 * uRipple * puddle;
          wn = normalize(wn);
        }
        normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
      `);
  };
  mat.customProgramCacheKey = () => 'terrain' + (mat.defines?.TERRAIN_CHEAP ? 'cheap' : '');
  setCheap(mat, quality);
  return mat;
}

function setCheap(mat, q) {
  const cheap = q.level === 0;
  mat.defines = mat.defines || {};
  if (!!mat.defines.TERRAIN_CHEAP === cheap) return;
  if (cheap) mat.defines.TERRAIN_CHEAP = ''; else delete mat.defines.TERRAIN_CHEAP;
  mat.needsUpdate = true;
}

// ------------------------------------------------------------------ build
export function buildTerrain(quality, env) {
  const U = {
    tCol: { value: placeholderArray(LAYERS, 'c', FLAT) },
    tNrm: { value: placeholderArray(LAYERS, 'n') },
    tMsk: { value: placeholderArray(LAYERS, 'm') },
    tSplatA: { value: null }, tSplatB: { value: null },
    uSplatRect: { value: new THREE.Vector4(-EXTENT, -EXTENT, EXTENT * 2, EXTENT * 2) },
    uScale: { value: SCALE },
    uWet: { value: 0 }, uTime: { value: 0 }, uRipple: { value: 0 },
    uDetail: { value: quality.level >= 1 ? 1 : 0 },
  };

  // splat maps: the whole square, uniform texels
  const SN = quality.level >= 2 ? 1024 : 512;
  const a = new Uint8Array(SN * SN * 4), b = new Uint8Array(SN * SN * 4);
  for (let j = 0; j < SN; j++) for (let i = 0; i < SN; i++) {
    const x = -EXTENT + (i + 0.5) / SN * EXTENT * 2, z = -EXTENT + (j + 0.5) / SN * EXTENT * 2;
    const [A, B] = splat(x, z), o = (j * SN + i) * 4;
    for (let k = 0; k < 4; k++) { a[o + k] = A[k] * 255; b[o + k] = B[k] * 255; }
  }
  const mk = (data) => {
    const t = new THREE.DataTexture(data, SN, SN);
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
    t.needsUpdate = true; return t;
  };
  U.tSplatA.value = mk(a); U.tSplatB.value = mk(b);

  const mat = terrainMaterial(env, quality, U);
  const mesh = new THREE.Mesh(buildGeometry(quality.terrainRes), mat);
  mesh.name = 'terrain';
  mesh.receiveShadow = true;

  let texSize = 0;
  function loadTextures(q) {
    const size = q.texRes >= 2048 ? 2048 : q.level === 0 ? 512 : 1024;
    if (size === texSize) return;
    texSize = size;
    texArray(LAYERS, 'c', size).then((t) => { if (texSize !== size) return t.dispose(); U.tCol.value.dispose(); U.tCol.value = t; });
    if (!U.tNrm.value.userData.loaded) {
      texArray(LAYERS, 'n', Math.min(size, 1024)).then((t) => { U.tNrm.value.dispose(); t.userData.loaded = true; U.tNrm.value = t; });
      texArray(LAYERS, 'm', 512).then((t) => { U.tMsk.value.dispose(); t.userData.loaded = true; U.tMsk.value = t; });
    }
  }
  loadTextures(quality);

  let res = quality.terrainRes;
  function applyQuality(q) {
    if (q.terrainRes !== res) { res = q.terrainRes; mesh.geometry.dispose(); mesh.geometry = buildGeometry(res); }
    U.uDetail.value = q.level >= 1 ? 1 : 0;
    setCheap(mat, q);
    loadTextures(q);
  }
  function update(time, wet, raining) {
    U.uTime.value = time;
    U.uWet.value = wet;
    U.uRipple.value = raining;
  }
  /** Ground cover at a point (for placing plants): { A: [moss, grass, mud, dirt], B: [gravel, leaves, puddle, shade] }. */
  function splatAt(x, z) { const [A, B] = splat(x, z); return { A, B }; }
  return { mesh, applyQuality, update, splatAt, uniforms: U };
}

function buildGeometry(N) {
  const geo = new THREE.PlaneGeometry(2, 2, N, N);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  // denser near the cabin, coarser toward the cliffs
  const warp = (u) => EXTENT * Math.sign(u) * (0.36 * Math.abs(u) + 0.64 * Math.abs(u) ** 3);
  for (let i = 0; i < p.count; i++) {
    const x = warp(p.getX(i)), z = warp(p.getZ(i));
    p.setXYZ(i, x, groundHeight(x, z), z);
  }
  geo.deleteAttribute('uv');
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/** Steepness at a point (0 flat .. 1 vertical), from the height function. */
export function slopeAt(x, z) {
  const e = 0.6;
  const dx = (groundHeight(x + e, z) - groundHeight(x - e, z)) / (2 * e), dz = (groundHeight(x, z + e) - groundHeight(x, z - e)) / (2 * e);
  return 1 - 1 / Math.sqrt(1 + dx * dx + dz * dz);
}
export function insideCrater(x, z, margin = 0) { return Math.hypot(x - CRATER.x, z - CRATER.z) < CRATER.radius - margin; }
