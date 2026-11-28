// Things the spiders leave in the forest (overhaul, 2026-11-28). Decoration only: nothing here blocks or gives.
//  - webs strung between pairs of trunks, sagging, catching the light; thicker near the dens
//  - silk-wrapped bundles hanging in some of them (something was caught)
//  - clusters of egg sacs stuck to trunks near the dens
//  - big wrapped carcasses at the den mouths
import * as THREE from 'three';
import { PLACES, CABIN } from './Layout.js';
import { groundHeight } from './Terrain.js';

function rand(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

let webTex = null;
function webTexture() {
  if (webTex) return webTex;
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d'), r = rand(5);
  g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 1.2;
  const cx = N * (0.42 + r() * 0.16), cy = N * (0.38 + r() * 0.16);
  const spokes = 22;
  const ends = [];
  for (let i = 0; i < spokes; i++) {
    const a = i / spokes * Math.PI * 2 + (r() - 0.5) * 0.15;
    ends.push(a);
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * N, cy + Math.sin(a) * N); g.stroke();
  }
  // the spiral, broken in places (an old web)
  g.lineWidth = 0.9;
  for (let t = 0.6; t < 26; t += 0.035) {
    if (r() < 0.02) continue;
    const rr = 6 + t * 9.5, a = t * Math.PI * 2 / 1.0;
    const x0 = cx + Math.cos(a) * rr, y0 = cy + Math.sin(a) * rr;
    const x1 = cx + Math.cos(a + 0.22) * (rr + 0.3), y1 = cy + Math.sin(a + 0.22) * (rr + 0.3);
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
  }
  // torn strands hanging loose
  for (let i = 0; i < 8; i++) {
    const x = r() * N, y = r() * N;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + (r() - 0.5) * 40, y + 60, x + (r() - 0.5) * 20, y + 120 + r() * 80); g.stroke();
  }
  webTex = new THREE.CanvasTexture(c);
  webTex.colorSpace = THREE.SRGBColorSpace;
  webTex.anisotropy = 4;
  return webTex;
}

export function buildProps({ trees, quality, env }) {
  const group = new THREE.Group();
  group.name = 'props';
  const R = rand(9001);
  const dens = PLACES.dens;
  const nearDen = (x, z) => Math.min(...dens.map((d) => Math.hypot(x - d.x, z - d.z)));

  // ---------------------------------------------------------------- webs between trunks
  const webs = [];
  const big = trees.filter((t) => t.s > 0.6 && Math.hypot(t.x, t.z) > 12);
  const grid = new Map();
  for (const t of big) { const k = `${Math.floor(t.x / 8)},${Math.floor(t.z / 8)}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); }
  const want = quality.level >= 2 ? 140 : 80;
  for (let tries = 0; webs.length < want && tries < 6000; tries++) {
    const a = big[Math.floor(R() * big.length)];
    const dd = nearDen(a.x, a.z);
    if (dd > 45 && R() < 0.75) continue;                        // most of them near the dens
    const gx = Math.floor(a.x / 8), gz = Math.floor(a.z / 8);
    let b = null;
    for (let i = -1; i <= 1 && !b; i++) for (let j = -1; j <= 1 && !b; j++) {
      for (const c of grid.get(`${gx + i},${gz + j}`) || []) {
        const d = Math.hypot(c.x - a.x, c.z - a.z);
        if (c !== a && d > 2.2 && d < 5.5 && R() < 0.3) { b = c; break; }
      }
    }
    if (!b) continue;
    webs.push([a, b]);
  }
  const pos = [], uv = [], idx = [];
  const hangers = [];
  for (const [a, b] of webs) {
    const y0 = Math.min(groundHeight(a.x, a.z), groundHeight(b.x, b.z));
    const lo = 0.6 + R() * 1.2, hi = lo + 1.6 + R() * 2.2;
    // pull the corners in to the bark (about the trunk's radius) so the silk meets the wood
    const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
    const ra = 0.3 * a.s, rb = 0.3 * b.s;
    const ax = a.x + ux * ra, az = a.z + uz * ra, bx = b.x - ux * rb, bz = b.z - uz * rb;
    const o = pos.length / 3, N = 6;
    for (let i = 0; i <= N; i++) {
      const t = i / N, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      const sag = Math.sin(t * Math.PI) * (0.25 + R() * 0.1);
      const bow = Math.sin(t * Math.PI) * (R() - 0.5) * 0.3;     // the wind bellies it a little
      pos.push(x - uz * bow, y0 + lo + sag * 0.5, z + ux * bow, x - uz * bow, y0 + hi - sag, z + ux * bow);
      uv.push(t, 0, t, 1);
    }
    for (let i = 0; i < N; i++) { const q = o + i * 2; idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
    if (R() < 0.3) hangers.push([(ax + bx) / 2, y0 + (lo + hi) / 2, (az + bz) / 2]);
  }
  const webGeo = new THREE.BufferGeometry();
  webGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  webGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  webGeo.setIndex(idx);
  webGeo.computeVertexNormals();
  const webMat = new THREE.MeshStandardMaterial({ map: webTexture(), alphaMap: webTexture(), transparent: true, depthWrite: false,
    side: THREE.DoubleSide, color: 0xd8d8d0, roughness: 0.35, envMap: env, envMapIntensity: 1.2, opacity: 0.7 });
  const webMesh = new THREE.Mesh(webGeo, webMat);
  webMesh.name = 'webs';
  group.add(webMesh);

  // ---------------------------------------------------------------- wrapped bundles hanging in the webs
  const silk = new THREE.MeshStandardMaterial({ color: 0xcfcabb, roughness: 0.75, envMap: env, envMapIntensity: 0.5 });
  const cocoonGeo = (() => {
    const pts = [];
    for (let i = 0; i <= 16; i++) { const t = i / 16; pts.push(new THREE.Vector2(Math.sin(t * Math.PI) ** 0.8 * 0.22 * (1 + 0.25 * Math.sin(t * 9)), -t * 0.9)); }
    const g = new THREE.LatheGeometry(pts, 10);
    const p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {                         // lumpy, as if wrapped round something
      v.fromBufferAttribute(p, i);
      const n = 1 + 0.18 * Math.sin(v.y * 23 + Math.atan2(v.z, v.x) * 3) + 0.1 * Math.sin(v.y * 7 - v.x * 9);
      p.setXYZ(i, v.x * n, v.y, v.z * n);
    }
    g.computeVertexNormals();
    return g;
  })();
  const cocoons = new THREE.InstancedMesh(cocoonGeo, silk, Math.max(1, hangers.length));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), at = new THREE.Vector3();
  hangers.forEach(([x, y, z], i) => {
    const s = 0.7 + R() * 0.9;
    e.set((R() - 0.5) * 0.3, R() * 6, (R() - 0.5) * 0.3);
    cocoons.setMatrixAt(i, m4.compose(at.set(x, y + 0.4 * s, z), q.setFromEuler(e), sc.set(s, s, s)));
  });
  cocoons.count = hangers.length; cocoons.castShadow = true; cocoons.receiveShadow = true; cocoons.name = 'cocoons';
  group.add(cocoons);

  // ---------------------------------------------------------------- egg sacs on trunks near the dens
  const sacGeo = new THREE.SphereGeometry(0.1, 10, 8);
  const sacMat = new THREE.MeshStandardMaterial({ color: 0xc9bf8f, roughness: 0.45, envMap: env, envMapIntensity: 0.8 });
  const sacs = [];
  for (const t of big) {
    if (nearDen(t.x, t.z) > 32 || R() > 0.35) continue;
    const y0 = groundHeight(t.x, t.z), a = R() * 6.28, h = 0.4 + R() * 1.6, n = 6 + Math.floor(R() * 14);
    const rr = 0.3 * t.s;
    for (let k = 0; k < n; k++) {
      const aa = a + (R() - 0.5) * 0.9, hh = h + (R() - 0.5) * 0.45;
      sacs.push([t.x + Math.cos(aa) * (rr + 0.06), y0 + hh, t.z + Math.sin(aa) * (rr + 0.06), 0.6 + R() * 0.8]);
    }
  }
  const sacIM = new THREE.InstancedMesh(sacGeo, sacMat, Math.max(1, sacs.length));
  sacs.forEach(([x, y, z, s], i) => sacIM.setMatrixAt(i, m4.compose(at.set(x, y, z), q.identity(), sc.set(s, s * 1.25, s))));
  sacIM.count = sacs.length; sacIM.receiveShadow = true; sacIM.name = 'eggSacs';
  group.add(sacIM);

  // ---------------------------------------------------------------- wrapped carcasses at the den mouths
  const carcassGeo = cocoonGeo.clone().rotateZ(Math.PI / 2).scale(2.6, 1.5, 1.7);
  for (const d of dens) {
    for (let k = 0; k < 2; k++) {
      const a = d.rot + (R() - 0.5) * 1.4, r = 6 + R() * 4;
      const x = d.x + Math.sin(a) * r, z = d.z + Math.cos(a) * r;
      const m = new THREE.Mesh(carcassGeo, silk);
      m.rotation.y = R() * 6;
      // settle it on the lowest ground under its length (it is about 2.4 m long)
      const cx = Math.cos(m.rotation.y) * 1.2, cz = -Math.sin(m.rotation.y) * 1.2;
      const y = Math.min(groundHeight(x, z), groundHeight(x + cx, z + cz), groundHeight(x - cx, z - cz));
      m.position.set(x, y + 0.08, z);
      m.castShadow = m.receiveShadow = true; m.name = 'carcass';
      m.userData.grounded = true;
      group.add(m);
    }
  }
  return { group, counts: { webs: webs.length, cocoons: hangers.length, sacs: sacs.length } };
}
