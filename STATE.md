# State

**Where we are:** the visual pass is merged (2026-11-28). The cabin now sits in a crater about 290 m across, ringed by
cliffs, with places to find: four sheds, a ranger watchtower, a convoy truck on the old road, a fenced lab in the
north, two den mouths, the breach in the west cliff, a hunter's camp, falls and a pond. The ground, trees, sky, sun,
fog, rain and weather are new, and Settings → Graphics has low / medium / high / ultra, applied at once.
Survival S0 and S1 are done; S2 (what the places give, the map, the workbench) is next.

**Next:** walk the crater by day and at night on high and ultra, and tell me what looks wrong or flat. Then either
finish the visual pass (the cabin's furniture, the shotgun and flare models) or go on to S2.

**Open with you (guesses stay guesses until you confirm; my recommendation in brackets):**
- Weather by day: day 1 clear, then clear / overcast / drizzle at random; every night rains. (Keep.)
- Where the places stand (`js/world/Layout.js` PLACES): lab far north, tower north-east, truck south, three sheds,
  two dens. (Move any you like; the placement tool does not cover them yet.)
- The cliffs replace the old 58 m limit; pickups still lie within 50 m of the cabin. (Keep for now; S2 spreads them.)
- Phones: low draws far trees only to 70 m and has a thicker day haze to hide it. (Check on a real phone.)
- S1 numbers, Waves breaks, death rules, clock position, two-room cabin: still as listed in the last hand-off.

**Seen, not fixed:** foliage cards look flat right up against your face; meadow grass is stiff card tufts; sheds and
the lab are simple boxes up close; wetness darkens the ground only (not wood or rock yet).

**Tools:** `npm test` (now also checks the cliffs and a live level switch); `node tests/brightness.mjs`;
`node tests/fistbot.mjs`; `dev/place.html`. `?quality=low|medium|high|ultra`. `?debug=1`: **T** skips the day.
