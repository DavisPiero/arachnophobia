# Hand-off

*Session of 2026-11-28 (visual pass). Replaces any earlier note.*

## Repo state
- `claude/visual-pass` merged into `main` and pushed (user: "when you finish this task merge and push automatically").
- `npm test` passes on desktop and phone (two new checks: the cliffs stop you; the graphics level changes live).
  `node tests/brightness.mjs` passes (night darkness unchanged within its limits).
- Checked headless with screenshots: morning, noon, evening, night rain, inside at night, the truck, lab, tower,
  cabin outside, low vs ultra after a live switch. Not played by hand.

## What was built (new files)
- `js/core/Quality.js`: four levels; `setQualityTier()` applies one live (renderer, post effects, world).
- `js/world/Terrain.js`: the crater's ground mesh, eight photo layers in a texture array, splat map, slope rock,
  wetness and puddle ripples; `groundHeight`/`creekCenter` live here now (Forest re-exports them).
- `js/world/Vegetation.js`: Blender trees with near / middle / card levels, saplings, grass and ferns near the camera.
- `js/world/Places.js`: places from `places.glb`, their materials, what is solid, the pond and the falls.
- `js/world/Weather.js`: rain box, roof and canopy occlusion, splashes, eave drips, wetness, weather by day.
- `js/world/Fog.js`: replaces three.js fog in every shader (distance fog as before + pooling ground fog).
- `js/world/Sky.js`: sky dome and live reflections from one function. `js/fx/Atmos.js`: light in the air.
- `js/world/TexLoader.js`: photo textures from `assets/textures/` with placeholders.
- Blender: `generators/trees.py`, `generators/places.py`, `tools/bake_textures.py`.

## Known weak spots
- Not done from the plan: the cabin's furniture remodel, the shotgun and flare models.
- Ultra was judged on a headless GPU render only; real frame rates on a gaming PC are unmeasured.
- Spiders hunting outside do not avoid the new places' walls perfectly (they use the same obstacle grid, untested).
- Several old code paths in `Forest.js` (fallback trees, old shed, rocks) remain; the file is still long.
