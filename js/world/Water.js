// The creek (overhaul, 2026-11-28; replaces the flat blue strip in Forest.js).
//  - The water is a ribbon that follows creekCenter() from the falls to the pond, wider than the channel, so the
//    shoreline is wherever the ground rises out of it (it wanders with the ground, never a straight mesh edge).
//  - Each vertex knows how deep the water is there: deep water is dark and still-looking, shallow water turns
//    clear over the stones and the bed, and the edge breaks into foam that streams downstream.
//  - Two ripple layers scroll along the flow at different speeds; the sky reflections do the rest.
//  - Stones lie in the bed (half drowned, with foam around them) and along the banks.
import * as THREE from 'three';
import { terrainHeight } from './Layout.js';
import { creekCenter, creekHalf, creekCarve, groundHeight, CREEK_DEPTH } from './Terrain.js';
import { tex } from './TexLoader.js';
import * as T from './Textures.js';

const Z0 = -146, Z1 = 96;             // from below the falls to the pond

/** The water's surface height at z (the bed's deepest point plus the depth). */
export function creekLevel(z) {
  const cx = creekCenter(z);
  return terrainHeight(cx, z) + creekCarve(cx, z) + CREEK_DEPTH;
}

function rand(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export function buildCreek({ quality, env }) {
  const group = new THREE.Group();
  group.name = 'creek';
  const U = { uTime: { value: 0 } };

  // ---------------------------------------------------------------- the ribbon
  const segs = Math.round((Z1 - Z0) / (quality.level >= 2 ? 0.7 : 1.4)), across = quality.level >= 2 ? 14 : 8;
  const pos = [], uv = [], depth = [], idx = [];
  for (let j = 0; j <= segs; j++) {
    const z = Z0 + (Z1 - Z0) * j / segs, cx = creekCenter(z), w = creekHalf(z) * 1.25 + 2.2, y = creekLevel(z);
    for (let i = 0; i <= across; i++) {
      const u = i / across, x = cx + (u * 2 - 1) * w;
      pos.push(x, y, z);
      uv.push((u * 2 - 1) * w, z);                            // metres across, metres along
      depth.push(y - groundHeight(x, z));
    }
  }
  for (let j = 0; j < segs; j++) for (let i = 0; i < across; i++) {
    const a = j * (across + 1) + i, b = a + across + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(depth, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();

  const nrm = T.waterNormal(); nrm.wrapS = nrm.wrapT = THREE.RepeatWrapping;
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.06, metalness: 0.0, normalMap: nrm, normalScale: new THREE.Vector2(0.35, 0.35),
    envMap: env, envMapIntensity: 1.0, transparent: true, depthWrite: false,
  });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aDepth;\nvarying float vDepth;\nvarying vec2 vFlow;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvDepth = aDepth;\nvFlow = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uTime;
        varying float vDepth;
        varying vec2 vFlow;
        float wHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
        float wNoise(vec2 x) {
          vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(wHash(i), wHash(i + vec2(1, 0)), f.x), mix(wHash(i + vec2(0, 1)), wHash(i + vec2(1, 1)), f.x), f.y);
        }`)
      .replace('#include <map_fragment>', `
        if (vDepth < 0.0) discard;                              // under the bank
        float deepK = smoothstep(0.03, 0.4, vDepth);
        vec3 shallow = vec3(0.19, 0.17, 0.12);                  // the bed seen through clear water
        vec3 deep = vec3(0.018, 0.03, 0.032);
        vec3 wc = mix(shallow, deep, deepK);
        // foam: along the shore and in streaks that run downstream
        float streak = wNoise(vec2(vFlow.x * 2.6, vFlow.y * 0.55 + uTime * 0.9)) * wNoise(vec2(vFlow.x * 5.0 + 3.0, vFlow.y * 1.3 + uTime * 1.4));
        float foam = (1.0 - smoothstep(0.0, 0.07, vDepth)) * 0.8 + smoothstep(0.42, 0.62, streak) * (1.0 - deepK * 0.7) * 0.35;
        wc = mix(wc, vec3(0.62, 0.64, 0.63), clamp(foam, 0.0, 1.0));
        diffuseColor.rgb = wc;
        diffuseColor.a = smoothstep(0.0, 0.05, vDepth) * mix(0.55, 0.94, deepK);
        diffuseColor.a = max(diffuseColor.a, foam * smoothstep(0.0, 0.02, vDepth));
      `)
      .replace('#include <normal_fragment_maps>', `
        // two ripple layers moving downstream at different speeds (z grows toward the pond)
        vec3 r1 = texture2D(normalMap, vFlow * vec2(0.45, 0.22) + vec2(0.0, -uTime * 0.32)).xyz * 2.0 - 1.0;
        vec3 r2 = texture2D(normalMap, vFlow * vec2(0.9, 0.5) + vec2(0.37, -uTime * 0.55)).xyz * 2.0 - 1.0;
        vec3 mapN = normalize(vec3((r1.xy + r2.xy) * normalScale * mix(1.6, 1.0, smoothstep(0.05, 0.4, vDepth)), 1.0));
        normal = normalize(tbn * mapN);
      `);
  };
  const water = new THREE.Mesh(geo, mat);
  water.name = 'creekWater';
  water.renderOrder = 2;
  water.receiveShadow = !!quality.moonShadows;
  group.add(water);

  // ---------------------------------------------------------------- stones in the bed and on the banks
  const rnd = rand(77);
  const stoneGeo = new THREE.IcosahedronGeometry(1, quality.level >= 2 ? 2 : 1);
  {
    const p = stoneGeo.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const n = 1 + 0.18 * Math.sin(v.x * 5.1 + v.y * 2.3) * Math.cos(v.z * 4.3 - v.x * 1.7) + 0.08 * Math.sin(v.y * 11.0 + v.z * 7.0);
      v.multiplyScalar(n); v.y *= 0.55;                         // water-worn: flat and round
      p.setXYZ(i, v.x, v.y, v.z);
    }
    stoneGeo.computeVertexNormals();
  }
  const rockMap = tex('rock', 'c', { repeat: [1, 1] }), rockN = tex('rock', 'n', { repeat: [1, 1] });
  const stoneMat = new THREE.MeshStandardMaterial({ map: rockMap, normalMap: rockN, roughness: 0.8, color: 0xd6d0c4, envMap: env, envMapIntensity: 0.7 });
  const list = [];
  for (let z = Z0 + 2; z < Z1 - 4; z += 0.55) {
    const cx = creekCenter(z), w = creekHalf(z);
    const k = rnd();
    if (k < 0.55) {                                           // in the bed
      const x = cx + (rnd() * 2 - 1) * w * 0.9, s = 0.12 + rnd() ** 2 * 0.35;
      list.push([x, groundHeight(x, z) + s * 0.15, z, s]);
    }
    if (k > 0.35) {                                           // on a bank
      const side = rnd() < 0.5 ? -1 : 1, x = cx + side * (w * (1.0 + rnd() * 0.7)), s = 0.1 + rnd() ** 3 * 0.55;
      list.push([x, groundHeight(x, z) + s * 0.1, z, s]);
    }
  }
  const stones = new THREE.InstancedMesh(stoneGeo, stoneMat, list.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), at = new THREE.Vector3();
  list.forEach(([x, y, z, s], i) => {
    e.set((rnd() - 0.5) * 0.3, rnd() * 6.28, (rnd() - 0.5) * 0.3); q.setFromEuler(e);
    sc.set(s * (0.8 + rnd() * 0.5), s, s * (0.8 + rnd() * 0.5));
    stones.setMatrixAt(i, m4.compose(at.set(x, y, z), q, sc));
  });
  stones.castShadow = quality.level >= 2; stones.receiveShadow = true;
  stones.name = 'creekStones';
  group.add(stones);

  function update(dt, time) { U.uTime.value = time; }
  return { group, update, water };
}
