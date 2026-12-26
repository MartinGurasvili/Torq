import { expect, it } from "vitest";
import * as THREE from "three";
import { createWorld } from "@/game/sim";
import { ribbonGeometry } from "@/game/render/createRenderer";

it("locks road texture to route distance across moving windows", () => {
  const world = createWorld(424242, "torq-sim-3");
  for (const station of [72000, 78000]) {
    const geometry = ribbonGeometry(world, station, 0, 4200, 0.055);
    const uv = geometry.getAttribute("uv");
    expect(uv.getY(uv.count - 1)).toBeCloseTo((station + 180000) / 6000, 4);
    geometry.dispose();
  }
});

import { previewOrbit, projectCarBox } from "@/game/render/chaseCamera";

it("fits the TORQ-90 front bumper in portrait previews", () => {
  for (const width of [336, 366, 406]) {
    const camera = new THREE.PerspectiveCamera(62, width / 641);
    camera.position.set(0, 3, -8);
    const car = { x: 0, y: 0, z: 0, heading: 0, seaSide: 1 };
    previewOrbit(camera, car, 1);
    expect(projectCarBox(camera, car).fullyVisible).toBe(true);
  }
});

it("orbits from a front quarter without crossing through the vehicle", () => {
  const camera = new THREE.PerspectiveCamera(52, 1.7);
  for (let i = 0; i <= 20; i++) {
    camera.position.set(0, 2, -6);
    camera.lookAt(0, 1, 0);
    previewOrbit(camera, { x: 0, y: 0, z: 0, heading: 0, seaSide: 1 }, i / 20);
    expect(camera.position.length()).toBeGreaterThan(3);
  }
  expect(camera.position.z).toBeGreaterThan(2);
  expect(camera.position.x).toBeLessThan(-1);
});

import { impactMotion, mirroredCamera, fallenPine } from "@/game/render/roadEffects";

it("recoils and settles after a hit", () => {
  expect(impactMotion(0).pitch).toBe(0);
  expect(impactMotion(0.08).pitch).toBeGreaterThan(0.1);
  expect(Math.abs(impactMotion(0.84).pitch)).toBeLessThan(0.02);
});

it("reflects the eye and viewing direction through the local road plane", () => {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 6, 5);
  camera.lookAt(0, 4, 0);
  const mirror = new THREE.PerspectiveCamera();
  mirroredCamera(camera, mirror, new THREE.Vector3(0, 4, 0), new THREE.Vector3(0, 1, 0));
  expect(mirror.position.y).toBeCloseTo(2);
  expect(mirror.getWorldDirection(new THREE.Vector3()).y).toBeGreaterThan(0);
});

it("fits a rotated tree in the collision envelope", () => {
  const source = new THREE.Group();
  source.add(new THREE.Mesh(new THREE.BoxGeometry(2, 9, 3)));
  const pine = fallenPine(source, 5.18, 2.68, 2.46);
  const bounds = new THREE.Box3().setFromObject(pine);
  expect(bounds.min.y).toBeCloseTo(0);
  expect(bounds.max.x).toBeCloseTo(2.59);
  expect(bounds.max.z).toBeCloseTo(1.34);
});

import { fenceStation } from "@/game/render/coastScene";

it("keeps fence posts on fixed stations when the camera advances", () => {
  expect(fenceStation(31000, 4)).toBe(fenceStation(31500, 4));
  expect(fenceStation(31000, 5) - fenceStation(31000, 4)).toBe(3200);
});

import { fracture } from "@/game/render/proceduralMaps";

it("adds thin, tileable branching fissures rather than broad patches", () => {
  const samples = Array.from({ length: 512 }, (_, i) => fracture(i / 512, 0.47));
  expect(Math.max(...samples)).toBeGreaterThan(0.6);
  expect(samples.filter(value => value > 0).length).toBeLessThan(24);
  expect(fracture(0.36, 0)).toBeCloseTo(fracture(0.36, 1));
});
