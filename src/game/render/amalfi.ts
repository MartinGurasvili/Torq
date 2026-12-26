import * as THREE from "three";
import elevation from "./amalfi-height.json";

// Actual EU-DEM relief, cropped south to north. See /amalfi-terrain.txt.
// Bend the tile into a distant bay, leaving open sea beyond the two capes.
export function amalfiTerrain(phone: boolean) {
  const step = phone ? 2 : 1;
  const width = elevation[0]!.length;
  const columns = Math.ceil(width / step);
  const vertices: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  for (let j = 0; j < elevation.length; j += step) {
    const radius = 195 + j * 4.3;
    for (let i = 0; i < width; i += step) {
      const angle = (i - 64) * 0.021 + 0.08;
      const taper = THREE.MathUtils.smoothstep(Math.min(i, width - step - i), 0, 15);
      const h = elevation[j]![i]!;
      const y = (h * 0.112 + Math.min(1, h / 90) * 19) * taper - 4;
      const k = vertices.length / 3;
      vertices.push(Math.sin(angle) * radius, y, Math.cos(angle) * radius);
      uv.push(i / 18, (j + y * 0.16) / 24);
      if (i && j) {
        const a = k - columns - 1;
        indices.push(a, k - 1, a + 1, a + 1, k - 1, k);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const normals = geo.getAttribute("normal");
  const colors: number[] = [];
  const limestone = new THREE.Color(0xe6d5bc);
  const scrub = new THREE.Color(0x506941);
  const haze = new THREE.Color(0x9abac9);
  const sun = new THREE.Vector3(-0.74, 0.58, -0.35).normalize();
  const normal = new THREE.Vector3();
  const tint = new THREE.Color();
  for (let k = 0; k < normals.count; k++) {
    normal.fromBufferAttribute(normals, k);
    const depth = Math.floor(k / columns) * step / (elevation.length - 1);
    tint.copy(limestone).lerp(scrub, THREE.MathUtils.smoothstep(normal.y, 0.44, 0.88));
    tint.multiplyScalar(0.63 + 1.3 * Math.max(0, normal.dot(sun)));
    tint.lerp(haze, 0.14 + depth ** 2 * 0.58);
    colors.push(tint.r, tint.g, tint.b);
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}
