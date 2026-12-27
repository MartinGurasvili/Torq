import { expect, it } from "vitest";
import { BoxGeometry, BufferAttribute, Group, Mesh, MeshStandardMaterial, Box3, Vector3 } from "three";
import { mergeByMaterial } from "@/game/render/mergeByMaterial";

/** Signed volume is positive only while every face still points outwards. */
function volume(mesh: Mesh) {
  const at = mesh.geometry.getAttribute("position");
  const index = mesh.geometry.index!;
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  let sum = 0;
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(at, index.getX(i));
    b.fromBufferAttribute(at, index.getX(i + 1));
    c.fromBufferAttribute(at, index.getX(i + 2));
    sum += a.dot(b.cross(c)) / 6;
  }
  return sum;
}

it("draws one mesh per material without moving, clipping or inverting any part", () => {
  const paint = new MeshStandardMaterial({ name: "paint" });
  const glass = new MeshStandardMaterial({ name: "glass" });
  const root = new Group();
  root.userData.tag = "kept";
  const arm = new Group();
  arm.position.set(4, 1, 0);
  arm.scale.setScalar(2);
  root.add(arm);
  // A quantized part, as meshopt-compressed models arrive.
  const packed = new BoxGeometry(1, 1, 1);
  packed.setAttribute("position", new BufferAttribute(Int16Array.from(packed.getAttribute("position").array, v => Math.round(v * 32767)), 3, true));
  packed.deleteAttribute("uv");
  arm.add(new Mesh(packed, paint));
  const mirrored = new Mesh(new BoxGeometry(1, 1, 1), paint);
  mirrored.scale.x = -1;
  mirrored.position.x = -3;
  root.add(mirrored, new Mesh(new BoxGeometry(1, 1, 1), glass));

  const before = new Box3().setFromObject(root, true);
  const merged = mergeByMaterial(root);
  const after = new Box3().setFromObject(merged, true);
  expect(merged.children.map(c => c.name)).toEqual(["paint", "glass"]);
  expect(merged.userData.tag).toBe("kept");
  expect(after.min.distanceTo(before.min)).toBeLessThan(0.001);
  expect(after.max.distanceTo(before.max)).toBeLessThan(0.001);
  expect(volume(merged.children[0] as Mesh)).toBeCloseTo(8 + 1, 2);
  expect(packed.getAttribute("position").array).toBeInstanceOf(Int16Array);
});
