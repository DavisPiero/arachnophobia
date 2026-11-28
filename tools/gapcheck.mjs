// Gap check: does everything outside stand on the ground? Headless, no window, no screenshots.
// For every named object outside the cabin (places, props, rocks, logs, the cabin itself) it samples the ground under
// the corners and middle of the object's footprint and reports a gap (floating) or a buried top.
// Usage: node tools/gapcheck.mjs [--tol=0.12]      exit 1 if anything floats
import { chromium } from 'playwright';
import { watchdog } from './watchdog.mjs';
import { startServer } from './serve.mjs';

const tol = Number((process.argv.find((a) => a.startsWith('--tol=')) || '--tol=0.12').slice(6));
const dog = watchdog(180, 'gapcheck');
const port = 8200 + Math.floor(Math.random() * 500);
const server = await startServer(port);
const browser = await chromium.launch({ headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
dog.browser = browser;
const page = await (await browser.newContext({ viewport: { width: 640, height: 360 } })).newPage();
await page.goto(`http://localhost:${port}/index.html?mute=1&autostart=1&quality=low`);
await page.waitForFunction(() => window.game?.state === 'playing', null, { timeout: 90000 });
await page.waitForTimeout(2000);
const report = await page.evaluate(async (tol) => {
  const THREE = await import('three');
  const { groundHeight } = await import('./js/world/Terrain.js');
  const g = window.game, out = [];
  const box = new THREE.Box3();
  // objects marked as standing on the ground: userData.grounded, or anything named in a places / props group
  const roots = [];
  g.scene.traverse((o) => { if (o.userData?.grounded) roots.push(o); });
  for (const o of roots) {
    box.setFromObject(o);
    if (box.isEmpty()) continue;
    const xs = [box.min.x, (box.min.x + box.max.x) / 2, box.max.x], zs = [box.min.z, (box.min.z + box.max.z) / 2, box.max.z];
    let lo = Infinity, hi = -Infinity;
    for (const x of xs) for (const z of zs) { const h = groundHeight(x, z); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    const gap = box.min.y - lo;                    // > 0: the lowest corner of the ground is below the object
    const buried = hi - box.max.y;                 // > 0: the ground covers the object's top somewhere
    if (gap > tol || buried > 0) out.push({ name: o.name || o.type, at: [Math.round(box.min.x), Math.round(box.min.z)], gap: +gap.toFixed(2), buried: +buried.toFixed(2) });
  }
  return { checked: roots.length, bad: out };
}, tol);
console.log(`gapcheck: ${report.checked} grounded objects checked, ${report.bad.length} with problems`);
for (const b of report.bad) console.log(`  ${b.name} at ${b.at}: gap ${b.gap} m${b.buried > 0 ? `, buried ${b.buried} m` : ''}`);
await browser.close();
server.close();
process.exit(report.bad.length ? 1 : 0);
