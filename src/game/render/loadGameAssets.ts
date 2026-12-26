import * as THREE from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

import type { TrafficModels } from "./trafficFleet";

async function loadTraffic(gltf: GLTFLoader): Promise<TrafficModels> {
  // The supplied models are for local evaluation only; see docs/game-assets.md.
  if (["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)) {
    const [golf, audi, porsche] = await Promise.all(["golf", "audi", "porsche"].map(name =>
      gltf.loadAsync(`/game/traffic-local/${name}.glb`).then(file => file.scene).catch(() => null)));
    if (golf && audi && porsche) return { golf, audi, porsche };
  }
  const { scene } = await gltf.loadAsync("/game/traffic.glb");
  return { golf: scene, audi: scene, porsche: scene };
}

export type GameAssets = {
  defender: THREE.Group;
  fir: THREE.Group;
  pine: THREE.Group;
  pineSnow: THREE.Group;
  boulder: THREE.Group;
  rocks: THREE.Group;
  traffic: TrafficModels;
  asphalt: THREE.Texture;
  sky: THREE.Texture | null;
  mountains: THREE.Texture;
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
  const [defender, fir, pine, pineSnow, boulder, rocks, traffic, asphalt, mountains, sky] = await Promise.all([
    gltf.loadAsync("/game/TORQ-90.glb"),
    gltf.loadAsync("/game/fir_sapling.glb"),
    gltf.loadAsync("/game/pine.glb"),
    gltf.loadAsync("/game/pine-snow.glb"),
    gltf.loadAsync("/game/boulder_01.glb"),
    gltf.loadAsync("/game/rocks.glb"),
    loadTraffic(gltf),
    ktx2.loadAsync("/game/tex/asphalt.ktx2"),
    new THREE.TextureLoader().loadAsync("/game/eiger.webp"),
    new HDRLoader().loadAsync("/game/lago-disola.hdr").catch(() => null),
  ]);

  prepareModel(defender.scene, false);
  prepareModel(fir.scene, false);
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
    fir: fir.scene,
    pine: pine.scene,
    pineSnow: pineSnow.scene,
    boulder: boulder.scene,
    rocks: rocks.scene,
    traffic,
    asphalt,
    mountains,
    sky,
    dispose() {
      for (const car of new Set(Object.values(traffic))) car.traverse(node => {
        if (!(node instanceof THREE.Mesh)) return;
        node.geometry.dispose();
        for (const mat of [node.material].flat()) {
          for (const value of Object.values(mat)) if (value instanceof THREE.Texture) value.dispose();
          mat.dispose();
        }
      });
      ktx2.dispose();
      asphalt.dispose();
    },
  };
}

export function cloneModel(source: THREE.Object3D): THREE.Group {
  return source.clone(true) as THREE.Group;
}