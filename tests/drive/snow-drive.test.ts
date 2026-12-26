import { Group, Scene } from "three";
import { tyreTrails } from "@/game/render/tyreTrails";
import { expect, it } from "vitest";
import { powderAt } from "@/game/render/alpine";
import { CHECKPOINT_MM } from "@/game/definitions";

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
  const trail = tyreTrails(scene, [left, right]);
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
  trail.update(0, 0);
  expect(trail.mesh.visible).toBe(false);
  trail.dispose();
  expect(scene.children).toHaveLength(0);
});