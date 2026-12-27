import { Group, Scene, Texture } from "three";
import { trafficTyreTrails, tyreTrails } from "@/game/render/tyreTrails";
import { snowSurface } from "@/game/render/proceduralMaps";
import { expect, it } from "vitest";
import { powderAt } from "@/game/render/alpine";
import { CHECKPOINT_MM } from "@/game/definitions";
import { createWorld, SIM_VERSION } from "@/game/sim";

const snowMaps = { map: new Texture(), normalMap: new Texture(), roughnessMap: new Texture(), aoMap: new Texture() };

it("tiles procedural snow without a seam and varies its roughness from powder to ice", () => {
  const roughness: number[] = [];
  for (let i = 0; i < 32; i++) {
    const u = i / 32;
    expect(snowSurface(u, 1)).toEqual(snowSurface(u, 0));
    for (let j = 0; j < 32; j++) roughness.push(snowSurface(u, j / 32).roughness);
  }
  expect(Math.min(...roughness)).toBeLessThan(0.35);
  expect(Math.max(...roughness)).toBeGreaterThan(0.9);
});

it("covers the lane at 10% of the run, not from the idle roll-in", () => {
  const snowline = CHECKPOINT_MM[1] / 1000;
  expect(powderAt(snowline - 1, 0.5)).toBe(0);
  expect(powderAt(snowline + 20, 0.5)).toBeGreaterThan(0.65);
  expect(powderAt(8500, 0.5)).toBeGreaterThan(powderAt(2200, 0.5));
});
it("anchors two grooves at actual rear contacts and clears them on rewind", () => {
  const scene = new Scene();
  const left = new Group(), right = new Group();
  left.position.set(0.75, 0.45, 0);
  right.position.set(-0.75, 0.45, 0);
  const trail = tyreTrails(scene, [left, right], snowMaps, 2);
  trail.update(0, 0);
  expect(trail.mesh.visible).toBe(false);
  trail.update(1_520_000, 1);
  left.position.set(1, 0.61, 1);
  right.position.set(-0.5, 0.45, 1);
  trail.update(1_521_000, 1);
  expect(trail.mesh.visible).toBe(true);
  const vertices = trail.mesh.geometry.getAttribute("position");
  expect(vertices.getX(0)).toBeCloseTo(0.75 - 0.18);
  expect(vertices.getX(4)).toBeCloseTo(-0.75 - 0.18);
  expect(vertices.getY(8) - vertices.getY(0)).toBeCloseTo(0.16);
  expect(vertices.getX(8)).toBeCloseTo(1 - 0.18);
  const uv = trail.mesh.geometry.getAttribute("uv");
  const retainedUv = uv.getY(8);
  expect(uv.getY(0)).toBeLessThan(retainedUv);
  expect(trail.mesh.material.normalMap).toBe(snowMaps.normalMap);
  expect(trail.mesh.material.roughnessMap).toBe(snowMaps.roughnessMap);
  trail.update(1_522_000, 1);
  expect(uv.getY(0)).toBe(retainedUv);
  trail.update(0, 0);
  expect(trail.mesh.visible).toBe(false);
  trail.dispose();
  expect(scene.children).toHaveLength(0);
});

it("lays traffic tracks in both directions, only in snow, and resets them for a fresh run", () => {
  const scene = new Scene();
  const world = createWorld(15, SIM_VERSION);
  const trails = trafficTyreTrails(scene, snowMaps);
  const actors = [
    { id: 1, kind: "oncoming" as const, sMm: 20_000, lateralMm: 1500 },
    { id: 2, kind: "truck" as const, sMm: 20_000, lateralMm: -1500 },
  ];
  trails.update(world, actors, 0);
  expect(scene.children).toHaveLength(0);
  const prepared = trails.prepare();
  expect(prepared).toHaveLength(2);
  expect(trails.prepare()).toEqual(prepared);
  actors[0]!.sMm = actors[1]!.sMm = CHECKPOINT_MM[1] + 30_000;
  trails.update(world, actors, 0);
  expect(scene.children.every((part) => !part.visible)).toBe(true);
  actors[0]!.sMm -= 1000;
  actors[1]!.sMm += 1000;
  trails.update(world, actors, 0);
  expect(scene.children.filter((part) => part.visible)).toHaveLength(2);
  expect(scene.children).toEqual(prepared);
  const grooves = scene.children[0] as import("three").Mesh;
  const colors = grooves.geometry.getAttribute("color");
  expect(colors.getW(1)).toBe(0);
  expect(colors.getW(9)).toBeGreaterThan(0);
  actors[0]!.sMm += 800;
  trails.update(world, actors, 0);
  expect(grooves.visible).toBe(true);
  trails.reset();
  expect(scene.children.every((part) => !part.visible)).toBe(true);
  trails.dispose();
  expect(scene.children).toHaveLength(0);
});