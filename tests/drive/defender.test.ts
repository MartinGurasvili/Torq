import { readFileSync } from "node:fs";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { Box3, Mesh, MeshStandardMaterial, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { afterEach, expect, it, vi } from "vitest";
import { buildDefender } from "@/game/render/createRenderer";

afterEach(() => vi.unstubAllGlobals());

async function loadTorq90() {
  // Node has no image decoder. Exercise the real geometry here and textures in Playwright.
  vi.stubGlobal("self", globalThis);
  vi.stubGlobal("createImageBitmap", async () => ({}));
  const bytes = readFileSync("public/game/TORQ-90.glb");
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(Uint8Array.from(bytes).buffer, "");
  return scene;
}

it("paints the TORQ-90 army green with a brown hardtop, leaving other finishes alone", async () => {
  const scene = await loadTorq90();
  const { body } = buildDefender(scene);
  const paint = new Map<string, number>();
  body.traverse(part => {
    if (!(part instanceof Mesh) || !(part.material instanceof MeshStandardMaterial)) return;
    paint.set(part.material.name, part.material.color.getHex());
  });
  body.traverse(part => {
    if (part instanceof Mesh && part.material.name === "BodyColour_Mat1") {
      expect(part.material.clearcoat).toBeGreaterThan(0.5);
    }
  });
  expect(paint.get("BodyColour_Mat1")).toBe(0x414d35);
  expect(paint.get("Roof_Color")).toBe(0x77472c);
  expect(paint.get("TORQ | white")).toBe(0xfcfcfc);
});

it("keeps the TORQ-90 artwork and fits four grounded wheels with independent spin and steering", async () => {
  const { root, body, wheels } = buildDefender(await loadTorq90());
  expect(body.getObjectByName("TORQ_|_raised_artwork")).toBeDefined();
  expect(body.getObjectByName("Rear_ladder_|_4_steps")).toBeDefined();
  expect(new Set(wheels.map(w => w.steer)).size).toBe(4);
  expect(wheels.filter(w => w.front)).toHaveLength(2);
  for (const { steer, front, node } of wheels) {
    steer.traverse(part => {
      if (!(part instanceof Mesh)) return;
      expect(part.material.transparent).toBe(false);
      expect(part.material.depthWrite).toBe(true);
      expect(part.material.opacity).toBe(1);
    });
    expect(node.parent).toBe(steer);
    node.rotation.x = Math.PI / 2;
    const box = new Box3().setFromObject(steer, true);
    expect(box.min.y).toBeCloseTo(0, 2);
    expect(box.getCenter(new Vector3()).distanceTo(steer.position)).toBeLessThan(0.01);
    expect(steer.position.z > 0).toBe(front);
  }
  const size = new Box3().setFromObject(root, true).getSize(new Vector3());
  expect(size.x).toBeLessThanOrEqual(1.9);
  expect(size.z).toBeGreaterThan(3.5);
  expect(size.z).toBeLessThanOrEqual(4.6);
});
