// Headless look-around: one browser, many camera spots and times of day, one PNG each. Never opens a window.
// Usage: node tools/views.mjs [outDir=shots/views] [--only=a,b] [--quality=high] [--mobile]
// Each view puts the player at a spot, turns the head, sets the phase of the day, waits, and saves <outDir>/<name>.png.
import { chromium } from 'playwright';
import { watchdog } from './watchdog.mjs';
import { startServer } from './serve.mjs';
import fs from 'node:fs';

const args = process.argv.slice(2);
const outDir = args.find((a) => !a.startsWith('--')) || 'shots/views';
const only = (args.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const quality = (args.find((a) => a.startsWith('--quality=')) || '--quality=high').slice(10);
const mobile = args.includes('--mobile');

// x, z: where you stand; yaw: 0 looks north (-z), PI/2 looks west; pitch: + looks up; phase/t: time of day
export const VIEWS = {
  cabin:   { x: 14, z: 12, yaw: 0.85, pitch: 0.02, phase: 'day', t: 120 },
  forest:  { x: 6, z: -24, yaw: 0.3, pitch: 0.05, phase: 'day', t: 120 },
  meadow:  { x: 20, z: -4, yaw: -1.4, pitch: 0.0, phase: 'day', t: 120 },
  creek:   { x: -14, z: 4, yaw: 0.2, pitch: -0.25, phase: 'day', t: 120 },
  ground:  { x: -2, z: 22, yaw: 2.6, pitch: -0.45, phase: 'day', t: 120 },
  far:     { x: 4, z: -40, yaw: -0.4, pitch: 0.12, phase: 'day', t: 120 },
  tower:   { x: 80, z: -78, yaw: 0.1, pitch: 0.25, phase: 'day', t: 120 },
  porch:   { x: 2.5, z: 12.5, yaw: 0.0, pitch: 0.05, phase: 'day', t: 120 },
  shed:    { x: 33, z: 44, yaw: -2.2, pitch: 0.0, phase: 'day', t: 120 },
  truck:   { x: 18, z: 90, yaw: -2.6, pitch: 0.0, phase: 'day', t: 120 },
  den:     { x: -66, z: 24, yaw: 2.3, pitch: 0.05, phase: 'day', t: 120 },
  web:     { x: -65, z: 3.5, yaw: 0.0, pitch: 0.1, phase: 'day', t: 120 },
  bush:    { x: 9, z: -18, yaw: 0.0, pitch: -0.1, phase: 'day', t: 120 },
  dusk:    { x: 14, z: 12, yaw: 0.85, pitch: 0.05, phase: 'dusk', t: 40 },
  night:   { x: 6, z: 9, yaw: 0.6, pitch: 0.0, phase: 'night', t: 5, light: true },
  inside:  { x: 0, z: 0.8, yaw: 0, pitch: -0.05, phase: 'night', t: 5 },
  lantern: { x: 1.5, z: 2.5, yaw: -0.9, pitch: -0.15, phase: 'night', t: 5 },
};

const names = Object.keys(VIEWS).filter((n) => !only.length || only.includes(n));
const dog = watchdog(180 + names.length * 100, 'views');
const port = 8200 + Math.floor(Math.random() * 500);
const server = await startServer(port);
const browser = await chromium.launch({ headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
dog.browser = browser;
const ctx = await browser.newContext(mobile
  ? { viewport: { width: 844, height: 390 }, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true }
  : { viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
let errors = 0;
page.on('console', (m) => { if (m.type() === 'error') { console.log(`[error] ${m.text()}`); errors++; } });
page.on('pageerror', (e) => { console.log('[pageerror]', e.message); errors++; });
await page.goto(`http://localhost:${port}/index.html?mute=1&autostart=1&mode=survival&quality=${quality}`);
await page.waitForFunction(() => window.game?.state === 'playing', null, { timeout: 90000 });
await page.waitForTimeout(3000);
fs.mkdirSync(outDir, { recursive: true });
for (const n of names) {
  const v = VIEWS[n];
  await page.evaluate((v) => {
    const g = window.game, p = g.player, c = g.survival?.cycle;
    if (c) { if (c.phase !== v.phase) c.begin(v.phase); c.t = v.t; }
    if (g.spiders?.clear) g.spiders.clear();
    p.canLeave = true;
    p.position.set(v.x, p.position.y, v.z); p.yaw = v.yaw; p.pitch = v.pitch;
    if (g.flashlight && !!g.flashlight.on !== !!v.light) g.flashlight.toggle?.();
  }, v);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${outDir}/${n}.png`, timeout: 90000 });
  console.log('saved', `${outDir}/${n}.png`);
}
await browser.close();
server.close();
process.exit(errors ? 1 : 0);
