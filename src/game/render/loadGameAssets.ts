import * as THREE from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

import type { TrafficModels } from "./trafficFleet";
import { genericTraffic, type TrafficName } from "./trafficAppearance";
import { loadAlpineRelief } from "./alpineRelief";
import { mergeByMaterial } from "./mergeByMaterial";

// Transmission makes the renderer copy the whole scene for a few distant windows.
function plainGlass(car: THREE.Group) {
  car.traverse((node) => {
    if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.MeshPhysicalMaterial)) return;
    const glass = node.material;
    if (glass.transmission === 0) return;
    glass.opacity = Math.min(glass.opacity, 1 - 0.55 * glass.transmission);
    glass.transmission = 0;
    glass.transparent = true;
  });
  return car;
}

async function loadTraffic(gltf: GLTFLoader): Promise<TrafficModels> {
  // Supplied local models live in public/game/traffic-local/ (gitignored; see docs/game-assets.md).
  const loopback = process.env.NEXT_PUBLIC_DRIVE_PRACTICE !== "1" && typeof location !== "undefined" && ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  async function load(name: TrafficName) {
    if (loopback) {
      const file = await gltf.loadAsync(`/game/traffic-local/${name}.glb`).catch(() => null);
      if (file) return plainGlass(mergeByMaterial(file.scene));
    }
    return genericTraffic(name);
  }
  const [golf, audi, porsche] = await Promise.all([load("golf"), load("audi"), load("porsche")]);
  return { golf, audi, porsche };
}

export type GameAssets = {
  defender: THREE.Group;
  pine: THREE.Group;
  pineSnow: THREE.Group;
  boulder: THREE.Group;
  rocks: THREE.Group;
  traffic: TrafficModels;
  asphalt: THREE.Texture;
  sky: THREE.Texture | null;
  mountains: THREE.Texture;
  relief: Uint16Array | null;
  dispose: () => void;
};

function prepareModel(root: THREE.Object3D, grade: boolean) {
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) {
      return;
    }
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      const std = material as THREE.MeshStandardMaterial;
      if (grade && std.color) {
        std.color.offsetHSL(0.02, 0.06, 0.03);
      }
      if ("envMapIntensity" in std) {
        std.envMapIntensity = 0.55;
      }
    }
  });
}

export async function loadGameAssets(renderer: Parameters<KTX2Loader["detectSupport"]>[0]): Promise<GameAssets> {
  const ktx2 = new KTX2Loader().setTranscoderPath("/game/basis/").detectSupport(renderer);
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(ktx2);
  const [defender, pine, pineSnow, boulder, rocks, traffic, asphalt, mountains, sky, relief] = await Promise.all([
    gltf.loadAsync("/game/TORQ-90.glb"),
    gltf.loadAsync("/game/pine.glb"),
    gltf.loadAsync("/game/pine-snow.glb"),
    gltf.loadAsync("/game/boulder_01.glb"),
    gltf.loadAsync("/game/rocks.glb"),
    loadTraffic(gltf),
    ktx2.loadAsync("/game/tex/asphalt.ktx2"),
    new THREE.TextureLoader().loadAsync("/game/eiger.webp"),
    new HDRLoader().loadAsync("/game/lago-disola.hdr").catch(() => null),
    loadAlpineRelief().catch(() => null),
  ]);

  prepareModel(defender.scene, false);
  for (const model of [pine, pineSnow, boulder, rocks]) {
    prepareModel(model.scene, true);
  }

  for (const car of new Set(Object.values(traffic))) prepareModel(car, false);
  if (sky) sky.mapping = THREE.EquirectangularReflectionMapping;
  asphalt.wrapS = asphalt.wrapT = THREE.RepeatWrapping;
  asphalt.colorSpace = THREE.SRGBColorSpace;
  asphalt.anisotropy = 4;
  return {
    defender: defender.scene,
    pine: pine.scene,
    pineSnow: pineSnow.scene,
    boulder: boulder.scene,
    rocks: rocks.scene,
    traffic,
    asphalt,
    mountains,
    relief,
    sky,
    dispose() {
      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      const textures = new Set<THREE.Texture>();
      for (const car of new Set(Object.values(traffic))) {
        car.traverse((node) => {
          if (!(node instanceof THREE.Mesh)) return;
          geometries.add(node.geometry);
          for (const mat of [node.material].flat()) {
            materials.add(mat);
            for (const value of Object.values(mat)) {
              if (value instanceof THREE.Texture) textures.add(value);
            }
          }
        });
      }
      geometries.forEach((value) => value.dispose());
      materials.forEach((value) => value.dispose());
      textures.forEach((value) => value.dispose());
      ktx2.dispose();
      asphalt.dispose();
    },
  };
}

export function cloneModel(source: THREE.Object3D): THREE.Group {
  return source.clone(true) as THREE.Group;
}
