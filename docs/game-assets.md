# Drive asset ledger

Record date: 24 December 2026. Local prototype only. No Over the Hill asset is used.

Each shipped drive file is listed with source and licence. CC0 waives copyright only and does not grant vehicle trademarks. Bracken is owner-supplied and approved for this prototype.

## Hero vehicle

| File | Source | Licence | Notes |
|---|---|---|---|
| `public/game/TORQ-90.glb` | User-supplied `TORQ-90.zip` → `TORQ-90.glb`, unchanged | Local prototype; verify redistribution rights before publishing. | Active preview and playable vehicle. Embedded textures, raised TORQ plate, rear ladder and four fitted wheel assemblies. |
| `public/game/defender-90.glb` | User-supplied `land-rover-defender-90-lowpoly.zip` → `source/Defender.blend` | Local prototype only; archive contains no redistribution licence. Verify rights before publishing. | Previous vehicle, not loaded. Blender 5.3, meshopt GLB, 58,577 triangles, +Z forward, `Defender_Body` and four centred wheel pivots. |
| `public/game/bracken.glb` | Owner upload `Bracken.glb`, meshopt-compressed for the play bundle | Modified version of a model the owner purchased on Sketchfab. Not covered by any open licence for reuse | Geometry, proportions and materials preserved. Nodes: `Wheel_FL`, `Wheel_FR`, `Wheel_RL`, `Wheel_RR`, `Spare`, `Bracken_Body`. Units metres, front +Z. About 36k drawn triangles as supplied. |

## Alpine pass

- `public/game/lago-disola.hdr` — [Lago di Sola](https://polyhaven.com/a/lago_disola), Poly Haven, CC0. 2K HDR sky and vehicle reflections.
- `public/game/fir_sapling.glb` — [Fir Sapling](https://polyhaven.com/a/fir_sapling), Poly Haven, CC0. Variant C, simplified and meshopt compressed; used on the hinged falling tree.
- `public/game/boulder_01.glb` — [Boulder 01](https://polyhaven.com/a/boulder_01), Poly Haven, CC0. Welded, simplified and meshopt compressed for roadside rocks and rockfalls.
- `public/game/eiger.webp` — cylindrical relief panorama rendered from [Terrarium elevation tiles](https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/2137/1445.png) for the Grindelwald region (z12, x2137–2140, y1445–1448). The driving route is fictional, not a surveyed road. [Terrain attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md): Europe terrain data produced using Copernicus data and information funded by the European Union - EU-DEM layers. Global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey. Global ETOPO1 terrain data U.S. National Oceanic and Atmospheric Administration.

## Environment and traffic

`public/game/coastal-sky.hdr` — [Poly Haven, Kloofendal 48d Partly Cloudy (Pure Sky)](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky), 1K HDR, CC0. Legacy coastal background; not loaded by the winter scene.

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

Kenney packs, Poly Haven film trees, and any Over the Hill mesh, texture, HUD or audio.

Cliff LOD2, extra 1K ground maps and the Tevy 1K sky stills were held back so the first playable bundle can stay inside 3 MiB compressed. The sky stills also include a black ground hemisphere that mapped as a close wall on the chase camera. The drive uses a shared HDR panorama with a procedural fallback. Rocky ground uses boulders, mossy rocks and graded colour.

## Rendering references and notices

`speedPipeline.ts` and `driveLook.ts` adapt radial sampling from [PixiJS Filters ZoomBlur](https://github.com/pixijs/filters/blob/main/src/zoom-blur/zoom-blur.frag) for Three.js TSL and GLSL. `winterScene.ts` uses the particle sprite technique illustrated in [Three.js points sprites](https://github.com/mrdoob/three.js/blob/dev/examples/webgl_points_sprites.html), with instanced geometry and an original radial texture.

```text
The MIT License

Copyright (c) 2013-2025 Mathew Groves, Chad Engler

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

```text
The MIT License

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## Runtime rules

- The Expedition page lazy-loads the renderer and presents a local, non-scoring drive before the session starts. The playable vehicle is the Defender 90. Bracken is retained as an inactive asset.
- Visual wheel spin, steer, suspension, pitch and roll never feed the sim.
- Phone DPR is capped at 1. Restart retains the canvas, route and loaded models but uses a new verified run.
## Local preview traffic (not cleared for commercial distribution)

- [2016 Volkswagen Golf GTI Clubsport Mk7](https://sketchfab.com/3d-models/2016-volkswagen-golf-gti-clubsport-mk7-492301d401ea4fb7bb1cb63e980051d0) and [2020 Audi RS6 Avant](https://sketchfab.com/3d-models/2020-audi-rs6-avant-980dbda2cbbb4bae8decaed2fa80aa0c) by [Ddiaz Design](https://sketchfab.com/ddiaz-design), [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Resized textures, simplified geometry and meshopt-compressed adaptations under the same licence.
- Porsche-Christmas.glb supplied locally, similarly optimised. No licence recorded in the file. Confirm permissions before distribution.
- The optional `public/game/traffic-local/` folder is ignored. Keep it out of deployments and commercial builds. Only loopback previews request `golf.glb`, `audi.glb`, `porsche.glb`; other hosts use the existing traffic model.
