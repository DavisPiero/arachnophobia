# Hand-off

*Session of 2026-11-28 (overhaul, branch `claude/overhaul`, NOT merged; stopped at the usage limit).*

## Done (each stage committed)
- Stage 0: `tools/views.mjs` (many camera spots in one headless run), `tools/grid.mjs`, `tools/gapcheck.mjs`; places stand on their whole footprint; level pads under places.
- Stage 1: always-overcast grey sky, thick day fog (`Config.day.fogDensity` 0.021), mist days, shorter draw distances; hands and weapons lit by the world (`js/player/ViewLight.js`). Fixed a NaN fog bug from the new mist value.
- Stage 2: softer ground layer edges; new creek (`js/world/Water.js`): varying width and depth, flowing water, shallows, foam, stones.
- Stage 3: 4 tree shapes per species, denser crossed sprigs, juniper bushes, per-tree tint and lean, grass as real blades, plants bend away from you.
- Stage 4: log-cabin shell with a stone foundation, bevelled places, rebuilt truck, webs, cocoons, egg sacs, carcasses (`js/world/Props.js`), foliage dissolves near your face.
- Stage 5 (part): Blender shotgun and flare (`blender/generators/shotgun.py`), loaded in `ViewModel.useShotgunModel`.

## Not done
- Shotgun: the barrels did not show in the hip pose screenshot. Their geometry checks out in local space; still to find out why.
- Spiders' geometry pass, sheds/lab/tower rebuilds, rocks.
- Stage 7: `npm test`, `node tests/brightness.mjs`, speed on low/phone, a play-through. None of these has been run on this branch.
- STATE.md, SPEC.md, DECISIONS.md not updated yet.
