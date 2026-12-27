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

it("keeps the centre-line gaps at the same stations across streamed windows", () => {
  const world = createWorld(424242, "torq-sim-3");
  for (const center of [3_400, 18_100]) {
    const paint = ribbonGeometry(world, center, 0, 65, 0.07, 750, 30_000, 30_000, undefined, true);
    const uv = paint.getAttribute("uv");
    const index = paint.getIndex()!;
    let length = 0;
    for (let i = 0; i < index.count; i += 6) {
      const start = uv.getY(index.getX(i)) * 6000;
      const end = uv.getY(index.getX(i + 2)) * 6000;
      const phase = THREE.MathUtils.euclideanModulo((start + end) / 2, 9000);
      expect(phase).toBeLessThan(3000);
      length += end - start;
    }
    expect(length).toBeGreaterThan(18_000);
    expect(length).toBeLessThan(22_000);
    paint.dispose();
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

import { impactMotion, mirroredCamera, felledPine } from "@/game/render/roadEffects";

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

it("fells a roadside pine from its stump without changing its proportions", () => {
  const source = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.BoxGeometry(2, 9, 3));
  trunk.position.y = 3;
  source.add(trunk);
  const bounds = new THREE.Box3().setFromObject(felledPine(source, 12));
  expect(bounds.min.y).toBeCloseTo(0);
  expect(bounds.max.y).toBeCloseTo(12);
  expect(bounds.max.x).toBeCloseTo(4 / 3);
  expect(bounds.max.z).toBeCloseTo(2);
});

import { fenceStation } from "@/game/render/coastScene";

it("keeps fence posts on fixed stations when the camera advances", () => {
  expect(fenceStation(31000, 4)).toBe(fenceStation(31500, 4));
  expect(fenceStation(31000, 5) - fenceStation(31000, 4)).toBe(3200);
});

import { cracksIn, puddleDepth, puddleIn } from "@/game/render/roadWeathering";

it("keeps irregular puddles tied to world stations across road rebuilds", () => {
  const cells = Array.from({ length: 36 }, (_, i) => puddleIn(i - 6));
  const wet = cells.filter((mark) => mark !== null);
  expect(wet.length).toBeGreaterThan(12);
  expect(wet.length).toBeLessThan(cells.length);
  expect(new Set(wet.map((mark) => mark.length.toFixed(1))).size).toBeGreaterThan(10);
  const centers = wet.map((mark) => mark.edges(0.5).reduce((a, b) => a + b) / 2);
  expect(Math.min(...centers)).toBeLessThan(0.3);
  expect(Math.max(...centers)).toBeGreaterThan(0.7);
  expect(puddleIn(5)?.edges(0.4)).toEqual(cells[11]?.edges(0.4));
  for (const mark of wet) {
    const [left, right] = mark.edges(0);
    expect(left).toBeCloseTo(right);
    expect(mark.edges(0.32)).not.toEqual(mark.edges(0.68));
    expect(mark.edges(1 + 1e-12).every(Number.isFinite)).toBe(true);
  }
});

it("varies thin road cracks and joins forks to the parent ribbon", () => {
  const cells = Array.from({ length: 32 }, (_, i) => cracksIn(i));
  expect(cells.some((marks) => marks.length === 0)).toBe(true);
  expect(cells.some((marks) => marks.length === 1)).toBe(true);
  const forks = cells.filter((marks): marks is [typeof marks[number], typeof marks[number]] => marks.length === 2);
  expect(forks.length).toBeGreaterThan(0);
  for (const [main, fork] of forks) {
    const edges = main.edges((fork.start - main.start) / main.length);
    expect(fork.edges(0)[0]).toBeCloseTo((edges[0] + edges[1]) / 2);
  }
  for (const mark of cells.flat()) {
    const [left, right] = mark.edges(0.5);
    expect(right - left).toBeGreaterThan(0);
    expect(right - left).toBeLessThan(0.009);
    expect(mark.edges(1 + 1e-12).every(Number.isFinite)).toBe(true);
  }
});

it("detects wheel wetness against the same feathered edges used for pond geometry", () => {
  const mark = Array.from({ length: 10 }, (_, cell) => puddleIn(cell)).find((candidate) => candidate !== null)!;
  const [left, right] = mark.edges(0.5);
  const station = mark.start + mark.length * 0.5;
  expect(puddleDepth(mark, station, (left + right) / 2)).toBeGreaterThan(0.3);
  expect(puddleDepth(mark, station, left - 0.005)).toBe(0);
  expect(puddleDepth(mark, station, right + 0.005)).toBe(0);
  expect(puddleDepth(mark, mark.start - 0.1, 0.5)).toBe(0);
});
