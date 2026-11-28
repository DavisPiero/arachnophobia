# Texture sources

The generators layer these photo-scanned texture sets into the rifle, axe, hands and legs, then bake the result into
each asset's own textures. Only the baked results (`assets/models/*.glb`) are committed; the sets themselves live in
git-ignored `blender/textures/` and are fetched with `node tools/fetch-textures.mjs`.

All from [ambientCG](https://ambientcg.com), licence **CC0 1.0** (public domain: free for any use, no attribution needed).

| Set | Used for |
|---|---|
| Wood026 | walnut: rifle stock and forend |
| Wood058 | hickory: axe handle |
| Metal046B | worn dark steel: rifle bluing, bolt, axe edge |
| Metal038 | forged iron: axe head |
| Rubber004 | butt pad, glove knuckle guard, boot soles |
| Leather026 | black leather: boots, belt |
| Leather032 | dark olive leather: glove palms |
| Fabric039 | dark synthetic fabric: glove backs |
| Fabric079 | ribbed knit: glove and sleeve cuffs |
| Fabric063 | olive canvas: trousers, jacket, sleeves |
| Ground051 | mud and grime |

## Run-time sets (visual pass, 2026-11-28)

These are baked by `blender/tools/bake_textures.py` into small JPGs in `assets/textures/` (`<key>_c` colour,
`_n` normal, `_m` roughness / ambient occlusion / height) and loaded by the game itself (`js/world/TexLoader.js`).

| Set | Key | Used for |
|---|---|---|
| Ground042 | litter | forest floor (the terrain's base layer) |
| Ground037 | moss | moss patches |
| Grass004 | grass | meadows and glades |
| Ground036 | mud | creek banks, the pond, puddles |
| Ground106 | dirt | paths, the road, the yard |
| Rock030 | rock | cliffs and steep ground, den mouths, the breach |
| Gravel040 | gravel | the road's crown, the lab yard |
| ScatteredLeaves009 | leaves | leaf drifts |
| Rock063 | mossrock | (spare) |
| Bark014 | bark | conifer trunks |
| Bark012 | deadbark | dead trees, stumps, logs |
| WoodSiding013 | shingles | roofs (the cabin, the sheds, the tower) |
| WoodSiding008 | siding | the cabin's outside walls, sheds |
| Planks037A | planks | sheds, the tower, crates, the porch |
| CorrugatedSteel005 | tin | tin roofs |
| Concrete042A | concrete | the lab |
| Fence007A | fence | the lab's chain-link fence (cut-out) |
| Rust009 | rust | the truck's chassis, barrels, roof vents |
| PaintedMetal006 | paint | the truck (tinted olive), the ammo tin |

The trees' foliage atlas and far cards (`foliage_*.png`, `treecards_c_1k.png`) are rendered by `blender/generators/trees.py`.
