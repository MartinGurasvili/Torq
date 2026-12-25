# Drive asset ledger

Record date: 24 December 2026. Local prototype only. No Over the Hill asset is used.

Each shipped drive file is listed with source and licence. CC0 waives copyright only and does not grant vehicle trademarks. Bracken is owner-supplied and approved for this prototype.

## Hero vehicle

| File | Source | Licence | Notes |
|---|---|---|---|
| `public/game/bracken.glb` | Owner upload `Bracken.glb`, meshopt-compressed for the play bundle | Modified version of a model the owner purchased on Sketchfab. Not covered by any open licence for reuse | Geometry, proportions and materials preserved. Nodes: `Wheel_FL`, `Wheel_FR`, `Wheel_RL`, `Wheel_RR`, `Spare`, `Bracken_Body`. Units metres, front +Z. About 36k drawn triangles as supplied. |

## Environment and traffic

| File | Source | Licence | Notes |
|---|---|---|---|
| `public/game/pine.glb` | Tevy Scots Pine LOD2, https://tevy.dev/models/scots-pine | CC0 1.0 | Highland, pine and rocky biomes |
| `public/game/pine-snow.glb` | Tevy Snowy Scots Pine LOD2, https://tevy.dev/models/snowy-pine | CC0 1.0 | Alpine biome |
| `public/game/boulder.glb` | Tevy Granite Boulder LOD2, https://tevy.dev/models/granite-boulder | CC0 1.0 | Rocky and alpine rock |
| `public/game/rocks.glb` | Tevy Mossy Granite Rocks LOD2, https://tevy.dev/models/mossy-rocks | CC0 1.0 | Highland and pine verge |
| `public/game/peak.glb` | Tevy Alpine Mountain Peak LOD2, https://tevy.dev/models/mountain-peak | CC0 1.0 | Distant peaks |
| `public/game/traffic.glb` | Tevy Mid-Size SUV LOD2, https://tevy.dev/models/suv | CC0 1.0 | Unbadged traffic only, not the hero car |
| `public/game/tex/asphalt.ktx2` | Tevy Worn Asphalt colour 1K | CC0 1.0 | Road |
| `public/game/tex/snow.ktx2` | Tevy Fresh Snow colour 1K | CC0 1.0 | Ice and alpine road |
| `public/game/basis/*` | Three.js Basis Universal transcoder | three.js MIT | Required to decode KTX2 |

Candidate copies and publisher notes live in the project store under `internal/asset-candidates/unbranded/`. Tevy does not publish modelling method; files were accepted from the publisher CC0 dedication and pinned hashes.

## Not shipped

Kenney packs, Poly Haven film trees, Defender or other maker lookalikes, and any Over the Hill mesh, texture, HUD or audio.

Cliff LOD2, extra 1K ground maps and the Tevy 1K sky stills were held back so the first playable bundle can stay inside 3 MiB compressed. The sky stills also include a black ground hemisphere that mapped as a close wall on the chase camera. The drive uses a warm graded sky instead. Rocky ground uses boulders, mossy rocks and graded colour.

## Runtime rules

- Poster and shop load with zero game bytes. Bracken, scenery, Three and the sim load only after Drive.
- Visual wheel spin, steer, suspension, pitch and roll never feed the sim.
- Phone DPR is capped at 1.5. Quality cuts instance counts and shadow size only.
