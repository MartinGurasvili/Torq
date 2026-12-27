import { MathUtils, type MeshStandardMaterial } from "three";
import { attribute, mix, normalMap, smoothstep, texture, uniform, uv, vec2 } from "three/tsl";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { SNOWLINE_M } from "./alpine";
import type { makeSnowMaps, SurfaceMaps } from "./proceduralMaps";

const banks = { onset: SNOWLINE_M, rise: 54, uvScale: 3.25 };

export function roadSnowAmount(creditedM: number, across: number, grain: number) {
  const drift = Math.abs(across - 0.5 + 0.024 * Math.sin(creditedM * 0.098));
  const rut = MathUtils.smoothstep(Math.abs(Math.abs(drift - 0.25) - 0.105), 0.021, 0.092);
  const verge = MathUtils.smoothstep(drift + (grain - 0.7) * 0.17, 0.36, 0.49);
  const settled = MathUtils.smoothstep(creditedM, banks.onset, banks.onset + banks.rise);
  const snow = MathUtils.smoothstep(grain, 0.53, 0.89);
  return MathUtils.clamp(verge * (0.32 + snow * 0.27) + settled * (0.16 + rut * 0.61 + snow * 0.15), 0, 0.94);
}

// The same station-anchored packed-snow mask on both render backends. Tracks
// remain darker and smoother while powder builds along the verges.
export function shadeRoadSnow(material: MeshStandardMaterial | MeshStandardNodeMaterial, tarmac: SurfaceMaps, snow: ReturnType<typeof makeSnowMaps>) {
  const originM = uniform(0);
  if (material instanceof MeshStandardNodeMaterial) {
    const roadUV = uv();
    const icyUV = roadUV.mul(banks.uvScale);
    const metres = roadUV.y.mul(6).sub(originM);
    // x runs across the road; y falls to zero under cover, where no snow settles.
    const place = attribute("roadAcross", "vec2");
    const open = place.y;
    const drift = place.x.sub(0.5).add(metres.mul(0.098).sin().mul(0.024)).abs();
    const icy = texture(snow.map, icyUV);
    const grains = smoothstep(0.53, 0.89, icy.r);
    const rut = smoothstep(0.021, 0.092, drift.sub(0.25).abs().sub(0.105).abs());
    const verge = smoothstep(0.36, 0.49, drift.add(icy.r.sub(0.7).mul(0.17))).mul(open);
    const settled = smoothstep(banks.onset, banks.onset + banks.rise, metres).mul(open);
    const coverage = verge.mul(grains.mul(0.27).add(0.32))
      .add(settled.mul(rut.mul(0.61).add(grains.mul(0.15)).add(0.16))).clamp(0, 0.94);
    material.colorNode = mix(texture(tarmac.map, roadUV).rgb.mul(0.64), icy.rgb.mul(0.81), coverage);
    material.normalNode = normalMap(mix(texture(tarmac.normalMap, roadUV), texture(snow.normalMap, icyUV), coverage), vec2(0.53));
    const ice = texture(snow.roughnessMap, icyUV).g;
    material.roughnessNode = mix(texture(tarmac.roughnessMap, roadUV).g, mix(ice.mul(0.5), ice, rut), settled.max(verge));
    material.aoNode = mix(texture(tarmac.aoMap, roadUV).r, texture(snow.aoMap, icyUV).r, coverage);
  } else {
    const original = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => `${key}/packed-snow`;
    material.onBeforeCompile = function (shader, renderer) {
      original.call(this, shader, renderer);
      Object.assign(shader.uniforms, {
        snowOrigin: originM, snowAlbedo: { value: snow.map },
        snowNormal: { value: snow.normalMap }, snowRoughness: { value: snow.roughnessMap }, snowAO: { value: snow.aoMap },
      });
      shader.vertexShader = "attribute vec2 roadAcross;\nvarying vec4 snowCoords;\n" + shader.vertexShader.replace(
        "#include <uv_vertex>", "#include <uv_vertex>\nsnowCoords = vec4(uv, roadAcross);");
      shader.fragmentShader = `varying vec4 snowCoords;
uniform float snowOrigin;
uniform sampler2D snowAlbedo, snowNormal, snowRoughness, snowAO;\n${shader.fragmentShader}`
        .replace("#include <map_fragment>", `#include <map_fragment>
vec2 icyUV = snowCoords.xy * ${banks.uvScale};
float snowM = snowCoords.y * 6. - snowOrigin;
vec3 icy = texture2D(snowAlbedo, icyUV).rgb;
float drift = abs(snowCoords.z - .5 + .024 * sin(snowM * .098));
float grains = smoothstep(.53, .89, icy.r);
float rut = smoothstep(.021, .092, abs(abs(drift - .25) - .105));
float verge = smoothstep(.36, .49, drift + (icy.r - .7) * .17) * snowCoords.w;
float settled = smoothstep(${banks.onset.toFixed(1)}, ${(banks.onset + banks.rise).toFixed(1)}, snowM) * snowCoords.w;
float coverage = clamp(verge * (.32 + .27 * grains) + settled * (.16 + .61 * rut + .15 * grains), 0., .94);
diffuseColor.rgb = mix(diffuseColor.rgb * .64, icy * .81, coverage);`)
        .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
float ice = texture2D(snowRoughness, icyUV).g;
roughnessFactor = mix(roughnessFactor, mix(ice * .5, ice, rut), max(settled, verge));`)
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
#ifdef USE_NORMALMAP_TANGENTSPACE
vec3 snowyNormal = mix(texture2D(normalMap, vNormalMapUv).xyz, texture2D(snowNormal, icyUV).xyz, coverage) * 2. - 1.;
normal = normalize(tbn * vec3(snowyNormal.xy * .53, snowyNormal.z));
#endif`)
        .replace("#include <aomap_fragment>", `#include <aomap_fragment>
reflectedLight.indirectDiffuse *= mix(1., texture2D(snowAO, icyUV).r, coverage * .7);`);
    };
  }
  material.needsUpdate = true;
  return (stationM: number) => { originM.value = stationM; };
}
