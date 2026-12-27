import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { FXAAPass } from "three/addons/postprocessing/FXAAPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { gradeHighlights, gradeLuma, gradeSaturation, gradeShadows } from "./driveGrade";
import {
  disposeMaps,
  ensureUv2,
  makeMetalMaps,
  makePaintMaps,
  makeRoadMaps,
  makeRockMaps,
  makeRubberMaps,
  makeTerrainMaps,
  type SurfaceMaps,
} from "@/game/render/proceduralMaps";

export type LookUniforms = {
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  rimStrength: number;
  translucency: number;
};

export type DriveLook = {
  level: number;
  phone: boolean;
  terrain: SurfaceMaps;
  tarmac: SurfaceMaps;
  shoulder: SurfaceMaps;
  paint: SurfaceMaps;
  rubber: SurfaceMaps;
  metal: SurfaceMaps;
  rock: SurfaceMaps;
  uniforms: LookUniforms;
  composer: EffectComposer | null;
  bloom: UnrealBloomPass | null;
  applyMaterial: (material: THREE.Material, kind: LookKind) => void;
  applyObject: (root: THREE.Object3D, kind?: LookKind) => void;
  setFog: (color: number, density: number) => void;
  setPhone: (phone: boolean) => void;
  resize: (width: number, height: number) => void;
  render: (scene: THREE.Scene, camera: THREE.Camera, blur?: number) => void;
  info: () => { triangles: number; calls: number };
  dispose: () => void;
};

export type LookKind = "terrain" | "road" | "rock" | "car" | "paint" | "rubber" | "metal" | "lamp" | "foliage" | "plain";

const LOOK_STEPS = {
  noise: 1,
  normals: 2,
  roughMetal: 3,
  ao: 4,
  shadows: 5,
  translucency: 6,
  rim: 9,
  fog: 10,
  bloom: 11,
  output: 12,
} as const;

export function readLookLevel(phone = false) {
  if (typeof window === "undefined") {
    return phone ? 3 : 12;
  }
  const raw = new URLSearchParams(window.location.search).get("look");
  if (!raw) {
    return phone ? 3 : 12;
  }
  const value = Number(raw);
  return Number.isFinite(value) ? Math.max(0, Math.min(12, Math.floor(value))) : phone ? 0 : 12;
}

function clonePhysical(source: THREE.Material) {
  const std = source as THREE.MeshStandardMaterial;
  const physical = new THREE.MeshPhysicalMaterial();
  physical.name = std.name;
  if (std.color) {
    physical.color.copy(std.color);
  }
  physical.roughness = std.roughness ?? 0.8;
  physical.metalness = std.metalness ?? 0.1;
  physical.map = std.map ?? null;
  physical.transparent = std.transparent;
  physical.opacity = std.opacity;
  physical.side = std.side;
  physical.emissive.copy(std.emissive ?? new THREE.Color(0x000000));
  physical.emissiveIntensity = std.emissiveIntensity ?? 1;
  return physical;
}

function kindFromName(name: string, fallback: LookKind): LookKind {
  const key = name.toLowerCase();
  if (key.includes("tyre") || key.includes("tire")) return "rubber";
  if (key.includes("pewter") || key.includes("graphite") || key.includes("rim") || key.includes("trim_gloss")) return "metal";
  if (key.includes("headlamp") || key.includes("rear lamp") || key.includes("amber") || key.includes("light_front") || key.includes("lamp_red") || key.includes("light_rear")) {
    return "lamp";
  }
  if (key.includes("needle") || key.includes("branch") || key.includes("grass")) return "foliage";
  if (key.includes("rock") || key.includes("boulder") || key.includes("peak") || key.includes("granite") || key.includes("bark")) return "rock";
  if (key.includes("green") || key.includes("cream") || key.includes("paint") || key.includes("chestnut")) return "paint";
  return fallback;
}

export function createDriveLook(args: {
  renderer: THREE.WebGLRenderer | import("three/webgpu").WebGPURenderer;
  phone: boolean;
  bloomThreshold: number;
  bloomStrength: number;
  bloomRadius: number;
  fogDensity: number;
}): DriveLook {
  const level = readLookLevel(args.phone);
  const legacy = args.renderer instanceof THREE.WebGLRenderer;
  let phone = args.phone;
  const size = phone ? 256 : 512;
  const terrain = makeTerrainMaps(size);
  const tarmac = makeRoadMaps("tarmac", size);
  const shoulder = makeRoadMaps("shoulder", size);
  const paint = makePaintMaps(size);
  const rubber = makeRubberMaps(size);
  const metal = makeMetalMaps(size);
  const rock = makeRockMaps(size);
  const uniforms: LookUniforms = {
    sunDir: new THREE.Vector3(0.45, 0.78, -0.28).normalize(),
    sunColor: new THREE.Color(0xffd2a1),
    fogColor: new THREE.Color(0xe4c9a4),
    fogDensity: args.fogDensity,
    rimStrength: phone ? 0.18 : 0.28,
    translucency: phone ? 0.22 : 0.34,
  };

  const applyMaterial = (material: THREE.Material, kind: LookKind) => {
    const std = material as THREE.MeshStandardMaterial;
    if (!std.isMeshStandardMaterial && !(material as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
      return;
    }
    const maps =
      kind === "terrain"
        ? terrain
        : kind === "road"
          ? tarmac
          : kind === "rock"
            ? rock
            : kind === "rubber"
              ? rubber
              : kind === "metal"
                ? metal
                : kind === "paint" || kind === "car"
                  ? paint
                  : null;

    if (maps && level >= LOOK_STEPS.noise) {
      if (!std.map || kind === "terrain" || kind === "road") {
        std.map = maps.map;
      }
    }
    if (maps && level >= LOOK_STEPS.normals) {
      std.normalMap = maps.normalMap;
      const normalStrength = kind === "rock" ? 0.85 : kind === "paint" || kind === "car" ? 0.16 : kind === "road" ? 0.28 : 0.4;
      std.normalScale = new THREE.Vector2(normalStrength, normalStrength);
    }
    if (maps && level >= LOOK_STEPS.roughMetal) {
      std.roughnessMap = maps.roughnessMap;
      std.metalnessMap = maps.metalnessMap;
      if (kind === "rubber") {
        std.roughness = 0.94;
        std.metalness = 0.02;
      } else if (kind === "metal") {
        std.roughness = 0.28;
        std.metalness = 0.82;
      } else if (kind === "paint" || kind === "car") {
        std.roughness = 0.32;
        std.envMapIntensity = 1.18;
        std.metalness = 0.22;
      }
    }
    if (maps && level >= LOOK_STEPS.ao) {
      std.aoMap = maps.aoMap;
      std.aoMapIntensity = kind === "car" ? 0.72 : 0.9;
    }
    if (kind === "lamp" && level >= LOOK_STEPS.bloom) {
      std.emissive = std.emissive ?? new THREE.Color(0xfff1dc);
      if (std.emissive.getHex() === 0) {
        std.emissive.setHex(std.name.toLowerCase().includes("rear") || std.name.toLowerCase().includes("lamp_red") ? 0xff3a2a : 0xfff1dc);
      }
      std.emissiveIntensity = Math.max(std.emissiveIntensity ?? 1, 2.2);
      std.toneMapped = true;
    }

    const wantsShader =
      level >= LOOK_STEPS.translucency || level >= LOOK_STEPS.rim || level >= LOOK_STEPS.fog;
    if (!legacy || !wantsShader) {
      std.needsUpdate = true;
      return;
    }

    const rimOn = level >= LOOK_STEPS.rim && (kind === "car" || kind === "paint" || kind === "metal" || kind === "rock");
    const transOn = level >= LOOK_STEPS.translucency && kind === "foliage";
    const fogOn = level >= LOOK_STEPS.fog;
    std.onBeforeCompile = (shader) => {
      shader.uniforms.uSunDir = { value: uniforms.sunDir };
      shader.uniforms.uSunColor = { value: uniforms.sunColor };
      shader.uniforms.uFogColor = { value: uniforms.fogColor };
      shader.uniforms.uRimStrength = { value: rimOn ? uniforms.rimStrength : 0 };
      shader.uniforms.uTranslucency = { value: transOn ? uniforms.translucency : 0 };
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
varying vec3 vTorqWorld;
varying vec3 vTorqNormal;`,
        )
        .replace(
          "#include <project_vertex>",
          `#include <project_vertex>
vec4 torqWorld = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
torqWorld = instanceMatrix * torqWorld;
#endif
torqWorld = modelMatrix * torqWorld;
vTorqWorld = torqWorld.xyz;
vTorqNormal = normalize(mat3(modelMatrix) * objectNormal);`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform float uRimStrength;
uniform float uTranslucency;
varying vec3 vTorqWorld;
varying vec3 vTorqNormal;`,
        )
        .replace(
          "#include <opaque_fragment>",
          `vec3 torqView = normalize(cameraPosition - vTorqWorld);
float torqNdotV = max(dot(normalize(vTorqNormal), torqView), 0.0);
float torqRim = pow(1.0 - torqNdotV, 3.0) * uRimStrength;
float torqBack = max(dot(-normalize(vTorqNormal), normalize(uSunDir)), 0.0) * uTranslucency;
outgoingLight += uSunColor * (torqRim + torqBack * 0.65);
#include <opaque_fragment>`,
        );
      if (fogOn) {
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <fog_fragment>",
          `#ifdef USE_FOG
float torqDist = length(vTorqWorld - cameraPosition);
// Use the live scene fog, relative to the eye even above the snowline.
float opticalDepth = fogDensity * torqDist;
float torqFog = 1.0 - exp(-opticalDepth * opticalDepth);
float torqSun = pow(max(dot(normalize(vTorqWorld - cameraPosition), normalize(uSunDir)), 0.0), 6.0);
vec3 torqFogColor = mix(uFogColor, uSunColor, torqSun * 0.12 * (1.0 - torqFog));
gl_FragColor.rgb = mix(gl_FragColor.rgb, torqFogColor, torqFog);
#endif`,
        );
      }
    };
    std.customProgramCacheKey = () => `torq-look-${level}-${kind}-${rimOn ? 1 : 0}-${transOn ? 1 : 0}-${fogOn ? 1 : 0}`;
    std.needsUpdate = true;
  };

  const applyObject = (root: THREE.Object3D, fallback: LookKind = "plain") => {
    root.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) {
        return;
      }
      ensureUv2(mesh.geometry);
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const next = materials.map((material) => {
        const kind = kindFromName(material.name || mesh.name, fallback);
        let target = material;
        if (kind === "paint" && level >= LOOK_STEPS.roughMetal && !(material as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
          target = clonePhysical(material);
          (target as THREE.MeshPhysicalMaterial).clearcoat = 0.72;
          (target as THREE.MeshPhysicalMaterial).clearcoatRoughness = 0.18;
        }
        applyMaterial(target, kind === "plain" ? fallback : kind);
        if (target instanceof THREE.MeshStandardMaterial && /glass/i.test(target.name)) {
          target.roughness = 0.09;
          target.roughnessMap = null;
          target.normalMap = null;
          target.envMapIntensity = 1.6;
        }
        return target;
      });
      mesh.material = Array.isArray(mesh.material) ? next : next[0]!;
    });
  };

  let composer: EffectComposer | null = null;
  const shutter = new ShaderPass({
    uniforms: { tDiffuse: {value:null}, strength: {value:0} },
    vertexShader: `varying vec2 coord;
      void main() { coord = uv; gl_Position = vec4(position.xy,0.,1.); }`,
    fragmentShader: `uniform sampler2D tDiffuse;
      uniform float strength;
      varying vec2 coord;
      void main() {
        vec2 radial = coord - vec2(.5,.55);
        vec2 delta = radial * smoothstep(.23,.65,length(radial)) * strength * .027;
        gl_FragColor = texture2D(tDiffuse,coord)*.35 + texture2D(tDiffuse,coord-delta*.33)*.3
          + texture2D(tDiffuse,coord-delta*.67)*.23 + texture2D(tDiffuse,coord-delta)*.12;
      }`,
  });
  const grade = new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: "varying vec2 coord; void main() { coord = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
    fragmentShader: `
      uniform sampler2D tDiffuse;
      varying vec2 coord;
      void main() {
        vec4 hdr = texture2D(tDiffuse, coord);
        float luma = dot(hdr.rgb, vec3(${gradeLuma.join(",")}));
        vec3 tint = mix(vec3(${gradeShadows.join(",")}), vec3(${gradeHighlights.join(",")}), smoothstep(.04,.86,luma));
        gl_FragColor = vec4(mix(vec3(luma), hdr.rgb, ${gradeSaturation}) * tint, hdr.a);
      }`,
  });
  const edgePass = new FXAAPass();
  const outputPass = new OutputPass();
  let bloom: UnrealBloomPass | null = null;
  let lastInfo = { triangles: 0, calls: 0 };
  let lastWidth = 1;
  let lastHeight = 1;
  const syncComposer = () => {
    composer?.dispose();
    bloom?.dispose();
    composer = null;
    bloom = null;
    const useBloom = level >= LOOK_STEPS.bloom && !phone;
    if (!(args.renderer instanceof THREE.WebGLRenderer)) {
      return;
    }
    composer = new EffectComposer(
      args.renderer,
      new THREE.WebGLRenderTarget(1, 1, {
        type: THREE.HalfFloatType,
        samples: phone ? 2 : 4,
      }),
    );
    composer.setPixelRatio(args.renderer.getPixelRatio());
    const renderPass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
    const renderScene = renderPass.render.bind(renderPass);
    renderPass.render = ((...passArgs: Parameters<RenderPass["render"]>) => {
      renderScene(...passArgs);
      lastInfo = {
        triangles: args.renderer.info.render.triangles,
        calls: args.renderer.info.render.calls,
      };
    }) as RenderPass["render"];
    composer.addPass(renderPass);
    if (useBloom) {
      bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), args.bloomStrength, args.bloomRadius, args.bloomThreshold);
      composer.addPass(bloom);
    }
    composer.addPass(shutter);
    composer.addPass(grade);
    composer.addPass(outputPass);
    composer.addPass(edgePass);
    composer.setSize(lastWidth, lastHeight);
    bloom?.setSize(lastWidth, lastHeight);
  };
  syncComposer();
  return {
    level,
    get phone() {
      return phone;
    },
    terrain,
    tarmac,
    shoulder,
    paint,
    rubber,
    metal,
    rock,
    uniforms,
    get composer() {
      return composer;
    },
    get bloom() {
      return bloom;
    },
    applyMaterial,
    applyObject,
    setFog(color, density) {
      uniforms.fogColor.setHex(color);
      uniforms.fogDensity = density;
    },
    setPhone(nextPhone) {
      if (nextPhone === phone) {
        return;
      }
      phone = nextPhone;
      uniforms.rimStrength = phone ? 0.18 : 0.28;
      uniforms.translucency = phone ? 0.22 : 0.34;
      syncComposer();
    },
    resize(width, height) {
      lastWidth = width;
      lastHeight = height;
      composer?.setPixelRatio(args.renderer.getPixelRatio());
      composer?.setSize(width, height);
      bloom?.setSize(width, height);
    },
    render(scene, camera, blur = 0) {
      shutter.enabled = blur > 0.01;
      shutter.uniforms.strength!.value = blur;
      if (!composer) {
        args.renderer.render(scene, camera);
        lastInfo = {
          triangles: args.renderer.info.render.triangles,
          calls: args.renderer instanceof THREE.WebGLRenderer ? args.renderer.info.render.calls : args.renderer.info.render.drawCalls,
        };
        return;
      }
      const renderPass = composer.passes[0] as RenderPass;
      renderPass.scene = scene;
      renderPass.camera = camera;
      composer.render();
    },
    info() {
      return lastInfo;
    },
    dispose() {
      shutter.dispose();
      grade.dispose();
      edgePass.dispose();
      outputPass.dispose();
      composer?.dispose();
      bloom?.dispose();
      for (const maps of [terrain, tarmac, shoulder, paint, rubber, metal, rock]) {
        disposeMaps(maps);
      }
    },
  };
}
