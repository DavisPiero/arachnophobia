// Graphics quality: four levels (low, medium, high, ultra). Phones and tablets start on low, desktops on high;
// ultra is only ever picked by hand. ?quality=<level> in the URL wins over Settings → Graphics.
// The level can change while playing: setQualityTier() updates the shared Quality object in place and tells every
// listener (renderer, post effects, world) to apply it. Code that only reads Quality at build time picks the new
// numbers up the next time it builds (new spiders, for example).
import { Settings } from './Settings.js';
const params = new URLSearchParams(location.search);

export const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
export const TIER_NAMES = ['low', 'medium', 'high', 'ultra'];
const dpr = window.devicePixelRatio || 1;

// level: 0 low .. 3 ultra. Gameplay numbers (maxSpiders) never go above the old desktop value.
const TIERS = {
  low: {
    level: 0, pixelRatio: Math.min(dpr, 1.0),
    shadows: true, moonShadows: false, shadowMapSize: 512, sunShadowSize: 0, sunShadowRange: 0,
    treeDensity: 0.75, grassCount: 1200, fernDensity: 0.5, rainDrops: 900, splashes: 0,
    terrainRes: 120, texRes: 1024, aniso: 4, viewDistance: 115,
    lodNear: 8, lodMid: 18, cardRange: 75, dayFog: 1.35,
    msaa: 0, bloom: false, atmos: 0, fogNoise: false, rainOcclusion: false, puddles: false,
    envUpdate: 0, spiderDetail: 0, maxSpiders: 9, postFX: true,
  },
  medium: {
    level: 1, pixelRatio: Math.min(dpr, 1.25),
    shadows: true, moonShadows: true, shadowMapSize: 1024, sunShadowSize: 1024, sunShadowRange: 24,
    treeDensity: 0.62, grassCount: 4000, fernDensity: 0.75, rainDrops: 1800, splashes: 250,
    terrainRes: 220, texRes: 1024, aniso: 8, viewDistance: 135,
    lodNear: 22, lodMid: 55, cardRange: 120, dayFog: 1.15,
    msaa: 2, bloom: false, atmos: 1, fogNoise: true, rainOcclusion: true, puddles: true,
    envUpdate: 6, spiderDetail: 1, maxSpiders: 12, postFX: true,
  },
  high: {
    level: 2, pixelRatio: Math.min(dpr, 1.5),
    shadows: true, moonShadows: true, shadowMapSize: 1024, sunShadowSize: 2048, sunShadowRange: 34,
    treeDensity: 0.82, grassCount: 8000, fernDensity: 1, rainDrops: 3200, splashes: 600,
    terrainRes: 300, texRes: 1024, aniso: 8, viewDistance: 160,
    lodNear: 30, lodMid: 75, cardRange: 150, dayFog: 1,
    msaa: 4, bloom: true, atmos: 2, fogNoise: true, rainOcclusion: true, puddles: true,
    envUpdate: 3, spiderDetail: 1, maxSpiders: 14, postFX: true,
  },
  ultra: {
    level: 3, pixelRatio: Math.min(dpr, 2.0),
    shadows: true, moonShadows: true, shadowMapSize: 2048, sunShadowSize: 4096, sunShadowRange: 50,
    treeDensity: 1.0, grassCount: 16000, fernDensity: 1.4, rainDrops: 6500, splashes: 1400,
    terrainRes: 400, texRes: 2048, aniso: 16, viewDistance: 200,
    lodNear: 45, lodMid: 110, cardRange: 200, dayFog: 0.9,
    msaa: 4, bloom: true, atmos: 3, fogNoise: true, rainOcclusion: true, puddles: true,
    envUpdate: 1.5, spiderDetail: 1, maxSpiders: 14, postFX: true,
  },
};

/** The level 'auto' means on this device. */
export function autoTier() { return isTouch ? 'low' : 'high'; }
function resolve(name) { return TIERS[name] ? name : autoTier(); }

const start = resolve(params.get('quality') || Settings.quality);
export const Quality = { tier: start, ...TIERS[start] };
// the old two-tier code reads treeCount; keep it meaningful
Object.defineProperty(Quality, 'treeCount', { get() { return Math.round(1100 * this.treeDensity); }, enumerable: false });

const listeners = new Set();
export function onQualityChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/** Switch level now (no reload). name: 'auto' | 'low' | 'medium' | 'high' | 'ultra'. */
export function setQualityTier(name) {
  const tier = resolve(name);
  if (tier === Quality.tier) return false;
  const before = Quality.tier;
  Object.assign(Quality, { tier }, TIERS[tier]);
  for (const fn of listeners) {
    try { fn(Quality, before); } catch (e) { console.error('quality change failed', e); }
  }
  return true;
}
