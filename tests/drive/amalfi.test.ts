import { expect, test } from "vitest";
import { amalfiTerrain } from "@/game/render/amalfi";

test("coastal terrain has submerged edges, high ridges and cheaper phone geometry", () => {
  const desktop = amalfiTerrain(false);
  const phone = amalfiTerrain(true);
  expect(phone.index!.count).toBeLessThan(desktop.index!.count / 2);
  for (const mesh of [desktop, phone]) {
    mesh.computeBoundingBox();
    expect(mesh.boundingBox!.min.y).toBeLessThan(0);
    expect(mesh.boundingBox!.max.y).toBeGreaterThan(70);
    expect(mesh.index!.count / 3).toBeLessThan(24000);
    for (const key of ["position", "color", "normal", "uv"]) {
      expect(mesh.getAttribute(key).array.every(Number.isFinite)).toBe(true);
    }
    mesh.dispose();
  }
});
