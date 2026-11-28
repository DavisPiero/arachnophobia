# ARACHNOPHOBIA — project rules

First-person horror in the browser: a wooden cabin at night, three windows, mutant spiders outside.
Read `SPEC.md` (what makes it good, what is not in yet), `SURVIVAL.md` (the plan for the survival mode), `STATE.md` (where we are) and `HANDOFF.md` (last session's note) before starting work.

## Hard rules

- **No build step.** Plain HTML/CSS/JS ES modules. Three.js comes from jsDelivr, pinned to `three@0.170.0`
  through the import map in `index.html` (and in each `dev/*.html` page). Bump the version in all of them at once.
- **Relative paths only** (`./js/...`), so the game runs from GitHub Pages under `/arachnophobia/`.
- **Assets come from Blender generator scripts** (`blender/`, run with `npm run assets`) or from hand-made `.blend` files in
  `blender/source/`, exported as `.glb` to `assets/models/`. Generators may layer **CC0** photo-scanned texture sets
  (ambientCG, fetched by `node tools/fetch-textures.mjs` into git-ignored `blender/textures/`, listed in
  `blender/textures.md`); only the baked results are committed. Every loaded asset keeps a code-made fallback behind the
  same function name, so a missing or broken file never breaks the game. Sounds are still synthesised for now.
- **Shared positions live in `js/world/Layout.js`** (the ones the placement tool moves come from `js/world/placement.js`). Never hard-code cabin, window, table or route positions elsewhere.
- **Tuning numbers live in `js/core/Config.js`.** Ammo, damage, speeds, wave sizes.
- **Mobile is first-class.** Every feature must work with touch controls and on the `low` quality tier.
- **Mute when testing.** Use `?mute=1`. Never leave a server or browser running. Screenshots go to `shots/` (git-ignored) via `node tools/shot.mjs`.
- **Reference images stay private.** `reference/` is git-ignored; some images are other people's work.

## Commands

- `npm start` — local server at http://localhost:8173
- `npm run assets` — rebuild every `.glb` from the Blender generators (Blender runs in the background, no window)
- `npm test` — headless smoke test (desktop + phone viewport), fails on console errors
- `node tools/shot.mjs "index.html?mute=1&autostart=1" shots/x.png [--mobile] [--wait=ms] [--eval=js]`
- `node tools/poses.mjs [shots/poses] [--mobile] [--only=hip,aim,fists,punch,shotgun,flare,flarelit,...]` — every first-person pose in one headless session
- `node tests/fistbot.mjs [waves=2] [easy|normal|hard]` — a bot plays the fists-only start fast (steps the clock itself)
- `dev/place.html` (with `npm start`) — placement tool: drag the table, clock and lantern; Save writes `js/world/placement.js`
- `Blender -b --factory-startup -P blender/tools/bake_textures.py` — bake the CC0 photo sets the game loads at run time (ground, bark, roofs, places) into `assets/textures/`
- `ASSET_FAST=1 npm run assets <name>` — quick small bake for iterating on shapes (never commit a fast build)
- Blender check tools (run with `Blender -b --factory-startup -P <tool> -- ...`): `blender/tools/viewmodel.py hip|aim|axe|arm_<name>`
  (studio-lit render of the first-person layout, to `shots/`), `blender/tools/clipcheck.py` (does any hand pass through the rifle?)

URL switches: `mute=1`, `autostart=1` (skip the start screen), `menu=1` (straight to the 3D main menu), `mode=waves|survival` (with autostart; default survival), `quality=low|medium|high|ultra`, `debug=1` (stats + free keys; G unlocks every weapon, N ends the wave, T skips to the end of the day, dusk or dawn), `assets=0` (code-made models).

## Layout of the code

```
js/core     Game state machine, config, quality tier, event bus, asset loader
js/world    Layout (shared positions, the crater, places, paths), cabin, forest, terrain, vegetation, places, weather, fog, sky, lighting
js/spiders  Spider models and leg rig, types, AI, waves
js/player   Movement/camera/health, weapon, ammo table
js/systems  Window visibility + damage, red eyes
js/audio    Audio engine (3D positional), synthesised sound bank, spider voices, ambience director
js/input    Keyboard/mouse and touch controls behind one Input interface
js/fx       Post-processing (grain, chromatic aberration, vignette)
js/ui       HUD and menus
dev/        Stand-alone viewers: spiders, world, sound board
blender/    Asset generators (Python, run headless), shared helpers, hand-made sources
assets/     Exported .glb models and the parameter files shared by Blender and the game
```

## Out of scope for now (but wanted later — do not treat as rejected)

More weapons, crouch, score, story, recorded audio. See SPEC.md "Later". The day cycle, the crater, gathering,
upgrades and saves are planned in `SURVIVAL.md` (steps S1–S4): build a step only when the user starts it.
