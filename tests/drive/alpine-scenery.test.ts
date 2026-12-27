import { readFileSync } from "node:fs";
import { Camera, InstancedMesh, Scene, Texture } from "three";
import { expect, it } from "vitest";
import { capeStep } from "@/game/sim/capeCourse";
import { valleyGeometry } from "@/game/render/winterScene";
import { CAPE_SEED } from "@/game/definitions";
import { reliefSample, ridgeGeometry, ridgeOffset } from "@/game/render/alpineRelief";
import { roadHaze, roadWindow } from "@/game/render/roadStreaming";
import { wheelWater } from "@/game/render/wheelWater";
import { roadPoint } from "@/game/render/roadFrame";
import { createWorld, SIM_VERSION } from "@/game/sim";

it("climbs and descends at varied but bounded grades without a seam between passes", () => {
  const grades = Array.from({ length: 12_000 }, (_, i) => capeStep((i + 1) * 1000, 2));
  expect(grades.reduce((sum, n) => sum + n, 0)).toBe(0);
  expect(Math.max(...grades)).toBeGreaterThan(150);
  expect(Math.min(...grades)).toBeLessThan(-150);
  expect(Math.max(...grades.map(Math.abs))).toBeLessThan(260);
  expect(capeStep(13_145_000, 1)).toBe(capeStep(1_145_000, 1));
  expect(capeStep(13_145_000, 2)).toBe(capeStep(1_145_000, 2));
  expect(Math.abs(grades.at(-1)! - grades[0]!)).toBeLessThan(3);
});

it("keeps overlapping road windows beyond dense haze on both sides of the camera", () => {
  for (const phone of [true, false]) {
    const a = roadWindow(335_000, phone), b = roadWindow(337_000, phone);
    const overlap = a.center + a.ahead - (b.center - b.behind);
    const clear = roadHaze(0, phone), snowy = roadHaze(1, phone);
    expect(overlap).toBeGreaterThan(2 * clear.visibility * 1000);
    expect(snowy.density).toBeGreaterThan(clear.density);
    expect(Math.exp(-((clear.density * clear.visibility) ** 2))).toBeCloseTo(0.02);
  }
});

it("keeps a jagged real relief mesh with tapered boundaries", () => {
  const input = readFileSync("public/game/alpine-relief.bin");
  expect(input.byteLength).toBe(129 * 129 * 2);
  const grid = Uint16Array.from({ length: input.byteLength / 2 }, (_, index) => input.readUInt16LE(index * 2));
  const elevations = Array.from({ length: 81 }, (_, i) => reliefSample(grid, (i % 9 + 1) / 10, (Math.floor(i / 9) + 1) / 10));
  expect(Math.max(...elevations) - Math.min(...elevations)).toBeGreaterThan(125);
  expect(reliefSample(grid, 1, 0.3)).toBeCloseTo(0);
});

it("recycles water droplets in one batch and clears them after their short lifetime", () => {
  const scene = new Scene(), camera = new Camera();
  const atlas = new Texture();
  const water = wheelWater(scene, atlas, true, false);
  const contact = roadPoint(createWorld(15, SIM_VERSION), 4000, 0);
  for (let frame = 0; frame < 60; frame++) {
    for (let wheel = 0; wheel < 4; wheel++) water.emit(wheel, contact, 1 / 60, 1, 1, 1);
    expect(water.update(camera, 1 / 60)).toBeLessThanOrEqual(40);
  }
  expect(scene.children).toHaveLength(1);
  expect(scene.children[0]).toBeInstanceOf(InstancedMesh);
  expect(water.update(camera, 0.65)).toBe(0);
  water.dispose();
  expect(scene.children).toHaveLength(0);
  atlas.dispose();
});

it.each([false, true])("budgets the far ridges at a quarter of the terrain triangles (phone %s)", phone => {
  const bytes = readFileSync("public/game/alpine-relief.bin");
  const data = new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2);
  const near = ridgeGeometry(data, phone, false), far = ridgeGeometry(data, phone, true);
  const ground = (phone ? 40 : 64) ** 2 * 2;
  expect(far.index!.count / 3).toBe(ground / 4);
  expect(near.index!.count / 3).toBeGreaterThan(ground);
  expect(near.index!.count / 3).toBeLessThan(ground * 1.75);
  near.dispose();
  far.dispose();
});

it("leaves the pass clear of rotated forest ridges and joins the valley floor across updates", () => {
  const world = createWorld(CAPE_SEED, SIM_VERSION);
  const a = valleyGeometry(world, 2), b = valleyGeometry(world, 3);
  const first = a.getAttribute("position"), next = b.getAttribute("position");
  const overlap = 16 * 15 * 3;
  expect(first.array.slice(overlap)).toEqual(next.array.slice(0, -overlap));
  a.dispose();
  b.dispose();
  for (const station of [210_000, 1_370_000, 3_690_000, 7_170_000, 9_490_000]) {
    const centre = roadPoint(world, station, 0);
    for (const side of [-1, 1]) {
      const offset = ridgeOffset(world, station, side, 500, 660, 0.5);
      for (let s = station - 800_000; s < station + 800_000; s += 12_000) {
        const road = roadPoint(world, s, 0);
        if (Math.abs(road.z - centre.z) > 410) continue;
        expect(offset - side * (road.x - centre.x)).toBeGreaterThan(250*Math.cos(0.5) + 330*Math.sin(0.5) + 30);
      }
    }
  }
});
