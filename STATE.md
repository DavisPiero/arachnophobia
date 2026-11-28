# State

**Where we are:** the overhaul is merged (2026-11-28). By day the sky is always grey and overcast with thick fog. The
hands and weapons take the world's light. The ground blends without hard lines, the creek is rebuilt, the trees come in
12 shapes with denser crowns, grass is real blades, and plants bend as you walk through. The cabin is a log cabin
outside on a stone foundation. Webs, cocoons and egg sacs lie near the dens. The shotgun and flare are Blender models.
Survival S0 and S1 are done; S2 (what the places give, the map, the workbench) is next.

**Next:** walk the crater by day and night and say what still looks wrong. Then either the rest of the visual work
(sheds, tower, lab, rocks, spiders' geometry) or S2.

**Open with you (guesses stay guesses until you confirm; my recommendation in brackets):**
- Fog strength by day, the greys of the sky, the grass green. (Look and tell me; one number each in Config/Vegetation.)
- How far branches bend (about 1.4 m around you). (Keep.)
- Webs, cocoons, egg sacs: how many and where (mostly near the dens). (Keep.)
- trees.glb is ~7.6 MB, slower to load on phones. (Check on a real phone.)
- The shotgun when aiming: the left sleeve covers most of the barrels (the pose it borrows from the rifle). (Fix in a later pass.)

**Seen, not fixed:** saplings crowd some paths; sheds, tower and lab are still simple boxes (now with soft edges);
the spiders' geometry pass is not done.

**Tools:** `npm test`; `node tests/brightness.mjs`; `node tools/views.mjs [dir] --only=cabin,creek,... --quality=high`
(many camera spots in one headless run); `node tools/grid.mjs out.jpg a.png b.png`; `node tools/gapcheck.mjs`
(anything floating). `?debug=1`: **T** skips the day.
