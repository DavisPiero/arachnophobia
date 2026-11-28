# Hand-off

*Session of 2026-11-28 (overhaul). Replaces any earlier note.*

## Repo state
- `claude/overhaul` merged into `main` and pushed (user: "push automatically when done").
- `npm test` passes (desktop and phone). `node tests/brightness.mjs` passes (low outside 9.9 against 10: tight).
  `node tools/gapcheck.mjs`: nothing floats. Checked headless with screenshots by day, dusk, night and inside. Not played by hand.

## What was built (new files)
- `js/player/ViewLight.js`: hands and weapons lit by the world's lights each frame.
- `js/world/Water.js`: the creek (ribbon, depth-based colour, foam, stones). `js/world/Props.js`: webs, cocoons, egg sacs, carcasses.
- `blender/generators/shotgun.py`: shotgun and flare. `places.py`: `cabin_shell` (log walls, stone foundation), bevels on every place, new truck.
- `trees.py`: variants with styles, crossed sprigs, bushes. `tools/views.mjs`, `tools/grid.mjs`, `tools/gapcheck.mjs`.
- Changed: Sky.js (overcast), Weather.js (no clear days), Lighting.js and Config (fog), Terrain.js (blending, creek channel),
  Layout.js (level pads under places), Vegetation.js (12 shapes, tint, lean, blades, bushes, bending, near-face dissolve).

## Known weak spots
- Not done: sheds, tower and lab rebuilds; rocks; spiders' geometry pass (to be shown to the user before any change).
- Shotgun aim pose: the left sleeve hides most of the barrels.
- Headless renders are slow (about a minute a view on high); real frame rates are unmeasured.
