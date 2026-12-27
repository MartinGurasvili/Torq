# Drive asset ledger

Each bundled drive file is listed with its source and licence. CC0 does not grant vehicle trademark rights.

## Hero vehicle

| File | Source | Licence | Notes |
|---|---|---|---|
| `public/game/TORQ-90.glb` | User-supplied `TORQ-90.zip` → `TORQ-90.glb`, unchanged | Local prototype; verify redistribution rights before publishing. | Active preview and playable vehicle. Embedded textures, raised TORQ plate, rear ladder and four fitted wheel assemblies. |

## Alpine pass

- `public/game/lago-disola.hdr` — [Lago di Sola](https://polyhaven.com/a/lago_disola), Poly Haven, CC0. 2K HDR sky and vehicle reflections.
- `public/game/boulder_01.glb` — [Boulder 01](https://polyhaven.com/a/boulder_01), Poly Haven, CC0. Welded, simplified and meshopt compressed for roadside rocks and rockfalls.
- `public/game/eiger.webp` — cylindrical relief panorama rendered from [Terrarium elevation tiles](https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/2137/1445.png) for the Grindelwald region (z12, x2137–2140, y1445–1448). The driving route is fictional, not a surveyed road. [Terrain attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md): Europe terrain data produced using Copernicus data and information funded by the European Union - EU-DEM layers. Global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey. Global ETOPO1 terrain data U.S. National Oceanic and Atmospheric Administration.
- `public/game/alpine-relief.bin` — 129 × 129 elevation grid (33 KB), reduced from the same Terrarium source (z12, x2137–2139, y1445–1447; attribution above). Two depth bands reuse the mesh with a dense spruce image baked onto its lower slopes, in front of the distant panorama. Regenerate it with `uv run --with pillow python scripts/build-alpine-relief.py`.

## Environment and traffic

| File | Source | Licence | Notes |
|---|---|---|---|
| `public/game/pine.glb` | Tevy Scots Pine LOD2, https://tevy.dev/models/scots-pine | CC0 1.0 | Highland, pine and rocky biomes |
| `public/game/pine-snow.glb` | Tevy Snowy Scots Pine LOD2, https://tevy.dev/models/snowy-pine | CC0 1.0 | Alpine biome |
| `public/game/rocks.glb` | Tevy Mossy Granite Rocks LOD2, https://tevy.dev/models/mossy-rocks | CC0 1.0 | Highland and pine verge |
| `public/game/tex/asphalt.ktx2` | Tevy Worn Asphalt colour 1K | CC0 1.0 | Road |
| `public/game/basis/*` | Three.js Basis Universal transcoder | three.js MIT | Required to decode KTX2 |

The bundled hatchback, estate and festive coupe are generated in `trafficAppearance.ts`.

## Rendering references and notices

`speedPipeline.ts` and `driveLook.ts` adapt radial sampling from [PixiJS Filters ZoomBlur](https://github.com/pixijs/filters/blob/main/src/zoom-blur/zoom-blur.frag) for Three.js TSL and GLSL. `winterScene.ts` uses the particle sprite technique illustrated in [Three.js points sprites](https://github.com/mrdoob/three.js/blob/dev/examples/webgl_points_sprites.html), with instanced geometry and an original radial texture.

`fsrEasu.ts` adapts the edge-adaptive spatial upsampling pass from [AMD FidelityFX FSR 1](https://github.com/GPUOpen-Effects/FidelityFX-FSR/blob/master/ffx-fsr/ffx_fsr1.h) to WGSL. Scaled WebGPU frames use EASU after FXAA on the desktop reflection path or after MSAA on the compact path. Native resolution skips EASU. WebGL uses MSAA and FXAA.

```text
Copyright (c) 2021 Advanced Micro Devices, Inc. All rights reserved.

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

- The Expedition page lazy-loads the renderer and presents a local, non-scoring drive before the session starts. The playable vehicle is the TORQ-90.
- Visual wheel spin, steer, suspension, pitch and roll never feed the sim.
- Phone DPR is capped at 1. Restart retains the canvas, route and loaded models but uses a new verified run.
- Full WebGPU quality reuses the reflection buffers for half-resolution ambient occlusion and applies bloom at quarter resolution. Compact quality keeps the HDR grade and material occlusion without those screen-space passes. The road, snowbanks, chalet roofs, and tyre grooves share procedural snow maps. A route-anchored mask on the road separates powder from glossy, compacted ruts.
- Streetlight shafts and traffic headlight shafts each share one instanced draw. The physical lamp pools fade in over distance. Desktop villages cast sun shadows, and the nearest streetlight's local shadow fades out before that shadow map moves to another fixture.
- Traffic visuals preserve each model's proportions and pitch between its wheel contact points. The existing collision envelopes and run replay are unchanged.

## Local preview traffic (not cleared for commercial distribution)

- [2016 Volkswagen Golf GTI Clubsport Mk7](https://sketchfab.com/3d-models/2016-volkswagen-golf-gti-clubsport-mk7-492301d401ea4fb7bb1cb63e980051d0) and [2020 Audi RS6 Avant](https://sketchfab.com/3d-models/2020-audi-rs6-avant-980dbda2cbbb4bae8decaed2fa80aa0c) by [Ddiaz Design](https://sketchfab.com/ddiaz-design), [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Resized textures, simplified geometry and meshopt-compressed adaptations under the same licence.
- Porsche-Christmas.glb supplied locally, similarly optimised. No licence recorded in the file. Confirm permissions before distribution.
- The optional `public/game/traffic-local/` folder is ignored. Keep it out of deployments and commercial builds. Loopback previews request `golf.glb`, `audi.glb` and `porsche.glb`; unavailable models use their matching unbranded silhouettes.

To re-create a local model, use the original GLB as the input (for the Audi, unzip the archive and use `scene.gltf` with its neighboring textures and `.bin`):

```sh
pnpm dlx @gltf-transform/cli@4.5.1 optimize INPUT OUTPUT \
  --palette false --instance false --texture-compress webp --texture-size 1024 \
  --simplify-ratio 0.35 --simplify-error 0.003
```

Set `OUTPUT` to the corresponding GLB path in `public/game/traffic-local/`, then restart the local preview if the files were added while the server was running.
