import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

export type GameAssets = {
  bracken: THREE.Group;
  pine: THREE.Group;
  pineSnow: THREE.Group;
  boulder: THREE.Group;
  rocks: THREE.Group;
  peak: THREE.Group;
  traffic: THREE.Group;
  asphalt: THREE.Texture;
  snow: THREE.Texture;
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

export async function loadGameAssets(renderer: THREE.WebGLRenderer): Promise<GameAssets> {
  const ktx2 = new KTX2Loader().setTranscoderPath("/game/basis/").detectSupport(renderer);
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(ktx2);
  const [bracken, pine, pineSnow, boulder, rocks, peak, traffic, asphalt, snow] = await Promise.all([
    gltf.loadAsync("/game/bracken.glb"),
    gltf.loadAsync("/game/pine.glb"),
    gltf.loadAsync("/game/pine-snow.glb"),
    gltf.loadAsync("/game/boulder.glb"),
    gltf.loadAsync("/game/rocks.glb"),
    gltf.loadAsync("/game/peak.glb"),
    gltf.loadAsync("/game/traffic.glb"),
    ktx2.loadAsync("/game/tex/asphalt.ktx2"),
    ktx2.loadAsync("/game/tex/snow.ktx2"),
  ]);

  prepareModel(bracken.scene, false);
  for (const model of [pine, pineSnow, boulder, rocks, peak, traffic]) {
    prepareModel(model.scene, true);
  }

  for (const map of [asphalt, snow]) {
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
  }
  return {
    bracken: bracken.scene,
    pine: pine.scene,
    pineSnow: pineSnow.scene,
    boulder: boulder.scene,
    rocks: rocks.scene,
    peak: peak.scene,
    traffic: traffic.scene,
    asphalt,
    snow,
    dispose() {
      ktx2.dispose();
      asphalt.dispose();
      snow.dispose();
    },
  };
}

export function cloneModel(source: THREE.Object3D): THREE.Group {
  return source.clone(true) as THREE.Group;
}
