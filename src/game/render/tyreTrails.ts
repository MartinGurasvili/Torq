import * as THREE from "three";

// Two feathered strips in world space. Each row records the actual tyre poses,
// so steering bends the grooves and a streamed road rebuild cannot move them.
export function tyreTrails(scene: THREE.Scene, rear: THREE.Object3D[]) {
  const capacity = 96;
  const stride = 8;
  const geometry = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(new Float32Array(capacity * stride * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const colors = new THREE.BufferAttribute(new Float32Array(capacity * stride * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const indices: number[] = [];
  for (let row = 1; row < capacity; row++) {
    for (let v = 0; v < stride; v++) {
      if (v % 4 === 3) continue;
      const i = row * stride + v;
      indices.push(i - stride, i, i + 1, i - stride, i + 1, i - stride + 1);
    }
  }
  geometry.setIndex(indices);
  geometry.setAttribute("position", positions);
  geometry.setAttribute("color", colors);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    color: 0x263444, vertexColors: true, transparent: true, depthWrite: false,
    side: THREE.DoubleSide, forceSinglePass: true, polygonOffset: true, polygonOffsetFactor: -3,
  }));
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  scene.add(mesh);
  const contact = new THREE.Vector3();
  const offsets = [-0.18, -0.12, 0.12, 0.18];
  let rows = 0;
  let last = -Infinity;
  function reset() {
    rows = 0;
    last = -Infinity;
    mesh.visible = false;
  }
  return {
    mesh, reset,
    update(station: number, cover: number) {
      if (station < last || station - last > 6000 || !cover) reset();
      if (!cover || station - last < 320) return;
      if (rows === capacity) {
        positions.array.copyWithin(0, stride * 3);
        colors.array.copyWithin(0, stride * 4);
        rows--;
      }
      let index = rows * stride;
      for (const wheel of rear) {
        for (const offset of offsets) {
          contact.set(offset, 0, 0);
          wheel.localToWorld(contact);
          positions.setXYZ(index, contact.x, contact.y + 0.085, contact.z);
          const opacity = Math.abs(offset) > 0.15 ? 0 : cover * (0.55 + 0.09 * Math.cos(station / 92));
          colors.setXYZW(index++, 1, 1, 1, opacity);
        }
      }
      last = station;
      rows++;
      geometry.setDrawRange(0, (rows - 1) * 36);
      positions.needsUpdate = colors.needsUpdate = true;
      mesh.visible = rows > 1;
    },
    dispose() {
      scene.remove(mesh);
      geometry.dispose();
      mesh.material.dispose();
    },
  };
}