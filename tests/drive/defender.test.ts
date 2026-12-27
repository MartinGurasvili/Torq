import { readFileSync } from "node:fs";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { Box3, Mesh, MeshStandardMaterial, SpotLight, Vector3 } from "three";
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
  const bounds = new Box3();
  root.traverse((part) => {
    if (part instanceof Mesh && part.name !== "headlight-cone") bounds.expandByObject(part, true);
  });
  const size = bounds.getSize(new Vector3());
  expect(size.x).toBeLessThanOrEqual(1.9);
  expect(size.z).toBeGreaterThan(3.5);
  expect(size.z).toBeLessThanOrEqual(4.6);
});

it("lights the actual TORQ-90 lamp meshes and mounts the beam at the front lenses", async () => {
  const rig = buildDefender(await loadTorq90());
  const lamps = new Map<string, MeshStandardMaterial>();
  const fronts = new Box3();
  rig.body.traverse((part) => {
    if (!(part instanceof Mesh) || !(part.material instanceof MeshStandardMaterial)) return;
    lamps.set(part.material.name, part.material);
    if (part.material.name === "Headlights_Mat1") fronts.expandByObject(part, true);
  });
  const front = lamps.get("Headlights_Mat1")!;
  const rear = lamps.get("Taillights_Mat1")!;
  expect(front.emissiveMap).toBeTruthy();
  expect(rear.emissiveMap).toBeTruthy();
  const pair = rig.body.children.filter((part) => part.name === "headlight-spot") as SpotLight[];
  const beam = pair[0]!;
  const brakeWash = rig.body.getObjectByName("brake-wash") as SpotLight;
  expect(pair).toHaveLength(2);
  const washes = rig.body.children.filter((part) => part.name === "brake-wash");
  expect(washes.map((part) => Math.sign(part.position.x))).toEqual([-1, 1]);
  expect(rig.body.children.filter((part) => part.name === "marker-core")).toHaveLength(4);
  expect(pair[0]!.position.x).toBeLessThan(0);
  expect(pair[1]!.position.x).toBeGreaterThan(0);
  expect(fronts.max.z - beam.position.z).toBeCloseTo(0.013, 2);
  expect(beam.target.position.z).toBeGreaterThan(beam.position.z);
  rig.setLights(0, 0);
  const dayIntensity = beam.intensity;
  expect(dayIntensity).toBeGreaterThan(0);
  expect(rig.body.children.filter((part) => part.name === "headlight-core" && part.visible)).toHaveLength(2);
  expect(front.emissiveIntensity).toBeGreaterThan(2);
  rig.setLights(1, 0);
  expect(beam.intensity).toBeGreaterThan(dayIntensity * 5);
  expect(rig.body.children.filter((part) => part.name === "headlight-cone" && part.visible)).toHaveLength(2);
  expect(brakeWash.target.position.z).toBeLessThan(brakeWash.position.z);
  expect(brakeWash.target.position.y).toBeLessThan(brakeWash.position.y);
  const tailWash = brakeWash.intensity;
  const running = rear.emissiveIntensity;
  rig.setLights(1, 1);
  expect(brakeWash.intensity).toBeGreaterThan(tailWash * 5);
  expect(rig.body.children.filter((part) => part.name === "brake-core" && part.visible)).toHaveLength(6);
  expect(rear.emissiveIntensity).toBeGreaterThan(running);
  expect(front.emissiveIntensity).toBeGreaterThan(1);
  rig.dispose();
});
