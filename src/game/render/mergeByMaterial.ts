import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const SIZES = { position: 3, normal: 3, uv: 2, uv1: 2, tangent: 4 } as const;
type Channel = keyof typeof SIZES;

function bake(mesh: THREE.Mesh, toRoot: THREE.Matrix4, channels: Channel[]) {
  const source = mesh.geometry;
  const count = source.getAttribute("position").count;
  const out = new THREE.BufferGeometry();
  for (const name of channels) {
    const from = source.getAttribute(name);
    const size = SIZES[name];
    // Supplied models are quantized and interleaved. Floats survive the transform below.
    const values = new Float32Array(count * size);
    if (from) for (let i = 0; i < count; i++) for (let c = 0; c < size; c++) values[i * size + c] = from.getComponent(i, c);
    out.setAttribute(name, new THREE.BufferAttribute(values, size));
  }
  const index = source.index ? Array.from(source.index.array) : Array.from({ length: count }, (_, i) => i);
  // A mirrored part would otherwise turn inside out once its transform is baked in.
  if (toRoot.determinant() < 0) for (let i = 0; i < index.length; i += 3) {
    [index[i + 1], index[i + 2]] = [index[i + 2]!, index[i + 1]!];
  }
  return out.setIndex(index).applyMatrix4(toRoot);
}

/** One mesh per material for a rigid model. The source geometries are left untouched. */
export function mergeByMaterial(root: THREE.Object3D): THREE.Group {
  const merged = new THREE.Group();
  merged.userData = { ...root.userData };
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const parts = new Map<THREE.Material, THREE.Mesh[]>();
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    if (Array.isArray(node.material)) throw new Error("mergeByMaterial expects one material per mesh");
    parts.set(node.material, [...(parts.get(node.material) ?? []), node]);
  });
  for (const [material, meshes] of parts) {
    const channels = (Object.keys(SIZES) as Channel[]).filter(name => meshes.some(m => m.geometry.hasAttribute(name)));
    const baked = meshes.map(m => bake(m, inverse.clone().multiply(m.matrixWorld), channels));
    const mesh = new THREE.Mesh(mergeGeometries(baked, false), material);
    mesh.name = material.name;
    merged.add(mesh);
  }
  return merged;
}
