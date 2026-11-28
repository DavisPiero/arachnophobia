// The crater's places (visual pass): sheds, the watchtower, the convoy truck, the fenced lab, den mouths, the
// breach in the west cliff, the hunter's camp, the falls and the pond. Shapes come from blender/generators/places.py
// (assets/models/places.glb: one mesh per place and material, named <place>__<material>); this file gives each
// material a tiling photo texture, stands each place on the ground where Layout.PLACES says, and makes it solid.
// Without the file the places are simply not there (the forest around them still leaves room) — except the water,
// which is made here.
//
//   buildPlaces({ env, obstacles, weather }) -> { group, update(time), useModels(models) }
import * as THREE from 'three';
import { PLACES, LANDMARKS, CRATER, CABIN } from './Layout.js';
import { groundHeight, creekCenter } from './Terrain.js';
import { tex } from './TexLoader.js';
import * as T from './Textures.js';
import { limitShadow } from './Lighting.js';

const REPEAT = { siding: 0.5, planks: 0.5, shingles: 0.6, tin: 0.5, concrete: 0.3, rust: 0.5, paint: 0.4, rock: 0.25, deadbark: 0.6 };

function materials(env) {
  const out = {};
  const photo = (k, extra = {}) => {
    const r = REPEAT[k] ?? 0.5;
    const m = new THREE.MeshStandardMaterial({ map: tex(k, 'c', { repeat: [r, r] }), normalMap: tex(k, 'n', { repeat: [r, r] }), roughness: 0.88, envMap: env, envMapIntensity: 0.6, ...extra });
    return m;
  };
  for (const k of ['siding', 'planks', 'shingles', 'concrete', 'rock', 'deadbark', 'paint']) out[k] = photo(k);
  out.logs = photo('deadbark', { color: 0x9a8a78 });        // the cabin's log walls (overhaul)
  out.stone = photo('mossrock', { roughness: 0.95 });       // its stone foundation
  out.tin = photo('tin', { metalness: 0.45, roughness: 0.6 });
  out.rust = photo('rust', { metalness: 0.35, roughness: 0.75 });
  out.paint.roughness = 0.7;
  out.paint.color.set(0x7d7a5a);   // the teal scan, dulled to an old army olive
  out.rubber = new THREE.MeshStandardMaterial({ color: 0x141312, roughness: 0.92, envMap: env, envMapIntensity: 0.3 });
  out.metal = new THREE.MeshStandardMaterial({ color: 0x34322f, metalness: 0.7, roughness: 0.5, envMap: env });
  out.dark = new THREE.MeshBasicMaterial({ color: 0x000000 });
  out.charcoal = new THREE.MeshStandardMaterial({ color: 0x0e0c0b, roughness: 1 });
  out.canvas = new THREE.MeshStandardMaterial({ color: 0x4f4a38, roughness: 1, side: THREE.DoubleSide, envMap: env, envMapIntensity: 0.2 });
  const fence = tex('fence', 'c', { repeat: [0.5, 0.5] });
  out.fence = new THREE.MeshStandardMaterial({ map: fence, alphaTest: 0.5, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.5, color: 0x9a9a98, envMap: env });
  out.web = new THREE.MeshBasicMaterial({ map: webTexture(), transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, color: 0xc8c8c0 });
  return out;
}

// silk: radial threads and a spiral, ragged
let webTex = null;
function webTexture() {
  if (webTex) return webTex;
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d');
  g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 1;
  const cx = N * 0.45, cy = N * 0.4;
  for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2 + Math.sin(i) * 0.1; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * N, cy + Math.sin(a) * N); g.stroke(); }
  g.beginPath();
  for (let t = 0; t < 70; t += 0.05) { const r = 4 + t * 2.4, x = cx + Math.cos(t) * r, y = cy + Math.sin(t) * r; t === 0 ? g.moveTo(x, y) : g.lineTo(x, y); }
  g.stroke();
  webTex = new THREE.CanvasTexture(c); webTex.colorSpace = THREE.SRGBColorSpace;
  return webTex;
}

// where each place stands: [mesh prefix, x, z, rotation, sink]
function placements() {
  const L = [];
  PLACES.sheds.forEach((s, i) => L.push([`shed_${i}`, s.x, s.z, s.rot, 0.05]));
  L.push(['shed_old', LANDMARKS.shed.position.x, LANDMARKS.shed.position.z, LANDMARKS.shed.rotationY, 0.05]);
  L.push(['tower', PLACES.tower.x, PLACES.tower.z, PLACES.tower.rot, 0.2]);
  L.push(['truck', PLACES.truck.x, PLACES.truck.z, PLACES.truck.rot, 0.1]);
  L.push(['lab', PLACES.lab.x, PLACES.lab.z, PLACES.lab.rot, 0.15]);
  PLACES.dens.forEach((d, i) => L.push([`den_${i}`, d.x, d.z, d.rot, 0.3]));
  L.push(['breach', PLACES.breach.x, PLACES.breach.z, PLACES.breach.rot, 0.5]);
  L.push(['camp', PLACES.camp.x, PLACES.camp.z, PLACES.camp.rot, 0.0]);
  L.push(['cabin', 0, 0, 0, 0]);   // the porch, stovepipe, woodpile, barrel (in cabin space)
  return L;
}

export function buildPlaces({ env, obstacles, weather }) {
  const group = new THREE.Group();
  group.name = 'places';
  const mats = materials(env);
  const solid = [];

  // ---- what stops you (in each place's own frame: circles [x, z, r] and walls [ax, az, bx, bz, r])
  const shedWalls = (W, D) => [[-W / 2, -D / 2, W / 2, -D / 2, 0.12], [-W / 2, -D / 2, -W / 2, D / 2, 0.12], [W / 2, -D / 2, W / 2, D / 2, 0.12],
    [-W / 2, D / 2, -0.45, D / 2, 0.12], [0.45, D / 2, W / 2, D / 2, 0.12]];
  const L = PLACES.lab, hw = L.w / 2, hd = L.d / 2;
  const SOLID = {
    shed_0: { walls: shedWalls(3.2, 2.6) }, shed_1: { walls: shedWalls(3.2, 2.6) }, shed_2: { walls: shedWalls(3.2, 2.6).slice(0, 2), circles: [[0.4, 0.3, 1.0]] },
    shed_old: { walls: shedWalls(2.6, 2.1) },
    tower: { circles: [[-1.78, -1.78, 0.3], [1.78, -1.78, 0.3], [1.78, 1.78, 0.3], [-1.78, 1.78, 0.3]] },
    truck: { walls: [[0, -4.1, 0, 3.4, 1.35]] },
    lab: { walls: [[-11, -8, 11, -8, 0.3], [11, -8, 11, 4, 0.3], [11, 4, -11, 4, 0.3], [-11, 4, -11, -8, 0.3], [11, -4, 14.5, -4, 0.3], [14.5, -4, 14.5, 4, 0.3],
      [-hw, -hd, hw, -hd, 0.1], [hw, -hd, hw, hd, 0.1], [-hw, -hd, -hw, hd, 0.1], [-hw, hd, -hw + 4, hd, 0.1], [-hw + 7.5, hd, hw, hd, 0.1]] },
    den_0: { circles: [[0, 0, 2.2]] }, den_1: { circles: [[0, 0, 2.2]] },
    breach: { circles: [[-3, -1, 2.2], [3, -1, 2.2]] },
    camp: { walls: [[-2.8, -2.2, -2.8, 0.2, 1.0]] },
    cabin: { walls: [[4.96, 0.9, 4.96, 4.3, 0.3]], circles: [[-4.95, 5.9, 0.42], [-2.2, 8.2, 0.35]] },
  };
  const roofs = [];
  for (const [name, x, z, rot] of placements()) {
    const s = SOLID[name];
    if (!s) continue;
    const c = Math.cos(rot), sn = Math.sin(rot);
    const w = (px, pz) => [x + px * c + pz * sn, z - px * sn + pz * c];
    for (const [px, pz, r] of s.circles || []) obstacles.circle(...w(px, pz), r);
    for (const [ax, az, bx, bz, r] of s.walls || []) obstacles.capsule(...w(ax, az), ...w(bx, bz), r);
    if (name.startsWith('shed') && name !== 'shed_2') {
      const R = name === 'shed_old' ? 1.8 : 2.1, y = groundHeight(x, z);
      roofs.push({ minX: x - R, minZ: z - R, maxX: x + R, maxZ: z + R, top: y + 2.4 });
    }
  }
  weather?.setRoofs?.(roofs.slice(0, 5));

  // ---- water: the pond, and the falls where the creek drops off the north cliff
  const water = [];
  {
    const n = T.waterNormal(); n.wrapS = n.wrapT = THREE.RepeatWrapping;
    const wm = new THREE.MeshStandardMaterial({ color: 0x0a0e12, roughness: 0.05, metalness: 0.2, normalMap: n, normalScale: new THREE.Vector2(0.25, 0.25), envMap: env, envMapIntensity: 3.0 });
    const P = PLACES.pond;
    const pond = new THREE.Mesh(new THREE.CircleGeometry(P.r + 1.5, 40).rotateX(-Math.PI / 2), wm);
    pond.position.set(P.x, groundHeight(P.x, P.z) + 0.55, P.z);
    pond.name = 'pond'; pond.receiveShadow = true;
    group.add(pond); water.push(wm);
    // the falls: find the cliff foot north along the creek
    let zf = -130;
    const base = groundHeight(creekCenter(zf), zf);
    while (zf > -200 && groundHeight(creekCenter(zf - 1), zf - 1) < base + 4) zf -= 1;
    const xf = creekCenter(zf), top = groundHeight(xf, zf - 9) - 0.3, foot = groundHeight(xf, zf + 1);
    const fallMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uDay: { value: 0 } }]),
      vertexShader: 'varying vec2 vUv;\n#include <fog_pars_vertex>\nvoid main(){ vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}',
      fragmentShader: `uniform float uTime, uDay; varying vec2 vUv;
        #include <common>
        #include <fog_pars_fragment>
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
        void main(){
          float x = vUv.x * 40.0; float i = floor(x);
          float streak = h(vec2(i, 1.0));
          float flow = fract(vUv.y * 3.0 + uTime * (1.2 + streak) + streak * 10.0);
          float a = smoothstep(0.0, 0.3, flow) * (0.35 + 0.5 * streak) * smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
          vec3 c = mix(vec3(0.05, 0.06, 0.07), vec3(0.6, 0.65, 0.68), uDay) * (0.8 + 0.4 * streak);
          gl_FragColor = vec4(c, a * 0.75);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    const H = Math.max(4, top - foot);
    const fall = new THREE.Mesh(new THREE.PlaneGeometry(3.2, H, 1, 8), fallMat);
    fall.position.set(xf, foot + H / 2, zf - 3.5);
    fall.rotation.x = -0.25;
    fall.name = 'falls';
    group.add(fall);
    water.push(fallMat);
  }

  // the lowest ground under an object's footprint (a 5 x 5 grid over its turned bounding box)
  const _b = new THREE.Box3();
  function lowestUnder(o) {
    _b.setFromObject(o);
    let lo = Infinity;
    for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
      lo = Math.min(lo, groundHeight(_b.min.x + (_b.max.x - _b.min.x) * i / 4, _b.min.z + (_b.max.z - _b.min.z) * j / 4));
    }
    return lo;
  }

  let placed = false;
  function useModels(models) {
    if (!models || placed) return false;
    for (const [name, x, z, rot, sink] of placements()) {
      const g = new THREE.Group();
      g.name = name;
      for (const [mesh, data] of models) {
        if (!mesh.startsWith(name + '__')) continue;
        const key = mesh.slice(name.length + 2);
        const m = new THREE.Mesh(data.geometry, mats[key] || mats[key.split('.')[0]] || mats.planks);
        m.castShadow = key !== 'web' && key !== 'dark';
        if (m.castShadow) limitShadow(m, 'dir');   // only the sun and moon: the cabin's lamps would draw them six times
        m.receiveShadow = true;
        g.add(m);
      }
      if (!g.children.length) continue;
      // stand it on the lowest corner of its footprint so nothing floats
      // (sampled over the whole footprint, turned with the place: big places used to float on slopes)
      g.rotation.y = rot;
      g.position.set(x, 0, z);
      g.updateMatrixWorld(true);
      const y = name === 'cabin' ? CABIN.groundY : lowestUnder(g);
      g.position.y = y - sink;
      g.userData.grounded = !/^(den|breach)/.test(name);   // dens and the breach are dug into slopes on purpose
      group.add(g);
      solid.push(g);
    }
    placed = true;
    return true;
  }

  function update(time, day) {
    for (const m of water) {
      if (m.normalMap) { m.normalMap.offset.x = time * 0.01; m.normalMap.offset.y = Math.sin(time * 0.1) * 0.02; }
      if (m.uniforms) { m.uniforms.uTime.value = time; m.uniforms.uDay.value = day; }
    }
  }
  return { group, update, useModels, meshes: solid };
}

export { CRATER };
