// Loads the baked photo textures in assets/textures/ (made by blender/tools/bake_textures.py).
// Every texture comes back at once with a flat placeholder, and fills in when its file arrives, so a missing or
// broken file never breaks the game: the surface just keeps the placeholder colour.
//   tex(key, kind, opts)       one 2D texture: kind 'c' colour, 'n' normal, 'm' rough/AO/height
//   texArray(keys, kind, size) several sets stacked into one texture array (the terrain's layers)
//   retier(quality)            swap colour textures to 2K on ultra (and back) while playing
import * as THREE from 'three';

const BASE = './assets/textures/';
const BIG = new Set(['litter', 'moss', 'grass', 'mud', 'dirt', 'rock', 'gravel', 'leaves', 'bark']); // have a 2K colour file
const PLACEHOLDER = { c: [110, 100, 90, 255], n: [128, 128, 255, 255], m: [204, 255, 128, 255] };
const live = [];   // colour textures that can change resolution
let maxAniso = 8, capAniso = 8, wantBig = false;

export function initTexLoader(renderer, quality) {
  capAniso = renderer.capabilities.getMaxAnisotropy();
  maxAniso = Math.min(capAniso, quality.aniso || 4);
  wantBig = quality.texRes >= 2048;
}

function fileFor(key, kind, big) {
  if (key === 'fence' && kind === 'c') return `${BASE}fence_c_1k.png`;
  if (key === 'foliage') return `${BASE}foliage_${kind}_${big && kind === 'c' ? '2k' : '1k'}.png`;
  if (key === 'treecards') return `${BASE}treecards_c_1k.png`;
  return `${BASE}${key}_${kind}_${big && kind === 'c' && BIG.has(key) ? '2k' : '1k'}.jpg`;
}

const imgCache = new Map();
function loadImage(url) {
  if (!imgCache.has(url)) {
    imgCache.set(url, new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => { imgCache.delete(url); reject(new Error('missing ' + url)); };
      img.src = url;
    }));
  }
  return imgCache.get(url);
}

function flat(rgba) {
  const t = new THREE.DataTexture(new Uint8Array(rgba), 1, 1);
  t.needsUpdate = true;
  return t;
}

/** A tiling 2D texture. opts: { repeat: [u, v] }. */
export function tex(key, kind = 'c', opts = {}) {
  const t = new THREE.Texture();
  t.image = flat(PLACEHOLDER[kind]).image;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = kind === 'c' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = maxAniso;
  if (opts.repeat) t.repeat.set(...opts.repeat);
  t.userData = { key, kind, big: false };
  t.needsUpdate = true;
  fill(t, wantBig);
  if (kind === 'c' && BIG.has(key)) live.push(t);
  return t;
}

function fill(t, big) {
  const { key, kind } = t.userData;
  loadImage(fileFor(key, kind, big)).then((img) => {
    t.image = img; t.userData.big = big; t.needsUpdate = true;
  }).catch(() => { /* keep the placeholder */ });
}

/**
 * Several sets as one texture array (layer i = keys[i]), all at size x size. Resolves when every layer is in;
 * layers whose file is missing stay a flat placeholder colour.
 */
export async function texArray(keys, kind, size) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const data = new Uint8Array(size * size * 4 * keys.length);
  const imgs = await Promise.all(keys.map((k) => loadImage(fileFor(k, kind, size >= 2048)).catch(() => null)));
  imgs.forEach((img, i) => {
    if (img) {
      ctx.drawImage(img, 0, 0, size, size);
      data.set(ctx.getImageData(0, 0, size, size).data, i * size * size * 4);
    } else {
      const p = PLACEHOLDER[kind];
      for (let j = 0; j < size * size; j++) data.set(p, (i * size * size + j) * 4);
    }
  });
  const t = new THREE.DataArrayTexture(data, size, size, keys.length);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = maxAniso;
  t.colorSpace = kind === 'c' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

/** A small flat array to draw with until texArray() resolves. */
export function placeholderArray(keys, kind, colours) {
  const data = new Uint8Array(4 * keys.length);
  keys.forEach((k, i) => data.set(colours?.[i] || PLACEHOLDER[kind], i * 4));
  const t = new THREE.DataArrayTexture(data, 1, 1, keys.length);
  t.colorSpace = kind === 'c' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

/** Quality changed: ultra uses the 2K colour files. */
export function retier(quality) {
  maxAniso = Math.min(capAniso, quality.aniso || 4);
  const big = quality.texRes >= 2048;
  if (big === wantBig) return;
  wantBig = big;
  for (const t of live) fill(t, big);
}
